'use client';

import { nomComplet, type Capacite, type ContextePermission, type DossierAvecId } from '@diane/shared';
import { FileQuestionIcon, GlobeIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, type ComponentType } from 'react';

import {
  AccesRefuse,
  BadgeStatutDossier,
  BadgeUrgence,
  Chargement,
  EnTetePage,
  EtatVide,
  nomMembre,
  useMembresEquipe,
} from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PanneauAriDossier } from '@/features/ari';
import {
  ActionAriFicheLiaison,
  ActionAriMessage,
  ActionAriNote,
  ActionAriPlan,
} from '@/features/ari/branchements';
import { OngletRendezVous } from '@/features/agenda';
import { OngletDocuments } from '@/features/documents';
import { OngletMessages } from '@/features/messagerie';
import { OngletNotes } from '@/features/notes';
import { OngletOrientations } from '@/features/orientations';
import { OngletPlan } from '@/features/plan';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { refs, useDocument } from '@/lib/firestore';

import { ActionsDossier } from '../fiche/ActionsDossier';
import { BadgeConsentement, IndicateurAttente } from '../fiche/composants';
import { useDroitsFiche } from '../fiche/droits';
import { OngletCloture } from '../onglets/OngletCloture';
import { OngletConsentement } from '../onglets/OngletConsentement';
import { OngletEvaluations } from '../onglets/OngletEvaluations';
import { OngletHistorique } from '../onglets/OngletHistorique';
import { OngletIdentiteFoyer } from '../onglets/OngletIdentiteFoyer';
import { OngletSynthese } from '../onglets/OngletSynthese';

interface DefinitionOnglet {
  /** Valeur du paramètre `onglet` de l'URL. */
  cle: string;
  libelle: string;
  composant: ComponentType<{ dossier: DossierAvecId }>;
  capacite: Capacite;
  contexte?: Omit<ContextePermission, 'dossier'>;
  /** Props d'extension du composant (ex. actions Ari) ; déclarées avec `avecExtensions` pour être typées. */
  props?: (dossier: DossierAvecId) => object;
}

/** Onglet dont le composant reçoit, en plus de `dossier`, des props d'extension vérifiées par TypeScript. */
function avecExtensions<P extends { dossier: DossierAvecId }>(
  d: Omit<DefinitionOnglet, 'composant' | 'props'> & {
    composant: ComponentType<P>;
    props: (dossier: DossierAvecId) => Omit<P, 'dossier'>;
  },
): DefinitionOnglet {
  return d as unknown as DefinitionOnglet;
}

/** Onglets de la fiche (docs/ARCHITECTURE.md §6), filtrés par `peut()` avec le contexte du dossier. */
const ONGLETS: readonly DefinitionOnglet[] = [
  { cle: 'synthese', libelle: 'Synthèse', composant: OngletSynthese, capacite: 'dossier.lireBase' },
  {
    cle: 'identite',
    libelle: 'Identité et foyer',
    composant: OngletIdentiteFoyer,
    capacite: 'dossier.lireBase',
  },
  {
    cle: 'consentement',
    libelle: 'Consentement',
    composant: OngletConsentement,
    capacite: 'dossier.lireBase',
  },
  {
    cle: 'evaluations',
    libelle: 'Évaluations',
    composant: OngletEvaluations,
    capacite: 'dossier.lireSensible',
  },
  avecExtensions({
    cle: 'notes',
    libelle: 'Notes',
    composant: OngletNotes,
    capacite: 'note.lire',
    props: (d) => ({ actionsFormulaire: <ActionAriNote dossier={d} /> }),
  }),
  avecExtensions({
    cle: 'plan',
    libelle: 'Plan',
    composant: OngletPlan,
    capacite: 'plan.lire',
    props: (d) => ({ actionsSupplementaires: <ActionAriPlan dossier={d} /> }),
  }),
  { cle: 'documents', libelle: 'Documents', composant: OngletDocuments, capacite: 'document.lire' },
  { cle: 'rendez-vous', libelle: 'Rendez-vous', composant: OngletRendezVous, capacite: 'agenda.lire' },
  avecExtensions({
    cle: 'orientations',
    libelle: 'Orientations',
    composant: OngletOrientations,
    capacite: 'orientation.lire',
    props: (d) => ({ actionsFicheLiaison: <ActionAriFicheLiaison dossier={d} /> }),
  }),
  avecExtensions({
    cle: 'messages',
    libelle: 'Messages',
    composant: OngletMessages,
    capacite: 'message.lire',
    props: (d) => ({ actionsSupplementaires: <ActionAriMessage dossier={d} /> }),
  }),
  // Historique et démarches : sous-collection sensible (règles : lecture « sensible »).
  { cle: 'historique', libelle: 'Historique', composant: OngletHistorique, capacite: 'dossier.lireSensible' },
  { cle: 'ari', libelle: 'Ari', composant: PanneauAriDossier, capacite: 'ari.utiliser' },
  {
    cle: 'cloture',
    libelle: 'Clôture',
    composant: OngletCloture,
    capacite: 'dossier.piloter',
    contexte: { pilotage: 'cloture' },
  },
];

function FicheDossier() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get('id');
  const ongletDemande = params.get('onglet');
  const ref = useMemo(() => (id ? refs.dossier(id) : null), [id]);
  const { donnees: dossier, existe, chargement, accesRefuse, erreur, ecrituresEnAttente } = useDocument(ref);

  // Journal de consultation : une entrée par dossier ouvert (pas à chaque changement d'onglet).
  const journalise = useRef<string | null>(null);
  useEffect(() => {
    if (dossier && journalise.current !== dossier.id) {
      journalise.current = dossier.id;
      journaliser({ action: 'lecture', cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id } });
    }
  }, [dossier]);

  if (!id) {
    return (
      <EtatVide
        icone={FileQuestionIcon}
        titre="Aucun dossier sélectionné"
        description="Ouvrez un dossier depuis la liste ou la recherche (Ctrl + K)."
        action={
          <Button asChild variant="outline">
            <Link href="/dossiers/">Voir les dossiers</Link>
          </Button>
        }
      />
    );
  }
  if (chargement) return <Chargement variante="page" libelle="Chargement du dossier…" />;
  if (accesRefuse)
    return <AccesRefuse description="Ce dossier n’est pas accessible avec vos droits actuels." />;
  if (erreur) {
    return <EtatVide titre="Impossible d’afficher le dossier" description={erreur.message} />;
  }
  if (!existe || !dossier) {
    return (
      <EtatVide
        icone={FileQuestionIcon}
        titre="Dossier introuvable"
        description="Ce dossier n’existe pas, a été effacé, ou n’a pas encore été synchronisé sur cet appareil."
        action={
          <Button asChild variant="outline">
            <Link href="/dossiers/">Voir les dossiers</Link>
          </Button>
        }
      />
    );
  }

  const changerOnglet = (cle: string) => {
    const suivants = new URLSearchParams(params.toString());
    suivants.set('onglet', cle);
    router.replace(`/dossiers/fiche/?${suivants.toString()}`, { scroll: false });
  };

  return (
    <ContenuFiche
      dossier={dossier}
      ecrituresEnAttente={ecrituresEnAttente}
      ongletDemande={ongletDemande}
      changerOnglet={changerOnglet}
    />
  );
}

function ContenuFiche({
  dossier,
  ecrituresEnAttente,
  ongletDemande,
  changerOnglet,
}: {
  dossier: DossierAvecId;
  ecrituresEnAttente: boolean;
  ongletDemande: string | null;
  changerOnglet: (cle: string) => void;
}) {
  const { peut } = useAuth();
  const droits = useDroitsFiche(dossier);
  const { parUid } = useMembresEquipe({ actif: true });
  const referent = dossier.referentId ? parUid.get(dossier.referentId) : undefined;

  const onglets = ONGLETS.filter((o) =>
    peut(o.capacite, {
      ...o.contexte,
      dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
    }),
  );
  const actif = onglets.find((o) => o.cle === ongletDemande)?.cle ?? onglets[0]?.cle;

  return (
    <>
      <EnTetePage
        titre={nomComplet(dossier.identite)}
        filAriane={[{ libelle: 'Dossiers', href: '/dossiers/' }, { libelle: dossier.numero }]}
        actions={<ActionsDossier dossier={dossier} droits={droits} />}
      >
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-muted-foreground font-mono text-sm">{dossier.numero}</span>
          <BadgeStatutDossier statut={dossier.statut} />
          <BadgeUrgence urgence={dossier.urgenceGlobale} />
          <BadgeConsentement resume={dossier.consentement} />
          {dossier.beneficiaireUid && (
            <Badge variant="outline">
              <GlobeIcon aria-hidden />
              Accès portail
            </Badge>
          )}
          <span className="text-muted-foreground text-sm">
            Référent·e :{' '}
            {referent ? nomMembre(referent) : dossier.referentId ? 'membre inactif' : 'non attribué'}
          </span>
          <IndicateurAttente actif={ecrituresEnAttente} />
        </div>
      </EnTetePage>
      {onglets.length === 0 || !actif ? (
        <AccesRefuse description="Vous n’avez accès à aucune section de ce dossier." />
      ) : (
        <Tabs value={actif} onValueChange={changerOnglet} className="gap-4">
          {/* Mobile : sélecteur de section (cible tactile large) ; tablette et plus : onglets. */}
          <div className="grid gap-1 md:hidden">
            <Label htmlFor="section-dossier" className="text-muted-foreground text-xs">
              Section du dossier
            </Label>
            <Select value={actif} onValueChange={changerOnglet}>
              <SelectTrigger id="section-dossier" className="min-h-12 w-full text-base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {onglets.map((o) => (
                  <SelectItem key={o.cle} value={o.cle} className="min-h-11">
                    {o.libelle}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="hidden overflow-x-auto md:block">
            <TabsList aria-label="Sections du dossier" className="h-auto min-w-max">
              {onglets.map((o) => (
                <TabsTrigger key={o.cle} value={o.cle} className="min-h-8 px-3">
                  {o.libelle}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {onglets.map((o) => {
            const Onglet = o.composant;
            return (
              <TabsContent key={o.cle} value={o.cle} className="focus-visible:outline-none">
                {o.cle === actif && <Onglet dossier={dossier} {...o.props?.(dossier)} />}
              </TabsContent>
            );
          })}
        </Tabs>
      )}
    </>
  );
}

/**
 * Fiche dossier `/dossiers/fiche/?id=…&onglet=…` (route statique : l'identifiant est lu côté client).
 * `useSearchParams` impose une frontière `<Suspense>` en export statique.
 */
export default function FicheDossierPage() {
  return (
    <Suspense fallback={<Chargement variante="page" />}>
      <FicheDossier />
    </Suspense>
  );
}
