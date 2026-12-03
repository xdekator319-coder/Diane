/**
 * Logique pure des écrans de configuration (`config/portail`, `securite`, `organisme`, `ari`).
 * Les écritures passent toujours par l'API (PUT /api/admin/config/:nom), qui journalise.
 */
import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
  FOURNISSEURS_ARI,
  MODULES_PORTAIL,
  configAriSaisieSchema,
  configOrganismeSaisieSchema,
  configPortailSaisieSchema,
  configSecuriteSaisieSchema,
  requeteConfigAriSchema,
  type ConfigAriSaisie,
  type RequeteConfigAri,
  type ConfigOrganismeSaisie,
  type ConfigPortailSaisie,
  type ConfigSecuriteSaisie,
  type FournisseurAri,
  type ModulePortail,
} from '@diane/shared';
import type { z } from 'zod';

// ---------------------------------------------------------------------------
// Lecture tolérante des documents (valeurs par défaut du contrat si absent ou incomplet)
// ---------------------------------------------------------------------------

function fusionner<T>(schema: z.ZodType<T>, defaut: T, doc: unknown): T {
  if (doc && typeof doc === 'object') {
    const fusion = schema.safeParse({ ...(defaut as object), ...doc });
    if (fusion.success) return fusion.data;
  }
  return defaut;
}

/** `config/portail` effective (sans champs d'audit). */
export function portailEffectif(doc: unknown): ConfigPortailSaisie {
  const defaut = configPortailSaisieSchema.parse(DEFAUT_CONFIG_PORTAIL);
  const lus =
    doc && typeof doc === 'object' && 'modules' in doc && doc.modules && typeof doc.modules === 'object'
      ? (doc.modules as Record<string, unknown>)
      : {};
  const modules: Record<string, unknown> = {};
  for (const m of MODULES_PORTAIL) {
    const lu = lus[m];
    modules[m] = { ...defaut.modules[m], ...(lu && typeof lu === 'object' ? lu : {}) };
  }
  const fusion = configPortailSaisieSchema.safeParse({ modules });
  return fusion.success ? fusion.data : defaut;
}

/** `config/securite` effective. */
export function securiteEffective(doc: unknown): ConfigSecuriteSaisie {
  return fusionner(
    configSecuriteSaisieSchema,
    configSecuriteSaisieSchema.parse(DEFAUT_CONFIG_SECURITE),
    sansAudit(doc),
  );
}

/** `config/organisme` effective. */
export function organismeEffectif(doc: unknown): ConfigOrganismeSaisie {
  return fusionner(
    configOrganismeSaisieSchema,
    configOrganismeSaisieSchema.parse(DEFAUT_CONFIG_ORGANISME),
    sansAudit(doc),
  );
}

/** `config/ari` effective. */
export function ariEffective(doc: unknown): ConfigAriSaisie {
  return fusionner(configAriSaisieSchema, configAriSaisieSchema.parse(DEFAUT_CONFIG_ARI), sansAudit(doc));
}

/** Retire `id`, `modifieLe`, `modifiePar` (le schéma de saisie est strict sur son contenu). */
function sansAudit(doc: unknown): unknown {
  if (!doc || typeof doc !== 'object') return doc;
  const { id: _id, modifieLe: _m, modifiePar: _p, ...reste } = doc as Record<string, unknown>;
  return reste;
}

// ---------------------------------------------------------------------------
// Portail
// ---------------------------------------------------------------------------

/** Effet concret de chaque module pour les personnes accompagnées. */
export const EFFETS_MODULE_PORTAIL: Record<ModulePortail, { actif: string; inactif: string }> = {
  autoInscription: {
    actif:
      'Toute personne peut créer un compte et déposer une pré-demande en ligne (questionnaire, foyer, besoins, consentement). Les pré-dossiers arrivent dans la file « Pré-dossiers à valider ».',
    inactif:
      'Seule l’équipe ouvre les dossiers. La page d’inscription publique est fermée ; les personnes déjà suivies gardent leur accès au portail.',
  },
  priseRdv: {
    actif: 'Les personnes réservent elles-mêmes un créneau libre d’accueil, d’évaluation ou de suivi.',
    inactif:
      'Les rendez-vous sont uniquement planifiés par l’équipe ; le portail les affiche sans réservation.',
  },
  depotPieces: {
    actif: 'Les personnes téléversent les pièces justificatives demandées par leur intervenant·e.',
    inactif: 'Le téléversement depuis le portail est fermé ; les pièces sont déposées par l’équipe.',
  },
  planPartage: {
    actif: 'Les personnes suivent les objectifs et les étapes que l’équipe a choisi de partager avec elles.',
    inactif: 'Le plan d’action n’est plus visible sur le portail (les données restent intactes).',
  },
  messagerie: {
    actif: 'Les personnes échangent des messages sécurisés avec leur équipe de suivi.',
    inactif: 'La messagerie est fermée sur le portail ; l’historique des messages est conservé.',
  },
  ari: {
    actif:
      'Les personnes peuvent interroger l’assistante Ari (si elle est aussi activée pour cette audience dans la configuration d’Ari).',
    inactif: 'L’assistante Ari n’est pas proposée sur le portail.',
  },
};

/** Corps de PUT /api/admin/config/portail pour un super administrateur (configuration complète). */
export function corpsPortailComplet(
  actuelle: ConfigPortailSaisie,
  changement: Partial<Record<ModulePortail, boolean>>,
  reglagesInscription?: {
    domaines: ConfigPortailSaisie['modules']['autoInscription']['domaines'];
    quotaMensuel: number | null;
  },
): ConfigPortailSaisie {
  const modules = structuredClone(actuelle.modules);
  for (const m of MODULES_PORTAIL) {
    const v = changement[m];
    if (v !== undefined) modules[m].actif = v;
  }
  if (reglagesInscription) {
    modules.autoInscription.domaines = [...reglagesInscription.domaines];
    modules.autoInscription.quotaMensuel = reglagesInscription.quotaMensuel;
  }
  return configPortailSaisieSchema.parse({ modules });
}

/** Corps de PUT /api/admin/config/portail pour un administrateur délégué (drapeaux `actif` seulement). */
export function corpsPortailBascule(changement: Partial<Record<ModulePortail, boolean>>): {
  modules: Partial<Record<ModulePortail, { actif: boolean }>>;
} {
  const modules: Partial<Record<ModulePortail, { actif: boolean }>> = {};
  for (const m of MODULES_PORTAIL) {
    const v = changement[m];
    if (v !== undefined) modules[m] = { actif: v };
  }
  return { modules };
}

/**
 * Modules dont la bascule est réservée au super administrateur (N-13) : l'API refuse (403) la bascule
 * déléguée de l'auto-inscription, qui ouvre toute la surface d'attaque du portail.
 */
export const MODULES_PORTAIL_RESERVES_SUPERADMIN: readonly ModulePortail[] = ['autoInscription'];

/** Le module peut-il être basculé par cet administrateur (`complet` = super administrateur) ? */
export function moduleBasculable(module: ModulePortail, complet: boolean): boolean {
  return complet || !MODULES_PORTAIL_RESERVES_SUPERADMIN.includes(module);
}

/** Changement à confirmer explicitement (ouverture de l'auto-inscription). */
export function basculeSensible(module: ModulePortail, actif: boolean): boolean {
  return module === 'autoInscription' && actif;
}

/** Quota mensuel saisi (vide = illimité). */
export function analyserQuota(saisie: string): { valeur: number | null; erreur: string | null } {
  const t = saisie.trim();
  if (t === '') return { valeur: null, erreur: null };
  if (!/^\d+$/.test(t))
    return { valeur: null, erreur: 'Saisissez un nombre entier positif, ou laissez vide pour aucun quota.' };
  const n = Number(t);
  if (n > 100000) return { valeur: null, erreur: 'Le quota ne peut pas dépasser 100 000 demandes par mois.' };
  return { valeur: n, erreur: null };
}

// ---------------------------------------------------------------------------
// Sécurité
// ---------------------------------------------------------------------------

/**
 * Analyse une liste d'entiers saisie librement (« 48, 24 »). Dédoublonne et trie par ordre décroissant
 * (le plus long délai d'abord, comme les rappels 48 h puis 24 h).
 */
export function analyserListeEntiers(
  saisie: string,
  bornes: { min: number; max: number; maxElements: number; unite: string },
): { valeurs: number[]; erreur: string | null } {
  const morceaux = saisie
    .split(/[,;\s]+/)
    .map((m) => m.trim())
    .filter(Boolean);
  if (morceaux.some((m) => !/^\d+$/.test(m))) {
    return { valeurs: [], erreur: 'Saisissez des nombres entiers séparés par des virgules (ex. : 48, 24).' };
  }
  const valeurs = [...new Set(morceaux.map(Number))].sort((a, b) => b - a);
  if (valeurs.some((v) => v < bornes.min || v > bornes.max)) {
    return {
      valeurs: [],
      erreur: `Chaque valeur doit être comprise entre ${bornes.min} et ${bornes.max} ${bornes.unite}.`,
    };
  }
  if (valeurs.length > bornes.maxElements) {
    return { valeurs: [], erreur: `Au plus ${bornes.maxElements} valeurs.` };
  }
  return { valeurs, erreur: null };
}

/** Liste d'entiers affichée dans un champ texte. */
export function formaterListeEntiers(valeurs: readonly number[]): string {
  return valeurs.join(', ');
}

/** Changements sensibles de la configuration de sécurité (confirmation explicite). */
export function changementsSensiblesSecurite(
  avant: ConfigSecuriteSaisie,
  apres: ConfigSecuriteSaisie,
): {
  desactivationMfa: boolean;
  ouverturePartage: boolean;
  reductionConservation: boolean;
} {
  return {
    desactivationMfa: avant.mfaObligatoire && !apres.mfaObligatoire,
    ouverturePartage: !avant.partageEquipeBase && apres.partageEquipeBase,
    reductionConservation: apres.conservationAnnees < avant.conservationAnnees,
  };
}

// ---------------------------------------------------------------------------
// Organisme
// ---------------------------------------------------------------------------

/** Fuseaux horaires canadiens proposés (identifiants IANA). */
export const FUSEAUX_HORAIRES_CANADA = [
  { valeur: 'America/St_Johns', libelle: 'Terre-Neuve (America/St_Johns)' },
  { valeur: 'America/Halifax', libelle: 'Atlantique (America/Halifax)' },
  { valeur: 'America/Moncton', libelle: 'Atlantique — Nouveau-Brunswick (America/Moncton)' },
  { valeur: 'America/Toronto', libelle: 'Est — Québec et Ontario (America/Toronto)' },
  { valeur: 'America/Winnipeg', libelle: 'Centre (America/Winnipeg)' },
  { valeur: 'America/Regina', libelle: 'Saskatchewan (America/Regina)' },
  { valeur: 'America/Edmonton', libelle: 'Rocheuses (America/Edmonton)' },
  { valeur: 'America/Vancouver', libelle: 'Pacifique (America/Vancouver)' },
  { valeur: 'America/Whitehorse', libelle: 'Yukon (America/Whitehorse)' },
  { valeur: 'America/Iqaluit', libelle: 'Nunavut — Est (America/Iqaluit)' },
] as const;

/**
 * Changer le texte du consentement impose de changer sa version (traçabilité : chaque consentement
 * recueilli référence la version du texte présenté). Renvoie un message d'erreur, ou `null`.
 */
export function verifierVersionConsentement(
  enregistre: { mentionsConsentement: string; versionConsentement: string },
  saisi: { mentionsConsentement: string; versionConsentement: string },
): string | null {
  const texteChange = enregistre.mentionsConsentement.trim() !== saisi.mentionsConsentement.trim();
  const versionChangee = enregistre.versionConsentement.trim() !== saisi.versionConsentement.trim();
  if (texteChange && !versionChangee) {
    return 'Le texte du consentement a changé : indiquez un nouveau numéro de version.';
  }
  return null;
}

/** Version suivante suggérée (« 1.0 » → « 1.1 », « 2 » → « 3 », sinon suffixe « -2 »). */
export function versionSuivante(version: string): string {
  const v = version.trim();
  const m = /^(.*?)(\d+)$/.exec(v);
  if (m) return `${m[1]}${Number(m[2]) + 1}`;
  return v ? `${v}-2` : '1.0';
}

/** Paragraphes du texte de consentement (aperçu du rendu). */
export function paragraphes(texte: string): string[] {
  return texte
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Ari
// ---------------------------------------------------------------------------

export type DisponibiliteFournisseur = 'disponible' | 'indisponible' | 'inconnue';

/**
 * Disponibilité de chaque fournisseur d'après `GET /api/ari/statut` (`fournisseursDisponibles`).
 * `aucun` est toujours disponible ; liste absente → disponibilité inconnue (aucun choix bloqué).
 */
export function disponibiliteFournisseurs(
  disponibles: readonly FournisseurAri[] | null | undefined,
): Record<FournisseurAri, DisponibiliteFournisseur> {
  const res = {} as Record<FournisseurAri, DisponibiliteFournisseur>;
  for (const f of FOURNISSEURS_ARI) {
    if (f === 'aucun') res[f] = 'disponible';
    else if (!disponibles) res[f] = 'inconnue';
    else res[f] = disponibles.includes(f) ? 'disponible' : 'indisponible';
  }
  return res;
}

/** Fournisseurs qui envoient les requêtes à un tiers hors de Cloudflare (acceptation explicite requise). */
export const FOURNISSEURS_ARI_EXTERNES: readonly FournisseurAri[] = ['gemini', 'anthropic'];

/**
 * État de l'acceptation du fournisseur externe pour le fournisseur choisi (N-14) :
 * - `sans_objet` : fournisseur interne (Workers AI, aucun) ;
 * - `acceptee` : une acceptation enregistrée vise CE fournisseur ;
 * - `a_accepter` : aucune acceptation, ou une acceptation donnée pour un autre fournisseur (caduque).
 */
export function etatAcceptationAri(
  acceptation: ConfigAriSaisie['acceptationExterne'],
  fournisseur: FournisseurAri,
): 'sans_objet' | 'acceptee' | 'a_accepter' {
  if (!FOURNISSEURS_ARI_EXTERNES.includes(fournisseur)) return 'sans_objet';
  return acceptation?.fournisseur === fournisseur ? 'acceptee' : 'a_accepter';
}

/**
 * Corps de PUT /api/admin/config/ari. `acceptationExterne` est posée par le serveur, jamais envoyée ;
 * `accepterFournisseurExterne` demande d'enregistrer l'acceptation du fournisseur choisi.
 */
export function corpsConfigAri(
  v: Omit<ConfigAriSaisie, 'acceptationExterne'>,
  accepterFournisseurExterne: boolean,
): RequeteConfigAri {
  const { acceptationExterne: _a, ...reste } = v as ConfigAriSaisie;
  return requeteConfigAriSchema.parse({
    ...reste,
    modele: reste.modele || undefined,
    accepterFournisseurExterne,
  });
}

/** Ce qu'il faut configurer côté Worker pour rendre un fournisseur disponible. */
export const PREREQUIS_FOURNISSEUR: Record<FournisseurAri, string> = {
  'workers-ai': 'Liaison « AI » (Workers AI) du Worker Cloudflare — gratuite, aucun secret requis.',
  gemini: 'Secret GEMINI_API_KEY du Worker (clé de l’API Google Gemini).',
  anthropic: 'Secret ANTHROPIC_API_KEY du Worker (clé de l’API Anthropic).',
  aucun: 'Aucun prérequis : Ari ne répond pas.',
};
