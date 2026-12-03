/**
 * Plan de la requête de la liste des dossiers (logique pure, testée).
 *
 * Contrat (firebase/REQUETES.md §1) :
 * - superadmin, admin `dossiers ≥ 1`, accueil, intervenant si `partageEquipeBase` : requête libre ;
 * - intervenant SANS `partageEquipeBase` : `equipeIds array-contains uid` OBLIGATOIRE.
 * Firestore n'accepte qu'UNE clause `array-contains` par requête : les autres filtres « tableau »
 * (jeton de recherche, domaine) passent alors côté client, sur le résultat chargé.
 *
 * Tri serveur (`orderBy('modifieLe', 'desc')`) seulement pour les formes couvertes par un index composite
 * de `firebase/firestore.indexes.json` : (statut, modifieLe), (equipeIds, modifieLe), (equipeIds, statut, modifieLe).
 * Les autres formes (égalités et `array-contains` seuls) sont servies par fusion d'index simples ; le tri est
 * alors fait localement.
 */
import {
  chiffres,
  enMillisecondes,
  jetonRequete,
  normaliser,
  URGENCE_RANG,
  type AvecId,
  type Domaine,
  type Dossier,
  type Horodatage,
  type StatutDossier,
  type Urgence,
} from '@diane/shared';

export type FiltreUrgence = Urgence | 'non_evaluee' | 'toutes';
export type TriListe = 'modification' | 'nom' | 'urgence' | 'numero';

export interface FiltresListe {
  statut: StatutDossier | 'tous';
  urgence: FiltreUrgence;
  domaine: Domaine | 'tous';
  /** uid du référent, ou `null` (tous). */
  referentId: string | null;
  /** Seulement les dossiers dont je fais partie de l'équipe. */
  mesDossiers: boolean;
  /** Saisie libre (nom, prénom, numéro, téléphone, date de naissance). */
  recherche: string;
}

export const FILTRES_DEFAUT: FiltresListe = {
  statut: 'actif',
  urgence: 'toutes',
  domaine: 'tous',
  referentId: null,
  mesDossiers: false,
  recherche: '',
};

export const LIBELLES_TRI: Record<TriListe, string> = {
  modification: 'Dernière modification',
  nom: 'Nom (A à Z)',
  urgence: 'Urgence (la plus élevée d’abord)',
  numero: 'Numéro de dossier',
};

export interface ContexteListe {
  uid: string;
  /** Intervenant sans `partageEquipeBase` : la requête DOIT porter `equipeIds array-contains uid`. */
  restreintEquipe: boolean;
}

export type ChampContient = 'equipeIds' | 'recherche' | 'domaines';
export type ChampEgalite = 'statut' | 'urgenceGlobale' | 'referentId';

export interface PlanRequete {
  /** Unique clause `array-contains` côté serveur. */
  contient: { champ: ChampContient; valeur: string } | null;
  /** Clauses d'égalité côté serveur. */
  egalites: { champ: ChampEgalite; valeur: string | null }[];
  /** `orderBy('modifieLe', 'desc')` côté serveur (forme couverte par un index composite). */
  triServeur: boolean;
  /** Filtres appliqués localement au résultat. */
  local: { termes: string[]; domaine: Domaine | null };
}

/**
 * Termes de recherche locaux : la forme reconnue par `jetonRequete` (numéro de dossier, date, téléphone),
 * sinon chaque mot normalisé d'au moins deux caractères (les jetons indexés sont des préfixes ≥ 2).
 */
export function termesRecherche(saisie: string): string[] {
  const brut = saisie.trim();
  if (!brut) return [];
  const jeton = jetonRequete(brut);
  if (!jeton) return [];
  const estChiffres = /^\d+$/.test(jeton) && chiffres(brut).length >= 4;
  if (estChiffres || /^\d{4}-\d{2}-\d{2}$/.test(jeton) || /^d-\d{6}-/.test(jeton)) return [jeton];
  return [
    ...new Set(
      normaliser(brut)
        .split(' ')
        .filter((m) => m.length >= 2),
    ),
  ];
}

/** Construit le plan de requête autorisé pour le rôle et les filtres. */
export function planRequete(filtres: FiltresListe, ctx: ContexteListe): PlanRequete {
  const termes = termesRecherche(filtres.recherche);
  // Le plus long terme est le plus sélectif côté serveur.
  const jeton = termes.reduce<string | null>((a, t) => (a === null || t.length > a.length ? t : a), null);
  const domaine = filtres.domaine === 'tous' ? null : filtres.domaine;

  let contient: PlanRequete['contient'] = null;
  let domaineLocal: Domaine | null = domaine;
  if (ctx.restreintEquipe || filtres.mesDossiers) {
    contient = { champ: 'equipeIds', valeur: ctx.uid };
  } else if (jeton) {
    contient = { champ: 'recherche', valeur: jeton };
  } else if (domaine) {
    contient = { champ: 'domaines', valeur: domaine };
    domaineLocal = null;
  }

  const egalites: PlanRequete['egalites'] = [];
  if (filtres.statut !== 'tous') egalites.push({ champ: 'statut', valeur: filtres.statut });
  if (filtres.urgence !== 'toutes') {
    egalites.push({
      champ: 'urgenceGlobale',
      valeur: filtres.urgence === 'non_evaluee' ? null : filtres.urgence,
    });
  }
  if (filtres.referentId) egalites.push({ champ: 'referentId', valeur: filtres.referentId });

  const seulementStatut = egalites.every((e) => e.champ === 'statut');
  const triServeur = seulementStatut && (contient === null || contient.champ === 'equipeIds');

  // Les termes déjà portés par la clause serveur restent vérifiés localement (sans effet, mais simple et sûr).
  return { contient, egalites, triServeur, local: { termes, domaine: domaineLocal } };
}

/** Applique les filtres locaux du plan. */
export function filtrerLocalement<T extends Pick<Dossier, 'recherche' | 'domaines'>>(
  dossiers: readonly T[],
  local: PlanRequete['local'],
): T[] {
  return dossiers.filter(
    (d) =>
      local.termes.every((t) => d.recherche.includes(t)) &&
      (local.domaine === null || d.domaines.includes(local.domaine)),
  );
}

function ms(h: Horodatage | undefined | null): number {
  return h ? enMillisecondes(h) : 0;
}

/** Trie une copie de la liste. */
export function trierDossiers<
  T extends Pick<Dossier, 'identite' | 'numero' | 'urgenceGlobale' | 'modifieLe'>,
>(dossiers: readonly T[], tri: TriListe): T[] {
  const copie = [...dossiers];
  const parNom = (a: T, b: T) =>
    a.identite.nom.localeCompare(b.identite.nom, 'fr-CA', { sensitivity: 'base' }) ||
    a.identite.prenom.localeCompare(b.identite.prenom, 'fr-CA', { sensitivity: 'base' });
  switch (tri) {
    case 'nom':
      return copie.sort(parNom);
    case 'numero':
      return copie.sort((a, b) => a.numero.localeCompare(b.numero));
    case 'urgence':
      return copie.sort(
        (a, b) =>
          (b.urgenceGlobale ? URGENCE_RANG[b.urgenceGlobale] : -1) -
            (a.urgenceGlobale ? URGENCE_RANG[a.urgenceGlobale] : -1) || ms(b.modifieLe) - ms(a.modifieLe),
      );
    case 'modification':
      return copie.sort((a, b) => ms(b.modifieLe) - ms(a.modifieLe));
  }
}

/** Nombre de dossiers demandés par « page » (« Charger plus » ajoute une page). */
export const TAILLE_PAGE_DOSSIERS = 25;

/** Le résultat serveur a atteint la limite : il reste peut-être d'autres dossiers. */
export function peutChargerPlus(recus: number, limite: number): boolean {
  return recus >= limite;
}

/** Statut du consentement à afficher (un consentement valide dont la date est passée est « expiré »). */
export function statutConsentementAffiche(
  consentement: Dossier['consentement'] | undefined,
  aujourdhui: string,
): Dossier['consentement']['statut'] {
  if (!consentement) return 'absent';
  if (consentement.statut === 'valide' && consentement.expireLe && consentement.expireLe < aujourdhui) {
    return 'expire';
  }
  return consentement.statut;
}

export type DossierListe = AvecId<Dossier>;
