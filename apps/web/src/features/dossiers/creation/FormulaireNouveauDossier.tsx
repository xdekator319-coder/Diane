'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { genererNumeroDossier, LIBELLES_DOMAINE, nomComplet } from '@diane/shared';
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CloudOffIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm, useFormContext, type FieldErrors } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';

import { lienFicheDossier, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { useActeur, useAuth } from '@/lib/auth';
import { formaterDate } from '@/lib/dates';
import { estEnLigne, useEtatReseau } from '@/lib/hors-ligne';
import { cn } from '@/lib/utils';

import { ChampsAttribution } from './ChampsAttribution';
import {
  ChampsCoordonnees,
  ChampsEtatCivil,
  ChampsSituation,
  ChoixModeSaisie,
  type ModeSaisie,
} from './ChampsDossier';
import { DialogueDoublons } from './DialogueDoublons';
import { detailAuditDoublons } from './doublons';
import { enregistrerNouveauDossier } from './enregistrement';
import {
  CHAMPS_PAR_ETAPE,
  construireDossier,
  formulaireDossierSchema,
  identiteDepuis,
  modeAttribution,
  telephonesDepuis,
  valeursInitiales,
  type FormulaireDossier,
} from './formulaire';
import { verifierDoublons, type ResultatVerificationDoublons } from './rechercheDoublons';

type Entree = z.input<typeof formulaireDossierSchema>;
type Sortie = z.output<typeof formulaireDossierSchema>;
type CleEtape = keyof typeof CHAMPS_PAR_ETAPE;

const ETAPES: readonly { cle: CleEtape; titre: string }[] = [
  { cle: 'etatCivil', titre: 'État civil' },
  { cle: 'coordonnees', titre: 'Coordonnées et localisation' },
  { cle: 'situation', titre: 'Situation et domaines' },
  { cle: 'attribution', titre: 'Attribution et vérification' },
];

/** Champs visibles en saisie rapide (une erreur ailleurs bascule vers l'ouverture complète). */
const CHAMPS_RAPIDES = new Set<string>([
  'nom',
  'prenom',
  'dateNaissance',
  'telephones',
  'sansDomicileFixe',
  'domaines',
  'attribution',
]);

function etapeDuChamp(champ: string): number {
  const i = ETAPES.findIndex((e) => (CHAMPS_PAR_ETAPE[e.cle] as readonly string[]).includes(champ));
  return Math.max(0, i);
}

function Recapitulatif() {
  // Rendu à la dernière étape seulement : les valeurs saisies aux étapes précédentes sont stables.
  const valeurs: FormulaireDossier = useFormContext<Entree>().getValues();
  const identite = identiteDepuis(valeurs);
  const telephones = telephonesDepuis(valeurs);
  return (
    <section aria-labelledby="recap-titre" className="bg-muted/40 rounded-lg border p-4">
      <h3 id="recap-titre" className="mb-2 text-sm font-medium">
        Récapitulatif
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Personne</dt>
        <dd>{identite.nom && identite.prenom ? nomComplet(identite) : '—'}</dd>
        <dt className="text-muted-foreground">Naissance</dt>
        <dd>{identite.dateNaissance ? formaterDate(identite.dateNaissance) : 'Non renseignée'}</dd>
        <dt className="text-muted-foreground">Téléphones</dt>
        <dd>{telephones.length > 0 ? telephones.map((t) => t.numero).join(', ') : 'Aucun'}</dd>
        <dt className="text-muted-foreground">Logement</dt>
        <dd>{valeurs.sansDomicileFixe ? 'Sans domicile fixe' : valeurs.adresse.ville || 'Non renseigné'}</dd>
        <dt className="text-muted-foreground">Domaines</dt>
        <dd>
          {valeurs.domaines.length > 0
            ? valeurs.domaines.map((d) => LIBELLES_DOMAINE[d]).join(', ')
            : 'Aucun'}
        </dd>
      </dl>
    </section>
  );
}

/**
 * Ouverture d'un dossier, en saisie rapide ou complète (assistant par étapes), avec détection des doublons
 * avant création. L'écriture est non bloquante (hors-ligne : mise en file), puis redirection vers la fiche.
 */
export function FormulaireNouveauDossier({ modeInitial }: { modeInitial: ModeSaisie }) {
  const router = useRouter();
  const acteur = useActeur();
  const { config } = useAuth();
  const { enLigne } = useEtatReseau();
  const confirmer = useConfirmation();
  const mode = modeAttribution(acteur);
  const restreintEquipe = acteur.role === 'intervenant' && !config.securite.partageEquipeBase;

  const [modeSaisie, setModeSaisie] = useState<ModeSaisie>(modeInitial);
  const [etape, setEtape] = useState(0);
  const [verification, setVerification] = useState<ResultatVerificationDoublons | null>(null);
  const [enCours, setEnCours] = useState(false);
  const enAttente = useRef<Sortie | null>(null);
  const titreEtape = useRef<HTMLHeadingElement>(null);
  const etapeAffichee = useRef(etape);

  const form = useForm<Entree, unknown, Sortie>({
    resolver: zodResolver(formulaireDossierSchema),
    defaultValues: valeursInitiales(mode),
    mode: 'onTouched',
  });

  const complet = modeSaisie === 'complete';
  const derniere = ETAPES.length - 1;

  // Focus sur le titre de l'étape après un changement d'étape (annonce aux lecteurs d'écran).
  useEffect(() => {
    if (etapeAffichee.current !== etape) {
      etapeAffichee.current = etape;
      titreEtape.current?.focus();
    }
  }, [etape]);

  const creer = async (v: Sortie, justification?: string) => {
    const numero = genererNumeroDossier();
    const donnees = construireDossier(v, { numero, uid: acteur.uid, role: acteur.role, mode });
    const parts = [complet ? 'Ouverture complète.' : 'Saisie rapide.'];
    if (justification && verification) {
      parts.push(
        detailAuditDoublons(
          verification.correspondances.map((c) => c.dossier.numero),
          justification,
        ),
      );
    }
    const { id, confirmation } = enregistrerNouveauDossier(donnees, acteur.uid, parts.join(' '));
    if (estEnLigne()) {
      // En ligne : attendre (brièvement) que le serveur ait le dossier, sinon les sous-collections de la
      // fiche sont écoutées avant que les règles puissent lire le dossier (refus « accès » transitoires).
      const delai = new Promise<'delai'>((r) => setTimeout(() => r('delai'), 5000));
      const issue = await Promise.race([confirmation.then(() => 'ok' as const), delai]).catch(
        () => 'refus' as const,
      );
      if (issue === 'refus') return; // message d'erreur déjà affiché par validerLot
      toast.success(`Dossier ${numero} créé.`);
    } else
      toast.success(`Dossier ${numero} enregistré sur cet appareil`, {
        description: 'En attente de synchronisation.',
      });
    router.push(lienFicheDossier(id));
  };

  const surValide = async (v: Sortie) => {
    setEnCours(true);
    try {
      const identite = identiteDepuis(v);
      const r = await verifierDoublons(
        {
          nom: identite.nom,
          prenom: identite.prenom,
          dateNaissance: identite.dateNaissance ?? null,
          telephones: telephonesDepuis(v).map((t) => t.numero),
          courriel: v.courriel || null,
        },
        { uid: acteur.uid, restreintEquipe },
      );
      if (r.correspondances.length > 0) {
        enAttente.current = v;
        setVerification(r);
        return;
      }
      if (r.partielle) {
        const ok = await confirmer({
          titre: 'Vérification des doublons incomplète',
          description:
            'Hors-ligne ou service indisponible : seuls les dossiers présents sur cet appareil ont été vérifiés. Créer le dossier quand même ?',
          libelleConfirmer: 'Créer le dossier',
        });
        if (!ok) return;
      }
      await creer(v);
    } finally {
      setEnCours(false);
    }
  };

  const surInvalide = (erreurs: FieldErrors<Entree>) => {
    const champs = Object.keys(erreurs);
    if (champs.length === 0) return;
    if (!complet && champs.some((c) => !CHAMPS_RAPIDES.has(c))) setModeSaisie('complete');
    if (complet || champs.some((c) => !CHAMPS_RAPIDES.has(c)))
      setEtape(Math.min(...champs.map(etapeDuChamp)));
    toast.error('Vérifiez les champs signalés.');
  };

  const avancer = async () => {
    const ok = await form.trigger([...CHAMPS_PAR_ETAPE[ETAPES[etape]!.cle]]);
    if (ok) setEtape((e) => Math.min(derniere, e + 1));
  };

  const surSoumission = (e: FormEvent<HTMLFormElement>) => {
    if (complet && etape < derniere) {
      e.preventDefault();
      void avancer();
      return;
    }
    void form.handleSubmit(surValide, surInvalide)(e);
  };

  return (
    <div className="flex flex-col gap-6">
      <ChoixModeSaisie
        valeur={modeSaisie}
        onChange={(m) => {
          setModeSaisie(m);
          setEtape(0);
        }}
      />

      {!enLigne && (
        <Alert>
          <CloudOffIcon aria-hidden />
          <AlertDescription>
            Vous êtes hors-ligne : le dossier sera enregistré sur cet appareil et synchronisé au retour du
            réseau. La vérification des doublons ne portera que sur les dossiers déjà présents sur l’appareil.
          </AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={surSoumission} noValidate className="flex flex-col gap-6">
          {complet ? (
            <>
              <nav aria-label="Étapes de l’ouverture">
                <ol className="flex flex-wrap gap-2">
                  {ETAPES.map((et, i) => (
                    <li key={et.cle}>
                      <span
                        aria-current={i === etape ? 'step' : undefined}
                        className={cn(
                          'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm',
                          i === etape && 'border-primary bg-primary text-primary-foreground',
                          i < etape && 'text-foreground',
                          i > etape && 'text-muted-foreground',
                        )}
                      >
                        {i < etape ? (
                          <CheckIcon aria-hidden className="size-4" />
                        ) : (
                          <span aria-hidden>{i + 1}.</span>
                        )}
                        {et.titre}
                        {i < etape && <span className="sr-only"> (terminée)</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              </nav>
              <section aria-labelledby="titre-etape" className="flex flex-col gap-4">
                <h2
                  id="titre-etape"
                  ref={titreEtape}
                  tabIndex={-1}
                  className="text-lg font-semibold outline-none"
                >
                  Étape {etape + 1} sur {ETAPES.length} : {ETAPES[etape]!.titre}
                </h2>
                {etape === 0 && <ChampsEtatCivil complet />}
                {etape === 1 && <ChampsCoordonnees complet />}
                {etape === 2 && <ChampsSituation complet />}
                {etape === 3 && (
                  <>
                    <ChampsAttribution mode={mode} inclusionObligatoire={restreintEquipe} />
                    <Recapitulatif />
                    <p className="text-muted-foreground text-sm">
                      À l’enregistrement, les dossiers existants sont vérifiés pour éviter un doublon.
                    </p>
                  </>
                )}
              </section>
            </>
          ) : (
            <>
              <section aria-labelledby="titre-identite" className="flex flex-col gap-4">
                <h2 id="titre-identite" className="text-lg font-semibold">
                  Identité
                </h2>
                <ChampsEtatCivil complet={false} />
                <ChampsCoordonnees complet={false} />
              </section>
              <section aria-labelledby="titre-domaines" className="flex flex-col gap-4">
                <h2 id="titre-domaines" className="text-lg font-semibold">
                  Demande
                </h2>
                <ChampsSituation complet={false} />
              </section>
              <section aria-labelledby="titre-attribution" className="flex flex-col gap-4">
                <h2 id="titre-attribution" className="text-lg font-semibold">
                  Attribution
                </h2>
                <ChampsAttribution mode={mode} inclusionObligatoire={restreintEquipe} />
              </section>
            </>
          )}

          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-between">
            <div>
              {complet && etape > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-full sm:w-auto md:min-h-9"
                  onClick={() => setEtape((e) => Math.max(0, e - 1))}
                >
                  <ArrowLeftIcon aria-hidden data-icon="inline-start" />
                  Étape précédente
                </Button>
              )}
            </div>
            <Button type="submit" className="min-h-11 w-full sm:w-auto md:min-h-9" disabled={enCours}>
              {enCours ? (
                <>
                  <Spinner aria-hidden data-icon="inline-start" />
                  Vérification des doublons…
                </>
              ) : complet && etape < derniere ? (
                <>
                  Étape suivante
                  <ArrowRightIcon aria-hidden data-icon="inline-end" />
                </>
              ) : (
                'Créer le dossier'
              )}
            </Button>
          </div>
        </form>
      </Form>

      <DialogueDoublons
        resultat={verification}
        onAnnuler={() => {
          enAttente.current = null;
          setVerification(null);
        }}
        onCreerQuandMeme={(justification) => {
          const v = enAttente.current;
          if (v) void creer(v, justification);
          enAttente.current = null;
          setVerification(null);
        }}
      />
    </div>
  );
}
