/**
 * Rattachement d'un compte du portail EXISTANT à un dossier (N-01).
 *
 * Qu'une adresse soit « vérifiée » prouve seulement que quelqu'un a cliqué un lien reçu à cette adresse, pas
 * que le titulaire de la boîte connaît le mot de passe du compte : un tiers peut avoir créé le compte avec
 * l'adresse de la personne. Avant toute liaison d'un compte existant, on prend donc possession du compte :
 *
 * 1. mot de passe remplacé par une valeur aléatoire forte et jetons de rafraîchissement révoqués
 *    (Identity Platform `validSince`) — une sous-requête ;
 * 2. lien de définition du mot de passe envoyé à l'adresse du compte (même mécanisme que l'invitation) ;
 * 3. l'appelant pose `utilisateurs/{uid}.jetonsValidesApres` dans le MÊME commit que la liaison : les jetons
 *    d'identité déjà émis sont refusés par l'API et les règles sans attendre leur expiration.
 *
 * Si l'étape 1 ou 2 échoue, une erreur est levée AVANT la liaison : rien n'est lié. Seule la personne qui
 * lit la boîte peut ensuite entrer dans le compte.
 */
import type { Env } from '../env';
import { inviterParCourriel } from '../routes/admin-utilisateurs';
import { ErreurHttp } from './erreurs';
import type { Identite } from './identite';

/** Adresse courriel comparable : espaces retirés, minuscules. */
export const normaliserCourriel = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/\s+/g, '').toLowerCase() : '';

/**
 * Étapes 1 et 2 ci-dessus. Renvoie le résultat de l'invitation (lien seulement en développement).
 * @throws ErreurHttp `service_indisponible` si le compte n'a pas pu être réinitialisé ou le lien envoyé.
 */
export async function prendrePossessionCompte(
  idt: Identite,
  env: Env,
  uid: string,
  courriel: string,
): Promise<{ courrielEnvoye: boolean; lien?: string }> {
  try {
    await idt.reinitialiserAcces(uid);
  } catch {
    throw new ErreurHttp(
      'service_indisponible',
      'Le compte n’a pas pu être sécurisé avant sa liaison : rien n’a été lié. Réessayez.',
    );
  }
  const invitation = await inviterParCourriel(idt, env, courriel, true);
  if (!invitation.courrielEnvoye && !invitation.lien) {
    throw new ErreurHttp(
      'service_indisponible',
      'Le courriel de définition du mot de passe n’a pas pu être envoyé : rien n’a été lié. Réessayez.',
    );
  }
  return invitation;
}
