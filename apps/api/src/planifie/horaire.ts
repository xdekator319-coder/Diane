/**
 * Tâche horaire : rappels de rendez-vous et rendez-vous passés non pointés.
 *
 * - Rappels : pour chaque seuil de `config/securite.rappelsHeures`, une seule fois par rendez-vous ET par
 *   horaire (`rappels.envoyes` + `rappels.pourDebut` : un rendez-vous déplacé est ré-armé, Q-03).
 *   Destinataires : le dossier du rendez-vous et les participants d'un rendez-vous de groupe (Q-16).
 *   - courriel seulement si le dossier a choisi `preferenceContact: 'courriel'`, a un consentement
 *     `valide` et une adresse — compte du portail ou non (S-15, Q-02) ; jamais de lieu ni de motif ;
 *     dossier venu du portail (`canal: 'portail'`) : seulement si l'adresse de la fiche a été confirmée avec
 *     la personne (`interne/controle.adressePortail`, T-01 / T-03 ; lecture groupée de ces seuls contrôles) ;
 *     jamais pour un rendez-vous masqué au portail (`visiblePortail: false`, N-08) ;
 *   - notification au portail seulement si le rendez-vous est visible au portail (`visiblePortail`).
 *   Chaque envoi porte une clé d'idempotence (`rappel-{rdv}-{seuil}-{début}-{dossier}`) : une reprise ne
 *   délivre jamais deux fois le même courriel. Le rendez-vous n'est marqué que si TOUS ses envois ont
 *   réussi (Q-15) ; sinon il est repris à l'exécution suivante.
 * - Pointage : rendez-vous terminés depuis plus de 2 h encore `planifie|confirme` → notification
 *   « rendez-vous à pointer » aux intervenants (une fois : `rappels.pointageSignale`).
 *
 * Requêtes filtrées côté serveur (`statut in [...]`, index `statut+debut` et `statut+fin`, Q-13) ;
 * étapes isolées (`Promise.allSettled`, Q-22). Sous-requêtes : jeton (≤ 1) + configs (1) + 2 requêtes +
 * dossiers (⌈n/100⌉) + contrôles des dossiers du portail (⌈m/100⌉) + courriels (≤ MAX) + commits + suivi (1).
 */
import { adressePortailConfirmee } from '@diane/shared';

import { gabaritRappelRendezVous, ecritureJournalCourriel, fournisseurCourriel } from '../courriel';
import type { Env } from '../env';
import { lireConfigs } from '../lib/config';
import { ajouterAuTableau, enMs, type DocFs, type Ecriture, type Firestore } from '../lib/firestore';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { firestoreServeur } from '../lib/services';
import { enregistrerEtapes, type ResultatEtape } from './suivi';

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
  /** Étapes en échec (Q-22). */
  erreurs: string[];
}

interface InfoDossier {
  courriel: string | null;
  beneficiaireUid: string | null;
  /** Canal du dossier (`portail` : adresse à confirmer avant tout courriel, T-03). */
  canal: unknown;
}

/** Le dossier accepte les rappels par courriel (S-15 / Q-02). */
function infoDossier(doc: DocFs | null | undefined): InfoDossier {
  const d = doc?.donnees ?? {};
  const coord = (d.coordonnees ?? {}) as { courriel?: unknown; preferenceContact?: unknown };
  const consent = (d.consentement ?? {}) as { statut?: unknown };
  const courriel =
    coord.preferenceContact === 'courriel' &&
    consent.statut === 'valide' &&
    typeof coord.courriel === 'string' &&
    coord.courriel.includes('@')
      ? coord.courriel
      : null;
  return {
    courriel,
    beneficiaireUid: typeof d.beneficiaireUid === 'string' && d.beneficiaireUid ? d.beneficiaireUid : null,
    canal: d.canal,
  };
}

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];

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
  const bilan: BilanHoraire = { rappels: 0, courriels: 0, reportes: 0, aPointer: 0, erreurs: [] };
  const etapes: Record<string, ResultatEtape> = {};

  const { configs } = await lireConfigs(fs, ['securite', 'organisme']);
  const seuils = [...new Set(configs.securite.rappelsHeures.filter((h) => h > 0))].sort((a, b) => b - a);
  const maxH = seuils[0] ?? 0;

  const [rAVenir, rPasses] = await Promise.allSettled([
    maxH > 0
      ? fs.requete({
          collection: 'rendezVous',
          filtres: [
            ['statut', 'in', STATUTS_ACTIFS],
            ['debut', '>', new Date(maintenant)],
            ['debut', '<=', new Date(maintenant + maxH * H)],
          ],
          champs: [
            'debut',
            'statut',
            'beneficiaireUid',
            'dossierId',
            'participantsDossierIds',
            'rappels',
            'visiblePortail',
          ],
          limite: maxRdv,
        })
      : Promise.resolve([] as DocFs[]),
    fs.requete({
      collection: 'rendezVous',
      filtres: [
        ['statut', 'in', STATUTS_ACTIFS],
        ['fin', '<=', new Date(maintenant - 2 * H)],
        ['fin', '>=', new Date(maintenant - 7 * 24 * H)],
      ],
      champs: ['statut', 'intervenantIds', 'dossierId', 'dossierNumero', 'rappels'],
      limite: maxRdv,
    }),
  ]);

  // --- Rappels ---------------------------------------------------------------------------
  try {
    if (rAVenir.status === 'rejected') throw rAVenir.reason;
    const ecritures: Ecriture[] = [];
    const dus: { rdv: DocFs; seuils: number[]; debut: number; rearme: boolean; dossiers: string[] }[] = [];
    for (const rdv of rAVenir.value) {
      const d = rdv.donnees;
      if (!STATUTS_ACTIFS.includes(String(d.statut))) continue;
      const debut = enMs(d.debut);
      if (debut === null) continue;
      const r = (d.rappels ?? {}) as { envoyes?: unknown; pourDebut?: unknown };
      // Q-03 : rendez-vous déplacé depuis les derniers rappels → seuils ré-armés.
      const rearme = typeof r.pourDebut === 'number' && r.pourDebut !== debut;
      const envoyes = rearme ? [] : nombres(r.envoyes);
      const a = seuils.filter((h) => debut - maintenant <= h * H && !envoyes.includes(h));
      if (a.length === 0) continue;
      const dossiers = [
        ...new Set([
          ...(typeof d.dossierId === 'string' ? [d.dossierId] : []),
          ...chaines(d.participantsDossierIds),
        ]),
      ];
      dus.push({ rdv, seuils: a, debut, rearme, dossiers });
    }

    // Dossiers destinataires (lectures groupées par 100).
    const infos = new Map<string, InfoDossier>();
    const ids = [...new Set(dus.flatMap((x) => x.dossiers))];
    for (let i = 0; i < ids.length; i += 100) {
      const docs = await fs.lireLot(ids.slice(i, i + 100).map((id) => `dossiers/${id}`));
      for (const [chemin, doc] of docs) infos.set(chemin.split('/')[1]!, infoDossier(doc));
    }
    // T-01 / T-03 : un dossier venu du portail ne reçoit aucun courriel tant que son adresse (saisie par
    // l'auteur de la pré-demande) n'a pas été confirmée avec la personne. Contrôles lus en groupe, pour ces
    // seuls dossiers.
    const aConfirmer = [...infos].filter(([, x]) => x.courriel && x.canal === 'portail').map(([id]) => id);
    for (let i = 0; i < aConfirmer.length; i += 100) {
      const lot = aConfirmer.slice(i, i + 100);
      const controles = await fs.lireLot(lot.map((id) => `dossiers/${id}/interne/controle`));
      for (const id of lot) {
        const info = infos.get(id)!;
        const confirmation = controles.get(`dossiers/${id}/interne/controle`)?.donnees.adressePortail;
        if (
          !adressePortailConfirmee(
            info.canal,
            info.courriel,
            confirmation && typeof confirmation === 'object'
              ? (confirmation as { courriel?: unknown })
              : null,
          )
        ) {
          info.courriel = null;
        }
      }
    }

    for (const { rdv, seuils: s, debut, rearme, dossiers } of dus) {
      const d = rdv.donnees;
      // N-08 : un rendez-vous que l'équipe a masqué au portail n'est jamais annoncé par courriel.
      const aEnvoyer =
        fournisseur.actif && d.visiblePortail !== false
          ? dossiers.map((id) => ({ id, a: infos.get(id)?.courriel ?? null })).filter((x) => x.a)
          : [];
      if (bilan.courriels + aEnvoyer.length > maxCourriels) {
        bilan.reportes++;
        continue; // non marqué : repris à l'exécution suivante
      }
      let tousEnvoyes = true;
      const journal: Ecriture[] = [];
      for (const { id, a } of aEnvoyer) {
        const message = gabaritRappelRendezVous({
          a: a!,
          organisme: configs.organisme.nom,
          debut: new Date(debut),
          fuseau: configs.organisme.fuseauHoraire,
        });
        const resultat = await fournisseur.envoyer(message, {
          cleIdempotence: `rappel-${rdv.id}-${s.join('_')}-${debut}-${id}`,
        });
        bilan.courriels++;
        if (resultat.statut !== 'envoye') tousEnvoyes = false;
        journal.push(
          ecritureJournalCourriel({
            a: a!,
            gabarit: 'rappel_rdv',
            sujet: message.sujet,
            resultat,
            lie: { type: 'rendezVous', id: rdv.id },
          }),
        );
      }
      ecritures.push(...journal);
      if (!tousEnvoyes) {
        bilan.reportes++;
        continue; // Q-15 : un échec n'est pas marqué ; la clé d'idempotence évite les doublons à la reprise
      }
      if (d.visiblePortail !== false) {
        const uids = new Set<string>();
        if (typeof d.beneficiaireUid === 'string' && d.beneficiaireUid) uids.add(d.beneficiaireUid);
        for (const id of dossiers) {
          const u = infos.get(id)?.beneficiaireUid;
          if (u) uids.add(u);
        }
        for (const uid of uids) {
          ecritures.push(
            ecritureNotification({
              destinataireId: uid,
              type: 'rappel_rdv',
              titre: 'Rappel : vous avez un rendez-vous prochainement',
              lien: '/portail/rendez-vous/',
            }),
          );
        }
      }
      ecritures.push({
        type: 'modifier',
        chemin: rdv.chemin,
        champs: {
          'rappels.envoyes': rearme ? s : ajouterAuTableau(...s),
          'rappels.pourDebut': debut,
        },
      });
      bilan.rappels++;
    }
    await valider(fs, ecritures);
    etapes.rappels = { ok: true };
  } catch (e) {
    etapes.rappels = { ok: false, erreur: e };
    bilan.erreurs.push('rappels');
  }

  // --- Rendez-vous à pointer ---------------------------------------------------------------
  try {
    if (rPasses.status === 'rejected') throw rPasses.reason;
    const ecritures: Ecriture[] = [];
    for (const rdv of rPasses.value) {
      const d = rdv.donnees;
      if (!STATUTS_ACTIFS.includes(String(d.statut))) continue;
      if ((d.rappels as { pointageSignale?: unknown } | undefined)?.pointageSignale === true) continue;
      const intervenants = chaines(d.intervenantIds);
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
    etapes.pointage = { ok: true };
  } catch (e) {
    etapes.pointage = { ok: false, erreur: e };
    bilan.erreurs.push('pointage');
  }

  // Q-22 : suivi des étapes (systeme/taches), alerte après échecs répétés ou tâche quotidienne muette.
  await enregistrerEtapes(fs, 'horaire', etapes, new Date(maintenant), { surveillerQuotidienne: true }).catch(
    () => undefined,
  );
  return bilan;
}
