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
 *    notification `consentement` ;
 * 3 bis. comptes bénéficiaires suspects (T-02) : profils `role == 'beneficiaire'` actifs, par pages de
 *    `PAGE_COMPTES_BENEFICIAIRES` (tri `__name__`, index simple) avec curseur de reprise
 *    (`systeme/taches.curseurs.comptesBeneficiaires`), comptes lus par lot (`Identite.lireLot`) ; adresse du
 *    compte différente de celle du profil, ou non vérifiée avec un dossier lié → `neutraliserCompteSuspect`
 *    (profil inactif, compte désactivé, journal, référent prévenu), au plus `MAX_COMPTES_NEUTRALISES` ; profil
 *    sans compte : rien n'est supprimé, compté dans le bilan (`comptesAbsents`) ;
 * 3 ter. rattrapage des refus de pré-dossiers (T-06) : dossiers `refuse` modifiés depuis moins de
 *    `FENETRE_RATTRAPAGE_REFUS_JOURS` jours (index `statut` + `modifieLe`), au plus `MAX_REFUS_RATTRAPES` ;
 *    leurs rendez-vous actifs et à venir (index `dossierId` + `debut`) annulés, créneaux libérés, intervenants
 *    prévenus (`ecrituresAnnulationReservations`), journal par dossier.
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
 *    ne référence (`beneficiaireUid`) → profil puis compte d'authentification supprimés (R-08), avec une entrée
 *    d'audit. T-06 : de même pour un compte dont le dossier désigné n'existe plus, ou dont le seul dossier est
 *    un pré-dossier refusé depuis plus de `DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS` jours (dossier détaché avec
 *    précondition, contenus saisis en ligne neutralisés comme au retrait de l'accès, T-03).
 *    Borné (`MAX_COMPTES_PURGES` par exécution), page de `PAGE_COMPTES_AUTO_INSCRITS` profils avec
 *    curseur de reprise (`systeme/taches.curseurs.comptesAutoInscrits`).
 *
 * Chaque étape est isolée et consignée dans `systeme/taches` (Q-22, `suivi.ts`).
 * Coût estimé (Q-24) : quotidienne ≈ 12 sous-requêtes + T-02 (2 + 3 par compte neutralisé, ≤ 17) + T-06
 * (≤ 4 + commits), entretien ≈ 12 + purge (≤ 3 + 3 par compte purgé, ≤ 33), statistiques ≈ 40 ; le CPU est dominé
 * par le décodage JSON (≈ 1 ms par 100 documents) : < 10 ms par exécution aux plafonds par défaut.
 */
import type { Env } from '../env';
import { ecritureAudit } from '../lib/audit';
import {
  ACTEUR_SYSTEME,
  ecrituresAnnulationReservations,
  motifCompteSuspect,
  neutralisationPreDossier,
  neutraliserCompteSuspect,
  STATUTS_RDV_ACTIFS,
  supprimerCompteAuth,
  validerParLots,
} from '../lib/comptes-portail';
import { dossierDepuisDoc } from '../lib/dossiers';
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
/**
 * T-06 : âge (jours, depuis la dernière modification du dossier, c'est-à-dire le refus) au-delà duquel le compte
 * auto-inscrit dont le seul dossier est un pré-dossier refusé est purgé.
 */
export const DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS = 30;
/** T-06 : fenêtre (jours) du rattrapage des refus de pré-dossiers (index `statut` + `modifieLe`). */
export const FENETRE_RATTRAPAGE_REFUS_JOURS = 3;
/** T-06 : dossiers refusés examinés au plus par exécution (une requête `in` : 30 valeurs au plus). */
export const MAX_REFUS_RATTRAPES = 30;
/** T-06 : rendez-vous à venir lus au plus par exécution pour ces dossiers (le reste au passage suivant). */
const MAX_RDV_REFUS = 300;
/** T-02 : profils bénéficiaires examinés par exécution (une lecture groupée des comptes par 100). */
export const PAGE_COMPTES_BENEFICIAIRES = 100;
/** T-02 : comptes neutralisés au plus par exécution (lecture du dossier, commit, désactivation : 3 chacun). */
export const MAX_COMPTES_NEUTRALISES = 5;

export interface OptionsQuotidien {
  maintenant?: Date;
  fs?: Firestore;
  maxInactivite?: number;
  maxExpirations?: number;
  maxConsentements?: number;
  maxConservation?: number;
  maxPurgeLimites?: number;
  maxComptesPurges?: number;
  maxComptesNeutralises?: number;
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
  /** T-02 : comptes bénéficiaires neutralisés (adresse discordante ou non vérifiée avec un dossier lié). */
  comptesNeutralises: number;
  /** T-02 : profils bénéficiaires sans compte d'authentification (rien n'est supprimé). */
  comptesAbsents: number;
  /** T-06 : rendez-vous à venir de pré-dossiers refusés annulés par le rattrapage. */
  rendezVousRefusAnnules: number;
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
    comptesNeutralises: 0,
    comptesAbsents: 0,
    rendezVousRefusAnnules: 0,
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

  // 3 bis. Comptes bénéficiaires suspects (T-02) ------------------------------------------------
  await etape('comptesBeneficiaires', async () => {
    const max = o.maxComptesNeutralises ?? MAX_COMPTES_NEUTRALISES;
    const depuis = curseur(suivi, 'comptesBeneficiaires');
    const reprise = typeof depuis === 'string' && depuis ? depuis : null;
    // Égalité + tri sur le nom : index simple, aucun index composite requis.
    const page = await fs.requete({
      collection: 'utilisateurs',
      filtres: [['role', '==', 'beneficiaire']],
      tri: [{ champ: '__name__' }],
      ...(reprise ? { apres: [`utilisateurs/${reprise}`] } : {}),
      champs: ['role', 'actif', 'courriel', 'dossierId'],
      limite: PAGE_COMPTES_BENEFICIAIRES,
    });
    const actifs = page.filter((p) => p.donnees.role === 'beneficiaire' && p.donnees.actif === true);
    const idt = identiteServeur(env);
    const comptes = actifs.length > 0 ? await idt.lireLot(actifs.map((p) => p.id)) : new Map();
    let dernierTraite: string | null = null;
    let interrompu = false;
    for (const p of page) {
      if (actifs.includes(p)) {
        const compte = comptes.get(p.id);
        if (!compte) {
          // Profil sans compte d'authentification : il n'ouvre rien ; rien n'est supprimé ici.
          bilan.comptesAbsents++;
        } else {
          const motif = motifCompteSuspect(
            { courriel: p.donnees.courriel, dossierId: p.donnees.dossierId },
            compte,
          );
          if (motif) {
            if (bilan.comptesNeutralises >= max) {
              interrompu = true;
              break;
            }
            // La projection suffit : la précondition porte sur l'horodatage du document entier.
            if (await neutraliserCompteSuspect(fs, idt, p, motif, 'tache')) bilan.comptesNeutralises++;
          }
        }
      }
      dernierTraite = p.id;
    }
    // Plafond atteint : reprise sur le profil non traité ; page incomplète : tour terminé.
    curseurs.comptesBeneficiaires = interrompu
      ? (dernierTraite ?? reprise)
      : page.length < PAGE_COMPTES_BENEFICIAIRES
        ? null
        : dernierTraite;
  });

  // 3 ter. Rattrapage des refus de pré-dossiers (T-06) -------------------------------------------
  // Le refus est une écriture du client (hors ligne possible) qui annule lui-même les rendez-vous à venir ;
  // si cette annulation a manqué, elle est faite ici : rendez-vous actifs et à venir des dossiers refusés
  // depuis moins de FENETRE_RATTRAPAGE_REFUS_JOURS jours annulés, créneaux libérés, intervenants prévenus.
  await etape('refusRattrapage', async () => {
    const refuses = await fs.requete({
      collection: 'dossiers',
      filtres: [
        ['statut', '==', 'refuse'],
        ['modifieLe', '>=', HorodatageFs.depuisMs(maintenant - FENETRE_RATTRAPAGE_REFUS_JOURS * JOUR)],
      ],
      // Tri décroissant explicite : seul l'index (`statut`, `modifieLe` décroissant) existe ; sans ce tri, la
      // production refuse la requête (index manquant), ce que ni l'émulateur ni le simulateur ne signalent.
      tri: [{ champ: 'modifieLe', sens: 'desc' }],
      champs: ['statut', 'numero'],
      limite: MAX_REFUS_RATTRAPES,
    });
    const ids = refuses.filter((d) => d.donnees.statut === 'refuse').map((d) => d.id);
    if (ids.length === 0) return;
    // Index composite (`dossierId`, `debut`) : égalité multiple (`in`) et plage sur `debut`.
    const aVenir = await fs.requete({
      collection: 'rendezVous',
      filtres: [
        ['dossierId', 'in', ids],
        ['debut', '>=', HorodatageFs.depuisMs(maintenant)],
      ],
      tri: [{ champ: 'debut' }],
      limite: MAX_RDV_REFUS,
    });
    const annules = aVenir.filter((r) => STATUTS_RDV_ACTIFS.includes(String(r.donnees.statut)));
    if (annules.length === 0) return;
    const ecritures = await ecrituresAnnulationReservations(fs, annules, {
      acteurUid: ACTEUR_SYSTEME.uid,
      titre: 'Rendez-vous annulé : pré-dossier refusé',
      corps: 'Le pré-dossier a été refusé : le rendez-vous a été annulé et son créneau libéré.',
    });
    const parDossier = new Map<string, number>();
    for (const r of annules) {
      const id = String(r.donnees.dossierId);
      parDossier.set(id, (parDossier.get(id) ?? 0) + 1);
    }
    for (const [id, n] of parDossier) {
      ecritures.push(
        ecritureAudit({
          acteur: ACTEUR_SYSTEME,
          action: 'modification',
          cible: { type: 'dossier', id, dossierId: id },
          details: `Rattrapage du refus du pré-dossier : ${n} rendez-vous à venir annulé(s), créneau(x) libéré(s)`,
        }),
      );
    }
    await valider(fs, ecritures);
    bilan.rendezVousRefusAnnules = annules.length;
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

  // 6. Comptes auto-inscrits sans dossier (S-27 / N-16 ; T-06) ------------------------------------------------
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
      // Prudence : rôle autre que bénéficiaire, dossier renseigné mais invalide ou date absente → conservé.
      const dossierId = p.donnees.dossierId;
      if (p.donnees.role !== 'beneficiaire') continue;
      if (dossierId != null && (typeof dossierId !== 'string' || !dossierId)) continue;
      if (creeLe === null || creeLe > seuil) continue;
      candidats.push(p);
    }
    // Dossiers qui référencent les candidats (`beneficiaireUid`) ; page pleine : tous tenus pour liés (prudence).
    const lies = new Map<string, string[]>();
    let incertain = false;
    if (candidats.length > 0) {
      const dossiers = await fs.requete({
        collection: 'dossiers',
        filtres: [['beneficiaireUid', 'in', candidats.map((p) => p.id)]],
        champs: ['beneficiaireUid'],
        limite: 100,
      });
      incertain = dossiers.length >= 100;
      for (const d of dossiers) {
        const uid = String(d.donnees.beneficiaireUid);
        lies.set(uid, [...(lies.get(uid) ?? []), d.id]);
      }
    }
    // T-06 : dossier désigné par le profil (une lecture groupée) : disparu, ou pré-dossier refusé depuis plus de
    // DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS jours → le compte est purgé comme un compte sans dossier.
    const avecDossier = candidats.filter((p) => typeof p.donnees.dossierId === 'string');
    const dossiersProfils =
      avecDossier.length > 0
        ? await fs.lireLot(avecDossier.map((p) => `dossiers/${String(p.donnees.dossierId)}`))
        : new Map<string, DocFs | null>();
    const seuilRefus = maintenant - DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS * JOUR;
    const idt = identiteServeur(env);
    let dernierTraite: string | null = null;
    let interrompu = false;
    for (const p of candidats) {
      const dossierId = typeof p.donnees.dossierId === 'string' ? p.donnees.dossierId : null;
      const doc = dossierId ? (dossiersProfils.get(`dossiers/${dossierId}`) ?? null) : null;
      const autresLies = (lies.get(p.id) ?? []).filter((id) => !doc || id !== doc.id);
      const refuseAncien =
        !!doc && doc.donnees.statut === 'refuse' && (enMs(doc.donnees.modifieLe) ?? Infinity) <= seuilRefus;
      const purgeable =
        !incertain && autresLies.length === 0 && (dossierId === null || doc === null || refuseAncien);
      if (purgeable) {
        if (bilan.comptesPurges >= max) {
          interrompu = true;
          break;
        }
        // Profil d'abord (R-08), avec précondition : un profil modifié entre-temps (pré-demande en cours)
        // n'est pas supprimé, et son compte non plus. Le compte d'authentification ensuite : un échec laisse
        // un compte sans profil, qui n'ouvre plus rien ; jamais un profil (ni un pré-dossier) sans compte.
        const principales: Ecriture[] = [
          { type: 'supprimer', chemin: p.chemin, precondition: { majLe: p.majLe } },
        ];
        let suite: Ecriture[] = [];
        let motif = `sans dossier depuis plus de ${DELAI_PURGE_COMPTES_AUTO_INSCRITS_JOURS} jours`;
        if (dossierId && !doc) motif = 'dont le dossier n’existe plus';
        if (doc) {
          motif = `dont le seul dossier est un pré-dossier refusé depuis plus de ${DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS} jours`;
          const dossier = dossierDepuisDoc(doc);
          if (dossier.beneficiaireUid === p.id) {
            // Dossier détaché ; contenus saisis en ligne neutralisés (T-03), comme au retrait de l'accès.
            const n = await neutralisationPreDossier(fs, dossier, p.id, ACTEUR_SYSTEME.uid);
            principales.push({
              type: 'modifier',
              chemin: doc.chemin,
              champs: {
                beneficiaireUid: null,
                ...n.champsDossier,
                modifieLe: HEURE_SERVEUR,
                modifiePar: ACTEUR_SYSTEME.uid,
              },
              precondition: { majLe: doc.majLe },
            });
            suite = n.ecrituresPieces;
          }
        }
        principales.push(
          ecritureAudit({
            acteur: ACTEUR_SYSTEME,
            action: 'suppression',
            cible: { type: 'utilisateur', id: p.id, ...(doc ? { dossierId: doc.id } : {}) },
            details: `Compte du portail auto-inscrit ${motif} supprimé (profil puis compte)${
              doc ? ' ; dossier détaché' : ''
            }`,
          }),
        );
        try {
          await validerParLots(fs, principales, suite);
        } catch (e) {
          if (!(e instanceof ErreurFirestore && e.estConflit)) throw e;
          dernierTraite = p.id;
          continue;
        }
        await supprimerCompteAuth(idt, p.id);
        bilan.comptesPurges++;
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
