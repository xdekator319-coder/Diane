/**
 * Notifications sur le portail bénéficiaire : logique PURE (testée dans `portail.test.ts`).
 *
 * Le portail n'ouvre que des liens internes AU portail : un lien vers un écran du personnel
 * (`/dossiers/…`) aboutirait à un refus d'accès.
 */
import { estLienInterne } from './logique';

/** Lien « Ouvrir » utilisable depuis le portail, ou `null`. */
export function lienPortail(lien: string | null | undefined): string | null {
  if (!estLienInterne(lien)) return null;
  return lien === '/portail' || lien.startsWith('/portail/') ? lien : null;
}
