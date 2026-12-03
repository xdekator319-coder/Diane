/**
 * Point d'extension : injection d'un brouillon dans le champ de saisie d'un fil (ex. suggestion
 * de réponse rédigée par Ari). Le brouillon n'est jamais envoyé automatiquement : la personne le
 * relit et l'envoie elle-même. S'il n'y a pas de fil ouvert, il est gardé (en mémoire) jusqu'à
 * l'ouverture du fil de ce dossier.
 */
type Recepteur = (texte: string) => void;

const enAttente = new Map<string, string>();
const recepteurs = new Map<string, Set<Recepteur>>();

/** Place `texte` dans le champ de saisie du fil du dossier `dossierId`. */
export function injecterBrouillonMessage(dossierId: string, texte: string): void {
  const actifs = recepteurs.get(dossierId);
  if (actifs && actifs.size > 0) actifs.forEach((r) => r(texte));
  else enAttente.set(dossierId, texte);
}

/** Réservé au fil : reçoit les brouillons injectés (et celui en attente, s'il y en a un). */
export function recevoirBrouillons(dossierId: string, recepteur: Recepteur): () => void {
  let actifs = recepteurs.get(dossierId);
  if (!actifs) {
    actifs = new Set();
    recepteurs.set(dossierId, actifs);
  }
  actifs.add(recepteur);
  const attente = enAttente.get(dossierId);
  if (attente !== undefined) {
    enAttente.delete(dossierId);
    recepteur(attente);
  }
  return () => {
    actifs.delete(recepteur);
  };
}
