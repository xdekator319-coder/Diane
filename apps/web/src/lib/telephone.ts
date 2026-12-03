/**
 * Lien `tel:` à partir d'un numéro saisi librement (Q-33).
 * Ne garde que les chiffres et `+` du numéro principal ; un poste (« poste », « post. », « ext. », « # », « x »)
 * est composé après une pause (`,`) au lieu d'être collé au numéro. `null` si le numéro est trop court.
 */
export function lienTelephone(numero: string): string | null {
  const [principal, ...reste] = numero.split(/(?:poste|post\.?|ext\.?|#|x)/i);
  const chiffresPrincipaux = (principal ?? '').replace(/[^\d+]/g, '');
  if (chiffresPrincipaux.replace(/\D/g, '').length < 7) return null;
  const poste = reste.join('').replace(/\D/g, '');
  return `tel:${chiffresPrincipaux}${poste ? `,${poste}` : ''}`;
}
