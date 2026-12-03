/**
 * Quota journalier d'Ari par utilisateur (`config/ari.quotaJournalierParUtilisateur`).
 *
 * Même mécanisme que `verifierLimite` (lib/limites.ts) — compteur Firestore `limites/{cle}` à fenêtre fixe,
 * clé = HMAC de l'uid (jamais l'uid en clair), `expireLe` pour la purge TTL — mais avec lecture du compteur
 * pour annoncer le quota restant (`/statut`, événement `fin`). Fenêtre : jour UTC.
 */
import type { Env } from '../env';
import { ErreurHttp } from '../lib/erreurs';
import { HorodatageFs, incrementer, type Firestore } from '../lib/firestore';
import { empreinte } from '../lib/limites';

const PORTEE = 'ari-jour';
const JOUR_MS = 86_400_000;

const jourCourant = (maintenant = Date.now()): number => Math.floor(maintenant / JOUR_MS);

/** Chemin du compteur du jour pour cet utilisateur. */
export async function cheminQuotaAri(env: Env, uid: string, maintenant = Date.now()): Promise<string> {
  const h = await empreinte(env, `${PORTEE}|${uid}`);
  return `limites/${PORTEE}_${h}_${jourCourant(maintenant)}`;
}

/** Nombre d'appels déjà comptés dans le document lu (absent → 0). */
export function compteDepuisDoc(donnees: Record<string, unknown> | undefined | null): number {
  const v = donnees?.compte;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Compte un appel ; lève `quota_depasse` (429) au-delà du quota. Renvoie le quota restant après cet appel.
 * Une seule sous-requête (commit avec incrément ; valeur lue dans `transformResults`).
 */
export async function consommerQuotaAri(
  env: Env,
  fs: Firestore,
  uid: string,
  quota: number,
): Promise<number> {
  if (quota <= 0)
    throw new ErreurHttp('quota_depasse', 'Aucune demande à Ari n’est autorisée pour le moment.');
  const maintenant = Date.now();
  const chemin = await cheminQuotaAri(env, uid, maintenant);
  const { transformations } = await fs.ecrireLot([
    {
      type: 'modifier',
      chemin,
      precondition: 'aucune',
      champs: {
        compte: incrementer(1),
        expireLe: HorodatageFs.depuisMs((jourCourant(maintenant) + 1) * JOUR_MS + 3_600_000),
      },
    },
  ]);
  const compte = Number(transformations[0]?.[0] ?? 0);
  if (compte > quota) {
    throw new ErreurHttp(
      'quota_depasse',
      'Vous avez atteint le nombre de demandes à Ari pour aujourd’hui. Réessayez demain.',
    );
  }
  return Math.max(0, quota - compte);
}
