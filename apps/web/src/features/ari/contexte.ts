/**
 * Assemblage et pseudonymisation du contexte de dossier envoyé à Ari (fonctions pures, testées).
 *
 * Règles (docs/ARCHITECTURE.md §9) :
 * - seules les données que l'utilisateur a déjà le droit de lire sont passées ici (l'appelant filtre avec `peut()`) ;
 * - les notes **confidentielles ne sont jamais incluses** (filtrées ici aussi, par sécurité) ;
 * - noms (personne accompagnée, foyer, contacts, personnel) → jetons « [Personne A] », « [Intervenant·e A] » ;
 * - aucune coordonnée (téléphones, courriels, adresse) ; date de naissance → âge ;
 * - filtre de motifs (courriels, téléphones, NAS, RAMQ, codes postaux, adresses…) sur tout le texte final ;
 * - la table de correspondance reste en mémoire sur l'appareil (dé-pseudonymisation locale de la réponse).
 */
import {
  calculerAge,
  LIBELLES_DOMAINE,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_HORIZON_OBJECTIF,
  LIBELLES_LIEN_FOYER,
  LIBELLES_MODALITE_NOTE,
  LIBELLES_STATUT_DOSSIER,
  LIBELLES_STATUT_ETAPE,
  LIBELLES_STATUT_OBJECTIF,
  LIBELLES_STATUT_ORIENTATION,
  LIBELLES_TYPE_EVALUATION,
  LIBELLES_TYPE_RESPONSABLE_ETAPE,
  LIBELLES_URGENCE,
  LIMITES_ARI,
  Pseudonymiseur,
  type DomaineEvaluation,
  type Dossier,
  type Etape,
  type Evaluation,
  type MembreFoyer,
  type Note,
  type Objectif,
  type Orientation,
  type Partenaire,
} from '@diane/shared';

/** Date déjà convertie par l'appelant (Timestamp Firestore → Date). */
type AvecDate<T, K extends keyof T> = Omit<T, K> & { [P in K]?: Date | null };

export interface DonneesContexteDossier {
  dossier: Pick<
    Dossier,
    'statut' | 'identite' | 'domaines' | 'urgenceGlobale' | 'urgences' | 'coordonnees' | 'consentement'
  >;
  foyer?: readonly Pick<MembreFoyer, 'prenom' | 'nom' | 'dateNaissance' | 'lien' | 'aCharge'>[];
  /** Contacts : seuls leurs noms sont utilisés, pour être pseudonymisés s'ils apparaissent dans les textes. */
  contacts?: readonly { nom: string; prenom?: string | null }[];
  /** Membres du personnel cités (référent, auteurs) : noms pseudonymisés. */
  personnel?: readonly { nom: string; prenom: string }[];
  evaluations?: readonly Pick<
    AvecDate<Evaluation, 'date'>,
    'type' | 'date' | 'urgenceGlobale' | 'synthese' | 'domaines'
  >[];
  objectifs?: readonly (Pick<
    Objectif,
    'titre' | 'description' | 'domaine' | 'horizon' | 'statut' | 'ordre'
  > & { id: string })[];
  etapes?: readonly Pick<
    Etape,
    'objectifId' | 'titre' | 'statut' | 'echeance' | 'responsableType' | 'ordre'
  >[];
  orientations?: readonly Pick<
    AvecDate<Orientation, 'dateEnvoi'>,
    'partenaireNom' | 'motif' | 'domaine' | 'statut' | 'dateEnvoi'
  >[];
  notes?: readonly Pick<
    AvecDate<Note, 'date'>,
    'date' | 'modalite' | 'thematiques' | 'contenu' | 'confidentialite'
  >[];
  /** Annuaire (fonction « partenaires pertinents ») : organismes, pas de données personnelles de contact. */
  partenaires?: readonly Pick<
    Partenaire,
    'nom' | 'categories' | 'domaines' | 'description' | 'criteresAdmissibilite' | 'territoire'
  >[];
}

export interface OptionsContexte {
  maintenant?: Date;
  /** Nombre maximal de notes d'équipe récentes. */
  notesMax?: number;
  maxCaracteres?: number;
}

export interface ContexteDossierAri {
  /** Texte pseudonymisé et filtré, prêt à l'envoi (aperçu affiché à l'utilisateur). */
  contexte: string;
  /** Table locale pour dé-pseudonymiser la réponse (jamais envoyée). */
  pseudonymiseur: Pseudonymiseur;
  /** Le contexte a été tronqué pour respecter la limite. */
  tronque: boolean;
}

const jour = (d: Date | null | undefined): string => (d ? d.toISOString().slice(0, 10) : 'date inconnue');
const court = (t: string | null | undefined, max: number): string => {
  const s = (t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Construit le contexte pseudonymisé d'un dossier. */
export function construireContexteDossier(
  d: DonneesContexteDossier,
  o: OptionsContexte = {},
): ContexteDossierAri {
  const maintenant = o.maintenant ?? new Date();
  const p = new Pseudonymiseur();
  const id = d.dossier.identite;

  // Ordre d'enregistrement = ordre des jetons : la personne accompagnée est toujours « [Personne A] ».
  const principal = p.ajouterPersonne([id.prenom, id.nom, id.nomUsage], `${id.prenom} ${id.nom}`.trim());
  const foyer = (d.foyer ?? []).map((m) => ({
    m,
    jeton: p.ajouterPersonne([m.prenom, m.nom], [m.prenom, m.nom].filter(Boolean).join(' ')),
  }));
  for (const c of d.contacts ?? [])
    p.ajouterPersonne([c.prenom, c.nom], [c.prenom, c.nom].filter(Boolean).join(' '));
  for (const s of d.personnel ?? [])
    p.ajouterPersonne([s.prenom, s.nom], `${s.prenom} ${s.nom}`, 'Intervenant·e');

  const l: string[] = [];
  l.push('# Dossier (données pseudonymisées)');
  const age = calculerAge(id.dateNaissance ?? null, maintenant);
  l.push(
    `- Personne accompagnée : ${principal}${age !== null ? `, ${age} ans` : ''}` +
      `${id.langues?.length ? ` ; langues : ${id.langues.join(', ')}` : ''}` +
      `${id.interpretariat ? ` ; interprétariat requis${id.langueInterpretariat ? ` (${id.langueInterpretariat})` : ''}` : ''}`,
  );
  l.push(`- Statut du dossier : ${LIBELLES_STATUT_DOSSIER[d.dossier.statut]}`);
  if (d.dossier.domaines.length)
    l.push(`- Domaines : ${d.dossier.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', ')}`);
  if (d.dossier.urgenceGlobale) l.push(`- Urgence globale : ${LIBELLES_URGENCE[d.dossier.urgenceGlobale]}`);
  const urgences = Object.entries(d.dossier.urgences ?? {}) as [
    DomaineEvaluation,
    keyof typeof LIBELLES_URGENCE,
  ][];
  if (urgences.length) {
    l.push(
      `- Urgences par domaine : ${urgences.map(([k, v]) => `${LIBELLES_DOMAINE_EVALUATION[k]} ${LIBELLES_URGENCE[v]}`).join(' ; ')}`,
    );
  }
  if (d.dossier.coordonnees?.sansDomicileFixe) l.push('- Sans domicile fixe');
  if (d.dossier.consentement) {
    l.push(
      `- Consentement : partage avec les partenaires ${d.dossier.consentement.partagePartenaires ? 'autorisé' : 'non autorisé'}`,
    );
  }

  if (foyer.length) {
    l.push('', '## Foyer');
    for (const { m, jeton } of foyer) {
      const a = calculerAge(m.dateNaissance ?? null, maintenant);
      l.push(
        `- ${jeton} — ${LIBELLES_LIEN_FOYER[m.lien]}${a !== null ? `, ${a} ans` : ''}${m.aCharge ? ', à charge' : ''}`,
      );
    }
  }

  const evals = [...(d.evaluations ?? [])].sort(
    (a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0),
  );
  const ev = evals[0];
  if (ev) {
    l.push('', `## Dernière évaluation (${LIBELLES_TYPE_EVALUATION[ev.type]}, ${jour(ev.date)})`);
    l.push(`- Urgence globale : ${LIBELLES_URGENCE[ev.urgenceGlobale]}`);
    for (const [k, v] of Object.entries(ev.domaines ?? {}) as [
      DomaineEvaluation,
      { niveau: keyof typeof LIBELLES_URGENCE; besoins: string[]; commentaire?: string },
    ][]) {
      l.push(
        `- ${LIBELLES_DOMAINE_EVALUATION[k]} : ${LIBELLES_URGENCE[v.niveau]}` +
          `${v.besoins?.length ? ` ; besoins : ${v.besoins.join(', ')}` : ''}` +
          `${v.commentaire ? ` ; ${court(v.commentaire, 400)}` : ''}`,
      );
    }
    if (ev.synthese) l.push(`- Synthèse : ${court(ev.synthese, 1200)}`);
  }

  const objectifs = [...(d.objectifs ?? [])].sort((a, b) => a.ordre - b.ordre);
  if (objectifs.length) {
    l.push('', '## Plan d’action');
    for (const ob of objectifs) {
      l.push(
        `- Objectif : ${court(ob.titre, 200)} (${LIBELLES_DOMAINE[ob.domaine]}, ${LIBELLES_HORIZON_OBJECTIF[ob.horizon]}, ${LIBELLES_STATUT_OBJECTIF[ob.statut]})` +
          `${ob.description ? ` — ${court(ob.description, 300)}` : ''}`,
      );
      for (const e of [...(d.etapes ?? [])]
        .filter((x) => x.objectifId === ob.id)
        .sort((a, b) => a.ordre - b.ordre)) {
        l.push(
          `  - Étape : ${court(e.titre, 200)} — ${LIBELLES_STATUT_ETAPE[e.statut]}` +
            `${e.echeance ? `, échéance ${e.echeance}` : ''}, responsable : ${LIBELLES_TYPE_RESPONSABLE_ETAPE[e.responsableType]}`,
        );
      }
    }
  }

  if (d.orientations?.length) {
    l.push('', '## Orientations');
    for (const or of d.orientations) {
      l.push(
        `- ${or.partenaireNom} (${LIBELLES_DOMAINE[or.domaine]}) — ${LIBELLES_STATUT_ORIENTATION[or.statut]}, envoyée le ${jour(or.dateEnvoi)} ; motif : ${court(or.motif, 300)}`,
      );
    }
  }

  // Notes : JAMAIS les confidentielles (double garde : l'appelant ne les charge pas).
  const notes = (d.notes ?? [])
    .filter((n) => n.confidentialite === 'equipe')
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    .slice(0, o.notesMax ?? 8);
  if (notes.length) {
    l.push('', '## Notes d’équipe récentes (de la plus récente à la plus ancienne)');
    for (const n of notes) {
      const th = n.thematiques?.length
        ? ` (${n.thematiques.map((t) => LIBELLES_DOMAINE[t]).join(', ')})`
        : '';
      l.push(`- ${jour(n.date)} — ${LIBELLES_MODALITE_NOTE[n.modalite]}${th} : ${court(n.contenu, 1500)}`);
    }
  }

  if (d.partenaires?.length) {
    l.push('', '## Annuaire des partenaires (extrait)');
    for (const pa of d.partenaires.slice(0, 40)) {
      l.push(
        `- ${pa.nom} — ${pa.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', ')}` +
          `${pa.territoire ? ` ; territoire : ${court(pa.territoire, 80)}` : ''}` +
          `${pa.description ? ` ; ${court(pa.description, 200)}` : ''}` +
          `${pa.criteresAdmissibilite ? ` ; critères : ${court(pa.criteresAdmissibilite, 200)}` : ''}`,
      );
    }
  }

  let contexte = p.pseudonymiser(l.join('\n'));
  const max = o.maxCaracteres ?? LIMITES_ARI.caracteresContexteMax;
  const tronque = contexte.length > max;
  if (tronque) contexte = `${contexte.slice(0, max - 40)}\n[… contexte tronqué]`;
  return { contexte, pseudonymiseur: p, tronque };
}
