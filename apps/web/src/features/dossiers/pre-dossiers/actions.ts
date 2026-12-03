'use client';

import { reponseFusionPreDossierSchema, type AvecId, type Dossier } from '@diane/shared';
import { arrayUnion, serverTimestamp } from 'firebase/firestore';
import { toast } from 'sonner';

import { lienFicheDossier } from '@/components/commun';
import {
  annulerRendezVousDansLot,
  chargerAnnulationsDossier,
  type AnnulationRendezVous,
} from '@/features/agenda';
import { appelApi, ErreurApi } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import {
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  traduireErreurFirestore,
  validerLot,
} from '@/lib/firestore';

import {
  detailAuditRefus,
  MAX_APPELS_FUSION,
  MESSAGE_REFUS_VALIDATION_COMPTE,
  type MotifRefus,
  type ResultatFusion,
} from './regles';

/**
 * Validation d'un pré-dossier : `statut: 'actif'`, `ouvertLe` (heure serveur), référent ajouté à l'équipe —
 * forme exacte permise à l'accueil (REQUETES.md §1 : l'équipe ne gagne que le nouveau référent).
 * Le référent reçoit une notification (`emetteurId == uid`), le tout dans le même lot que l'audit.
 *
 * Pré-dossier lié à un compte du portail (N-02) : les règles exigent que `coordonnees.courriel` soit, après
 * l'écriture, l'adresse du compte. `courrielFiche` (adresse confirmée avec la personne) corrige la fiche
 * dans le même lot ; un refus des règles affiche un message explicite.
 * Retourne la confirmation du serveur (jamais attendue pour faire avancer l'interface).
 */
export function validerPreDossier(
  dossier: AvecId<Dossier>,
  referentId: string,
  uid: string,
  options: { courrielFiche?: string | null } = {},
): Promise<void> {
  const lot = nouveauLot();
  const compteLie = typeof dossier.beneficiaireUid === 'string';
  const correction = compteLie && options.courrielFiche ? options.courrielFiche : null;
  modifierDocument(
    refs.dossier(dossier.id),
    {
      statut: 'actif',
      referentId,
      equipeIds: arrayUnion(referentId),
      ouvertLe: serverTimestamp(),
      ...(correction ? { 'coordonnees.courriel': correction } : {}),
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
      details: `Validation du pré-dossier ${dossier.numero} et attribution de la personne référente.${
        compteLie
          ? correction
            ? ' Compte du portail lié : adresse courriel de la fiche alignée sur celle du compte, confirmée avec la personne.'
            : ' Compte du portail lié : adresse courriel de la fiche confirmée avec la personne.'
          : ''
      }`,
    },
    lot,
  );
  const messageErreur = `Le pré-dossier ${dossier.numero} n’a pas pu être validé.`;
  if (!compteLie) return validerLot(lot, { messageErreur });
  const confirmation = validerLot(lot, { messageErreur: false }).catch((e: unknown) => {
    const refus = traduireErreurFirestore(e).code === 'acces_refuse';
    toast.error(messageErreur, {
      description: refus ? MESSAGE_REFUS_VALIDATION_COMPTE : traduireErreurFirestore(e).message,
      duration: refus ? 15_000 : undefined,
    });
    throw e;
  });
  confirmation.catch(() => undefined);
  return confirmation;
}

/**
 * Refus d'un pré-dossier (`statut: 'refuse'`), motif journalisé. Dans le même lot : annulation des
 * rendez-vous à venir de la pré-demande (réservés en ligne ou planifiés) et libération de leurs créneaux
 * (Q-21 : la libération n'est permise qu'avec l'annulation). Si ces rendez-vous ne peuvent pas être lus
 * (rôle sans accès à l'agenda du dossier), le refus est enregistré seul et `rendezVousNonVerifies` le signale.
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
 * L'API déplace les pièces (et, compte rattaché, les messages) par lots : tant qu'elle répond
 * `termine: false`, on la rappelle avec le même corps. Le compte du portail n'est rattaché que si son
 * adresse VÉRIFIÉE est celle de la fiche cible (N-02 : aucune attestation du personnel ne le remplace) ;
 * il est alors repris en main par l'API (mot de passe remplacé, sessions fermées, lien envoyé : N-01).
 * @throws {ErreurApi}
 */
export async function fusionnerPreDossier(
  preDossierId: string,
  dossierCible: { id: string; numero: string },
  surProgression?: (piecesDeplacees: number) => void,
): Promise<ResultatFusion> {
  let pieces = 0;
  let rendezVousAnnules = 0;
  let rendezVousRepris = 0;
  for (let appel = 0; appel < MAX_APPELS_FUSION; appel++) {
    const r = await appelApi('POST', '/portail/fusion', {
      corps: { preDossierId, dossierCibleId: dossierCible.id },
      schema: reponseFusionPreDossierSchema,
    });
    pieces += r.documentsDeplaces;
    rendezVousAnnules += r.rendezVousAnnules;
    rendezVousRepris += r.rendezVousRepris;
    surProgression?.(pieces);
    if (r.termine) {
      return {
        numero: dossierCible.numero,
        pieces,
        compteRattache: r.compteRattache,
        rendezVousAnnules,
        rendezVousRepris,
      };
    }
  }
  throw new ErreurApi(
    'service_indisponible',
    'La fusion n’a pas pu être terminée. Relancez-la : les pièces déjà déplacées sont conservées.',
  );
}
