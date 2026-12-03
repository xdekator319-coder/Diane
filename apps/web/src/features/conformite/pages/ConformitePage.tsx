'use client';

import { LIBELLES_STATUT_DOSSIER, nomComplet } from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import {
  CalendarClockIcon,
  DownloadIcon,
  FileJsonIcon,
  PencilIcon,
  SearchIcon,
  ShieldCheckIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  AccesRefuse,
  BadgeStatutDossier,
  Chargement,
  EnTetePage,
  EtatVide,
  lienFicheDossier,
  RechercheDossier,
} from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { enregistrerBlob } from '@/features/statistiques';
import { ErreurApi } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';
import { refs, useCollection, useDocument } from '@/lib/firestore';
import { useEtatReseau } from '@/lib/hors-ligne';

import { DialogueEffacement, type DossierAEffacer } from '../composants/DialogueEffacement';
import { DialogueProlongation, type DossierAProlonger } from '../composants/DialogueProlongation';
import { exporterDossier } from '../exportDossier';
import {
  ajouterJours,
  echeancesConservation,
  genererRegistreIncidentsCsv,
  libelleEcheance,
} from '../logique';

/** Horizon d'alerte des échéances de conservation (jours). */
const HORIZON_JOURS = 90;

const FIL = [{ libelle: 'Administration' }, { libelle: 'Conformité' }];

/** Conformité légale (cahier des charges §5.2) : droits des personnes, conservation, mesures de protection. */
export default function ConformitePage() {
  const { acteur, peut } = useAuth();
  const [aEffacer, setAEffacer] = useState<DossierAEffacer | null>(null);
  const [aProlonger, setAProlonger] = useState<DossierAProlonger | null>(null);
  const [selection, setSelection] = useState<string | null>(null);

  if (!acteur) return <Chargement variante="page" />;
  const entete = (
    <EnTetePage
      titre="Conformité"
      description="Droits d’accès, de rectification et d’effacement, durées de conservation et mesures de protection."
      filAriane={FIL}
    />
  );
  if (!peut('admin.effacement')) {
    return (
      <>
        {entete}
        <AccesRefuse description="La conformité (droits des personnes et conservation) est réservée au super administrateur." />
      </>
    );
  }

  return (
    <>
      {entete}
      <div className="flex flex-col gap-6">
        <SectionDroits selection={selection} surSelection={setSelection} surEffacer={setAEffacer} />
        <SectionConservation surProlonger={setAProlonger} surEffacer={setAEffacer} />
        <SectionMesures />
      </div>
      {aEffacer ? (
        <DialogueEffacement
          dossier={aEffacer}
          surFermeture={() => setAEffacer(null)}
          surTermine={(id) => {
            setAEffacer(null);
            if (selection === id) setSelection(null);
          }}
        />
      ) : null}
      {aProlonger ? (
        <DialogueProlongation dossier={aProlonger} surFermeture={() => setAProlonger(null)} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Droits d'accès, de rectification et d'effacement
// ---------------------------------------------------------------------------

function SectionDroits({
  selection,
  surSelection,
  surEffacer,
}: {
  selection: string | null;
  surSelection: (id: string | null) => void;
  surEffacer: (d: DossierAEffacer) => void;
}) {
  const { config } = useAuth();
  const { enLigne } = useEtatReseau();
  const [rechercheOuverte, setRechercheOuverte] = useState(false);
  const [exportEnCours, setExportEnCours] = useState(false);
  const etat = useDocument(selection ? refs.dossier(selection) : null);
  const dossier = etat.donnees;

  const exporter = async () => {
    if (!dossier) return;
    setExportEnCours(true);
    try {
      await exporterDossier(dossier.id, dossier.numero, config.organisme.nom);
      toast.success(
        'Export téléchargé (JSON intégral et PDF lisible). L’export est consigné au journal d’audit.',
      );
    } catch (e) {
      toast.error(e instanceof ErreurApi ? e.message : 'L’export n’a pas pu être généré. Réessayez.');
    } finally {
      setExportEnCours(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Droits des personnes</h2>
        </CardTitle>
        <CardDescription>
          Répondez par écrit dans un délai de 30 jours à toute demande d’accès, de rectification ou
          d’effacement, après avoir vérifié l’identité de la personne. Chaque action est consignée au journal
          d’audit.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => setRechercheOuverte(true)}>
            <SearchIcon aria-hidden />{' '}
            {dossier ? 'Choisir un autre dossier' : 'Rechercher le dossier concerné'}
          </Button>
        </div>
        <RechercheDossier
          ouvert={rechercheOuverte}
          onOuvertChange={setRechercheOuverte}
          surSelection={(d) => surSelection(d.id)}
        />

        {selection && etat.chargement ? <Chargement libelle="Chargement du dossier…" /> : null}
        {selection && !etat.chargement && !dossier ? (
          <Alert>
            <AlertDescription>
              {etat.erreur ? etat.erreur.message : 'Ce dossier n’existe plus (il a peut-être été effacé).'}
            </AlertDescription>
          </Alert>
        ) : null}

        {dossier ? (
          <div className="flex flex-col gap-4 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm">{dossier.numero}</span>
              <span className="font-medium">{nomComplet(dossier.identite)}</span>
              <BadgeStatutDossier statut={dossier.statut} />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Droit d’accès</h3>
                <p className="text-muted-foreground text-sm">
                  Copie complète des renseignements : fichier JSON intégral et version PDF lisible à remettre
                  à la personne.
                </p>
                <Button
                  className="h-11 md:h-9"
                  disabled={exportEnCours || !enLigne}
                  onClick={() => void exporter()}
                >
                  <FileJsonIcon aria-hidden /> {exportEnCours ? 'Export en cours…' : 'Exporter le dossier'}
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Droit de rectification</h3>
                <p className="text-muted-foreground text-sm">
                  Corrigez dans la fiche les renseignements inexacts, incomplets ou équivoques, puis confirmez
                  la correction par écrit à la personne. Les modifications sont journalisées.
                </p>
                <Button asChild variant="outline" className="h-11 md:h-9">
                  <Link href={lienFicheDossier(dossier.id, 'identite')}>
                    <PencilIcon aria-hidden /> Ouvrir la fiche
                  </Link>
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Droit à l’effacement</h3>
                <p className="text-muted-foreground text-sm">
                  Effacement définitif lorsque la loi le permet (aucune obligation de conservation ne s’y
                  oppose).
                </p>
                <Button
                  variant="destructive"
                  className="h-11 md:h-9"
                  disabled={!enLigne}
                  onClick={() => surEffacer({ id: dossier.id, numero: dossier.numero })}
                >
                  <Trash2Icon aria-hidden /> Effacer définitivement
                </Button>
              </div>
            </div>
            {!enLigne ? (
              <p className="text-muted-foreground text-sm">Ces actions nécessitent une connexion Internet.</p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Durées de conservation
// ---------------------------------------------------------------------------

function SectionConservation({
  surProlonger,
  surEffacer,
}: {
  surProlonger: (d: DossierAProlonger) => void;
  surEffacer: (d: DossierAEffacer) => void;
}) {
  const { config } = useAuth();
  const aujourdhui = dateCivileAujourdhui();
  const borne = ajouterJours(aujourdhui, HORIZON_JOURS) ?? aujourdhui;
  // Filtre et tri sur le seul champ `conservationJusquau` (index simple automatique) ; statut filtré localement.
  const requete = useMemo(
    () =>
      query(
        refs.dossiers(),
        where('conservationJusquau', '<=', borne),
        orderBy('conservationJusquau'),
        limit(500),
      ),
    [borne],
  );
  const { donnees, chargement, erreur } = useCollection(requete);
  const echeances = useMemo(
    () => echeancesConservation(donnees, aujourdhui, HORIZON_JOURS),
    [donnees, aujourdhui],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Durées de conservation</h2>
        </CardTitle>
        <CardDescription>
          Dossiers clos ou archivés dont la durée de conservation ({config.securite.conservationAnnees} an
          {config.securite.conservationAnnees > 1 ? 's' : ''} par défaut) est dépassée ou arrive à échéance
          dans les {HORIZON_JOURS} prochains jours. Aucun effacement n’est automatique : décidez pour chaque
          dossier.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {chargement ? (
          <Chargement variante="lignes" lignes={3} />
        ) : erreur ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>La liste n’a pas pu être chargée</AlertTitle>
            <AlertDescription>{erreur.message}</AlertDescription>
          </Alert>
        ) : echeances.length === 0 ? (
          <EtatVide
            icone={CalendarClockIcon}
            titre="Aucune échéance de conservation à traiter"
            description={`Aucun dossier clos ou archivé n’arrive à échéance d’ici le ${formaterDate(borne)}.`}
          />
        ) : (
          <ul className="flex flex-col divide-y" aria-label="Dossiers à échéance de conservation">
            {echeances.map(({ dossier, echeance, joursRestants, etat }) => (
              <li
                key={dossier.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={lienFicheDossier(dossier.id)}
                      className="font-mono text-sm underline-offset-4 hover:underline"
                    >
                      {dossier.numero}
                    </Link>
                    <span className="text-muted-foreground text-sm">
                      {LIBELLES_STATUT_DOSSIER[dossier.statut]}
                    </span>
                    <Badge variant={etat === 'depassee' ? 'destructive' : 'secondary'}>
                      {etat === 'depassee' ? (
                        <TriangleAlertIcon aria-hidden />
                      ) : (
                        <CalendarClockIcon aria-hidden />
                      )}
                      {libelleEcheance(joursRestants)}
                    </Badge>
                  </div>
                  <span className="text-muted-foreground text-sm">
                    Conservation jusqu’au {formaterDate(echeance)}
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    variant="outline"
                    className="h-11 md:h-9"
                    onClick={() => surProlonger({ id: dossier.id, numero: dossier.numero, echeance })}
                  >
                    <CalendarClockIcon aria-hidden /> Prolonger
                  </Button>
                  <Button
                    variant="destructive"
                    className="h-11 md:h-9"
                    onClick={() => surEffacer({ id: dossier.id, numero: dossier.numero })}
                  >
                    <Trash2Icon aria-hidden /> Effacer
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground mt-4 text-xs">
          Seuls les dossiers dont l’échéance de conservation est renseignée apparaissent ici.
        </p>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Mesures de protection et registre des incidents
// ---------------------------------------------------------------------------

const MESURES: { titre: string; texte: string }[] = [
  {
    titre: 'Chiffrement en transit',
    texte: 'Tous les échanges passent par HTTPS (TLS 1.2 ou plus, TLS 1.3 privilégié).',
  },
  {
    titre: 'Chiffrement au repos',
    texte:
      'Base de données (Cloud Firestore) et pièces justificatives (Cloudflare R2) chiffrées en AES-256 par les hébergeurs.',
  },
  {
    titre: 'Hébergement au Canada',
    texte:
      'La base de données est hébergée à Montréal (northamerica-northeast1). Les fichiers sont stockés avec une indication de localisation en Amérique du Nord (Est).',
  },
  {
    titre: 'Validation en deux étapes',
    texte:
      'Obligatoire pour tout le personnel (application d’authentification TOTP) ; verrouillage de session après inactivité.',
  },
  {
    titre: 'Journal d’audit inaltérable',
    texte:
      'Connexions, consultations, modifications, exports et effacements sont consignés ; le journal ne peut être ni modifié ni supprimé.',
  },
  {
    titre: 'Cloisonnement des accès',
    texte:
      'Droits par rôle et permissions granulaires vérifiés par les règles de sécurité de la base et par l’API ; notes confidentielles limitées à leur cercle.',
  },
];

function SectionMesures() {
  const { config } = useAuth();
  const telechargerRegistre = () => {
    enregistrerBlob(
      new Blob([genererRegistreIncidentsCsv(config.organisme.nom)], { type: 'text/csv;charset=utf-8' }),
      'registre-incidents-confidentialite.csv',
    );
    journaliser({
      action: 'telechargement',
      cible: { type: 'registre_incidents' },
      details: 'Modèle vierge du registre',
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheckIcon aria-hidden className="size-5" /> Mesures de protection en place
          </h2>
        </CardTitle>
        <CardDescription>
          À reprendre dans votre politique de protection des renseignements personnels.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="grid gap-3 md:grid-cols-2">
          {MESURES.map((m) => (
            <li key={m.titre} className="rounded-lg border p-3">
              <p className="text-sm font-medium">{m.titre}</p>
              <p className="text-muted-foreground text-sm">{m.texte}</p>
            </li>
          ))}
        </ul>
        <Alert>
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>Limites connues</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              <li>
                Le cache hors-ligne de la base de données sur les appareils n’est pas chiffré par le SDK : le
                chiffrement du disque de l’appareil (BitLocker, FileVault, chiffrement Android/iOS) et un
                verrouillage par code sont obligatoires. Le cache est purgé à la déconnexion.
              </li>
              <li>
                La file de téléversement hors-ligne est, elle, chiffrée (AES-GCM 256, clé non extractible).
              </li>
              <li>
                La journalisation des consultations faite par le navigateur est « au mieux » ; les accès aux
                fichiers et les exports sont journalisés par le serveur.
              </li>
              <li>
                Les traitements par les fournisseurs d’IA (Ari), s’ils sont activés, peuvent avoir lieu hors
                Canada : seul un contexte pseudonymisé leur est transmis.
              </li>
            </ul>
          </AlertDescription>
        </Alert>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Registre des incidents de confidentialité</h3>
          <p className="text-muted-foreground text-sm">
            La Loi 25 (Québec) et la LPRPDE exigent de consigner tout incident, même sans risque de préjudice
            sérieux, et d’aviser la Commission d’accès à l’information et les personnes concernées en cas de
            risque sérieux. Modèle vierge et structuré à tenir hors de l’application.
          </p>
          <div>
            <Button variant="outline" className="h-11 md:h-9" onClick={telechargerRegistre}>
              <DownloadIcon aria-hidden /> Télécharger le modèle (CSV)
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
