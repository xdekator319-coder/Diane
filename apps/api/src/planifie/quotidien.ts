/**
 * Tâches quotidiennes, réparties en trois déclencheurs pour tenir dans 50 sous-requêtes chacune (Q-24) :
 *
 * `tacheQuotidienne` (CRON_QUOTIDIEN) :
 * 1. dossiers `actif` sans contact depuis `inactiviteAlerteJours` → notification `inactivite` au référent
 *    (une fois par période : `alerteInactiviteLe`) ; lecture par pages de `PAGE_INACTIVITE` avec curseur de
 *    reprise (`systeme/taches.curseurs.inactivite`, Q-12) : tout le parc est couvert en quelques jours ;
 * 2. pièces dont `dateExpiration` approche (`alerteExpirationJours`) — idempotent via `alertesEnvoyees`,
 *    ré-armé quand la pièce est renouvelée (`alertesPour` ≠ `dateExpiration`, Q-03) — requête de groupe de
 *    collections `documents` (compte de service, `allDescendants`) ;
 * 3. consentements expirés : filtre serveur `consentement.statut == 'valide'` (index, Q-13) → `expire` +
 *    notification `consentement`.
 *
 * `tacheStatistiques` (CRON_STATISTIQUES) : recalcul des statistiques s'il y a eu des modifications (Q-01).
 *
 * `tacheEntretien` (CRON_ENTRETIEN) :
 * 4. signalement au(x) superadmin(s) des dossiers clos/archivés dont `conservationJusquau` est dépassé
 *    (JAMAIS de suppression automatique ; au plus tous les 30 jours ; filtre serveur et curseur, Q-12/Q-13) ;
 * 5. purges (Q-14) : compteurs `limites` expirés (jusqu'à 3 × 400), notifications lues de plus de 90 jours,
 *    journal `courriels` de plus de 30 jours — la politique TTL native exige la facturation ;
 * 6. comptes auto-inscrits abandonnés (S-27 / N-16) : profil `origine: 'auto_inscription'`, bénéficiaire,
 *    sans `dossierId`, créé il y a plus de `DELAI_PURGE_COMPTES_AUTO_INSCRITS_JOURS` jours et qu'aucun dossier
 *    ne référence (`beneficiaireUid`) → compte d'authentification puis profil supprimés, avec une entrée
 *    d'audit. Borné (`MAX_COMPTES_PURGES` par exécution), page de `PAGE_COMPTES_AUTO_INSCRITS` profils avec
 *    curseur de reprise (`systeme/taches.curseurs.comptesAutoInscrits`).
 *
 * Chaque étape est isolée et consignée dans `systeme/taches` (Q-22, `suivi.ts`).
 * Coût estimé (Q-24) : quotidienne ≈ 12 sous-requêtes, entretien ≈ 12, statistiques ≈ 40 ; le CPU est dominé
 * par le décodage JSON (≈ 1 ms par 100 documents) : < 10 ms par exécution aux plafonds par défaut.
 */
import type { Env } from '../env';
import { ecritureAudit } from '../lib/audit';
import { lireConfigs } from '../lib/config';
import {
  ajouterAuTableau,
  enMs,
  ErreurFirestore,
  HEURE_SERVEUR,
  HorodatageFs,
  type DocFs,
  type Ecriture,
  type Firestore,
  type Requete,
} from '../lib/firestore';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { ErreurIdentite } from '../lib/identite';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { ajouterJours, dateCivileFuseau, ecartJours } from '../lib/temps';
import { recalculerStatistiques } from '../statistiques/recalcul';
import { curseur, enregistrerEtapes, lireSuivi, type ResultatEtape } from './suivi';

const JOUR = 86_400_000;
/** Dossiers actifs examinés par exécution (inactivité). */
export const PAGE_INACTIVITE = 300;
/** Dossiers échus examinés par exécution (conservation). */
export const PAGE_CONSERVATION = 300;
/** Âge des notifications lues purgées (jours). */
export const PURGE_NOTIFICATIONS_JOURS = 90;
/** Âge du journal des courriels purgé (jours). */
export const PURGE_COURRIELS_JOURS = 30;
/** Âge (jours) au-delà duquel un compte auto-inscrit sans dossier est supprimé (S-27 / N-16). */
export const DELAI_PURGE_COMPTES_AUTO_INSCRITS_JOURS = 30;
/** Profils auto-inscrits examinés par exécution. */
export const PAGE_COMPTES_AUTO_INSCRITS = 100;
/** Comptes supprimés au plus par exécution (une sous-requête Identity Platform + un commit chacun). */
export const MAX_COMPTES_PURGES = 10;
/** Candidats vérifiés au plus par exécution (une requête `in` sur les dossiers : 30 valeurs au plus). */
const CANDIDATS_COMPTES_PURGES = 30;

export interface OptionsQuotidien {
  maintenant?: Date;
  fs?: Firestore;
  maxInactivite?: number;
  maxExpirations?: number;
  maxConsentements?: number;
  maxConservation?: number;
  maxPurgeLimites?: number;
  maxComptesPurges?: number;
}

export interface BilanQuotidien {
  inactivite: number;
  expirations: number;
  consentements: number;
  conservation: number;
  limitesPurgees: number;
  notificationsPurgees: number;
  courrielsPurges: number;
  comptesPurges: number;
  statistiques: boolean;
  erreurs: string[];
}

function bilanVide(): BilanQuotidien {
  return {
    inactivite: 0,
    expirations: 0,
    consentements: 0,
    conservation: 0,
    limitesPurgees: 0,
    notificationsPurgees: 0,
    courrielsPurges: 0,
    comptesPurges: 0,
    statistiques: false,
    erreurs: [],
  };
}

/** Exécute une étape isolée et consigne son résultat. */
function executeur(bilan: BilanQuotidien, etapes: Record<string, ResultatEtape>) {
  return async (nom: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
      etapes[nom] = { ok: true };
    } catch (e) {
      bilan.erreurs.push(nom);
      etapes[nom] = { ok: false, erreur: e };
    }
  };
}

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const nombres = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];

/** Destinataire des alertes d'un dossier : le référent, à défaut le premier membre de l'équipe. */
function responsable(d: DocFs): string | null {
  const ref = d.donnees.referentId;
  if (typeof ref === 'string' && ref) return ref;
  return chaines(d.donnees.equipeIds)[0] ?? null;
}

async function valider(fs: Firestore, ecritures: Ecriture[]): Promise<void> {
  for (let i = 0; i < ecritures.length; i += 500) await fs.ecrireLot(ecritures.slice(i, i + 500));
}

export async function tacheQuotidienne(env: Env, o: OptionsQuotidien = {}): Promise<BilanQuotidien> {
  const maintenantDate = o.maintenant ?? new Date();
  const maintenant = maintenantDate.getTime();
  const fs = o.fs ?? firestoreServeur(env);
  const bilan = bilanVide();
  const etapes: Record<string, ResultatEtape> = {};
  const curseurs: Record<string, unknown> = {};
  const [{ configs }, suivi] = await Promise.all([lireConfigs(fs, ['securite', 'organisme']), lireSuivi(fs)]);
  const aujourdhui = dateCivileFuseau(maintenantDate, configs.organisme.fuseauHoraire);
  const etape = executeur(bilan, etapes);

  // 1. Inactivité -----------------------------------------------------------------------------
  await etape('inactivite', async () => {
    const jours = configs.securite.inactiviteAlerteJours;
    const max = o.maxInactivite ?? 150;
    const depuis = curseur(suivi, 'inactivite');
    const actifs = await fs.requete({
      collection: 'dossiers',
      filtres: [['statut', '==', 'actif']],
      tri: [{ champ: '__name__' }],
      ...(typeof depuis === 'string' && depuis ? { apres: [`dossiers/${depuis}`] } : {}),
      champs: [
        'numero',
        'referentId',
        'equipeIds',
        'dernierContactLe',
        'ouvertLe',
        'creeLe',
        'alerteInactiviteLe',
      ],
      limite: PAGE_INACTIVITE,
    });
    const ecritures: Ecriture[] = [];
    let dernierExamine: string | null = null;
    for (const d of actifs) {
      if (bilan.inactivite >= max) break;
      dernierExamine = d.id;
      const x = d.donnees;
      const dernier = enMs(x.dernierContactLe) ?? enMs(x.ouvertLe) ?? enMs(x.creeLe);
      if (dernier === null || maintenant - dernier < jours * JOUR) continue;
      const precedente = enMs(x.alerteInactiviteLe);
      if (precedente !== null && precedente > dernier && maintenant - precedente < jours * JOUR) continue;
      const dest = responsable(d);
      if (!dest) continue;
      const nbJours = Math.floor((maintenant - dernier) / JOUR);
      ecritures.push(
        ecritureNotification({
          destinataireId: dest,
          type: 'inactivite',
          titre: `Aucun contact depuis ${nbJours} jours (${String(x.numero ?? '')})`,
          lien: lienDossier(d.id),
          dossierId: d.id,
        }),
        { type: 'modifier', chemin: d.chemin, champs: { alerteInactiviteLe: HEURE_SERVEUR } },
      );
      bilan.inactivite++;
    }
    await valider(fs, ecritures);
    // Page incomplète et plafond non atteint : tour terminé ; sinon reprise après le dernier dossier examiné.
    const tourTermine = actifs.length < PAGE_INACTIVITE && bilan.inactivite < max;
    curseurs.inactivite = tourTermine ? null : dernierExamine;
  });

  // 2. Expiration des pièces --------------------------------------------------------------------
  await etape('expirations', async () => {
    const seuils = [...new Set(configs.securite.alerteExpirationJours.filter((j) => j > 0))];
    if (seuils.length === 0) return;
    const max = o.maxExpirations ?? 100;
    const docs = await fs.requete({
      collection: 'documents',
      tousDescendants: true,
      filtres: [
        ['dateExpiration', '>=', aujourdhui],
        ['dateExpiration', '<=', ajouterJours(aujourdhui, Math.max(...seuils))],
      ],
      champs: ['dateExpiration', 'alertesEnvoyees', 'alertesPour'],
      limite: 1000,
    });
    const dus: {
      doc: DocFs;
      dossierId: string;
      jours: number;
      seuils: number[];
      exp: string;
      rearme: boolean;
    }[] = [];
    for (const doc of docs) {
      if (dus.length >= max) break;
      const exp = doc.donnees.dateExpiration;
      if (typeof exp !== 'string') continue;
      const jours = ecartJours(aujourdhui, exp);
      // Q-03 : pièce renouvelée (nouvelle date d'expiration) → alertes ré-armées.
      const pour = doc.donnees.alertesPour;
      const rearme = typeof pour === 'string' && pour !== exp;
      const envoyes = rearme ? [] : nombres(doc.donnees.alertesEnvoyees);
      const s = seuils.filter((j) => jours <= j && !envoyes.includes(j));
      if (s.length > 0)
        dus.push({ doc, dossierId: doc.chemin.split('/')[1]!, jours, seuils: s, exp, rearme });
    }
    if (dus.length === 0) return;
    const dossiers = await fs.lireLot([...new Set(dus.map((x) => `dossiers/${x.dossierId}`))]);
    const ecritures: Ecriture[] = [];
    for (const x of dus) {
      const dossier = dossiers.get(`dossiers/${x.dossierId}`);
      const dest = dossier ? responsable(dossier) : null;
      if (dest && dossier) {
        ecritures.push(
          ecritureNotification({
            destinataireId: dest,
            type: 'echeance_document',
            titre: `Une pièce du dossier ${String(dossier.donnees.numero ?? '')} expire ${
              x.jours <= 0 ? 'aujourd’hui' : `dans ${x.jours} jour${x.jours > 1 ? 's' : ''}`
            }`,
            lien: lienDossier(x.dossierId, 'documents'),
            dossierId: x.dossierId,
          }),
        );
      }
      ecritures.push({
        type: 'modifier',
        chemin: x.doc.chemin,
        champs: {
          alertesEnvoyees: x.rearme ? x.seuils : ajouterAuTableau(...x.seuils),
          alertesPour: x.exp,
        },
      });
      bilan.expirations++;
    }
    await valider(fs, ecritures);
  });

  // 3. Consentements expirés ------------------------------------------------------------------
  await etape('consentements', async () => {
    const max = o.maxConsentements ?? 200;
    const expires = await fs.requete({
      collection: 'dossiers',
      filtres: [
        ['consentement.statut', '==', 'valide'],
        ['consentement.expireLe', '<', aujourdhui],
      ],
      champs: ['numero', 'referentId', 'equipeIds', 'consentement'],
      limite: max,
    });
    const ecritures: Ecriture[] = [];
    for (const d of expires) {
      if ((d.donnees.consentement as { statut?: unknown } | undefined)?.statut !== 'valide') continue;
      ecritures.push({ type: 'modifier', chemin: d.chemin, champs: { 'consentement.statut': 'expire' } });
      const dest = responsable(d);
      if (dest) {
        ecritures.push(
          ecritureNotification({
            destinataireId: dest,
            type: 'consentement',
            titre: `Consentement expiré (${String(d.donnees.numero ?? '')})`,
            corps: 'Le consentement doit être renouvelé avant tout nouveau partage d’informations.',
            lien: lienDossier(d.id, 'consentement'),
            dossierId: d.id,
          }),
        );
      }
      bilan.consentements++;
    }
    await valider(fs, ecritures);
  });

  await enregistrerEtapes(fs, 'quotidienne', etapes, maintenantDate, { suivi, curseurs }).catch(
    () => undefined,
  );
  return bilan;
}

/** Recalcul des statistiques (déclencheur dédié : jusqu'à ≈ 40 sous-requêtes, Q-01 / Q-24). */
export async function tacheStatistiques(env: Env, o: OptionsQuotidien = {}): Promise<BilanQuotidien> {
  const maintenantDate = o.maintenant ?? new Date();
  const fs = o.fs ?? firestoreServeur(env);
  const bilan = bilanVide();
  const etapes: Record<string, ResultatEtape> = {};
  await executeur(bilan, etapes)('statistiques', async () => {
    bilan.statistiques = (await recalculerStatistiques(fs, maintenantDate)).recalcule;
  });
  await enregistrerEtapes(fs, 'statistiques', etapes, maintenantDate).catch(() => undefined);
  return bilan;
}

/** Conservation (signalement uniquement) et purges (Q-14). */
export async function tacheEntretien(env: Env, o: OptionsQuotidien = {}): Promise<BilanQuotidien> {
  const maintenantDate = o.maintenant ?? new Date();
  const maintenant = maintenantDate.getTime();
  const fs = o.fs ?? firestoreServeur(env);
  const bilan = bilanVide();
  const etapes: Record<string, ResultatEtape> = {};
  const curseurs: Record<string, unknown> = {};
  const [{ configs }, suivi] = await Promise.all([lireConfigs(fs, ['organisme']), lireSuivi(fs)]);
  const aujourdhui = dateCivileFuseau(maintenantDate, configs.organisme.fuseauHoraire);
  const etape = executeur(bilan, etapes);

  // 4. Conservation (signalement uniquement) -------------------------------------------------------
  await etape('conservation', async () => {
    const max = o.maxConservation ?? 300;
    const depuis = curseur(suivi, 'conservation');
    const echus = await fs.requete({
      collection: 'dossiers',
      filtres: [
        ['statut', 'in', ['clos', 'archive']],
        ['conservationJusquau', '<', aujourdhui],
      ],
      tri: [{ champ: 'conservationJusquau' }, { champ: '__name__' }],
      ...(Array.isArray(depuis) && depuis.length === 2
        ? { apres: [String(depuis[0]), `dossiers/${String(depuis[1])}`] }
        : {}),
      champs: ['statut', 'conservationJusquau', 'alerteConservationLe'],
      limite: PAGE_CONSERVATION,
    });
    const fin = echus.at(-1);
    curseurs.conservation =
      echus.length < PAGE_CONSERVATION || !fin ? null : [String(fin.donnees.conservationJusquau), fin.id];
    const aSignaler = echus
      .filter((d) => {
        const p = enMs(d.donnees.alerteConservationLe);
        return p === null || maintenant - p > 30 * JOUR;
      })
      .slice(0, max);
    if (aSignaler.length === 0) return;
    const superadmins = await fs.requete({
      collection: 'utilisateurs',
      filtres: [['role', '==', 'superadmin']],
      champs: ['actif'],
      limite: 50,
    });
    const ecritures: Ecriture[] = [];
    for (const s of superadmins) {
      if (s.donnees.actif !== true) continue;
      ecritures.push(
        ecritureNotification({
          destinataireId: s.id,
          type: 'systeme',
          titre: `${aSignaler.length} dossier(s) ont dépassé leur durée de conservation`,
          corps:
            'Vérifiez-les dans l’écran de conformité. Aucune suppression n’est effectuée automatiquement.',
          lien: '/admin/conformite/',
        }),
      );
    }
    for (const d of aSignaler) {
      ecritures.push({ type: 'modifier', chemin: d.chemin, champs: { alerteConservationLe: HEURE_SERVEUR } });
    }
    bilan.conservation = aSignaler.length;
    await valider(fs, ecritures);
  });

  // 5. Purges (Q-14) ---------------------------------------------------------------------------------
  const purger = async (q: Requete, passes: number): Promise<number> => {
    let total = 0;
    for (let p = 0; p < passes; p++) {
      const lot = await fs.requete({ ...q, champs: ['__name__'] });
      if (lot.length > 0) {
        await fs.ecrireLotNonAtomique(lot.map((d): Ecriture => ({ type: 'supprimer', chemin: d.chemin })));
      }
      total += lot.length;
      if (lot.length < (q.limite ?? 0)) break;
    }
    return total;
  };
  await etape('limites', async () => {
    bilan.limitesPurgees = await purger(
      {
        collection: 'limites',
        filtres: [['expireLe', '<', HorodatageFs.depuisMs(maintenant)]],
        limite: o.maxPurgeLimites ?? 400,
      },
      3,
    );
  });
  await etape('notifications', async () => {
    bilan.notificationsPurgees = await purger(
      {
        collection: 'notifications',
        filtres: [
          ['lu', '==', true],
          ['creeLe', '<', HorodatageFs.depuisMs(maintenant - PURGE_NOTIFICATIONS_JOURS * JOUR)],
        ],
        limite: 400,
      },
      1,
    );
  });
  await etape('courriels', async () => {
    bilan.courrielsPurges = await purger(
      {
        collection: 'courriels',
        filtres: [['creeLe', '<', HorodatageFs.depuisMs(maintenant - PURGE_COURRIELS_JOURS * JOUR)]],
        limite: 400,
      },
      1,
    );
  });

  // 6. Comptes auto-inscrits sans dossier (S-27 / N-16) ------------------------------------------------
  await etape('comptesAutoInscrits', async () => {
    const max = o.maxComptesPurges ?? MAX_COMPTES_PURGES;
    const depuis = curseur(suivi, 'comptesAutoInscrits');
    const reprise = typeof depuis === 'string' && depuis ? depuis : null;
    // Égalité + tri sur le nom : index simple, aucun index composite requis.
    const page = await fs.requete({
      collection: 'utilisateurs',
      filtres: [['origine', '==', 'auto_inscription']],
      tri: [{ champ: '__name__' }],
      ...(reprise ? { apres: [`utilisateurs/${reprise}`] } : {}),
      champs: ['role', 'dossierId', 'creeLe'],
      limite: PAGE_COMPTES_AUTO_INSCRITS,
    });
    const seuil = maintenant - DELAI_PURGE_COMPTES_AUTO_INSCRITS_JOURS * JOUR;
    const candidats: DocFs[] = [];
    let dernierExamine: string | null = null;
    let pageEntiere = true;
    for (const p of page) {
      if (candidats.length >= CANDIDATS_COMPTES_PURGES) {
        pageEntiere = false;
        break;
      }
      dernierExamine = p.id;
      const creeLe = enMs(p.donnees.creeLe);
      // Prudence : rôle autre que bénéficiaire, dossier renseigné (même invalide) ou date absente → conservé.
      if (p.donnees.role !== 'beneficiaire' || p.donnees.dossierId != null) continue;
      if (creeLe === null || creeLe > seuil) continue;
      candidats.push(p);
    }
    const lies = new Set<string>();
    if (candidats.length > 0) {
      const dossiers = await fs.requete({
        collection: 'dossiers',
        filtres: [['beneficiaireUid', 'in', candidats.map((p) => p.id)]],
        champs: ['beneficiaireUid'],
        limite: 100,
      });
      for (const d of dossiers) lies.add(String(d.donnees.beneficiaireUid));
    }
    const idt = identiteServeur(env);
    let dernierTraite: string | null = null;
    let interrompu = false;
    for (const p of candidats) {
      if (!lies.has(p.id)) {
        if (bilan.comptesPurges >= max) {
          interrompu = true;
          break;
        }
        // Compte d'authentification d'abord : un échec ensuite laisse un profil que l'exécution suivante
        // retrouve et termine (compte déjà absent toléré) ; jamais un compte sans profil introuvable.
        try {
          await idt.supprimer(p.id);
        } catch (e) {
          if (!(e instanceof ErreurIdentite && e.code === 'USER_NOT_FOUND')) throw e;
        }
        try {
          await fs.ecrireLot([
            // Précondition : un profil modifié entre-temps (pré-demande en cours) n'est pas supprimé.
            { type: 'supprimer', chemin: p.chemin, precondition: { majLe: p.majLe } },
            ecritureAudit({
              acteur: { uid: 'systeme', role: 'superadmin', nom: 'automatique', prenom: 'Tâche' },
              action: 'suppression',
              cible: { type: 'utilisateur', id: p.id },
              details: `Compte du portail auto-inscrit sans dossier depuis plus de ${DELAI_PURGE_COMPTES_AUTO_INSCRITS_JOURS} jours supprimé (compte et profil)`,
            }),
          ]);
          bilan.comptesPurges++;
        } catch (e) {
          if (!(e instanceof ErreurFirestore && e.estConflit)) throw e;
        }
      }
      dernierTraite = p.id;
    }
    // Plafond atteint : reprise juste après le dernier candidat traité ; page examinée en entier et
    // incomplète : tour terminé ; sinon reprise après le dernier profil examiné.
    curseurs.comptesAutoInscrits = interrompu
      ? (dernierTraite ?? reprise)
      : pageEntiere && page.length < PAGE_COMPTES_AUTO_INSCRITS
        ? null
        : dernierExamine;
  });

  await enregistrerEtapes(fs, 'entretien', etapes, maintenantDate, { suivi, curseurs }).catch(
    () => undefined,
  );
  return bilan;
}
