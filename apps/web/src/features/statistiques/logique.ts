/**
 * Logique PURE du module statistiques (testée sans navigateur) :
 * - choix des documents `statistiques/*` lisibles selon le rôle et le niveau (`peut()`) ;
 * - préparation des séries des graphiques ;
 * - tableaux des rapports, avec masquage des petits effectifs pour les exports ;
 * - génération CSV (neutralisation des formules de tableur) et construction des feuilles Excel.
 *
 * Aucune donnée nominative de personne accompagnée : seuls des agrégats calculés par l'API sont lus.
 */
import {
  DOMAINES,
  INDICATEURS,
  LIBELLES_DOMAINE,
  LIBELLES_INDICATEUR,
  LIBELLES_MOTIF_CLOTURE,
  LIBELLES_STATUT_DOSSIER,
  LIBELLES_STATUT_ORIENTATION,
  LIBELLES_STATUT_RDV,
  LIBELLES_URGENCE,
  masquerPetitsEffectifs,
  MOTIFS_CLOTURE,
  peut,
  SEUIL_PETITS_EFFECTIFS,
  STATUTS_DOSSIER,
  STATUTS_ORIENTATION,
  STATUTS_RDV,
  URGENCES,
  type Acteur,
  type CleUrgenceStat,
  type Domaine,
  type StatistiquesGlobales,
} from '@diane/shared';

// ---------------------------------------------------------------------------
// Périmètres (documents lisibles)
// ---------------------------------------------------------------------------

export type IdStatistiques = 'global' | `pole_${string}` | `intervenant_${string}`;

export interface OptionPerimetre {
  id: IdStatistiques;
  type: 'global' | 'pole' | 'intervenant';
  libelle: string;
  domaine?: Domaine;
}

/**
 * Documents de statistiques que l'acteur peut lire (contrat REQUETES.md §3, ARCHITECTURE §3.2) :
 * - niveau ≥ 2 (et superadmin) : global, puis chaque pôle ;
 * - niveau 1 : uniquement les pôles de l'administrateur ;
 * - intervenant : ses propres indicateurs.
 * Le premier élément est le périmètre affiché par défaut. Liste vide = aucun accès.
 */
export function perimetresDisponibles(acteur: Acteur): OptionPerimetre[] {
  const options: OptionPerimetre[] = [];
  if (peut(acteur, 'stats.global')) {
    options.push({ id: 'global', type: 'global', libelle: 'Ensemble de l’organisme' });
  }
  if (acteur.role === 'superadmin' || acteur.role === 'admin') {
    for (const domaine of DOMAINES) {
      if (peut(acteur, 'stats.perimetre', { stats: { domaine } })) {
        options.push({
          id: `pole_${domaine}`,
          type: 'pole',
          libelle: `Pôle : ${LIBELLES_DOMAINE[domaine]}`,
          domaine,
        });
      }
    }
  }
  if (
    acteur.role === 'intervenant' &&
    peut(acteur, 'stats.perimetre', { stats: { intervenantUid: acteur.uid } })
  ) {
    options.push({ id: `intervenant_${acteur.uid}`, type: 'intervenant', libelle: 'Mes indicateurs' });
  }
  return options;
}

/** Actions permises sur la page des statistiques. */
export interface DroitsStatistiques {
  /** File active nominative (noms du personnel) : niveaux ≥ 2 seulement. */
  voirFileActive: boolean;
  /** Exports anonymisés (PDF, Excel, CSV) : niveau 3. */
  exporter: boolean;
  /** POST /api/statistiques/recalculer : niveaux ≥ 2. */
  recalculer: boolean;
}

export function droitsStatistiques(acteur: Acteur): DroitsStatistiques {
  const global = peut(acteur, 'stats.global');
  return { voirFileActive: global, exporter: peut(acteur, 'stats.export'), recalculer: global };
}

// ---------------------------------------------------------------------------
// Validation minimale du document lu
// ---------------------------------------------------------------------------

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Vrai si le document a la forme attendue (protège l'affichage d'un document partiel ou ancien). */
export function estStatistiquesValides(v: unknown): v is StatistiquesGlobales {
  if (!estObjet(v)) return false;
  const d = v.dossiers;
  return (
    typeof v.genereLe === 'string' &&
    estObjet(d) &&
    estObjet(d.parStatut) &&
    estObjet(d.parDomaine) &&
    estObjet(d.parUrgence) &&
    Array.isArray(v.fileActive) &&
    estObjet(v.delais) &&
    estObjet(v.orientations) &&
    estObjet(v.rendezVous) &&
    Array.isArray(v.mensuel) &&
    estObjet(v.motifsCloture) &&
    estObjet(v.indicateurs)
  );
}

// ---------------------------------------------------------------------------
// Séries des graphiques
// ---------------------------------------------------------------------------

export interface PointSerie {
  cle: string;
  libelle: string;
  valeur: number;
}

export const LIBELLES_URGENCE_STAT: Record<CleUrgenceStat, string> = {
  ...LIBELLES_URGENCE,
  non_evaluee: 'Non évaluée',
};
const CLES_URGENCE_STAT: readonly CleUrgenceStat[] = [...URGENCES, 'non_evaluee'];

/** Série ordonnée (ordre du contrat, jamais trié par valeur : la position suit la catégorie). */
export function serieRepartition<K extends string>(
  valeurs: Partial<Record<K, number>>,
  ordre: readonly K[],
  libelles: Record<K, string>,
): PointSerie[] {
  return ordre.map((cle) => ({ cle, libelle: libelles[cle], valeur: valeurSure(valeurs[cle]) }));
}

function valeurSure(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

const MOIS_COURTS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

/** `2026-03` → « mars 2026 ». Chaîne inattendue → renvoyée telle quelle. */
export function libelleMois(mois: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mois);
  if (!m) return mois;
  const index = Number(m[2]) - 1;
  const nom = MOIS_COURTS[index];
  return nom ? `${nom} ${m[1]}` : mois;
}

export interface PointMensuel {
  mois: string;
  libelle: string;
  ouvertures: number;
  clotures: number;
}

export function serieMensuelle(stats: StatistiquesGlobales): PointMensuel[] {
  return stats.mensuel.map((m) => ({
    mois: m.mois,
    libelle: libelleMois(m.mois),
    ouvertures: valeurSure(m.ouvertures),
    clotures: valeurSure(m.clotures),
  }));
}

export interface SeriesTableauDeBord {
  statuts: PointSerie[];
  domaines: PointSerie[];
  urgences: PointSerie[];
  orientations: PointSerie[];
  rendezVous: PointSerie[];
  motifsCloture: PointSerie[];
  fileActive: PointSerie[];
  mensuel: PointMensuel[];
}

export function preparerSeries(stats: StatistiquesGlobales): SeriesTableauDeBord {
  return {
    statuts: serieRepartition(stats.dossiers.parStatut, STATUTS_DOSSIER, LIBELLES_STATUT_DOSSIER),
    domaines: serieRepartition(stats.dossiers.parDomaine, DOMAINES, LIBELLES_DOMAINE),
    urgences: serieRepartition(stats.dossiers.parUrgence, CLES_URGENCE_STAT, LIBELLES_URGENCE_STAT),
    orientations: serieRepartition(
      stats.orientations.parStatut,
      STATUTS_ORIENTATION,
      LIBELLES_STATUT_ORIENTATION,
    ),
    rendezVous: serieRepartition(stats.rendezVous.parStatut, STATUTS_RDV, LIBELLES_STATUT_RDV),
    motifsCloture: serieRepartition(stats.motifsCloture, MOTIFS_CLOTURE, LIBELLES_MOTIF_CLOTURE),
    fileActive: stats.fileActive.map((f) => ({ cle: f.uid, libelle: f.nom, valeur: valeurSure(f.dossiers) })),
    mensuel: serieMensuelle(stats),
  };
}

/** Délai moyen de prise en charge (jours) par urgence ; `null` si aucun dossier dans la catégorie. */
export function serieDelais(
  stats: StatistiquesGlobales,
): { cle: CleUrgenceStat; libelle: string; valeur: number | null }[] {
  return CLES_URGENCE_STAT.map((cle) => {
    const v = stats.delais.priseEnChargeParUrgenceJours[cle];
    return {
      cle,
      libelle: LIBELLES_URGENCE_STAT[cle],
      valeur: typeof v === 'number' && Number.isFinite(v) ? v : null,
    };
  });
}

/** Indicateurs clés affichés en tuiles. */
export interface IndicateursCles {
  dossiersActifs: number;
  dossiersEnAttente: number;
  preDossiers: number;
  totalDossiers: number;
  delaiMoyenJours: number | null;
  echantillonDelai: number;
  tauxReussiteOrientations: number | null;
  orientationsAbouties: number;
  rdvRealises: number;
  rdvManques: number;
  tauxAbsence: number | null;
}

export function indicateursCles(stats: StatistiquesGlobales): IndicateursCles {
  const ps = stats.dossiers.parStatut;
  const po = stats.orientations.parStatut;
  const pr = stats.rendezVous.parStatut;
  return {
    dossiersActifs: valeurSure(ps.actif),
    dossiersEnAttente: valeurSure(ps.en_attente),
    preDossiers: valeurSure(ps.pre_dossier),
    totalDossiers: valeurSure(stats.dossiers.total),
    delaiMoyenJours: stats.delais.priseEnChargeMoyenJours,
    echantillonDelai: valeurSure(stats.delais.echantillon),
    tauxReussiteOrientations: stats.orientations.tauxReussite,
    orientationsAbouties: valeurSure(po.acceptee) + valeurSure(po.refusee),
    rdvRealises: valeurSure(pr.realise),
    rdvManques: valeurSure(pr.manque),
    tauxAbsence: stats.rendezVous.tauxAbsence,
  };
}

/** Période couverte : « avr. 2026 à mars 2027 » (12 mois glissants). */
export function libellePeriode(stats: StatistiquesGlobales): string {
  const premier = stats.mensuel[0]?.mois;
  const dernier = stats.mensuel[stats.mensuel.length - 1]?.mois;
  if (!premier || !dernier) return 'Période non disponible';
  return `${libelleMois(premier)} à ${libelleMois(dernier)}`;
}

/**
 * Période annoncée dans un export (Q-19) : les totaux (dossiers, orientations, rendez-vous, motifs, délais)
 * sont cumulés depuis la mise en service ; seul le tableau mensuel couvre les 12 derniers mois.
 */
export function libellePeriodeExport(stats: StatistiquesGlobales): string {
  return `Totaux cumulés depuis la mise en service ; activité mensuelle : ${libellePeriode(stats)}`;
}

// ---------------------------------------------------------------------------
// Tableaux de rapport (affichage tabulaire et exports)
// ---------------------------------------------------------------------------

export type ValeurCellule = string | number | null;

export interface TableauStat {
  id: string;
  /** Titre du thème (sert aussi de nom de feuille Excel). */
  titre: string;
  colonnes: string[];
  lignes: ValeurCellule[][];
  note?: string;
}

export interface OptionsTableaux {
  /** Masquer les petits effectifs (< 5) : OBLIGATOIRE pour tout export. */
  masquer: boolean;
  /** Inclure la file active par intervenant (noms du personnel, niveaux ≥ 2). */
  inclureFileActive: boolean;
}

export const MENTION_EFFECTIF_INSUFFISANT = 'Effectif insuffisant';
/** Cellule masquée par suppression complémentaire (sa valeur permettrait de retrouver une cellule « < 5 »). */
export const MENTION_MASQUE_COMPLEMENTAIRE = 'Masqué';

/**
 * Masque une série dont la somme est publiée ou déductible (Q-18) : chaque effectif de 1 à 4 devient « < 5 » ;
 * si UNE SEULE cellule est ainsi masquée, la plus petite autre cellule non nulle l'est aussi (suppression
 * complémentaire), sinon la cellule masquée se retrouverait par soustraction du total.
 */
export function masquerSerie(valeurs: readonly number[]): ValeurCellule[] {
  const petits = valeurs.map((v) => v > 0 && v < SEUIL_PETITS_EFFECTIFS);
  const cellules: ValeurCellule[] = valeurs.map((v) => masquerPetitsEffectifs(v));
  if (petits.filter(Boolean).length === 1) {
    let indice = -1;
    valeurs.forEach((v, i) => {
      if (!petits[i] && v > 0 && (indice < 0 || v < valeurs[indice]!)) indice = i;
    });
    if (indice >= 0) cellules[indice] = MENTION_MASQUE_COMPLEMENTAIRE;
  }
  return cellules;
}
export const NON_DISPONIBLE = 'Non disponible';

export const MENTION_ANONYMISATION =
  `Données agrégées et anonymisées : aucune information permettant d’identifier une personne accompagnée. ` +
  `Les effectifs de 1 à ${SEUIL_PETITS_EFFECTIFS - 1} sont masqués (« < ${SEUIL_PETITS_EFFECTIFS} ») et les ` +
  `moyennes ou taux calculés sur moins de ${SEUIL_PETITS_EFFECTIFS} cas ne sont pas publiés ; une cellule supplémentaire ` +
  `est masquée (« ${MENTION_MASQUE_COMPLEMENTAIRE} ») quand un total permettrait de retrouver une valeur masquée, afin de prévenir toute réidentification.`;

/** Construit les tableaux thématiques d'un document de statistiques. */
export function construireTableaux(stats: StatistiquesGlobales, options: OptionsTableaux): TableauStat[] {
  const { masquer } = options;
  const eff = (n: unknown): ValeurCellule =>
    masquer ? masquerPetitsEffectifs(valeurSure(n)) : valeurSure(n);
  /** Taux, moyenne ou délai : non publié si l'effectif sous-jacent est trop petit. */
  const mesure = (valeur: number | null, effectif: number): ValeurCellule => {
    if (masquer && effectif > 0 && effectif < SEUIL_PETITS_EFFECTIFS) return MENTION_EFFECTIF_INSUFFISANT;
    return valeur ?? NON_DISPONIBLE;
  };
  /** Effectifs d'une série à total publié : suppression complémentaire quand on masque (Q-18). */
  const effSerie = (serie: readonly PointSerie[]): ValeurCellule[] =>
    masquer ? masquerSerie(serie.map((p) => valeurSure(p.valeur))) : serie.map((p) => valeurSure(p.valeur));
  const repartition = (
    id: string,
    titre: string,
    entete: string,
    serie: PointSerie[],
    note?: string,
  ): TableauStat => {
    const cellules = effSerie(serie);
    return {
      id,
      titre,
      colonnes: [entete, 'Nombre'],
      lignes: serie.map((p, i) => [p.libelle, cellules[i] ?? null]),
      ...(note ? { note } : {}),
    };
  };

  const series = preparerSeries(stats);
  const cles = indicateursCles(stats);
  const tableaux: TableauStat[] = [];
  // La synthèse reprend des cellules de « Dossiers par statut » : mêmes masques, total compris.
  const cellulesStatuts = effSerie(series.statuts);
  const statut = (cle: string): ValeurCellule => {
    const i = series.statuts.findIndex((p) => p.cle === cle);
    return i >= 0 ? (cellulesStatuts[i] ?? null) : null;
  };

  tableaux.push({
    id: 'synthese',
    titre: 'Synthèse',
    colonnes: ['Indicateur', 'Valeur'],
    lignes: [
      ['Dossiers actifs', statut('actif')],
      ['Dossiers en attente', statut('en_attente')],
      ['Pré-dossiers à valider', statut('pre_dossier')],
      ['Dossiers (tous statuts)', eff(cles.totalDossiers)],
      ['Délai moyen de prise en charge (jours)', mesure(cles.delaiMoyenJours, cles.echantillonDelai)],
      ['Taux d’orientations réussies (%)', mesure(cles.tauxReussiteOrientations, cles.orientationsAbouties)],
      ['Taux d’absence aux rendez-vous (%)', mesure(cles.tauxAbsence, cles.rdvRealises + cles.rdvManques)],
    ],
  });
  tableaux.push(repartition('statuts', 'Dossiers par statut', 'Statut', series.statuts));
  tableaux.push(
    repartition(
      'domaines',
      'Demandes par domaine',
      'Domaine d’accompagnement',
      series.domaines,
      'Dossiers actifs ou en attente ; un dossier peut relever de plusieurs domaines.',
    ),
  );
  tableaux.push(
    repartition(
      'urgences',
      'Dossiers par urgence',
      'Niveau d’urgence',
      series.urgences,
      'Dossiers actifs ou en attente.',
    ),
  );

  const echantillon = cles.echantillonDelai;
  // Q-18 : chaque délai par urgence est masqué selon SON effectif (pas l'effectif global). Agrégat
  // ancien sans effectif par urgence : non publié quand on masque.
  const echantillonUrgence = (u: (typeof CLES_URGENCE_STAT)[number]): number =>
    stats.delais.echantillonParUrgence
      ? valeurSure(stats.delais.echantillonParUrgence[u])
      : masquer
        ? 1
        : echantillon;
  tableaux.push({
    id: 'delais',
    titre: 'Délais de prise en charge',
    colonnes: ['Niveau d’urgence', 'Délai moyen (jours)'],
    lignes: [
      ['Tous niveaux', mesure(stats.delais.priseEnChargeMoyenJours, echantillon)],
      ...CLES_URGENCE_STAT.map((u): ValeurCellule[] => [
        LIBELLES_URGENCE_STAT[u],
        mesure(stats.delais.priseEnChargeParUrgenceJours[u] ?? null, echantillonUrgence(u)),
      ]),
    ],
    note: `Délai entre la création du dossier (pré-demande) et son ouverture officielle ; les dossiers ouverts dès leur création par l’équipe (délai nul) sont exclus. Dossiers pris en compte : ${String(eff(echantillon))}.`,
  });

  if (options.inclureFileActive) {
    tableaux.push({
      id: 'file_active',
      titre: 'File active par intervenant',
      colonnes: ['Intervenant·e', 'Dossiers actifs ou en attente'],
      lignes: series.fileActive.map((p, i, liste) => [p.libelle, effSerie(liste)[i] ?? null]),
      note: 'Dossiers dont l’intervenant·e est référent·e.',
    });
  }

  tableaux.push({
    ...repartition('orientations', 'Orientations', 'Statut de l’orientation', series.orientations),
    lignes: [
      ...series.orientations.map((p, i): ValeurCellule[] => [
        p.libelle,
        effSerie(series.orientations)[i] ?? null,
      ]),
      ['Total', eff(stats.orientations.total)],
      ['Taux de réussite (%)', mesure(stats.orientations.tauxReussite, cles.orientationsAbouties)],
    ],
    note: 'Taux de réussite = acceptées ÷ (acceptées + refusées).',
  });
  tableaux.push({
    ...repartition('rendez_vous', 'Rendez-vous', 'Statut du rendez-vous', series.rendezVous),
    lignes: [
      ...series.rendezVous.map((p, i): ValeurCellule[] => [
        p.libelle,
        effSerie(series.rendezVous)[i] ?? null,
      ]),
      ['Total', eff(stats.rendezVous.total)],
      ['Taux d’absence (%)', mesure(stats.rendezVous.tauxAbsence, cles.rdvRealises + cles.rdvManques)],
    ],
    note: 'Taux d’absence = manqués ÷ (réalisés + manqués).',
  });
  tableaux.push({
    id: 'mensuel',
    titre: 'Activité mensuelle',
    colonnes: ['Mois', 'Ouvertures', 'Clôtures'],
    lignes: series.mensuel.map((m) => [m.libelle, eff(m.ouvertures), eff(m.clotures)]),
    note: '12 derniers mois, mois en cours inclus (les autres tableaux sont cumulés depuis la mise en service).',
  });
  tableaux.push(repartition('motifs_cloture', 'Motifs de clôture', 'Motif', series.motifsCloture));
  tableaux.push({
    id: 'indicateurs',
    titre: 'Indicateurs de progression',
    colonnes: ['Indicateur', 'Moyenne initiale', 'Moyenne récente', 'Évolution moyenne', 'Dossiers'],
    lignes: INDICATEURS.map((ind): ValeurCellule[] => {
      const e = stats.indicateurs[ind];
      const n = valeurSure(e?.dossiers);
      return [
        LIBELLES_INDICATEUR[ind],
        mesure(e?.initiale ?? null, n),
        mesure(e?.derniere ?? null, n),
        mesure(e?.evolution ?? null, n),
        eff(n),
      ];
    }),
    note: 'Échelle de 1 à 5 ; dossiers ayant au moins deux évaluations renseignant l’indicateur.',
  });
  return tableaux;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * Neutralise une cellule texte qui serait interprétée comme une formule par un tableur
 * (injection CSV/DDE) : `=`, `+`, `-`, `@`, tabulation ou retour chariot en tête → préfixe `'`.
 */
export function neutraliserFormule(texte: string): string {
  return /^[=+\-@\t\r]/.test(texte) ? `'${texte}` : texte;
}

/** Nombre au format canadien-français (virgule décimale), sans séparateur de milliers. */
export function nombreFrancais(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
}

export const SEPARATEUR_CSV = ';';

/** Cellule CSV : texte neutralisé puis protégé par des guillemets si nécessaire. */
export function celluleCsv(v: ValeurCellule): string {
  if (v === null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? nombreFrancais(v) : '';
  const texte = neutraliserFormule(v);
  return /[";\r\n,]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
}

export function ligneCsv(cellules: readonly ValeurCellule[]): string {
  return cellules.map(celluleCsv).join(SEPARATEUR_CSV);
}

/**
 * CSV (UTF-8 avec BOM, séparateur `;`, fins de ligne CRLF) : lignes d'en-tête puis un bloc par thème
 * (titre, colonnes, lignes, note), séparés par une ligne vide.
 */
export function genererCsv(
  tableaux: readonly TableauStat[],
  entete: readonly ValeurCellule[][] = [],
): string {
  const lignes: string[] = entete.map(ligneCsv);
  for (const t of tableaux) {
    if (lignes.length > 0) lignes.push('');
    lignes.push(ligneCsv([t.titre]));
    lignes.push(ligneCsv(t.colonnes));
    for (const l of t.lignes) lignes.push(ligneCsv(l));
    if (t.note) lignes.push(ligneCsv([t.note]));
  }
  return `﻿${lignes.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// Excel (structure des feuilles pour write-excel-file)
// ---------------------------------------------------------------------------

export interface CelluleExcel {
  value?: string | number;
  type?: StringConstructor | NumberConstructor;
  fontWeight?: 'bold';
  fontStyle?: 'italic';
  wrap?: boolean;
}

export interface FeuilleExcel {
  sheet: string;
  data: (CelluleExcel | null)[][];
  columns: { width: number }[];
}

/** Nom de feuille Excel valide (≤ 31 caractères, sans `[]:*?/\`), unique dans le classeur. */
export function nomFeuille(titre: string, dejaPris: ReadonlySet<string>): string {
  const base =
    titre
      .replace(/[[\]:*?/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Feuille';
  let nom = base;
  for (let i = 2; dejaPris.has(nom.toLowerCase()); i++) {
    const suffixe = ` (${i})`;
    nom = `${base.slice(0, 31 - suffixe.length)}${suffixe}`;
  }
  return nom;
}

function celluleExcel(
  v: ValeurCellule,
  extra: Omit<CelluleExcel, 'value' | 'type'> = {},
): CelluleExcel | null {
  if (v === null) return null;
  if (typeof v === 'number') return { value: v, type: Number, ...extra };
  return { value: neutraliserFormule(v), type: String, ...extra };
}

/**
 * Classeur : une feuille « Rapport » (métadonnées et mention d'anonymisation) puis une feuille par thème.
 */
export function construireFeuilles(
  tableaux: readonly TableauStat[],
  metadonnees: readonly [string, string][],
): FeuilleExcel[] {
  const pris = new Set<string>();
  const ajouterNom = (titre: string) => {
    const nom = nomFeuille(titre, pris);
    pris.add(nom.toLowerCase());
    return nom;
  };
  const feuilles: FeuilleExcel[] = [
    {
      sheet: ajouterNom('Rapport'),
      data: [
        [celluleExcel('Rapport statistique d’activité', { fontWeight: 'bold' })],
        [],
        ...metadonnees.map(([cle, valeur]) => [
          celluleExcel(cle, { fontWeight: 'bold' }),
          celluleExcel(valeur),
        ]),
        [],
        [celluleExcel(MENTION_ANONYMISATION, { fontStyle: 'italic', wrap: true })],
      ],
      columns: [{ width: 34 }, { width: 70 }],
    },
  ];
  for (const t of tableaux) {
    const largeurs = t.colonnes.map((c, i) =>
      Math.min(60, Math.max(12, c.length + 2, ...t.lignes.map((l) => String(l[i] ?? '').length + 2))),
    );
    feuilles.push({
      sheet: ajouterNom(t.titre),
      data: [
        [celluleExcel(t.titre, { fontWeight: 'bold' })],
        [],
        t.colonnes.map((c) => celluleExcel(c, { fontWeight: 'bold' })),
        ...t.lignes.map((l) => l.map((v) => celluleExcel(v))),
        ...(t.note ? [[], [celluleExcel(t.note, { fontStyle: 'italic' })]] : []),
      ],
      columns: largeurs.map((width) => ({ width })),
    });
  }
  return feuilles;
}

/** Nom de fichier d'export : `statistiques-{perimetre}-{AAAA-MM-JJ}.{ext}` (sans donnée nominative). */
export function nomFichierExport(option: OptionPerimetre, date: string, extension: string): string {
  const perimetre =
    option.type === 'global'
      ? 'global'
      : option.type === 'pole'
        ? `pole-${option.domaine ?? ''}`
        : 'intervenant';
  return `statistiques-${perimetre.replace(/_/g, '-')}-${date}.${extension}`;
}
