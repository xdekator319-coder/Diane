/**
 * « Télécharger mes données » (S-29) : copie lisible (JSON) de ce que la personne peut déjà consulter
 * sur le portail — rien de plus que ce que les règles Firestore lui permettent de lire.
 *
 * Logique PURE : les horodatages deviennent des dates ISO, les champs techniques internes
 * (identifiants du personnel, jetons de recherche, clés de doublon, chemins de stockage…) sont
 * retirés, et chaque rubrique illisible est signalée au lieu d'être présentée comme vide.
 */

/** Champs internes retirés de la copie (aucune information sur la personne, ou propres au personnel). */
const CHAMPS_INTERNES = new Set([
  'recherche',
  'cleDoublon',
  'equipeIds',
  'beneficiaireUid',
  'creePar',
  'modifiePar',
  'recueilliPar',
  'auteurId',
  'luPar',
  'intervenantId',
  'responsableId',
  'demandePar',
  'deposePar',
  'alertesEnvoyees',
  'rappels',
  'chemin',
  'fusionDepuis',
  'doublonsPotentiels',
]);

function estHorodatage(v: unknown): v is { seconds: number; nanoseconds: number } {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { seconds?: unknown }).seconds === 'number' &&
    typeof (v as { nanoseconds?: unknown }).nanoseconds === 'number'
  );
}

/** Copie lisible d'une valeur Firestore (récursive). */
export function nettoyerPourExport(valeur: unknown): unknown {
  if (valeur instanceof Date) return valeur.toISOString();
  if (estHorodatage(valeur)) {
    return new Date(valeur.seconds * 1000 + Math.floor(valeur.nanoseconds / 1e6)).toISOString();
  }
  if (Array.isArray(valeur)) return valeur.map(nettoyerPourExport);
  if (typeof valeur === 'object' && valeur !== null) {
    const res: Record<string, unknown> = {};
    for (const [cle, v] of Object.entries(valeur)) {
      if (CHAMPS_INTERNES.has(cle) || v === undefined) continue;
      // La signature manuscrite est une image encodée : illisible dans un fichier texte.
      res[cle] = cle === 'signatureDataUrl' ? '[signature enregistrée]' : nettoyerPourExport(v);
    }
    return res;
  }
  return valeur;
}

/** Rubrique lue (liste), non lue (erreur), ou sans objet (module fermé). */
export type RubriqueExport =
  { etat: 'lu'; elements: readonly unknown[] } | { etat: 'erreur' } | { etat: 'sans_objet' };

export interface EntreeExportPersonnel {
  genereLe: Date;
  organisme: string;
  compte: { prenom?: string; nom?: string; courriel?: string };
  dossier: unknown | null;
  rubriques: {
    rendezVous: RubriqueExport;
    planPartage: RubriqueExport;
    documents: RubriqueExport;
    messages: RubriqueExport;
    consentements: RubriqueExport;
  };
}

const LIBELLES_RUBRIQUES: Record<keyof EntreeExportPersonnel['rubriques'], string> = {
  rendezVous: 'Mes rendez-vous',
  planPartage: 'Mon plan d’accompagnement (partie partagée)',
  documents: 'Mes documents (informations, sans les fichiers)',
  messages: 'Mes messages',
  consentements: 'Mes accords (consentements)',
};

/** Objet JSON de la copie (stable et testable). */
export function construireExportPersonnel(e: EntreeExportPersonnel): Record<string, unknown> {
  const rubriques: Record<string, unknown> = {};
  for (const [cle, r] of Object.entries(e.rubriques) as [
    keyof EntreeExportPersonnel['rubriques'],
    RubriqueExport,
  ][]) {
    const libelle = LIBELLES_RUBRIQUES[cle];
    rubriques[libelle] =
      r.etat === 'lu'
        ? r.elements.map(nettoyerPourExport)
        : r.etat === 'erreur'
          ? 'Non disponible : la lecture a échoué. Réessayez plus tard ou demandez une copie à votre équipe.'
          : 'Ce service n’est pas ouvert sur le portail.';
  }
  return {
    'Copie générée le': e.genereLe.toISOString(),
    Organisme: e.organisme,
    Avertissement:
      'Cette copie contient ce que vous pouvez consulter sur le portail. Pour recevoir l’ensemble des informations que l’organisme détient à votre sujet, utilisez « Recevoir une copie de mes informations ». Gardez ce fichier en lieu sûr : il contient des informations personnelles.',
    'Mon compte': nettoyerPourExport(e.compte),
    'Mon dossier':
      e.dossier === null ? 'Aucun dossier n’est lié à votre compte.' : nettoyerPourExport(e.dossier),
    ...rubriques,
  };
}

/** Nom du fichier téléchargé (aucune donnée nominative). */
export function nomFichierExport(genereLe: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `mes-donnees-${genereLe.getFullYear()}-${p(genereLe.getMonth() + 1)}-${p(genereLe.getDate())}.json`;
}
