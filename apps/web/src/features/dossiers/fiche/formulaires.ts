/**
 * Schémas des formulaires de la fiche (valeurs « de saisie » : chaînes vides pour les champs facultatifs)
 * et conversions PURES vers les données Firestore (champs vides → absents). Bâtis sur les schémas de
 * `@diane/shared` ; testés dans `formulaires.test.ts`.
 */
import {
  adresseCourrielSchema,
  codePostalSchema,
  dateCivile,
  dateCivileSchema,
  domaineEvaluationSchema,
  evaluationDomaineSchema,
  GENRES,
  LIENS_FOYER,
  MODES_CONSENTEMENT,
  MOTIFS_CLOTURE,
  numeroTelephoneSchema,
  PREFERENCES_CONTACT,
  PROVINCES,
  ROLES_CONTACT,
  signatureDataUrlSchema,
  SITUATIONS_MATRIMONIALES,
  STATUTS_HISTORIQUE,
  TAILLE_MAX_FICHIER,
  telephoneSchema,
  texteCourtSchema,
  texteMoyenSchema,
  texteRequisSchema,
  TYPES_EVALUATION,
  TYPES_HISTORIQUE,
  estMimeAutorise,
  mimeDepuisNomFichier,
  type ContactDossier,
  type ContactDossierSaisie,
  type Coordonnees,
  type Dossier,
  type Historique,
  type HistoriqueSaisie,
  type Identite,
  type MembreFoyer,
  type MembreFoyerSaisie,
  type SituationMatrimoniale,
} from '@diane/shared';
import { z } from 'zod';

const MSG_REQUIS = 'Ce champ est obligatoire.';

/** Chaîne vide ou valeur d'énumération. */
function enumOuVide<const T extends readonly [string, ...string[]]>(valeurs: T) {
  return z.union([z.enum(valeurs), z.literal('')]);
}

/** Date civile facultative (`''` = absente). */
const dateFacultative = z.union([z.literal(''), dateCivileSchema]);

/** `''` → `undefined` ; les autres chaînes sont rognées. */
export function vide<T extends string>(v: T | '' | undefined | null): T | undefined {
  if (v == null) return undefined;
  const t = v.trim() as T;
  return t === '' ? undefined : t;
}

/** Aujourd'hui en date civile locale. */
function aujourdhui(): string {
  return dateCivile(new Date());
}

// ---------------------------------------------------------------------------
// Identité, coordonnées, situation matrimoniale
// ---------------------------------------------------------------------------

export const formulaireIdentiteSchema = z
  .object({
    nom: texteRequisSchema,
    prenom: texteRequisSchema,
    nomUsage: texteCourtSchema,
    dateNaissance: dateFacultative.refine((v) => v === '' || v <= aujourdhui(), {
      message: 'La date de naissance ne peut pas être dans le futur.',
    }),
    lieuNaissance: texteCourtSchema,
    genre: enumOuVide(GENRES),
    /** Langues séparées par des virgules. */
    langues: z.string().max(1200),
    interpretariat: z.boolean(),
    langueInterpretariat: texteCourtSchema,
    situationMatrimoniale: enumOuVide(SITUATIONS_MATRIMONIALES),
    telephones: z.array(telephoneSchema).max(10, 'Dix numéros au maximum.'),
    courriel: z.union([z.literal(''), adresseCourrielSchema]),
    preferenceContact: enumOuVide(PREFERENCES_CONTACT),
    sansDomicileFixe: z.boolean(),
    adresseDomiciliation: texteMoyenSchema,
    adresse: z.object({
      ligne1: texteCourtSchema,
      ligne2: texteCourtSchema,
      ville: texteCourtSchema,
      province: enumOuVide(PROVINCES),
      codePostal: z.string().max(10),
    }),
  })
  .superRefine((v, ctx) => {
    const langues = decouperLangues(v.langues);
    if (langues.length > 20) {
      ctx.addIssue({ code: 'custom', path: ['langues'], message: 'Vingt langues au maximum.' });
    }
    if (langues.some((l) => l.length > 60)) {
      ctx.addIssue({
        code: 'custom',
        path: ['langues'],
        message: 'Nom de langue trop long (60 caractères).',
      });
    }
    if (v.interpretariat && !v.langueInterpretariat.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['langueInterpretariat'],
        message: 'Précisez la langue d’interprétariat.',
      });
    }
    const a = v.adresse;
    const commencee = [a.ligne1, a.ligne2, a.ville, a.codePostal].some((x) => x.trim() !== '');
    if (commencee) {
      if (!a.ligne1.trim())
        ctx.addIssue({ code: 'custom', path: ['adresse', 'ligne1'], message: MSG_REQUIS });
      if (!a.ville.trim()) ctx.addIssue({ code: 'custom', path: ['adresse', 'ville'], message: MSG_REQUIS });
      if (!a.province) ctx.addIssue({ code: 'custom', path: ['adresse', 'province'], message: MSG_REQUIS });
      const cp = codePostalSchema.safeParse(a.codePostal);
      if (!cp.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['adresse', 'codePostal'],
          message: cp.error.issues[0]?.message ?? 'Code postal invalide.',
        });
      }
    }
  });

export type ValeursIdentite = z.input<typeof formulaireIdentiteSchema>;
export type SaisieIdentite = z.output<typeof formulaireIdentiteSchema>;

/** Langues saisies « français, anglais ; espagnol » → liste nettoyée sans doublon. */
export function decouperLangues(texte: string): string[] {
  const vues = new Set<string>();
  const res: string[] = [];
  for (const brut of texte.split(/[,;\n]/)) {
    const l = brut.trim().replace(/\s+/g, ' ');
    const cle = l.toLocaleLowerCase('fr-CA');
    if (!l || vues.has(cle)) continue;
    vues.add(cle);
    res.push(l);
  }
  return res;
}

/** Valeurs initiales du formulaire à partir du dossier. */
export function valeursIdentite(
  d: Pick<Dossier, 'identite' | 'coordonnees' | 'situationMatrimoniale'>,
): ValeursIdentite {
  const { identite: i, coordonnees: c } = d;
  const province = (PROVINCES as readonly string[]).includes(c.adresse?.province ?? '')
    ? (c.adresse?.province as (typeof PROVINCES)[number])
    : '';
  return {
    nom: i.nom,
    prenom: i.prenom,
    nomUsage: i.nomUsage ?? '',
    dateNaissance: i.dateNaissance ?? '',
    lieuNaissance: i.lieuNaissance ?? '',
    genre: i.genre ?? '',
    langues: i.langues.join(', '),
    interpretariat: i.interpretariat,
    langueInterpretariat: i.langueInterpretariat ?? '',
    situationMatrimoniale: d.situationMatrimoniale ?? '',
    telephones: c.telephones.map((t) => ({ ...t })),
    courriel: c.courriel ?? '',
    preferenceContact: c.preferenceContact ?? '',
    sansDomicileFixe: c.sansDomicileFixe,
    adresseDomiciliation: c.adresseDomiciliation ?? '',
    adresse: {
      ligne1: c.adresse?.ligne1 ?? '',
      ligne2: c.adresse?.ligne2 ?? '',
      ville: c.adresse?.ville ?? '',
      province: c.adresse ? province : 'QC',
      codePostal: c.adresse?.codePostal ?? '',
    },
  };
}

/**
 * Données à écrire (`identite`, `coordonnees`, `situationMatrimoniale`) : champs vides absents,
 * un seul téléphone principal (le premier si aucun n'est marqué), code postal normalisé « A1A 1A1 ».
 */
export function donneesIdentite(v: SaisieIdentite): {
  identite: Identite;
  coordonnees: Coordonnees;
  situationMatrimoniale: SituationMatrimoniale | undefined;
} {
  const langueInterpretariat = v.interpretariat ? vide(v.langueInterpretariat) : undefined;
  const identite: Identite = {
    nom: v.nom.trim(),
    prenom: v.prenom.trim(),
    langues: decouperLangues(v.langues),
    interpretariat: v.interpretariat,
    ...(vide(v.nomUsage) ? { nomUsage: vide(v.nomUsage) } : {}),
    ...(vide(v.dateNaissance) ? { dateNaissance: vide(v.dateNaissance) } : {}),
    ...(vide(v.lieuNaissance) ? { lieuNaissance: vide(v.lieuNaissance) } : {}),
    ...(v.genre ? { genre: v.genre } : {}),
    ...(langueInterpretariat ? { langueInterpretariat } : {}),
  };

  let principalVu = false;
  const telephones = v.telephones.map((t) => {
    const principal = t.principal && !principalVu;
    if (principal) principalVu = true;
    return { numero: t.numero.trim(), type: t.type, principal };
  });
  if (!principalVu && telephones[0]) telephones[0].principal = true;

  const a = v.adresse;
  const adresseRemplie = !!a.ligne1.trim() && !!a.ville.trim() && !!a.province && !!a.codePostal.trim();
  const codePostal = a.codePostal.trim().toUpperCase().replace(/\s+/g, '');
  const coordonnees: Coordonnees = {
    telephones,
    sansDomicileFixe: v.sansDomicileFixe,
    ...(vide(v.courriel) ? { courriel: vide(v.courriel) } : {}),
    ...(v.preferenceContact ? { preferenceContact: v.preferenceContact } : {}),
    ...(vide(v.adresseDomiciliation) ? { adresseDomiciliation: vide(v.adresseDomiciliation) } : {}),
    ...(adresseRemplie
      ? {
          adresse: {
            ligne1: a.ligne1.trim(),
            ...(vide(a.ligne2) ? { ligne2: vide(a.ligne2) } : {}),
            ville: a.ville.trim(),
            province: a.province,
            codePostal:
              codePostal.length === 6 ? `${codePostal.slice(0, 3)} ${codePostal.slice(3)}` : codePostal,
          },
        }
      : {}),
  };
  return { identite, coordonnees, situationMatrimoniale: v.situationMatrimoniale || undefined };
}

// ---------------------------------------------------------------------------
// Contacts (personnes ressources, contacts d'urgence)
// ---------------------------------------------------------------------------

export const formulaireContactSchema = z.object({
  nom: texteRequisSchema,
  prenom: texteCourtSchema,
  lien: texteRequisSchema,
  role: z.enum(ROLES_CONTACT),
  telephone: z.union([z.literal(''), numeroTelephoneSchema]),
  courriel: z.union([z.literal(''), adresseCourrielSchema]),
  notes: texteMoyenSchema,
});
export type ValeursContact = z.input<typeof formulaireContactSchema>;

export const CHAMPS_FACULTATIFS_CONTACT = ['prenom', 'telephone', 'courriel', 'notes'] as const;

export function valeursContact(c?: ContactDossier): ValeursContact {
  return {
    nom: c?.nom ?? '',
    prenom: c?.prenom ?? '',
    lien: c?.lien ?? '',
    role: c?.role ?? 'urgence',
    telephone: c?.telephone ?? '',
    courriel: c?.courriel ?? '',
    notes: c?.notes ?? '',
  };
}

export function donneesContact(v: z.output<typeof formulaireContactSchema>): ContactDossierSaisie {
  return {
    nom: v.nom.trim(),
    lien: v.lien.trim(),
    role: v.role,
    prenom: vide(v.prenom),
    telephone: vide(v.telephone),
    courriel: vide(v.courriel),
    notes: vide(v.notes),
  };
}

// ---------------------------------------------------------------------------
// Foyer
// ---------------------------------------------------------------------------

export const formulaireFoyerSchema = z.object({
  prenom: texteRequisSchema,
  nom: texteCourtSchema,
  dateNaissance: dateFacultative,
  lien: z.enum(LIENS_FOYER),
  aCharge: z.boolean(),
  notes: texteMoyenSchema,
});
export type ValeursFoyer = z.input<typeof formulaireFoyerSchema>;

export const CHAMPS_FACULTATIFS_FOYER = ['nom', 'dateNaissance', 'notes'] as const;

export function valeursFoyer(m?: MembreFoyer): ValeursFoyer {
  return {
    prenom: m?.prenom ?? '',
    nom: m?.nom ?? '',
    dateNaissance: m?.dateNaissance ?? '',
    lien: m?.lien ?? 'enfant',
    aCharge: m?.aCharge ?? true,
    notes: m?.notes ?? '',
  };
}

export function donneesFoyer(v: z.output<typeof formulaireFoyerSchema>): MembreFoyerSaisie {
  return {
    prenom: v.prenom.trim(),
    lien: v.lien,
    aCharge: v.aCharge,
    nom: vide(v.nom),
    dateNaissance: vide(v.dateNaissance),
    notes: vide(v.notes),
  };
}

// ---------------------------------------------------------------------------
// Historique et démarches
// ---------------------------------------------------------------------------

export const formulaireHistoriqueSchema = z
  .object({
    type: z.enum(TYPES_HISTORIQUE),
    organisme: texteRequisSchema,
    referentExterne: texteCourtSchema,
    nature: texteRequisSchema,
    statut: z.enum(STATUTS_HISTORIQUE),
    dateDebut: dateFacultative,
    dateFin: dateFacultative,
    notes: texteMoyenSchema,
  })
  .refine((v) => !v.dateDebut || !v.dateFin || v.dateFin >= v.dateDebut, {
    path: ['dateFin'],
    message: 'La date de fin doit suivre la date de début.',
  });
export type ValeursHistorique = z.input<typeof formulaireHistoriqueSchema>;

export const CHAMPS_FACULTATIFS_HISTORIQUE = ['referentExterne', 'dateDebut', 'dateFin', 'notes'] as const;

export function valeursHistorique(h?: Historique): ValeursHistorique {
  return {
    type: h?.type ?? 'accompagnement',
    organisme: h?.organisme ?? '',
    referentExterne: h?.referentExterne ?? '',
    nature: h?.nature ?? '',
    statut: h?.statut ?? 'en_cours',
    dateDebut: h?.dateDebut ?? '',
    dateFin: h?.dateFin ?? '',
    notes: h?.notes ?? '',
  };
}

export function donneesHistorique(v: z.output<typeof formulaireHistoriqueSchema>): HistoriqueSaisie {
  return {
    type: v.type,
    organisme: v.organisme.trim(),
    nature: v.nature.trim(),
    statut: v.statut,
    referentExterne: vide(v.referentExterne),
    dateDebut: vide(v.dateDebut),
    dateFin: vide(v.dateFin),
    notes: vide(v.notes),
  };
}

// ---------------------------------------------------------------------------
// Consentement
// ---------------------------------------------------------------------------

/** Fichier joint (formulaire papier). */
const fichierSchema = z.custom<File | null>(
  (v) => v === null || (typeof File !== 'undefined' && v instanceof File),
  { message: 'Fichier invalide.' },
);

/** Type MIME effectif d'un fichier (type déclaré, sinon déduit de l'extension). */
export function mimeFichier(f: { type: string; name: string }): string {
  return f.type || mimeDepuisNomFichier(f.name) || '';
}

export const formulaireConsentementSchema = z
  .object({
    textePresente: z.boolean(),
    partageEquipe: z.boolean(),
    partagePartenaires: z.boolean(),
    mode: z.enum(MODES_CONSENTEMENT),
    signataire: texteRequisSchema,
    date: dateCivileSchema,
    valideJusquau: dateFacultative,
    signatureDataUrl: z.string().nullable(),
    fichier: fichierSchema,
  })
  .superRefine((v, ctx) => {
    if (!v.textePresente) {
      ctx.addIssue({
        code: 'custom',
        path: ['textePresente'],
        message: 'Confirmez que le texte a été présenté et compris.',
      });
    }
    if (v.date > aujourdhui()) {
      ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur.' });
    }
    if (v.valideJusquau && v.valideJusquau < v.date) {
      ctx.addIssue({
        code: 'custom',
        path: ['valideJusquau'],
        message: 'La fin de validité doit suivre la date du recueil.',
      });
    } else if (v.valideJusquau && v.valideJusquau < aujourdhui()) {
      // Les règles refusent un consentement « valide » adossé à une pièce déjà échue (N-09).
      ctx.addIssue({
        code: 'custom',
        path: ['valideJusquau'],
        message:
          'Cette date est déjà passée : le consentement serait échu dès son enregistrement. Choisissez une date à venir (aujourd’hui au plus tôt) ou laissez le champ vide.',
      });
    }
    if (v.mode === 'signature_electronique') {
      if (!v.signatureDataUrl) {
        ctx.addIssue({ code: 'custom', path: ['signatureDataUrl'], message: 'La signature est requise.' });
      } else if (!signatureDataUrlSchema.safeParse(v.signatureDataUrl).success) {
        ctx.addIssue({
          code: 'custom',
          path: ['signatureDataUrl'],
          message: 'Signature invalide ou trop volumineuse.',
        });
      }
    }
    if (v.mode === 'papier_televerse') {
      if (!v.fichier) {
        ctx.addIssue({ code: 'custom', path: ['fichier'], message: 'Joignez le formulaire signé.' });
      } else if (v.fichier.size > TAILLE_MAX_FICHIER) {
        ctx.addIssue({ code: 'custom', path: ['fichier'], message: 'Le fichier dépasse 15 Mo.' });
      } else if (!estMimeAutorise(mimeFichier(v.fichier))) {
        ctx.addIssue({
          code: 'custom',
          path: ['fichier'],
          message: 'Type de fichier non accepté (PDF, image ou document bureautique).',
        });
      }
    }
  });
export type ValeursConsentement = z.input<typeof formulaireConsentementSchema>;

/** Validité par défaut d'un consentement : un an, moins un jour. */
export function validiteParDefaut(depuis: Date = new Date()): string {
  const d = new Date(depuis.getFullYear() + 1, depuis.getMonth(), depuis.getDate() - 1);
  return dateCivile(d);
}

export const formulaireRevocationSchema = z.object({ motif: texteMoyenSchema });

// ---------------------------------------------------------------------------
// Évaluation
// ---------------------------------------------------------------------------

const niveauIndicateur = z.number().int().min(1).max(5);

export const formulaireEvaluationSchema = z
  .object({
    type: z.enum(TYPES_EVALUATION),
    date: dateCivileSchema,
    domaines: z.record(domaineEvaluationSchema, evaluationDomaineSchema),
    avecIndicateurs: z.boolean(),
    indicateurs: z.object({
      stabiliteResidentielle: niveauIndicateur,
      autonomieFinanciere: niveauIndicateur,
      insertion: niveauIndicateur,
      bienEtre: niveauIndicateur,
    }),
  })
  .superRefine((v, ctx) => {
    if (v.date > aujourdhui()) {
      ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur.' });
    }
    if (v.type !== 'initiale' && !v.avecIndicateurs) {
      ctx.addIssue({
        code: 'custom',
        path: ['avecIndicateurs'],
        message: 'Les indicateurs d’évolution sont requis pour un bilan ou une évaluation finale.',
      });
    }
  });
export type ValeursEvaluation = z.input<typeof formulaireEvaluationSchema>;

// ---------------------------------------------------------------------------
// Clôture
// ---------------------------------------------------------------------------

export const formulaireClotureSchema = z.object({
  motif: z.enum(MOTIFS_CLOTURE, { message: 'Choisissez un motif de clôture.' }),
  bilan: z.string().trim().min(1, 'Le bilan final est obligatoire.').max(20000),
});
export type ValeursCloture = z.input<typeof formulaireClotureSchema>;
