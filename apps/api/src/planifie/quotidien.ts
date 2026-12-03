/**
 * Tâche quotidienne :
 * 1. dossiers `actif` sans contact depuis `inactiviteAlerteJours` → notification `inactivite` au référent
 *    (une fois par période : `alerteInactiviteLe`) ;
 * 2. pièces dont `dateExpiration` approche (`alerteExpirationJours`, idempotent via `alertesEnvoyees`) —
 *    requête de groupe de collections `documents` (compte de service, `allDescendants`) ;
 * 3. consentements expirés (`consentement.expireLe` dépassé) → statut `expire` + notification `consentement` ;
 * 4. recalcul des statistiques ;
 * 5. signalement au(x) superadmin(s) des dossiers clos/archivés dont `conservationJusquau` est dépassé
 *    (JAMAIS de suppression automatique ; nouveau signalement au plus tous les 30 jours) ;
 * 6. purge des compteurs de limitation de débit expirés (`limites.expireLe` dépassé) — la politique TTL
 *    native de Firestore exige la facturation, indisponible sur le palier gratuit.
 *
 * Plafonds par exécution (reprise le lendemain) ; écritures par commits groupés ; chaque étape est isolée.
 */
import type { Env } from '../env';
import { lireConfigs } from '../lib/config';
import {
  ajouterAuTableau,
  enMs,
  HEURE_SERVEUR,
  HorodatageFs,
  type DocFs,
  type Ecriture,
  type Firestore,
} from '../lib/firestore';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { firestoreServeur } from '../lib/services';
import { ajouterJours, dateCivileFuseau, ecartJours } from '../lib/temps';
import { recalculerStatistiques } from '../statistiques/recalcul';

const JOUR = 86_400_000;

export interface OptionsQuotidien {
  maintenant?: Date;
  fs?: Firestore;
  maxInactivite?: number;
  maxExpirations?: number;
  maxConsentements?: number;
  maxConservation?: number;
  maxPurgeLimites?: number;
  statistiques?: boolean;
}

export interface BilanQuotidien {
  inactivite: number;
  expirations: number;
  consentements: number;
  conservation: number;
  limitesPurgees: number;
  statistiques: boolean;
  erreurs: string[];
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
  const bilan: BilanQuotidien = {
    inactivite: 0,
    expirations: 0,
    consentements: 0,
    conservation: 0,
    limitesPurgees: 0,
    statistiques: false,
    erreurs: [],
  };
  const { configs } = await lireConfigs(fs, ['securite', 'organisme']);
  const aujourdhui = dateCivileFuseau(maintenantDate, configs.organisme.fuseauHoraire);

  const etape = async (nom: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      bilan.erreurs.push(nom);
      console.error(
        JSON.stringify({ niveau: 'erreur', tache: 'quotidienne', etape: nom, message: (e as Error).message }),
      );
    }
  };

  // 1. Inactivité -----------------------------------------------------------------------------
  await etape('inactivite', async () => {
    const jours = configs.securite.inactiviteAlerteJours;
    const max = o.maxInactivite ?? 150;
    const actifs = await fs.requete({
      collection: 'dossiers',
      filtres: [['statut', '==', 'actif']],
      champs: [
        'numero',
        'referentId',
        'equipeIds',
        'dernierContactLe',
        'ouvertLe',
        'creeLe',
        'alerteInactiviteLe',
      ],
      limite: 10_000,
    });
    const ecritures: Ecriture[] = [];
    for (const d of actifs) {
      if (bilan.inactivite >= max) break;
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
      champs: ['dateExpiration', 'alertesEnvoyees'],
      limite: 1000,
    });
    const dus: { doc: DocFs; dossierId: string; jours: number; seuils: number[] }[] = [];
    for (const doc of docs) {
      if (dus.length >= max) break;
      const exp = doc.donnees.dateExpiration;
      if (typeof exp !== 'string') continue;
      const jours = ecartJours(aujourdhui, exp);
      const envoyes = nombres(doc.donnees.alertesEnvoyees);
      const s = seuils.filter((j) => jours <= j && !envoyes.includes(j));
      if (s.length > 0) dus.push({ doc, dossierId: doc.chemin.split('/')[1]!, jours, seuils: s });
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
        champs: { alertesEnvoyees: ajouterAuTableau(...x.seuils) },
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
      filtres: [['consentement.expireLe', '<', aujourdhui]],
      champs: ['numero', 'referentId', 'equipeIds', 'consentement'],
      limite: 1000,
    });
    const ecritures: Ecriture[] = [];
    for (const d of expires) {
      if (bilan.consentements >= max) break;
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

  // 4. Statistiques ------------------------------------------------------------------------------
  if (o.statistiques !== false) {
    await etape('statistiques', async () => {
      await recalculerStatistiques(fs, maintenantDate);
      bilan.statistiques = true;
    });
  }

  // 5. Conservation (signalement uniquement) -------------------------------------------------------
  await etape('conservation', async () => {
    const max = o.maxConservation ?? 300;
    const echus = await fs.requete({
      collection: 'dossiers',
      filtres: [['conservationJusquau', '<', aujourdhui]],
      champs: ['statut', 'alerteConservationLe'],
      limite: 2000,
    });
    const aSignaler = echus
      .filter((d) => ['clos', 'archive'].includes(String(d.donnees.statut)))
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

  // 6. Purge des compteurs de limitation expirés -----------------------------------------------
  await etape('limites', async () => {
    const expires = await fs.requete({
      collection: 'limites',
      filtres: [['expireLe', '<', HorodatageFs.depuisMs(maintenant)]],
      champs: ['__name__'],
      limite: o.maxPurgeLimites ?? 400,
    });
    if (expires.length === 0) return;
    await valider(
      fs,
      expires.map((d): Ecriture => ({ type: 'supprimer', chemin: d.chemin })),
    );
    bilan.limitesPurgees = expires.length;
  });

  return bilan;
}
