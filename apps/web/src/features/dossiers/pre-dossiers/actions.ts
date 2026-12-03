'use client';

import {
  reponseAccesPortailSchema,
  reponseFusionPreDossierSchema,
  reponseRetraitAccesPortailSchema,
  type AvecId,
  type Dossier,
  type ReponseRetraitAccesPortail,
} from '@diane/shared';
import { arrayUnion, serverTimestamp } from 'firebase/firestore';

import { lienFicheDossier } from '@/components/commun';
import {
  annulerRendezVousDansLot,
  chargerAnnulationsDossier,
  type AnnulationRendezVous,
} from '@/features/agenda';
import { courrielAccesPortail } from '@/features/dossiers/fiche/accesPortail';
import { appelApi, ErreurApi } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import {
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  validerLot,
} from '@/lib/firestore';

import {
  detailAuditRefus,
  ErreurValidationPreDossier,
  MAX_APPELS_FUSION,
  type MotifRefus,
  type ResultatAccesApresValidation,
  type ResultatFusion,
  type ResultatValidationCompte,
} from './regles';

/**
 * Lot de validation : `statut: 'actif'`, `ouvertLe` (heure serveur), référent ajouté à l'équipe — forme exacte
 * permise à l'accueil (REQUETES.md §1 : l'équipe ne gagne que le nouveau référent). Le référent reçoit une
 * notification (`emetteurId == uid`), le tout dans le même lot que l'audit.
 */
function lotValidation(dossier: AvecId<Dossier>, referentId: string, uid: string, complementAudit = '') {
  const lot = nouveauLot();
  modifierDocument(
    refs.dossier(dossier.id),
    {
      statut: 'actif',
      referentId,
      equipeIds: arrayUnion(referentId),
      ouvertLe: serverTimestamp(),
      ...champsModification(uid),
    },
    { lot },
  );
  if (referentId !== uid) {
    creerDocument(
      refs.notifications(),
      {
        destinataireId: referentId,
        emetteurId: uid,
        type: 'pre_dossier',
        titre: 'Nouveau dossier attribué',
        corps: `Le dossier ${dossier.numero} vous a été attribué après validation de la pré-demande.`,
        lien: lienFicheDossier(dossier.id),
        dossierId: dossier.id,
        lu: false,
        creeLe: serverTimestamp(),
      },
      { lot },
    );
  }
  journaliser(
    {
      action: 'modification',
      cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
      details: `Validation du pré-dossier ${dossier.numero} et attribution de la personne référente.${complementAudit}`,
    },
    lot,
  );
  return lot;
}

/**
 * Validation directe d'un pré-dossier SANS compte du portail lié (fonctionne hors ligne : écriture en file).
 * Retourne la confirmation du serveur (jamais attendue pour faire avancer l'interface).
 * Un pré-dossier lié à un compte passe par `validerPreDossierAvecCompte` : les règles refusent sinon (R-01).
 */
export function validerPreDossier(dossier: AvecId<Dossier>, referentId: string, uid: string): Promise<void> {
  return validerLot(lotValidation(dossier, referentId, uid), {
    messageErreur: `Le pré-dossier ${dossier.numero} n’a pas pu être validé.`,
  });
}

/**
 * Validation d'un pré-dossier lié à un compte du portail (R-01). Les règles refusent `pre_dossier` → `actif`
 * tant que `beneficiaireUid` est renseigné : le compte créé en ligne (par qui a rempli la pré-demande) n'est
 * jamais conservé.
 * a. `POST /api/portail/acces/retrait` : le compte est supprimé, ses réservations en ligne annulées
 *    (idempotent : un nouvel essai après un échec de b répond `retire: false`) ;
 * b. écriture de la validation (confirmation du serveur attendue) ;
 * c. si demandé et si la fiche a un courriel : `POST /api/portail/acces` crée un compte NEUF à cette adresse.
 *    Un échec de c n'annule rien : la validation reste acquise (bilan en avertissement).
 * `retraitPrecedent` : retrait obtenu lors d'un essai précédent (cumul du bilan).
 * @throws {ErreurValidationPreDossier} étape a ou b ; l'intervenant peut réessayer.
 */
export async function validerPreDossierAvecCompte(
  dossier: AvecId<Dossier>,
  referentId: string,
  uid: string,
  options: { ouvrirPortail: boolean; retraitPrecedent?: ReponseRetraitAccesPortail | null },
): Promise<ResultatValidationCompte> {
  // a. Retrait du compte (API).
  let retrait: ReponseRetraitAccesPortail;
  try {
    const r = await appelApi('POST', '/portail/acces/retrait', {
      corps: { dossierId: dossier.id },
      schema: reponseRetraitAccesPortailSchema,
    });
    const avant = options.retraitPrecedent;
    retrait = {
      ok: true,
      retire: r.retire || !!avant?.retire,
      rendezVousAnnules: r.rendezVousAnnules + (avant?.rendezVousAnnules ?? 0),
      piecesMasquees: r.piecesMasquees + (avant?.piecesMasquees ?? 0),
    };
  } catch (e) {
    throw new ErreurValidationPreDossier('retrait', e, options.retraitPrecedent ?? null);
  }

  // b. Validation (Firestore), confirmée par le serveur.
  try {
    await validerLot(
      lotValidation(
        dossier,
        referentId,
        uid,
        ' Compte du portail de la pré-demande retiré (supprimé par l’API) avant la validation.',
      ),
      { messageErreur: false },
    );
  } catch (e) {
    throw new ErreurValidationPreDossier('validation', e, retrait);
  }

  // c. Ouverture du portail : compte neuf à l'adresse de la fiche.
  const courriel = courrielAccesPortail(dossier.coordonnees.courriel);
  let acces: ResultatAccesApresValidation;
  if (!options.ouvrirPortail) acces = { etat: 'non_demande' };
  else if (!courriel) acces = { etat: 'sans_courriel' };
  else {
    try {
      const r = await appelApi('POST', '/portail/acces', {
        corps: { dossierId: dossier.id, courriel, envoyerInvitation: true },
        schema: reponseAccesPortailSchema,
      });
      acces = { etat: 'cree', courriel, courrielEnvoye: r.courrielEnvoye };
    } catch (e) {
      acces = {
        etat: 'echec',
        message: e instanceof ErreurApi ? e.message : 'erreur inattendue',
      };
    }
  }
  return {
    numero: dossier.numero,
    compteRetire: retrait.retire,
    rendezVousAnnules: retrait.rendezVousAnnules,
    piecesMasquees: retrait.piecesMasquees,
    acces,
  };
}

/**
 * Refus d'un pré-dossier (`statut: 'refuse'`), motif journalisé. Dans le même lot : annulation des
 * rendez-vous à venir de la pré-demande (réservés en ligne ou planifiés) et libération de leurs créneaux
 * (Q-21 : la libération n'est permise qu'avec l'annulation). Si ces rendez-vous ne peuvent pas être lus
 * (rôle sans accès à l'agenda du dossier), le refus est enregistré seul et `rendezVousNonVerifies` le signale.
 * Le refus reste permis avec un compte lié (R-01).
 */
export async function refuserPreDossier(
  dossier: AvecId<Dossier>,
  motif: MotifRefus,
  precision: string,
  uid: string,
): Promise<{ rendezVousAnnules: number; rendezVousNonVerifies: boolean }> {
  let annulations: AnnulationRendezVous[] = [];
  let rendezVousNonVerifies = false;
  try {
    annulations = await chargerAnnulationsDossier(dossier.id);
  } catch {
    rendezVousNonVerifies = true;
  }
  const lot = nouveauLot();
  modifierDocument(refs.dossier(dossier.id), { statut: 'refuse', ...champsModification(uid) }, { lot });
  annulerRendezVousDansLot(lot, annulations, uid);
  const n = annulations.length;
  journaliser(
    {
      action: 'modification',
      cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
      details: `${detailAuditRefus(dossier.numero, motif, precision)}${
        n > 0 ? ` ${n} rendez-vous à venir annulé(s), créneau(x) libéré(s).` : ''
      }`,
    },
    lot,
  );
  void validerLot(lot, { messageErreur: `Le pré-dossier ${dossier.numero} n’a pas pu être refusé.` });
  return { rendezVousAnnules: n, rendezVousNonVerifies };
}

/**
 * Fusion d'un pré-dossier avec un dossier existant (`POST /api/portail/fusion`, journalisée par l'API).
 * L'API déplace les pièces par lots : tant qu'elle répond `termine: false`, on la rappelle avec le même
 * corps. Aucun compte n'est jamais lié à la cible (R-03) : le compte de la pré-demande est supprimé, et son
 * contenu est traité comme non vérifié (R-04). Au-delà de `PLAFOND_PIECES_FUSION` pièces, refus 422 (R-06).
 * @throws {ErreurApi}
 */
export async function fusionnerPreDossier(
  preDossierId: string,
  dossierCible: { id: string; numero: string },
  surProgression?: (piecesDeplacees: number) => void,
): Promise<ResultatFusion> {
  let pieces = 0;
  let rendezVousAnnules = 0;
  let compteSupprime = false;
  for (let appel = 0; appel < MAX_APPELS_FUSION; appel++) {
    const r = await appelApi('POST', '/portail/fusion', {
      corps: { preDossierId, dossierCibleId: dossierCible.id },
      schema: reponseFusionPreDossierSchema,
    });
    pieces += r.documentsDeplaces;
    rendezVousAnnules += r.rendezVousAnnules;
    compteSupprime ||= r.compteSupprime;
    surProgression?.(pieces);
    if (r.termine) {
      return { numero: dossierCible.numero, pieces, compteSupprime, rendezVousAnnules };
    }
  }
  throw new ErreurApi(
    'service_indisponible',
    'La fusion n’a pas pu être terminée. Relancez-la : les pièces déjà déplacées sont conservées.',
  );
}
