'use client';

import { nomComplet, type Capacite, type ContextePermission, type DossierAvecId } from '@diane/shared';
import { FileQuestionIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, type ComponentType } from 'react';

import { AccesRefuse, BadgeStatutDossier, BadgeUrgence, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PanneauAriDossier } from '@/features/ari';
import { OngletRendezVous } from '@/features/agenda';
import { OngletDocuments } from '@/features/documents';
import { OngletMessages } from '@/features/messagerie';
import { OngletNotes } from '@/features/notes';
import { OngletOrientations } from '@/features/orientations';
import { OngletPlan } from '@/features/plan';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth/AuthProvider';
import { refs, useDocument } from '@/lib/firestore';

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
}

/** Onglets de la fiche (docs/ARCHITECTURE.md §6), filtrés par `peut()` avec le contexte du dossier. */
const ONGLETS: readonly DefinitionOnglet[] = [
  { cle: 'synthese', libelle: 'Synthèse', composant: OngletSynthese, capacite: 'dossier.lireBase' },
  { cle: 'identite', libelle: 'Identité et foyer', composant: OngletIdentiteFoyer, capacite: 'dossier.lireBase' },
  { cle: 'consentement', libelle: 'Consentement', composant: OngletConsentement, capacite: 'dossier.lireBase' },
  { cle: 'evaluations', libelle: 'Évaluations', composant: OngletEvaluations, capacite: 'dossier.lireSensible' },
  { cle: 'notes', libelle: 'Notes', composant: OngletNotes, capacite: 'note.lire' },
  { cle: 'plan', libelle: 'Plan', composant: OngletPlan, capacite: 'plan.lire' },
  { cle: 'documents', libelle: 'Documents', composant: OngletDocuments, capacite: 'document.lire' },
  { cle: 'rendez-vous', libelle: 'Rendez-vous', composant: OngletRendezVous, capacite: 'agenda.lire' },
  { cle: 'orientations', libelle: 'Orientations', composant: OngletOrientations, capacite: 'orientation.lire' },
  { cle: 'messages', libelle: 'Messages', composant: OngletMessages, capacite: 'message.lire' },
  { cle: 'historique', libelle: 'Historique', composant: OngletHistorique, capacite: 'dossier.lireBase' },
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
  const { peut } = useAuth();
  const ref = useMemo(() => (id ? refs.dossier(id) : null), [id]);
  const { donnees: dossier, existe, chargement, accesRefuse, erreur } = useDocument(ref);

  // Journal de consultation : une entrée par dossier ouvert (pas à chaque changement d'onglet).
  const journalise = useRef<string | null>(null);
  useEffect(() => {
    if (dossier && journalise.current !== dossier.id) {
      journalise.current = dossier.id;
      journaliser({ action: 'lecture', cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id } });
    }
  }, [dossier]);

  const onglets = useMemo(
    () =>
      dossier
        ? ONGLETS.filter((o) =>
            peut(o.capacite, {
              ...o.contexte,
              dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
            }),
          )
        : [],
    [dossier, peut],
  );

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
  if (accesRefuse) return <AccesRefuse description="Ce dossier n’est pas accessible avec vos droits actuels." />;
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

  const actif = onglets.find((o) => o.cle === ongletDemande)?.cle ?? onglets[0]?.cle;
  const changerOnglet = (cle: string) => {
    const suivants = new URLSearchParams(params.toString());
    suivants.set('onglet', cle);
    router.replace(`/dossiers/fiche/?${suivants.toString()}`, { scroll: false });
  };

  return (
    <>
      <EnTetePage
        titre={nomComplet(dossier.identite)}
        filAriane={[{ libelle: 'Dossiers', href: '/dossiers/' }, { libelle: dossier.numero }]}
      >
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-muted-foreground font-mono text-sm">{dossier.numero}</span>
          <BadgeStatutDossier statut={dossier.statut} />
          <BadgeUrgence urgence={dossier.urgenceGlobale} />
        </div>
      </EnTetePage>
      {onglets.length === 0 ? (
        <AccesRefuse description="Vous n’avez accès à aucune section de ce dossier." />
      ) : (
        <Tabs value={actif} onValueChange={changerOnglet} className="gap-4">
          <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <TabsList aria-label="Sections du dossier" className="h-auto min-w-max">
              {onglets.map((o) => (
                <TabsTrigger key={o.cle} value={o.cle} className="min-h-10 px-3 md:min-h-8">
                  {o.libelle}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {onglets.map((o) => {
            const Onglet = o.composant;
            return (
              <TabsContent key={o.cle} value={o.cle} className="focus-visible:outline-none">
                {o.cle === actif && <Onglet dossier={dossier} />}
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
