/**
 * T-02 : détection immédiate d'une adresse discordante ou non vérifiée.
 *
 * Quand l'application constate que la session d'un bénéficiaire doit être refusée (`adresse_discordante`),
 * elle appelle `GET /api/moi` avec le jeton courant JUSTE AVANT de fermer la session : l'intergiciel de l'API
 * constate la même anomalie, désactive le compte et prévient le référent, sans attendre le contrôle quotidien.
 * Appel au mieux : résultat ignoré, délai court, jamais bloquant pour la déconnexion.
 */
import { appelApi } from '@/lib/api';
import { deconnecter } from '@/lib/auth/session';

/** Délai maximal laissé à l'appel de signalement avant la fermeture de la session. */
export const DELAI_SIGNALEMENT_MS = 3000;

/** `GET /api/moi` avec le jeton courant ; ne rejette jamais et rend la main au plus tard après `delaiMs`. */
export async function signalerAnomalieSession(delaiMs = DELAI_SIGNALEMENT_MS): Promise<void> {
  const controleur = new AbortController();
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<void>((resoudre) => {
    minuterie = setTimeout(() => {
      controleur.abort();
      resoudre();
    }, delaiMs);
  });
  const appel = appelApi('GET', '/moi', { signal: controleur.signal }).then(
    () => undefined,
    () => undefined,
  );
  try {
    await Promise.race([appel, delai]);
  } finally {
    clearTimeout(minuterie);
  }
}

/** Signalement à l'API (au mieux), puis déconnexion avec le motif « adresse modifiée ». Un appel par fermeture. */
export async function fermerSessionAdresseDiscordante(delaiMs = DELAI_SIGNALEMENT_MS): Promise<void> {
  await signalerAnomalieSession(delaiMs);
  await deconnecter({ motif: 'adresse-modifiee' });
}
