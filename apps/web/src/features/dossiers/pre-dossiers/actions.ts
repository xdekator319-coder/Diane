'use client';

import { reponseFusionPreDossierSchema, type AvecId, type Dossier } from '@diane/shared';
import { arrayUnion, serverTimestamp } from 'firebase/firestore';

import { lienFicheDossier } from '@/components/commun';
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

import { detailAuditRefus, MAX_APPELS_FUSION, type MotifRefus } from './regles';

/**
 * Validation d'un pré-dossier : `statut: 'actif'`, `ouvertLe` (heure serveur), référent ajouté à l'équipe —
 * forme exacte permise à l'accueil (REQUETES.md §1 : l'équipe ne gagne que le nouveau référent).
 * Le référent reçoit une notification (`emetteurId == uid`), le tout dans le même lot que l'audit.
 */
export function validerPreDossier(dossier: AvecId<Dossier>, referentId: string, uid: string): void {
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
      details: `Validation du pré-dossier ${dossier.numero} et attribution de la personne référente.`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: `Le pré-dossier ${dossier.numero} n’a pas pu être validé.` });
}

/** Refus d'un pré-dossier (`statut: 'refuse'`), motif journalisé. */
export function refuserPreDossier(
  dossier: AvecId<Dossier>,
  motif: MotifRefus,
  precision: string,
  uid: string,
): void {
  const lot = nouveauLot();
  modifierDocument(refs.dossier(dossier.id), { statut: 'refuse', ...champsModification(uid) }, { lot });
  journaliser(
    {
      action: 'modification',
      cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
      details: detailAuditRefus(dossier.numero, motif, precision),
    },
    lot,
  );
  validerLot(lot, { messageErreur: `Le pré-dossier ${dossier.numero} n’a pas pu être refusé.` });
}

/**
 * Fusion d'un pré-dossier avec un dossier existant (`POST /api/portail/fusion`, journalisée par l'API).
 * L'API déplace les pièces par lots : tant qu'elle répond `termine: false`, on la rappelle avec le même corps.
 * `identiteVerifieeEnPersonne` : l'identité a été contrôlée en personne ; sinon le compte n'est rattaché que si
 * son adresse vérifiée correspond à celle du dossier (S-01).
 * Retourne le nombre total de pièces déplacées et si le compte du portail a été rattaché.
 * @throws {ErreurApi}
 */
export async function fusionnerPreDossier(
  preDossierId: string,
  dossierCibleId: string,
  surProgression?: (piecesDeplacees: number) => void,
  identiteVerifieeEnPersonne = false,
): Promise<{ pieces: number; compteRattache: boolean }> {
  let total = 0;
  for (let appel = 0; appel < MAX_APPELS_FUSION; appel++) {
    const r = await appelApi('POST', '/portail/fusion', {
      corps: { preDossierId, dossierCibleId, identiteVerifieeEnPersonne },
      schema: reponseFusionPreDossierSchema,
    });
    total += r.documentsDeplaces;
    surProgression?.(total);
    if (r.termine) return { pieces: total, compteRattache: r.compteRattache !== false };
  }
  throw new ErreurApi(
    'service_indisponible',
    'La fusion n’a pas pu être terminée. Relancez-la : les pièces déjà déplacées sont conservées.',
  );
}
