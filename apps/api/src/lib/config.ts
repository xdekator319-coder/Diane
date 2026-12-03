/**
 * Lecture des documents `config/*` avec les valeurs par défaut du contrat (une seule sous-requête).
 */
import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
  MODULES_PORTAIL,
  type ConfigAriSaisie,
  type ConfigOrganismeSaisie,
  type ConfigPortailSaisie,
  type ConfigSecuriteSaisie,
  type NomConfig,
} from '@diane/shared';

import type { DocFs, Firestore, TransactionFs } from './firestore';

export interface Configs {
  portail: ConfigPortailSaisie;
  securite: ConfigSecuriteSaisie;
  organisme: ConfigOrganismeSaisie;
  ari: ConfigAriSaisie;
}

export const cheminConfig = (nom: NomConfig): string => `config/${nom}`;

function objet(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function fusionnerPortail(brut: unknown): ConfigPortailSaisie {
  const modules = objet(objet(brut).modules);
  const res = structuredClone(DEFAUT_CONFIG_PORTAIL) as ConfigPortailSaisie;
  for (const m of MODULES_PORTAIL) {
    const v = objet(modules[m]);
    if (typeof v.actif === 'boolean') res.modules[m].actif = v.actif;
  }
  const ai = objet(modules.autoInscription);
  if (Array.isArray(ai.domaines)) res.modules.autoInscription.domaines = ai.domaines as never;
  if (typeof ai.quotaMensuel === 'number' || ai.quotaMensuel === null) {
    res.modules.autoInscription.quotaMensuel = ai.quotaMensuel;
  }
  return res;
}

export function fusionnerSecurite(brut: unknown): ConfigSecuriteSaisie {
  const o = objet(brut);
  const d = DEFAUT_CONFIG_SECURITE;
  const nombres = (v: unknown, defaut: number[]): number[] =>
    Array.isArray(v) && v.every((x) => typeof x === 'number') ? (v as number[]) : defaut;
  return {
    mfaObligatoire: typeof o.mfaObligatoire === 'boolean' ? o.mfaObligatoire : d.mfaObligatoire,
    partageEquipeBase: typeof o.partageEquipeBase === 'boolean' ? o.partageEquipeBase : d.partageEquipeBase,
    verrouillageInactiviteMin:
      typeof o.verrouillageInactiviteMin === 'number'
        ? o.verrouillageInactiviteMin
        : d.verrouillageInactiviteMin,
    inactiviteAlerteJours:
      typeof o.inactiviteAlerteJours === 'number' ? o.inactiviteAlerteJours : d.inactiviteAlerteJours,
    rappelsHeures: nombres(o.rappelsHeures, d.rappelsHeures),
    alerteExpirationJours: nombres(o.alerteExpirationJours, d.alerteExpirationJours),
    conservationAnnees:
      typeof o.conservationAnnees === 'number' ? o.conservationAnnees : d.conservationAnnees,
  };
}

export function fusionnerOrganisme(brut: unknown): ConfigOrganismeSaisie {
  const o = objet(brut);
  const s = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
  return {
    nom: s(o.nom) ?? DEFAUT_CONFIG_ORGANISME.nom,
    courriel: s(o.courriel),
    telephone: s(o.telephone),
    adresse: s(o.adresse),
    fuseauHoraire: s(o.fuseauHoraire) ?? DEFAUT_CONFIG_ORGANISME.fuseauHoraire,
    mentionsConsentement: s(o.mentionsConsentement) ?? DEFAUT_CONFIG_ORGANISME.mentionsConsentement,
    versionConsentement: s(o.versionConsentement) ?? DEFAUT_CONFIG_ORGANISME.versionConsentement,
  };
}

export function fusionnerAri(brut: unknown): ConfigAriSaisie {
  const o = objet(brut);
  const d = DEFAUT_CONFIG_ARI;
  const a = objet(o.audiences);
  const b = (v: unknown, defaut: boolean): boolean => (typeof v === 'boolean' ? v : defaut);
  return {
    actif: b(o.actif, d.actif),
    fournisseur: (typeof o.fournisseur === 'string'
      ? o.fournisseur
      : d.fournisseur) as ConfigAriSaisie['fournisseur'],
    ...(typeof o.modele === 'string' ? { modele: o.modele } : {}),
    audiences: {
      beneficiaires: b(a.beneficiaires, d.audiences.beneficiaires),
      intervenants: b(a.intervenants, d.audiences.intervenants),
      administration: b(a.administration, d.audiences.administration),
      benevoles: b(a.benevoles, d.audiences.benevoles),
    },
    contexteDossier: b(o.contexteDossier, d.contexteDossier),
    quotaJournalierParUtilisateur:
      typeof o.quotaJournalierParUtilisateur === 'number'
        ? o.quotaJournalierParUtilisateur
        : d.quotaJournalierParUtilisateur,
    // S-11 : absent ⇒ refus des fournisseurs externes (valeur la plus restrictive).
    fournisseurExterneAccepte: o.fournisseurExterneAccepte === true,
  };
}

const FUSIONS: { [K in NomConfig]: (b: unknown) => Configs[K] } = {
  portail: fusionnerPortail,
  securite: fusionnerSecurite,
  organisme: fusionnerOrganisme,
  ari: fusionnerAri,
};

/** Applique les valeurs par défaut au document lu (ou absent). */
export function configDepuisDoc<K extends NomConfig>(nom: K, doc: DocFs | null | undefined): Configs[K] {
  if (nom === 'portail' && !doc) {
    // Cohérence avec les règles Firestore : `config/portail` absent ⇒ tous les modules inactifs
    // (le document est créé à l'amorçage, scripts/amorcer-superadmin.mjs).
    const p = fusionnerPortail(null);
    for (const m of MODULES_PORTAIL) p.modules[m].actif = false;
    return p as Configs[K];
  }
  return FUSIONS[nom](doc?.donnees ?? null);
}

/** Lit plusieurs configurations en une sous-requête (batchGet), éventuellement avec d'autres documents. */
export async function lireConfigs<K extends NomConfig>(
  fs: Firestore | TransactionFs,
  noms: readonly K[],
  autres: readonly string[] = [],
): Promise<{ configs: Pick<Configs, K>; docs: Map<string, DocFs | null> }> {
  const docs = await fs.lireLot([...noms.map(cheminConfig), ...autres]);
  const configs = {} as Pick<Configs, K>;
  for (const n of noms)
    (configs as Record<string, unknown>)[n] = configDepuisDoc(n, docs.get(cheminConfig(n)));
  return { configs, docs };
}
