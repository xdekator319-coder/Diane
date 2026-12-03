/**
 * Écritures de la fiche dossier : chaque mutation est un lot atomique (mutation + entrée d'audit),
 * NON bloquant (hors-ligne, il est mis en file par Firestore). Les champs écrits suivent exactement
 * le contrat des règles (`firebase/REQUETES.md`) ; aucun champ réservé à l'API n'est touché
 * (`numero`, `canal`, `beneficiaireUid`, `fichier`…). Les détails d'audit ne contiennent aucune
 * donnée nominative ni sensible.
 */
import {
  LIBELLES_STATUT_DOSSIER,
  sensibiliteDocument,
  type ConsentementResume,
  type Coordonnees,
  type DomaineEvaluation,
  type DossierAvecId,
  type EvaluationDomaine,
  type Horodatage,
  type Identite,
  type Indicateurs,
  type ModeConsentement,
  type MotifCloture,
  type SituationMatrimoniale,
  type StatutDossier,
  type TypeEvaluation,
  type Urgence,
} from '@diane/shared';
import {
  arrayRemove,
  arrayUnion,
  deleteField,
  doc,
  serverTimestamp,
  type DocumentData,
  type FieldValue,
  type UpdateData,
  type WithFieldValue,
} from 'firebase/firestore';

import { journaliser } from '@/lib/audit';
import {
  champsCreation,
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  validerLot,
  type RefCollection,
  type RefDocument,
} from '@/lib/firestore';

import { champsRecherche, etapesEquipe, urgencesDepuisDomaines } from './logique';

/** Contexte `peut()` d'un dossier. */
export function ctxDossier(d: Pick<DossierAvecId, 'equipeIds' | 'beneficiaireUid'>) {
  return { dossier: { equipeIds: d.equipeIds, beneficiaireUid: d.beneficiaireUid } };
}

/**
 * Remplace les champs facultatifs `undefined` par `deleteField()` (mise à jour : vider un champ
 * doit le supprimer ; un `undefined` serait simplement ignoré).
 */
export function avecSuppressions<T extends object>(
  donnees: T,
  facultatifs: readonly string[],
): Record<string, unknown> {
  const res: Record<string, unknown> = Object.fromEntries(Object.entries(donnees));
  for (const cle of facultatifs) if (res[cle] === undefined) res[cle] = deleteField();
  return res;
}

// ---------------------------------------------------------------------------
// Sous-collections simples : contacts, foyer, historique
// ---------------------------------------------------------------------------

type ChampsAudit = 'creeLe' | 'creePar' | 'modifieLe' | 'modifiePar';

interface OptionsSousDocument<T extends DocumentData> {
  collection: RefCollection<T>;
  document: (id: string) => RefDocument<T>;
  /** Identifiant du document existant (modification), absent pour une création. */
  id?: string;
  donnees: Omit<T, ChampsAudit>;
  facultatifs: readonly string[];
  uid: string;
  dossierId: string;
  typeCible: string;
  messageErreur: string;
}

/** Crée ou modifie un document d'une sous-collection simple, avec son entrée d'audit. */
export function enregistrerSousDocument<T extends DocumentData>(o: OptionsSousDocument<T>): void {
  const lot = nouveauLot();
  let id: string;
  if (o.id) {
    id = o.id;
    // Champs de `T` (hors audit), facultatifs vidés supprimés : forme de mise à jour valide pour `T`.
    const modifications = {
      ...avecSuppressions(o.donnees, o.facultatifs),
      ...champsModification(o.uid),
    } as UpdateData<T>;
    modifierDocument(o.document(o.id), modifications, { lot });
    journaliser({ action: 'modification', cible: { type: o.typeCible, id, dossierId: o.dossierId } }, lot);
  } else {
    // Les champs d'audit complètent `donnees` pour former le document stocké `T`.
    const complet = { ...o.donnees, ...champsCreation(o.uid) } as unknown as WithFieldValue<T>;
    id = creerDocument(o.collection, complet, { lot }).id;
    journaliser({ action: 'creation', cible: { type: o.typeCible, id, dossierId: o.dossierId } }, lot);
  }
  void validerLot(lot, { messageErreur: o.messageErreur });
}

/** Supprime un document (contacts et foyer uniquement : seules suppressions permises par les règles). */
export function supprimerSousDocument<T extends DocumentData>(o: {
  ref: RefDocument<T>;
  dossierId: string;
  typeCible: string;
  messageErreur: string;
}): void {
  const lot = nouveauLot();
  lot.delete(o.ref);
  journaliser(
    { action: 'suppression', cible: { type: o.typeCible, id: o.ref.id, dossierId: o.dossierId } },
    lot,
  );
  void validerLot(lot, { messageErreur: o.messageErreur });
}

// ---------------------------------------------------------------------------
// Fiche : identité, coordonnées, équipe
// ---------------------------------------------------------------------------

/**
 * Identité, coordonnées et situation matrimoniale (une situation vide supprime le champ), avec
 * `recherche` et `cleDoublon` recalculés.
 */
export function enregistrerIdentite(o: {
  dossier: DossierAvecId;
  uid: string;
  identite: Identite;
  coordonnees: Coordonnees;
  situationMatrimoniale: SituationMatrimoniale | undefined;
}): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.dossier(o.dossier.id),
    {
      identite: o.identite,
      coordonnees: o.coordonnees,
      situationMatrimoniale: o.situationMatrimoniale ?? deleteField(),
      ...champsRecherche(o.dossier.numero, o.identite, o.coordonnees),
      ...champsModification(o.uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'dossier', id: o.dossier.id, dossierId: o.dossier.id },
      details: 'Identité, coordonnées et situation familiale',
    },
    lot,
  );
  void validerLot(lot, { messageErreur: 'L’identité n’a pas pu être enregistrée.' });
}

export function enregistrerEquipe(o: {
  dossier: DossierAvecId;
  uid: string;
  referentId: string | null;
  equipeIds: string[];
  details: string;
}): void {
  // Q-08 : opérations élémentaires (arrayUnion / arrayRemove), un lot par étape.
  const etapes = etapesEquipe(o.dossier, { equipeIds: o.equipeIds, referentId: o.referentId });
  etapes.forEach((etape, i) => {
    const lot = nouveauLot();
    const modifs: UpdateData<DocumentData> = { ...champsModification(o.uid) };
    if ('referentId' in etape) modifs.referentId = etape.referentId ?? null;
    if (etape.ajouts.length > 0 && etape.retraits.length > 0) {
      // Remplacement du référent : une seule transformation par champ et par écriture, d'où deux
      // écritures du même document dans le lot (les règles évaluent l'état final du lot).
      modifierDocument(
        refs.dossier(o.dossier.id),
        { ...modifs, equipeIds: arrayUnion(...etape.ajouts) },
        { lot },
      );
      modifierDocument(refs.dossier(o.dossier.id), { equipeIds: arrayRemove(...etape.retraits) }, { lot });
    } else {
      if (etape.ajouts.length > 0) modifs.equipeIds = arrayUnion(...etape.ajouts);
      if (etape.retraits.length > 0) modifs.equipeIds = arrayRemove(...etape.retraits);
      modifierDocument(refs.dossier(o.dossier.id), modifs, { lot });
    }
    if (i === 0) {
      journaliser(
        {
          action: 'modification',
          cible: { type: 'dossier', id: o.dossier.id, dossierId: o.dossier.id },
          details: o.details,
        },
        lot,
      );
    }
    void validerLot(lot, { messageErreur: 'L’équipe n’a pas pu être modifiée.' });
  });
}

// ---------------------------------------------------------------------------
// Consentement
// ---------------------------------------------------------------------------

export interface NouveauConsentement {
  versionTexte: string;
  finalites: string;
  partageEquipe: boolean;
  partagePartenaires: boolean;
  mode: ModeConsentement;
  signataire: string;
  date: Horodatage;
  valideJusquau?: string;
  signatureDataUrl?: string;
}

/** Identifiant (généré localement) de la prochaine pièce `dossiers/{id}/consentements/{id}`. */
export function nouvelIdConsentement(dossierId: string): string {
  return doc(refs.consentements(dossierId)).id;
}

/**
 * Enregistre un consentement (et, pour un formulaire papier, la fiche du document de catégorie
 * `consentement` à laquelle le fichier sera rattaché), met à jour le résumé du dossier.
 * N-09 : pièce et résumé dans le même lot ; un résumé `valide` cite sa pièce (`pieceId`) — calculé par
 * `resumeConsentement` avec `consentementId` (voir `nouvelIdConsentement`).
 * Renvoie l'identifiant du document créé pour le formulaire papier (à téléverser), sinon `null`.
 */
export function enregistrerConsentement(o: {
  dossier: DossierAvecId;
  uid: string;
  /** Identifiant de la pièce à créer (`nouvelIdConsentement`), cité par le résumé s'il est courant. */
  consentementId: string;
  consentement: NouveauConsentement;
  resume: ConsentementResume;
  avecDocument: boolean;
}): { consentementId: string; documentId: string | null } {
  const { dossier, uid, consentement: c } = o;
  const lot = nouveauLot();
  let documentId: string | null = null;
  if (o.avecDocument) {
    documentId = creerDocument(
      refs.documents(dossier.id),
      {
        nom: 'Formulaire de consentement signé',
        categorie: 'consentement',
        sensibilite: sensibiliteDocument('consentement'),
        description: `Consentement, version ${c.versionTexte}`,
        statut: 'depose',
        origine: 'equipe',
        visiblePortail: false,
        deposePar: uid,
        ...champsCreation(uid),
      },
      { lot },
    ).id;
    journaliser(
      { action: 'creation', cible: { type: 'document', id: documentId, dossierId: dossier.id } },
      lot,
    );
  }
  const consentementId = creerDocument(
    refs.consentements(dossier.id),
    {
      versionTexte: c.versionTexte,
      finalites: c.finalites,
      partageEquipe: c.partageEquipe,
      partagePartenaires: c.partagePartenaires,
      mode: c.mode,
      signataire: c.signataire,
      recueilliPar: uid,
      date: c.date,
      ...(c.valideJusquau ? { valideJusquau: c.valideJusquau } : {}),
      ...(c.signatureDataUrl ? { signatureDataUrl: c.signatureDataUrl } : {}),
      ...(documentId ? { documentId } : {}),
      creeLe: serverTimestamp(),
      creePar: uid,
    },
    { lot, id: o.consentementId },
  ).id;
  modifierDocument(refs.dossier(dossier.id), { consentement: o.resume, ...champsModification(uid) }, { lot });
  journaliser(
    {
      action: 'creation',
      cible: { type: 'consentement', id: consentementId, dossierId: dossier.id },
      details: `Mode : ${c.mode}`,
    },
    lot,
  );
  void validerLot(lot, { messageErreur: 'Le consentement n’a pas pu être enregistré.' });
  return { consentementId, documentId };
}

/**
 * Retire un consentement (ajout unique de `revocation`) et met à jour le résumé du dossier dans le même lot
 * (N-09 : la révocation de la pièce citée par un résumé `valide` est refusée si le résumé n'est pas réécrit).
 */
export function revoquerConsentement(o: {
  dossier: DossierAvecId;
  uid: string;
  consentementId: string;
  motif?: string;
  resume: ConsentementResume;
}): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.consentement(o.dossier.id, o.consentementId),
    { revocation: { date: serverTimestamp(), par: o.uid, ...(o.motif ? { motif: o.motif } : {}) } },
    { lot },
  );
  modifierDocument(
    refs.dossier(o.dossier.id),
    { consentement: o.resume, ...champsModification(o.uid) },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'consentement', id: o.consentementId, dossierId: o.dossier.id },
      details: 'Retrait du consentement',
    },
    lot,
  );
  void validerLot(lot, { messageErreur: 'Le retrait du consentement n’a pas pu être enregistré.' });
}

// ---------------------------------------------------------------------------
// Évaluations
// ---------------------------------------------------------------------------

export interface DonneesEvaluation {
  type: TypeEvaluation;
  date: Horodatage;
  domaines: Record<DomaineEvaluation, EvaluationDomaine>;
  urgenceGlobale: Urgence;
  synthese: string;
  indicateurs?: Indicateurs;
}

/**
 * Crée ou modifie (si non validée) une évaluation. Si elle est la plus récente, les urgences du
 * dossier (`urgences`, `urgenceGlobale`) sont mises à jour dans le même lot.
 */
export function enregistrerEvaluation(o: {
  dossier: DossierAvecId;
  uid: string;
  id?: string;
  donnees: DonneesEvaluation;
  majDossier: boolean;
}): void {
  const { dossier, uid, donnees } = o;
  const lot = nouveauLot();
  let id: string;
  if (o.id) {
    id = o.id;
    modifierDocument(
      refs.evaluation(dossier.id, o.id),
      { ...avecSuppressions(donnees, ['indicateurs']), ...champsModification(uid) },
      { lot },
    );
  } else {
    id = creerDocument(refs.evaluations(dossier.id), { ...donnees, ...champsCreation(uid) }, { lot }).id;
  }
  if (o.majDossier) {
    modifierDocument(
      refs.dossier(dossier.id),
      {
        urgences: urgencesDepuisDomaines(donnees.domaines),
        urgenceGlobale: donnees.urgenceGlobale,
        ...champsModification(uid),
      },
      { lot },
    );
  }
  journaliser(
    {
      action: o.id ? 'modification' : 'creation',
      cible: { type: 'evaluation', id, dossierId: dossier.id },
      details: `Type : ${donnees.type}`,
    },
    lot,
  );
  void validerLot(lot, { messageErreur: 'L’évaluation n’a pas pu être enregistrée.' });
}

/** Valide (et fige) une évaluation : `valide = { par, le }`. */
export function validerEvaluation(o: { dossierId: string; uid: string; evaluationId: string }): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.evaluation(o.dossierId, o.evaluationId),
    { valide: { par: o.uid, le: serverTimestamp() }, ...champsModification(o.uid) },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'evaluation', id: o.evaluationId, dossierId: o.dossierId },
      details: 'Validation du bilan',
    },
    lot,
  );
  void validerLot(lot, { messageErreur: 'La validation n’a pas pu être enregistrée.' });
}

// ---------------------------------------------------------------------------
// Statut, clôture, archivage, réouverture
// ---------------------------------------------------------------------------

function majStatut(
  dossier: DossierAvecId,
  uid: string,
  statut: StatutDossier,
  autres: Record<string, FieldValue | string | Record<string, unknown>>,
  details: string,
  messageErreur: string,
  complement?: (lot: ReturnType<typeof nouveauLot>) => void,
): void {
  const lot = nouveauLot();
  modifierDocument(refs.dossier(dossier.id), { statut, ...autres, ...champsModification(uid) }, { lot });
  complement?.(lot);
  journaliser(
    {
      action: 'modification',
      cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
      details: `Statut : ${LIBELLES_STATUT_DOSSIER[dossier.statut]} → ${LIBELLES_STATUT_DOSSIER[statut]}${details ? ` (${details})` : ''}`,
    },
    lot,
  );
  void validerLot(lot, { messageErreur });
}

/** Actif ↔ en attente. */
export function changerStatutSuivi(
  dossier: DossierAvecId,
  uid: string,
  statut: 'actif' | 'en_attente',
): void {
  majStatut(dossier, uid, statut, {}, '', 'Le statut n’a pas pu être modifié.');
}

/** Clôture : `cloture = { motif, bilan, par, date: serverTimestamp() }` et date de fin de conservation. */
export function cloturerDossier(o: {
  dossier: DossierAvecId;
  uid: string;
  motif: MotifCloture;
  bilan: string;
  conservationJusquau: string;
}): void {
  majStatut(
    o.dossier,
    o.uid,
    'clos',
    {
      cloture: { motif: o.motif, bilan: o.bilan, par: o.uid, date: serverTimestamp() },
      conservationJusquau: o.conservationJusquau,
    },
    'clôture',
    'La clôture n’a pas pu être enregistrée.',
  );
}

export function archiverDossier(dossier: DossierAvecId, uid: string): void {
  majStatut(dossier, uid, 'archive', { archiveLe: serverTimestamp() }, 'archivage', 'L’archivage a échoué.');
}

/**
 * Réouverture simplifiée : retour au statut actif. Les sous-collections (notes, évaluations, plan…)
 * sont conservées.
 *
 * Q-04 : la clôture précédente (motif, date, bilan intégral, auteur) est archivée dans
 * `clotures/{auto}` DANS LE MÊME LOT que la réouverture : les règles n'acceptent cette entrée que
 * copie exacte de `dossier.cloture` et seulement si le dossier est rouvert par ce lot.
 */
export function rouvrirDossier(dossier: DossierAvecId, uid: string, dateClotureCivile: string | null): void {
  const cloture = dossier.cloture;
  majStatut(
    dossier,
    uid,
    'actif',
    { cloture: deleteField(), archiveLe: deleteField(), conservationJusquau: deleteField() },
    dateClotureCivile ? `réouverture ; clôture précédente du ${dateClotureCivile}` : 'réouverture',
    'La réouverture a échoué.',
    cloture
      ? (lot) => {
          creerDocument(
            refs.clotures(dossier.id),
            { ...cloture, rouvertLe: serverTimestamp(), rouvertPar: uid },
            { lot },
          );
        }
      : undefined,
  );
}
