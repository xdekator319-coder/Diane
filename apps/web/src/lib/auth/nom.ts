/**
 * Nom d'auteur tel que les règles Firestore l'exigent (S-17) : `nomComplet()` de firebase/firestore.rules,
 * soit `prenom + ' ' + nom` du profil `utilisateurs/{uid}` (champ absent = chaîne vide), tronqué à 200
 * caractères. AUCUN `trim()` : un prénom ou un nom vide, ou entouré d'espaces, garde ses espaces, faute de
 * quoi les règles refusent l'écriture (`notes.auteurNom`, `messages.auteurNom`, `planRevisions.parNom`,
 * `audit.acteurNom`).
 */
export function nomCompletProfil(
  profil: { prenom?: string | null; nom?: string | null } | null | undefined,
): string {
  if (!profil) return '';
  const complet = `${profil.prenom ?? ''} ${profil.nom ?? ''}`;
  // Les règles comptent des caractères (points de code), pas des unités UTF-16.
  const caracteres = Array.from(complet);
  return caracteres.length <= 200 ? complet : caracteres.slice(0, 200).join('');
}
