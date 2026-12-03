/**
 * Tâche horaire : rappels de rendez-vous et rendez-vous passés non pointés.
 *
 * - Rappels : pour chaque seuil de `config/securite.rappelsHeures`, une seule fois par rendez-vous
 *   (idempotence par `rappels.envoyes`, union de tableau côté serveur) : notification interne au bénéficiaire
 *   s'il a un compte, courriel si un fournisseur est configuré et que le dossier a une adresse.
 *   Plafond de courriels par exécution : les rendez-vous non traités le seront à l'exécution suivante
 *   (ils ne sont pas marqués).
 * - Pointage : rendez-vous terminés depuis plus de 2 h encore `planifie|confirme` → notification
 *   « rendez-vous à pointer » aux intervenants (une fois : `rappels.pointageSignale`).
 *
 * Sous-requêtes : jeton (≤ 1) + configs (1) + 2 requêtes + dossiers (≤ 1) + courriels (≤ MAX) + commits.
 */
import {
  gabaritRappelRendezVous,
  ecritureJournalCourriel,
  fournisseurCourriel,
  libelleLieu,
  type LieuCourriel,
} from '../courriel';
import type { Env } from '../env';
import { lireConfigs } from '../lib/config';
import { ajouterAuTableau, enMs, type DocFs, type Ecriture, type Firestore } from '../lib/firestore';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { firestoreServeur } from '../lib/services';

const H = 3600_000;
const STATUTS_ACTIFS = ['planifie', 'confirme'];

export interface OptionsHoraire {
  maintenant?: Date;
  /** Courriels maximum par exécution (chaque envoi est une sous-requête). */
  maxCourriels?: number;
  /** Rendez-vous maximum traités par exécution. */
  maxRendezVous?: number;
  fs?: Firestore;
}

export interface BilanHoraire {
  rappels: number;
  courriels: number;
  reportes: number;
  aPointer: number;
}

const nombres = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];

async function valider(fs: Firestore, ecritures: Ecriture[]): Promise<void> {
  for (let i = 0; i < ecritures.length; i += 500) await fs.ecrireLot(ecritures.slice(i, i + 500));
}

export async function tacheHoraire(env: Env, o: OptionsHoraire = {}): Promise<BilanHoraire> {
  const maintenant = (o.maintenant ?? new Date()).getTime();
  const maxCourriels = o.maxCourriels ?? 20;
  const maxRdv = o.maxRendezVous ?? 200;
  const fs = o.fs ?? firestoreServeur(env);
  const fournisseur = fournisseurCourriel(env);
  const bilan: BilanHoraire = { rappels: 0, courriels: 0, reportes: 0, aPointer: 0 };

  const { configs } = await lireConfigs(fs, ['securite', 'organisme']);
  const seuils = [...new Set(configs.securite.rappelsHeures.filter((h) => h > 0))].sort((a, b) => b - a);
  const maxH = seuils[0] ?? 0;

  const [aVenir, passes] = await Promise.all([
    maxH > 0
      ? fs.requete({
          collection: 'rendezVous',
          filtres: [
            ['debut', '>', new Date(maintenant)],
            ['debut', '<=', new Date(maintenant + maxH * H)],
          ],
          champs: ['debut', 'statut', 'beneficiaireUid', 'dossierId', 'lieu', 'rappels', 'visiblePortail'],
          limite: maxRdv,
        })
      : Promise.resolve([] as DocFs[]),
    fs.requete({
      collection: 'rendezVous',
      filtres: [
        ['fin', '<=', new Date(maintenant - 2 * H)],
        ['fin', '>=', new Date(maintenant - 7 * 24 * H)],
      ],
      champs: ['statut', 'intervenantIds', 'dossierId', 'dossierNumero', 'rappels'],
      limite: maxRdv,
    }),
  ]);

  const ecritures: Ecriture[] = [];

  // --- Rappels ---------------------------------------------------------------------------
  const dus: { rdv: DocFs; seuils: number[]; debut: number }[] = [];
  for (const rdv of aVenir) {
    const d = rdv.donnees;
    if (!STATUTS_ACTIFS.includes(String(d.statut)) || d.visiblePortail === false) continue;
    const debut = enMs(d.debut);
    if (debut === null) continue;
    const envoyes = nombres((d.rappels as { envoyes?: unknown } | undefined)?.envoyes);
    const a = seuils.filter((h) => debut - maintenant <= h * H && !envoyes.includes(h));
    if (a.length > 0) dus.push({ rdv, seuils: a, debut });
  }

  // Adresses courriel des dossiers concernés (une lecture groupée), seulement si l'envoi est possible.
  const courriels = new Map<string, string>();
  if (fournisseur.actif && dus.length > 0) {
    const ids = [
      ...new Set(dus.map((x) => x.rdv.donnees.dossierId).filter((x): x is string => typeof x === 'string')),
    ];
    const docs = await fs.lireLot(ids.slice(0, 100).map((id) => `dossiers/${id}`));
    for (const [chemin, doc] of docs) {
      const c = (doc?.donnees.coordonnees as { courriel?: unknown } | undefined)?.courriel;
      if (typeof c === 'string' && c.includes('@')) courriels.set(chemin.split('/')[1]!, c);
    }
  }

  for (const { rdv, seuils: s, debut } of dus) {
    const d = rdv.donnees;
    const dossierId = typeof d.dossierId === 'string' ? d.dossierId : null;
    const a = dossierId ? courriels.get(dossierId) : undefined;
    if (a) {
      if (bilan.courriels >= maxCourriels) {
        bilan.reportes++;
        continue; // non marqué : repris à l'exécution suivante
      }
      const message = gabaritRappelRendezVous({
        a,
        organisme: configs.organisme.nom,
        debut: new Date(debut),
        fuseau: configs.organisme.fuseauHoraire,
        lieu: libelleLieu(d.lieu as LieuCourriel | undefined),
      });
      const resultat = await fournisseur.envoyer(message);
      bilan.courriels++;
      ecritures.push(
        ecritureJournalCourriel({
          a,
          gabarit: 'rappel_rdv',
          sujet: message.sujet,
          resultat,
          lie: { type: 'rendezVous', id: rdv.id },
        }),
      );
    }
    if (typeof d.beneficiaireUid === 'string' && d.beneficiaireUid) {
      ecritures.push(
        ecritureNotification({
          destinataireId: d.beneficiaireUid,
          type: 'rappel_rdv',
          titre: 'Rappel : vous avez un rendez-vous prochainement',
          lien: '/portail/rendez-vous/',
        }),
      );
    }
    ecritures.push({
      type: 'modifier',
      chemin: rdv.chemin,
      champs: { 'rappels.envoyes': ajouterAuTableau(...s) },
    });
    bilan.rappels++;
  }

  // --- Rendez-vous à pointer ---------------------------------------------------------------
  for (const rdv of passes) {
    const d = rdv.donnees;
    if (!STATUTS_ACTIFS.includes(String(d.statut))) continue;
    if ((d.rappels as { pointageSignale?: unknown } | undefined)?.pointageSignale === true) continue;
    const intervenants = (Array.isArray(d.intervenantIds) ? d.intervenantIds : []).filter(
      (x): x is string => typeof x === 'string',
    );
    const dossierId = typeof d.dossierId === 'string' ? d.dossierId : undefined;
    for (const uid of intervenants.slice(0, 10)) {
      ecritures.push(
        ecritureNotification({
          destinataireId: uid,
          type: 'rdv_manque',
          titre: `Rendez-vous à pointer${typeof d.dossierNumero === 'string' ? ` (${d.dossierNumero})` : ''}`,
          corps: 'Indiquez si le rendez-vous a été réalisé ou manqué.',
          lien: dossierId ? lienDossier(dossierId, 'rendez-vous') : '/agenda/',
          ...(dossierId ? { dossierId } : {}),
        }),
      );
    }
    ecritures.push({ type: 'modifier', chemin: rdv.chemin, champs: { 'rappels.pointageSignale': true } });
    bilan.aPointer++;
  }

  await valider(fs, ecritures);
  return bilan;
}
