/**
 * Logique PURE de l'annuaire des partenaires (§4.4) : jetons `recherche`, filtrage client
 * insensible aux accents, conversion formulaire ↔ document, liens d'appel et de courriel.
 */
import {
  adresseCourrielSchema,
  CATEGORIES_PARTENAIRE,
  DOMAINES,
  LIBELLES_CATEGORIE_PARTENAIRE,
  LIBELLES_DOMAINE,
  normaliser,
  numeroTelephoneSchema,
  prefixes,
  partenaireSaisieSchema,
  texteCourtSchema,
  texteMoyenSchema,
  texteRequisSchema,
  type AvecId,
  type CategoriePartenaire,
  type Domaine,
  type Partenaire,
  type PartenaireSaisie,
} from '@diane/shared';
import { z } from 'zod';

export type PartenaireAvecId = AvecId<Partenaire>;

/** Nombre maximal de jetons `recherche` (borne des règles Firestore). */
export const MAX_JETONS_RECHERCHE = 100;

/**
 * Jetons `recherche` d'un partenaire (mots normalisés et préfixes, comme `jetonsTexte`), par priorité : d'abord les mots
 * entiers (nom, territoire, catégories, domaines), puis leurs préfixes du plus long au plus court.
 * Bornés à {@link MAX_JETONS_RECHERCHE}.
 */
export function jetonsRecherchePartenaire(
  p: Pick<PartenaireSaisie, 'nom' | 'territoire' | 'categories' | 'domaines'>,
): string[] {
  const valeurs = [
    p.nom,
    p.territoire,
    ...p.categories.map((c) => LIBELLES_CATEGORIE_PARTENAIRE[c]),
    ...p.domaines.map((d) => LIBELLES_DOMAINE[d]),
  ];
  const mots = valeurs.flatMap((v) => normaliser(v).split(' ').filter(Boolean));
  const nomColle = normaliser(p.nom).replace(/ /g, '');
  const candidats = [...mots, nomColle, ...mots.flatMap((m) => prefixes(m).reverse())].filter(Boolean);
  const jetons = new Set<string>();
  for (const j of candidats) {
    if (jetons.size >= MAX_JETONS_RECHERCHE) break;
    jetons.add(j);
  }
  return [...jetons];
}

/** Texte normalisé (sans accents) sur lequel porte la recherche plein texte côté client. */
export function texteIndexable(p: PartenaireSaisie): string {
  return normaliser(
    [
      p.nom,
      p.description,
      p.criteresAdmissibilite,
      p.territoire,
      p.adresse,
      p.horaires,
      ...p.categories.map((c) => LIBELLES_CATEGORIE_PARTENAIRE[c]),
      ...p.domaines.map((d) => LIBELLES_DOMAINE[d]),
      ...p.contacts.flatMap((c) => [c.nom, c.fonction]),
    ]
      .filter(Boolean)
      .join(' '),
  );
}

export interface FiltresPartenaires {
  texte: string;
  categorie: CategoriePartenaire | 'toutes';
  domaine: Domaine | 'tous';
  inclureInactifs: boolean;
}

export const FILTRES_PARTENAIRES_DEFAUT: FiltresPartenaires = {
  texte: '',
  categorie: 'toutes',
  domaine: 'tous',
  inclureInactifs: false,
};

/** Filtre (tous les mots saisis doivent apparaître, accents et casse ignorés) et trie par nom. */
export function filtrerPartenaires<T extends PartenaireSaisie>(
  liste: readonly T[],
  f: FiltresPartenaires,
): T[] {
  const mots = normaliser(f.texte).split(' ').filter(Boolean);
  return liste
    .filter(
      (p) =>
        (f.inclureInactifs || p.actif) &&
        (f.categorie === 'toutes' || p.categories.includes(f.categorie)) &&
        (f.domaine === 'tous' || p.domaines.includes(f.domaine)) &&
        (mots.length === 0 || mots.every((m) => texteIndexable(p).includes(m))),
    )
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr-CA', { sensitivity: 'base' }));
}

/** Lien `tel:` (chiffres et `+` ; un poste éventuel est composé après une pause). */
export function lienTelephone(numero: string): string | null {
  const [principal, ...reste] = numero.split(/(?:poste|post\.?|ext\.?|#|x)/i);
  const chiffresPrincipaux = (principal ?? '').replace(/[^\d+]/g, '');
  if (chiffresPrincipaux.replace(/\D/g, '').length < 7) return null;
  const poste = reste.join('').replace(/\D/g, '');
  return `tel:${chiffresPrincipaux}${poste ? `,${poste}` : ''}`;
}

/** Lien `mailto:` (adresse seule, aucun sujet ni corps prérempli). */
export function lienCourriel(courriel: string): string {
  return `mailto:${encodeURIComponent(courriel.trim()).replace(/%40/g, '@')}`;
}

// ---------------------------------------------------------------------------
// Formulaire
// ---------------------------------------------------------------------------

const vide = z.literal('');

export const formulairePartenaireSchema = z.object({
  nom: texteRequisSchema,
  categories: z.array(z.enum(CATEGORIES_PARTENAIRE)).min(1, 'Choisissez au moins une catégorie.').max(8),
  domaines: z.array(z.enum(DOMAINES)).max(5),
  description: texteMoyenSchema,
  criteresAdmissibilite: texteMoyenSchema,
  territoire: texteCourtSchema,
  adresse: texteMoyenSchema,
  telephone: z.union([vide, numeroTelephoneSchema]),
  courriel: z.union([vide, adresseCourrielSchema]),
  siteWeb: z.union([
    vide,
    z.url({ protocol: /^https?$/, message: 'Adresse web invalide (https://…).' }).max(500),
  ]),
  horaires: texteMoyenSchema,
  contacts: z
    .array(
      z.object({
        nom: texteRequisSchema,
        fonction: texteCourtSchema,
        telephone: z.union([vide, numeroTelephoneSchema]),
        courriel: z.union([vide, adresseCourrielSchema]),
      }),
    )
    .max(50),
  actif: z.boolean(),
});

export type FormulairePartenaireEntree = z.input<typeof formulairePartenaireSchema>;
export type FormulairePartenaire = z.output<typeof formulairePartenaireSchema>;

/** Valeurs du formulaire (création : vide ; modification : à partir du document). */
export function valeursFormulairePartenaire(p?: PartenaireSaisie | null): FormulairePartenaireEntree {
  return {
    nom: p?.nom ?? '',
    categories: p?.categories ?? [],
    domaines: p?.domaines ?? [],
    description: p?.description ?? '',
    criteresAdmissibilite: p?.criteresAdmissibilite ?? '',
    territoire: p?.territoire ?? '',
    adresse: p?.adresse ?? '',
    telephone: p?.telephone ?? '',
    courriel: p?.courriel ?? '',
    siteWeb: p?.siteWeb ?? '',
    horaires: p?.horaires ?? '',
    contacts: (p?.contacts ?? []).map((c) => ({
      nom: c.nom,
      fonction: c.fonction ?? '',
      telephone: c.telephone ?? '',
      courriel: c.courriel ?? '',
    })),
    actif: p?.actif ?? true,
  };
}

const opt = (s: string): string | undefined => (s.trim() ? s.trim() : undefined);

/** Champs facultatifs d'un partenaire (absents du document quand ils sont vides). */
export const CHAMPS_FACULTATIFS_PARTENAIRE = [
  'description',
  'criteresAdmissibilite',
  'territoire',
  'adresse',
  'telephone',
  'courriel',
  'siteWeb',
  'horaires',
] as const;

/** Convertit le formulaire validé en saisie conforme au contrat (chaînes vides → champs absents). */
export function versSaisiePartenaire(v: FormulairePartenaire): PartenaireSaisie {
  return partenaireSaisieSchema.parse({
    nom: v.nom,
    categories: [...new Set(v.categories)],
    domaines: [...new Set(v.domaines)],
    description: opt(v.description),
    criteresAdmissibilite: opt(v.criteresAdmissibilite),
    territoire: opt(v.territoire),
    adresse: opt(v.adresse),
    telephone: opt(v.telephone),
    courriel: opt(v.courriel),
    siteWeb: opt(v.siteWeb),
    horaires: opt(v.horaires),
    contacts: v.contacts.map((c) => ({
      nom: c.nom,
      fonction: opt(c.fonction),
      telephone: opt(c.telephone),
      courriel: opt(c.courriel),
    })),
    actif: v.actif,
  });
}
