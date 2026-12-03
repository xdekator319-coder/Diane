/**
 * Formulaire d'ouverture de dossier (logique pure, testée) : schéma de saisie, valeurs par défaut,
 * équipe initiale permise par les règles selon le rôle, et construction du document `dossiers/{id}`.
 *
 * Règles de création (firebase/REQUETES.md §1) : `statut` ∈ {actif, en_attente}, `canal` ∈ {accueil, intervenant},
 * `beneficiaireUid: null`, `referentId` ∈ `equipeIds`, et équipe initiale :
 * - superadmin, admin `dossiers ≥ 2` ou `assignations ≥ 2` : libre ;
 * - intervenant : `equipeIds ⊆ [uid]`, `referentId ∈ {null, uid}` ;
 * - accueil : `equipeIds ⊆ [referentId]` ;
 * - admin `dossiers == 1` (sans `assignations ≥ 2`) : `equipeIds: []`, `referentId: null`.
 */
import {
  adresseCourrielSchema,
  cleDoublon,
  codePostalSchema,
  dateCivile,
  dateCivileSchema,
  DOMAINES,
  domaineSchema,
  GENRES,
  jetonsRecherche,
  MAX_EQUIPE_INITIALE,
  numeroTelephoneSchema,
  permissionsEffectives,
  PREFERENCES_CONTACT,
  PROVINCES,
  SITUATIONS_MATRIMONIALES,
  texteCourtSchema,
  texteMoyenSchema,
  texteRequisSchema,
  TYPES_TELEPHONE,
  type Acteur,
  type CanalDossier,
  type Coordonnees,
  type Dossier,
  type Identite,
  type Role,
  type Telephone,
} from '@diane/shared';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Schéma de saisie (les champs facultatifs vides valent '' : contrôles natifs simples)
// ---------------------------------------------------------------------------

const vide = z.literal('');

export const CHOIX_INCLUSION = ['referent', 'membre', 'aucun'] as const;
export type ChoixInclusion = (typeof CHOIX_INCLUSION)[number];

export const formulaireDossierSchema = z
  .object({
    nom: texteRequisSchema,
    prenom: texteRequisSchema,
    nomUsage: texteCourtSchema,
    dateNaissance: z.string().trim(),
    lieuNaissance: texteCourtSchema,
    genre: z.union([vide, z.enum(GENRES)]),
    langues: z.array(z.string().trim().min(1).max(60)).max(20, '20 langues au maximum.'),
    interpretariat: z.boolean(),
    langueInterpretariat: texteCourtSchema,
    telephones: z
      .array(
        z.object({
          numero: z.string().trim().max(40, 'Numéro de téléphone trop long.'),
          type: z.enum(TYPES_TELEPHONE),
          principal: z.boolean(),
        }),
      )
      .max(10, '10 numéros au maximum.'),
    courriel: z.string().trim().max(254),
    sansDomicileFixe: z.boolean(),
    adresse: z.object({
      ligne1: texteCourtSchema,
      ligne2: texteCourtSchema,
      ville: texteCourtSchema,
      province: z.enum(PROVINCES),
      codePostal: z.string().trim().max(10),
    }),
    adresseDomiciliation: texteMoyenSchema,
    preferenceContact: z.union([vide, z.enum(PREFERENCES_CONTACT)]),
    situationMatrimoniale: z.union([vide, z.enum(SITUATIONS_MATRIMONIALES)]),
    domaines: z.array(domaineSchema).max(DOMAINES.length),
    attribution: z.object({
      referentId: z.string().nullable(),
      equipeIds: z.array(z.string()).max(50),
      inclusion: z.enum(CHOIX_INCLUSION),
    }),
  })
  .superRefine((v, ctx) => {
    // Règles : au plus MAX_EQUIPE_INITIALE membres (référent compris) à la création ; les suivants
    // s'ajoutent ensuite depuis la fiche, un par écriture.
    const equipe = new Set(v.attribution.equipeIds.filter(Boolean));
    if (v.attribution.referentId) equipe.add(v.attribution.referentId);
    if (equipe.size > MAX_EQUIPE_INITIALE) {
      ctx.addIssue({
        code: 'custom',
        path: ['attribution', 'equipeIds'],
        message: `${MAX_EQUIPE_INITIALE} membres au maximum à l’ouverture (référent·e compris·e) ; complétez ensuite depuis la fiche.`,
      });
    }
    if (v.dateNaissance) {
      if (!dateCivileSchema.safeParse(v.dateNaissance).success) {
        ctx.addIssue({ code: 'custom', path: ['dateNaissance'], message: 'Date invalide.' });
      } else if (v.dateNaissance > dateCivile(new Date())) {
        ctx.addIssue({
          code: 'custom',
          path: ['dateNaissance'],
          message: 'La date de naissance ne peut pas être dans le futur.',
        });
      }
    }
    v.telephones.forEach((t, i) => {
      if (!t.numero) return;
      const r = numeroTelephoneSchema.safeParse(t.numero);
      if (!r.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['telephones', i, 'numero'],
          message: r.error.issues[0]?.message ?? 'Numéro de téléphone invalide.',
        });
      }
    });
    if (v.courriel && !adresseCourrielSchema.safeParse(v.courriel).success) {
      ctx.addIssue({ code: 'custom', path: ['courriel'], message: 'Adresse courriel invalide.' });
    }
    if (!v.sansDomicileFixe && adresseCommencee(v.adresse)) {
      if (!v.adresse.ligne1) {
        ctx.addIssue({
          code: 'custom',
          path: ['adresse', 'ligne1'],
          message: 'Indiquez le numéro et la rue.',
        });
      }
      if (!v.adresse.ville) {
        ctx.addIssue({ code: 'custom', path: ['adresse', 'ville'], message: 'Indiquez la ville.' });
      }
      const cp = codePostalSchema.safeParse(v.adresse.codePostal);
      if (!cp.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['adresse', 'codePostal'],
          message: cp.error.issues[0]?.message ?? 'Code postal invalide.',
        });
      }
    }
    if (v.interpretariat && v.langueInterpretariat.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['langueInterpretariat'],
        message: 'Précisez la langue d’interprétariat.',
      });
    }
  });

export type FormulaireDossier = z.input<typeof formulaireDossierSchema>;

function adresseCommencee(a: FormulaireDossier['adresse']): boolean {
  return [a.ligne1, a.ligne2, a.ville, a.codePostal].some((x) => x.trim() !== '');
}

/** Valeurs par défaut d'un nouveau formulaire. */
export function valeursInitiales(mode: ModeAttribution): FormulaireDossier {
  return {
    nom: '',
    prenom: '',
    nomUsage: '',
    dateNaissance: '',
    lieuNaissance: '',
    genre: '',
    langues: [],
    interpretariat: false,
    langueInterpretariat: '',
    telephones: [{ numero: '', type: 'mobile', principal: true }],
    courriel: '',
    sansDomicileFixe: false,
    adresse: { ligne1: '', ligne2: '', ville: '', province: 'QC', codePostal: '' },
    adresseDomiciliation: '',
    preferenceContact: '',
    situationMatrimoniale: '',
    domaines: [],
    attribution: { referentId: null, equipeIds: [], inclusion: mode === 'soi' ? 'referent' : 'aucun' },
  };
}

/** Champs validés à chaque étape de l'assistant (ouverture complète). */
export const CHAMPS_PAR_ETAPE = {
  etatCivil: [
    'nom',
    'prenom',
    'nomUsage',
    'dateNaissance',
    'lieuNaissance',
    'genre',
    'langues',
    'interpretariat',
    'langueInterpretariat',
  ],
  coordonnees: [
    'telephones',
    'courriel',
    'sansDomicileFixe',
    'adresse',
    'adresseDomiciliation',
    'preferenceContact',
  ],
  situation: ['situationMatrimoniale', 'domaines'],
  attribution: ['attribution'],
} as const satisfies Record<string, readonly (keyof FormulaireDossier)[]>;

// ---------------------------------------------------------------------------
// Attribution (équipe initiale)
// ---------------------------------------------------------------------------

/**
 * Ce que le rôle peut décider à la création :
 * - `libre` : référent et équipe au choix ;
 * - `soi` : s'inscrire soi-même (référent ou simple membre) ;
 * - `referent` : désigner le référent seulement (équipe = référent) ;
 * - `aucune` : aucune attribution (faite ensuite par la coordination).
 */
export type ModeAttribution = 'libre' | 'soi' | 'referent' | 'aucune';

export function modeAttribution(acteur: Acteur): ModeAttribution {
  const p = permissionsEffectives(acteur);
  if (acteur.role === 'superadmin') return 'libre';
  if (acteur.role === 'admin' && (p.dossiers >= 2 || p.assignations >= 2)) return 'libre';
  if (acteur.role === 'intervenant') return 'soi';
  if (acteur.role === 'accueil') return 'referent';
  return 'aucune';
}

/** Équipe initiale conforme aux règles pour le mode et la saisie. */
export function equipeInitiale(
  mode: ModeAttribution,
  attribution: FormulaireDossier['attribution'],
  uid: string,
): { referentId: string | null; equipeIds: string[] } {
  switch (mode) {
    case 'libre': {
      const referentId = attribution.referentId || null;
      const equipe = new Set(attribution.equipeIds.filter(Boolean));
      if (referentId) equipe.add(referentId);
      return { referentId, equipeIds: [...equipe] };
    }
    case 'soi':
      if (attribution.inclusion === 'referent') return { referentId: uid, equipeIds: [uid] };
      if (attribution.inclusion === 'membre') return { referentId: null, equipeIds: [uid] };
      return { referentId: null, equipeIds: [] };
    case 'referent':
      return attribution.referentId
        ? { referentId: attribution.referentId, equipeIds: [attribution.referentId] }
        : { referentId: null, equipeIds: [] };
    case 'aucune':
      return { referentId: null, equipeIds: [] };
  }
}

/** Canal de création selon le rôle (le canal `portail` est réservé à l'API). */
export function canalCreation(role: Role): Exclude<CanalDossier, 'portail'> {
  return role === 'accueil' ? 'accueil' : 'intervenant';
}

// ---------------------------------------------------------------------------
// Construction du document
// ---------------------------------------------------------------------------

/** Identité nettoyée (sans champ vide). */
export function identiteDepuis(v: FormulaireDossier): Identite {
  const t = (s: string) => s.trim();
  const langues = [...new Set(v.langues.map(t).filter(Boolean))];
  return {
    nom: t(v.nom),
    prenom: t(v.prenom),
    ...(t(v.nomUsage) ? { nomUsage: t(v.nomUsage) } : {}),
    ...(t(v.dateNaissance) ? { dateNaissance: t(v.dateNaissance) } : {}),
    ...(t(v.lieuNaissance) ? { lieuNaissance: t(v.lieuNaissance) } : {}),
    ...(v.genre ? { genre: v.genre } : {}),
    langues,
    interpretariat: v.interpretariat,
    ...(v.interpretariat && t(v.langueInterpretariat)
      ? { langueInterpretariat: t(v.langueInterpretariat) }
      : {}),
  };
}

/** Téléphones non vides ; exactement un numéro principal s'il y en a. */
export function telephonesDepuis(v: FormulaireDossier): Telephone[] {
  const liste = v.telephones
    .map((x) => ({ numero: x.numero.trim(), type: x.type, principal: x.principal }))
    .filter((x) => x.numero !== '');
  const indexPrincipal = Math.max(
    0,
    liste.findIndex((x) => x.principal),
  );
  return liste.map((x, i) => ({ ...x, principal: i === indexPrincipal }));
}

/** Coordonnées nettoyées (adresse ignorée pour une personne sans domicile fixe). */
export function coordonneesDepuis(v: FormulaireDossier): Coordonnees {
  const a = v.adresse;
  const adresse =
    !v.sansDomicileFixe && adresseCommencee(a)
      ? {
          ligne1: a.ligne1.trim(),
          ...(a.ligne2.trim() ? { ligne2: a.ligne2.trim() } : {}),
          ville: a.ville.trim(),
          province: a.province,
          codePostal: formaterCodePostal(a.codePostal),
        }
      : null;
  return {
    telephones: telephonesDepuis(v),
    ...(v.courriel.trim() ? { courriel: v.courriel.trim().toLowerCase() } : {}),
    ...(adresse ? { adresse } : {}),
    sansDomicileFixe: v.sansDomicileFixe,
    ...(v.adresseDomiciliation.trim() ? { adresseDomiciliation: v.adresseDomiciliation.trim() } : {}),
    ...(v.preferenceContact ? { preferenceContact: v.preferenceContact } : {}),
  };
}

/** « h2x1y4 » → « H2X 1Y4 ». */
export function formaterCodePostal(cp: string): string {
  const c = cp.replace(/\s/g, '').toUpperCase();
  return c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
}

/** Document dossier à créer, SANS les champs posés par la couche d'écriture (`ouvertLe`, champs d'audit). */
export type NouveauDossier = Omit<Dossier, 'creeLe' | 'creePar' | 'modifieLe' | 'modifiePar' | 'ouvertLe'>;

export function construireDossier(
  v: FormulaireDossier,
  ctx: { numero: string; uid: string; role: Role; mode: ModeAttribution },
): NouveauDossier {
  const identite = identiteDepuis(v);
  const coordonnees = coordonneesDepuis(v);
  const { referentId, equipeIds } = equipeInitiale(ctx.mode, v.attribution, ctx.uid);
  return {
    numero: ctx.numero,
    statut: 'actif',
    canal: canalCreation(ctx.role),
    identite,
    coordonnees,
    ...(v.situationMatrimoniale ? { situationMatrimoniale: v.situationMatrimoniale } : {}),
    recherche: jetonsRecherche({ numero: ctx.numero, identite, coordonnees }).slice(0, 100),
    cleDoublon: cleDoublon(identite),
    referentId,
    equipeIds,
    beneficiaireUid: null,
    domaines: [...new Set(v.domaines)],
    urgenceGlobale: null,
    urgences: {},
    consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
  };
}
