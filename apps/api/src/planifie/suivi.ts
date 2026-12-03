/**
 * Suivi des tâches planifiées (Q-22) : document `systeme/taches` (collection inaccessible aux clients,
 * lue par l'API) — pour chaque étape `{tache}_{etape}` : `dernierSucces`, `derniereErreur` (message
 * technique tronqué, sans donnée personnelle), `derniereErreurLe`, `echecsConsecutifs` ; et les curseurs de
 * reprise des tâches bornées (`curseurs.{nom}`, Q-12).
 *
 * Alertes (notification `systeme` aux super administrateurs actifs, au plus 10) :
 * - à `SEUIL_ECHECS` échecs consécutifs d'une étape (une seule fois, au franchissement du seuil) ;
 * - depuis la tâche horaire : aucune exécution réussie de la tâche quotidienne depuis 26 h (au plus une
 *   alerte par 24 h).
 */
import { ecritureNotification } from '../lib/notifications';
import {
  enMs,
  HEURE_SERVEUR,
  HorodatageFs,
  type DocFs,
  type Ecriture,
  type Firestore,
} from '../lib/firestore';

export const CHEMIN_SUIVI = 'systeme/taches';
/** Échecs consécutifs d'une étape avant alerte. */
export const SEUIL_ECHECS = 3;
/** Silence maximal de la tâche quotidienne avant alerte (heures). */
export const SILENCE_QUOTIDIENNE_H = 26;

export interface ResultatEtape {
  ok: boolean;
  erreur?: unknown;
}

const H = 3600_000;

function messageErreur(e: unknown): string {
  const brut = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  // Pas de contenu métier : on retire les adresses courriel et on tronque.
  return brut.replace(/[^\s@]+@[^\s@]+/g, '[courriel]').slice(0, 300);
}

/** Lit le document de suivi (curseurs compris). */
export async function lireSuivi(fs: Firestore): Promise<DocFs | null> {
  return fs.lire(CHEMIN_SUIVI);
}

/** Valeur d'un curseur de reprise. */
export function curseur(suivi: DocFs | null, nom: string): unknown {
  return ((suivi?.donnees.curseurs ?? {}) as Record<string, unknown>)[nom];
}

/**
 * Consigne le résultat des étapes d'une tâche, met à jour les curseurs, et alerte si nécessaire.
 * Une sous-requête de lecture (si `suivi` n'est pas fourni), un commit, et une requête seulement en cas
 * d'alerte.
 */
export async function enregistrerEtapes(
  fs: Firestore,
  tache: string,
  etapes: Readonly<Record<string, ResultatEtape>>,
  maintenant: Date,
  o: { surveillerQuotidienne?: boolean; suivi?: DocFs | null; curseurs?: Record<string, unknown> } = {},
): Promise<{ alertes: string[] }> {
  const suivi = o.suivi !== undefined ? o.suivi : await lireSuivi(fs);
  const precedent = (suivi?.donnees.etapes ?? {}) as Record<string, { echecsConsecutifs?: unknown }>;
  const champs: Record<string, unknown> = { [`derniereExecution.${tache}`]: HEURE_SERVEUR };
  const alertes: string[] = [];
  for (const [nom, r] of Object.entries(etapes)) {
    const cle = `${tache}_${nom}`;
    if (r.ok) {
      champs[`etapes.${cle}.dernierSucces`] = HEURE_SERVEUR;
      champs[`etapes.${cle}.echecsConsecutifs`] = 0;
    } else {
      const n = Number(precedent[cle]?.echecsConsecutifs ?? 0) + 1;
      champs[`etapes.${cle}.echecsConsecutifs`] = n;
      champs[`etapes.${cle}.derniereErreur`] = messageErreur(r.erreur);
      champs[`etapes.${cle}.derniereErreurLe`] = HEURE_SERVEUR;
      console.error(JSON.stringify({ niveau: 'erreur', tache, etape: nom, erreur: messageErreur(r.erreur) }));
      if (n === SEUIL_ECHECS)
        alertes.push(`L’étape « ${nom} » de la tâche ${tache} a échoué ${n} fois de suite.`);
    }
  }
  for (const [nom, v] of Object.entries(o.curseurs ?? {})) champs[`curseurs.${nom}`] = v;

  if (o.surveillerQuotidienne && suivi) {
    const derniere = enMs((suivi.donnees.succesTache as Record<string, unknown> | undefined)?.quotidienne);
    const alerteLe = enMs(suivi.donnees.alerteQuotidienneLe);
    const reference = derniere ?? enMs(suivi.creeLe || null);
    if (
      reference !== null &&
      maintenant.getTime() - reference > SILENCE_QUOTIDIENNE_H * H &&
      (alerteLe === null || maintenant.getTime() - alerteLe > 24 * H)
    ) {
      alertes.push(`La tâche quotidienne n’a pas abouti depuis plus de ${SILENCE_QUOTIDIENNE_H} h.`);
      champs.alerteQuotidienneLe = HorodatageFs.depuisDate(maintenant);
    }
  }
  if (Object.values(etapes).every((r) => r.ok)) champs[`succesTache.${tache}`] = HEURE_SERVEUR;

  const ecritures: Ecriture[] = [{ type: 'modifier', chemin: CHEMIN_SUIVI, champs, precondition: 'aucune' }];
  if (alertes.length > 0) {
    const sa = await fs.requete({
      collection: 'utilisateurs',
      filtres: [
        ['role', '==', 'superadmin'],
        ['actif', '==', true],
      ],
      champs: ['__name__'],
      limite: 10,
    });
    for (const u of sa) {
      for (const titre of alertes) {
        ecritures.push(
          ecritureNotification({
            destinataireId: u.id,
            type: 'systeme',
            titre: titre.slice(0, 200),
            corps: 'Consultez les journaux du Worker (wrangler tail) et le document systeme/taches.',
            lien: '/admin/securite/',
          }),
        );
      }
    }
  }
  await fs.ecrireLot(ecritures);
  return { alertes };
}
