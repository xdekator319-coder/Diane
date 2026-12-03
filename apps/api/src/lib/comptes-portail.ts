/**
 * Comptes du portail : jamais réutilisés pour être liés à un dossier (R-03).
 *
 * Qu'une adresse soit « vérifiée » prouve seulement que quelqu'un a cliqué un lien reçu à cette adresse, pas
 * que le titulaire de la boîte a créé le compte : un tiers peut l'avoir créé avec l'adresse de la personne, y
 * avoir préparé des liens d'action (changement ou récupération d'adresse), un second facteur ou un autre
 * moyen de connexion. Remplacer le mot de passe ne neutralise rien de tout cela. Un compte existant est donc
 * SUPPRIMÉ (profil puis compte d'authentification) et un compte neuf, d'identifiant neuf, est créé à
 * l'adresse de la fiche (« Accès au portail »). La fusion ne lie plus aucun compte ; le retrait de l'accès
 * supprime le compte lié.
 *
 * Ordre des suppressions (R-08) : le profil d'abord (dans le commit Firestore, avec précondition), le compte
 * d'authentification ensuite. Un échec entre les deux laisse un compte d'authentification sans profil, qui
 * n'ouvre plus rien (l'API et les règles exigent le profil) et qu'« Accès au portail » supprime s'il retrouve
 * son adresse ; jamais un profil (ni un pré-dossier) rattaché à un compte disparu.
 */
import { ID_SUR } from '@diane/shared';

import { ErreurIdentite, type Identite } from './identite';
import { HEURE_SERVEUR, SUPPRIMER, type DocFs, type Ecriture, type Firestore } from './firestore';
import { ecritureNotification } from './notifications';

/** Statuts d'un rendez-vous encore à venir. */
export const STATUTS_RDV_ACTIFS: readonly string[] = ['planifie', 'confirme'];

/** Rendez-vous réservé en ligne (par un compte du portail) et encore actif. */
export const estReservationEnLigneActive = (r: DocFs): boolean =>
  r.donnees.reserveEnLigne === true && STATUTS_RDV_ACTIFS.includes(String(r.donnees.statut));

/**
 * Supprime un compte d'authentification. Compte déjà absent toléré (renvoie `false`).
 * @throws ErreurIdentite pour toute autre erreur.
 */
export async function supprimerCompteAuth(idt: Identite, uid: string): Promise<boolean> {
  try {
    await idt.supprimer(uid);
    return true;
  } catch (e) {
    if (e instanceof ErreurIdentite && e.code === 'USER_NOT_FOUND') return false;
    throw e;
  }
}

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];

/**
 * Écritures annulant des réservations en ligne faites par un compte dont l'identité n'est pas établie
 * (N-03, R-04) : rendez-vous annulé, détaché du compte et masqué au portail ; créneau libéré s'il lui est
 * encore attribué ; intervenants prévenus. Une lecture groupée des créneaux (aucune si rien à annuler).
 */
export async function ecrituresAnnulationReservations(
  fs: Firestore,
  rendezVous: readonly DocFs[],
  o: { acteurUid: string; titre: string; corps: string },
): Promise<Ecriture[]> {
  if (rendezVous.length === 0) return [];
  const chemins = [
    ...new Set(
      rendezVous
        .map((r) => r.donnees.creneauId)
        .filter((x): x is string => typeof x === 'string' && ID_SUR.test(x))
        .map((x) => `creneaux/${x}`),
    ),
  ];
  const creneaux = chemins.length > 0 ? await fs.lireLot(chemins) : new Map<string, DocFs | null>();
  const ecritures: Ecriture[] = [];
  for (const r of rendezVous) {
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: {
        statut: 'annule',
        beneficiaireUid: null,
        visiblePortail: false,
        modifieLe: HEURE_SERVEUR,
        modifiePar: o.acteurUid,
      },
      precondition: { majLe: r.majLe },
    });
    const creneauId = r.donnees.creneauId;
    const creneau = typeof creneauId === 'string' ? creneaux.get(`creneaux/${creneauId}`) : null;
    if (creneau && creneau.donnees.rendezVousId === r.id) {
      ecritures.push({
        type: 'modifier',
        chemin: creneau.chemin,
        champs: {
          statut: 'libre',
          rendezVousId: SUPPRIMER,
          modifieLe: HEURE_SERVEUR,
          modifiePar: o.acteurUid,
        },
        precondition: { majLe: creneau.majLe },
      });
    }
    for (const intervenant of chaines(r.donnees.intervenantIds).slice(0, 10)) {
      ecritures.push(
        ecritureNotification({
          destinataireId: intervenant,
          type: 'systeme',
          titre: o.titre,
          corps: o.corps,
          lien: '/agenda/',
        }),
      );
    }
  }
  return ecritures;
}
