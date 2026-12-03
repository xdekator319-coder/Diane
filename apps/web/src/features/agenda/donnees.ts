'use client';

/**
 * Accès aux données du module agenda : lectures (hooks temps réel) et écritures (non bloquantes,
 * journalisées), conformes à `firebase/REQUETES.md` (§3 `rendezVous`, `creneaux`, `salles`).
 *
 * Champs JAMAIS écrits par le client : `rappels` (sauf `{ envoyes: [] }` à la création), `creneauId`,
 * `creneaux.statut = 'reserve'`, `creneaux.rendezVousId` (réservation = API).
 */
import {
  type Acteur,
  type AvecId,
  type Capacite,
  type CategorieCreneau,
  type CategorieRendezVous,
  type ContextePermission,
  type Creneau,
  type Dossier,
  type Horodatage,
  type LieuRendezVous,
  type RendezVous,
  type Role,
  type SalleSaisie,
  type StatutRendezVous,
  type TypeRendezVous,
  lectureAgendaComplete,
} from '@diane/shared';
import {
  deleteField,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type UpdateData,
  type WriteBatch,
} from 'firebase/firestore';
import { useMemo } from 'react';
import { toast } from 'sonner';

import { lienFicheDossier } from '@/components/commun';
import { notifier } from '@/features/notifications';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import {
  champsCreation,
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  useCollection,
  validerLot,
} from '@/lib/firestore';

import { creneauALiberer, rendezVousAAnnuler } from './logique/annulation';
import type { Occupation } from './logique/conflits';
import { formaterDateHeureFuseau, fuseauEffectif } from './logique/fuseau';

export type RendezVousAvecId = AvecId<RendezVous>;
export type CreneauAvecId = AvecId<Creneau>;

/** Nombre maximal de documents chargés par requête de période. */
export const LIMITE_PERIODE = 500;
/** Durée maximale supposée d'un rendez-vous pour la détection des conflits (fenêtre de lecture). */
const FENETRE_CONFLITS_MS = 24 * 3_600_000;

/** Onglet de la fiche dossier qui affiche les rendez-vous. */
export const ONGLET_RENDEZ_VOUS = 'rendez-vous';

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** Horodatage Firestore → Date. */
export function enDate(h: Horodatage): Date {
  return new Date(h.seconds * 1000 + Math.floor(h.nanoseconds / 1e6));
}

/** Fuseau de l'organisme (`config/organisme.fuseauHoraire`, America/Toronto par défaut). */
export function useFuseau(): string {
  const { config } = useAuth();
  return fuseauEffectif(config.organisme.fuseauHoraire);
}

const ROLES_METIER: readonly Role[] = ['superadmin', 'admin', 'intervenant', 'accueil'];

/** Droits du module (UI ; les règles Firestore revérifient toujours). */
export interface DroitsAgenda {
  lire: boolean;
  ecrire: boolean;
  /** Lecture des salles et des créneaux : personnel sauf bénévole. */
  lireRessources: boolean;
  /** Publication des créneaux : personnel sauf bénévole. */
  gererCreneaux: boolean;
  /** Gestion des salles : superadmin, admin, accueil. */
  gererSalles: boolean;
}

export function droitsAgenda(
  acteur: Acteur | null,
  peut: (c: Capacite, ctx?: ContextePermission) => boolean,
): DroitsAgenda {
  const metier = !!acteur && acteur.actif && ROLES_METIER.includes(acteur.role);
  return {
    lire: peut('agenda.lire'),
    ecrire: peut('agenda.ecrire'),
    lireRessources: metier,
    gererCreneaux: metier,
    gererSalles: metier && acteur?.role !== 'intervenant',
  };
}

export function useDroitsAgenda(): DroitsAgenda {
  const { acteur, peut } = useAuth();
  return useMemo(() => droitsAgenda(acteur, peut), [acteur, peut]);
}

/** Occupation (pour la détection des conflits) d'un rendez-vous. */
export function occupationRendezVous(r: RendezVousAvecId): Occupation {
  return {
    id: r.id,
    nature: 'rendezVous',
    debut: enDate(r.debut).getTime(),
    fin: enDate(r.fin).getTime(),
    intervenantIds: r.intervenantIds,
    salleId: r.lieu.type === 'salle' ? (r.lieu.salleId ?? null) : null,
    annulee: r.statut === 'annule',
  };
}

/** Occupation d'un créneau publié (un créneau réservé est représenté par son rendez-vous). */
export function occupationCreneau(c: CreneauAvecId): Occupation {
  return {
    id: c.id,
    nature: 'creneau',
    debut: enDate(c.debut).getTime(),
    fin: enDate(c.fin).getTime(),
    intervenantIds: [c.intervenantId],
    salleId: c.lieu.type === 'salle' ? (c.lieu.salleId ?? null) : null,
    annulee: c.statut !== 'libre',
  };
}

/** Lieu nettoyé : uniquement les champs pertinents pour son type, sans chaîne vide. */
export function nettoyerLieu(lieu: LieuRendezVous): LieuRendezVous {
  const texte = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
  const propre: LieuRendezVous = { type: lieu.type };
  if (lieu.type === 'salle') {
    if (lieu.salleId) propre.salleId = lieu.salleId;
    if (texte(lieu.salleNom)) propre.salleNom = texte(lieu.salleNom);
  }
  // L'adresse du domicile figure déjà au dossier : on ne la recopie pas dans l'agenda.
  if (lieu.type === 'exterieur' && texte(lieu.adresse)) propre.adresse = texte(lieu.adresse);
  if (texte(lieu.details)) propre.details = texte(lieu.details);
  return propre;
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

/**
 * S-07 : uid auquel restreindre les requêtes `rendezVous` (filtre `intervenantIds array-contains`)
 * quand l'acteur ne peut pas lire tout l'agenda ; `null` si la lecture complète est permise.
 */
export function filtreAgenda(
  acteur: Acteur | null,
  config?: { securite?: { partageEquipeBase?: boolean } },
): string | null {
  if (!acteur) return null;
  return lectureAgendaComplete(acteur, config) ? null : acteur.uid;
}

export function useFiltreAgenda(): string | null {
  const { acteur, config } = useAuth();
  return useMemo(() => filtreAgenda(acteur, config), [acteur, config]);
}

/**
 * Rendez-vous débutant dans [debut, fin[ ; filtré côté serveur sur un·e intervenant·e si donné.
 * Sans lecture complète de l'agenda (S-07), le filtre est toujours l'acteur lui-même.
 */
export function useRendezVousPeriode(params: {
  debut: Date;
  fin: Date;
  intervenantId: string | null;
  actif: boolean;
}) {
  const a = params.debut.getTime();
  const b = params.fin.getTime();
  const restreint = useFiltreAgenda();
  const intervenantId = restreint ?? params.intervenantId;
  const { actif } = params;
  const requete = useMemo(() => {
    if (!actif) return null;
    const bornes = [
      where('debut', '>=', Timestamp.fromMillis(a)),
      where('debut', '<', Timestamp.fromMillis(b)),
      orderBy('debut'),
      limit(LIMITE_PERIODE),
    ];
    return intervenantId
      ? query(refs.rendezVous(), where('intervenantIds', 'array-contains', intervenantId), ...bornes)
      : query(refs.rendezVous(), ...bornes);
  }, [a, b, intervenantId, actif]);
  return useCollection(requete);
}

/**
 * Rendez-vous d'un dossier : individuels (`dossierId`) et ateliers collectifs où il participe.
 * Sans lecture complète de l'agenda (S-07), les ateliers collectifs ne sont pas interrogés : la
 * requête `participantsDossierIds` n'est pas autorisée (un seul `array-contains` par requête).
 */
export function useRendezVousDossier(dossierId: string, actif: boolean) {
  const restreint = useFiltreAgenda();
  const requeteIndividuels = useMemo(
    () => (actif ? query(refs.rendezVous(), where('dossierId', '==', dossierId), orderBy('debut')) : null),
    [dossierId, actif],
  );
  // Sans orderBy : index automatique sur le champ tableau, tri local (évite un index composite).
  const requeteCollectifs = useMemo(
    () =>
      actif && !restreint
        ? query(
            refs.rendezVous(),
            where('participantsDossierIds', 'array-contains', dossierId),
            limit(LIMITE_PERIODE),
          )
        : null,
    [dossierId, actif, restreint],
  );
  const individuels = useCollection(requeteIndividuels);
  const collectifs = useCollection(requeteCollectifs);
  const donnees = useMemo(() => {
    const parId = new Map<string, RendezVousAvecId>();
    for (const r of [...individuels.donnees, ...collectifs.donnees]) parId.set(r.id, r);
    return [...parId.values()].sort((x, y) => enDate(x.debut).getTime() - enDate(y.debut).getTime());
  }, [individuels.donnees, collectifs.donnees]);
  return {
    donnees,
    chargement: individuels.chargement || collectifs.chargement,
    erreur: individuels.erreur ?? collectifs.erreur,
    accesRefuse: individuels.accesRefuse || collectifs.accesRefuse,
  };
}

/** Salles (toutes, triées par nom). */
export function useSalles(actif: boolean) {
  const requete = useMemo(() => (actif ? query(refs.salles(), orderBy('nom')) : null), [actif]);
  return useCollection(requete);
}

/** Créneaux débutant dans [debut, fin[. */
export function useCreneauxPeriode(params: { debut: Date; fin: Date; actif: boolean }) {
  const a = params.debut.getTime();
  const b = params.fin.getTime();
  const { actif } = params;
  const requete = useMemo(
    () =>
      actif
        ? query(
            refs.creneaux(),
            where('debut', '>=', Timestamp.fromMillis(a)),
            where('debut', '<', Timestamp.fromMillis(b)),
            orderBy('debut'),
            limit(LIMITE_PERIODE),
          )
        : null,
    [a, b, actif],
  );
  return useCollection(requete);
}

/**
 * Occupations (rendez-vous + créneaux libres) susceptibles de chevaucher [debut, fin[ :
 * documents débutant dans [debut − 24 h, fin[ (un rendez-vous ne dépasse pas 24 h).
 */
export function useOccupations(params: { debut: Date | null; fin: Date | null; actif: boolean }) {
  const valide = params.actif && !!params.debut && !!params.fin && params.fin > params.debut;
  const debut = new Date((params.debut?.getTime() ?? 0) - FENETRE_CONFLITS_MS);
  const fin = params.fin ?? new Date(0);
  const rdv = useRendezVousPeriode({ debut, fin, intervenantId: null, actif: valide });
  const creneaux = useCreneauxPeriode({ debut, fin, actif: valide });
  const occupations = useMemo(
    () => [...rdv.donnees.map(occupationRendezVous), ...creneaux.donnees.map(occupationCreneau)],
    [rdv.donnees, creneaux.donnees],
  );
  return { occupations, chargement: rdv.chargement || creneaux.chargement };
}

/**
 * Lecture ponctuelle des occupations d'une période (série de créneaux) : cache local si hors-ligne.
 * `restreint` (S-07, `filtreAgenda`) : seuls les rendez-vous de cet uid sont lus.
 */
export async function chargerOccupations(
  debut: Date,
  fin: Date,
  restreint: string | null,
): Promise<Occupation[]> {
  const bornes = [
    where('debut', '>=', Timestamp.fromMillis(debut.getTime() - FENETRE_CONFLITS_MS)),
    where('debut', '<', Timestamp.fromDate(fin)),
    orderBy('debut'),
  ];
  const filtre = restreint ? [where('intervenantIds', 'array-contains', restreint)] : [];
  const [rdv, creneaux] = await Promise.all([
    getDocs(query(refs.rendezVous(), ...filtre, ...bornes)),
    getDocs(query(refs.creneaux(), ...bornes)),
  ]);
  return [
    ...rdv.docs.map((d) => occupationRendezVous(d.data())),
    ...creneaux.docs.map((d) => occupationCreneau(d.data())),
  ];
}

/** Lecture ponctuelle de « mes » rendez-vous d'une période (export iCalendar). */
export async function chargerMesRendezVous(uid: string, debut: Date, fin: Date): Promise<RendezVousAvecId[]> {
  const res = await getDocs(
    query(
      refs.rendezVous(),
      where('intervenantIds', 'array-contains', uid),
      where('debut', '>=', Timestamp.fromDate(debut)),
      where('debut', '<', Timestamp.fromDate(fin)),
      orderBy('debut'),
    ),
  );
  return res.docs.map((d) => d.data());
}

// ---------------------------------------------------------------------------
// Écritures : rendez-vous
// ---------------------------------------------------------------------------

/** Données d'un rendez-vous saisies dans le dialogue (instants absolus). */
export interface DonneesRendezVous {
  titre: string;
  type: TypeRendezVous;
  categorie: CategorieRendezVous;
  debut: Date;
  fin: Date;
  dossierId: string | null;
  dossierNumero?: string;
  beneficiaireNom?: string;
  beneficiaireUid: string | null;
  participantsDossierIds?: string[];
  intervenantIds: string[];
  lieu: LieuRendezVous;
  statut: StatutRendezVous;
  visiblePortail: boolean;
  notesLogistiques?: string;
}

function champsCommuns(d: DonneesRendezVous) {
  return {
    titre: d.titre.trim(),
    type: d.type,
    categorie: d.categorie,
    debut: Timestamp.fromDate(d.debut),
    fin: Timestamp.fromDate(d.fin),
    dossierId: d.dossierId,
    beneficiaireUid: d.beneficiaireUid,
    intervenantIds: [...new Set(d.intervenantIds)],
    lieu: nettoyerLieu(d.lieu),
    statut: d.statut,
    // Le portail n'affiche que les rendez-vous d'un bénéficiaire titulaire du dossier lié.
    visiblePortail: d.beneficiaireUid ? d.visiblePortail : false,
  };
}

/** Champs facultatifs : valeur, ou absent (création) / supprimé (modification). */
function champsFacultatifs(d: DonneesRendezVous) {
  const notes = d.notesLogistiques?.trim();
  return {
    dossierNumero: d.dossierId && d.dossierNumero ? d.dossierNumero : undefined,
    beneficiaireNom: d.dossierId && d.beneficiaireNom ? d.beneficiaireNom.slice(0, 200) : undefined,
    participantsDossierIds:
      d.type === 'collectif' && d.participantsDossierIds?.length
        ? [...new Set(d.participantsDossierIds)]
        : undefined,
    notesLogistiques: notes ? notes : undefined,
  };
}

/** Crée un rendez-vous (non bloquant, journalisé). Renvoie son identifiant. */
export function creerRendezVous(uid: string, d: DonneesRendezVous): string {
  const facultatifs = Object.fromEntries(
    Object.entries(champsFacultatifs(d)).filter(([, v]) => v !== undefined),
  ) as Partial<ReturnType<typeof champsFacultatifs>>;
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.rendezVous(),
    { ...champsCommuns(d), ...facultatifs, rappels: { envoyes: [] }, ...champsCreation(uid) },
    { lot },
  );
  journaliser(
    {
      action: 'creation',
      cible: { type: 'rendezVous', id, ...(d.dossierId ? { dossierId: d.dossierId } : {}) },
      details: `Rendez-vous ${d.type} (${d.categorie})`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le rendez-vous n’a pas pu être enregistré.' });
  return id;
}

/** Modifie un rendez-vous (jamais `rappels` ni `creneauId`). */
export function modifierRendezVous(uid: string, id: string, d: DonneesRendezVous): void {
  const facultatifs = Object.fromEntries(
    Object.entries(champsFacultatifs(d)).map(([k, v]) => [k, v === undefined ? deleteField() : v]),
  );
  const lot = nouveauLot();
  modifierDocument(
    refs.unRendezVous(id),
    { ...champsCommuns(d), ...facultatifs, ...champsModification(uid) } as UpdateData<RendezVous>,
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'rendezVous', id, ...(d.dossierId ? { dossierId: d.dossierId } : {}) },
      details: 'Rendez-vous modifié',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La modification du rendez-vous n’a pas pu être enregistrée.' });
}

/**
 * Pointage : change le statut (journalisé), puis, sans bloquer :
 * - « réalisé » → `dernierContactLe` des dossiers liés, si le rôle le peut (pas l'accueil) ;
 * - « manqué » → notification `rdv_manque` au référent du dossier (sauf s'il pointe lui-même).
 * Annulation d'un rendez-vous réservé sur un créneau (Q-21) : le créneau, s'il est encore réservé
 * pour ce rendez-vous, est libéré dans le même lot (seule forme permise par les règles).
 */
export function pointerRendezVous(
  rdv: RendezVousAvecId,
  statut: StatutRendezVous,
  ctx: { acteur: Acteur; peut: (c: Capacite, contexte?: ContextePermission) => boolean; fuseau: string },
): void {
  if (statut === 'annule' && rdv.statut !== 'annule' && rdv.creneauId) {
    void lireCreneauALiberer(rdv).then((id) => ecrirePointage(rdv, statut, ctx, id));
  } else {
    ecrirePointage(rdv, statut, ctx, null);
  }
}

/**
 * Créneau à libérer avec l'annulation de ce rendez-vous (Q-21), ou `null`. Lecture préalable (cache si
 * hors-ligne) : un lot qui libérerait un créneau déjà libéré serait refusé en entier, annulation comprise.
 */
export async function lireCreneauALiberer(
  rdv: Pick<RendezVousAvecId, 'id' | 'creneauId'>,
): Promise<string | null> {
  if (!rdv.creneauId) return null;
  try {
    const snap = await getDoc(refs.creneau(rdv.creneauId));
    return creneauALiberer(snap.exists() ? snap.data() : null, rdv.id);
  } catch {
    return null;
  }
}

/** Ajoute à `lot` la libération d'un créneau réservé (seule forme permise : avec l'annulation du rendez-vous). */
function libererCreneauDansLot(lot: WriteBatch, creneauId: string, uid: string): void {
  modifierDocument(
    refs.creneau(creneauId),
    { statut: 'libre', rendezVousId: deleteField(), ...champsModification(uid) },
    { lot },
  );
}

/** Rendez-vous à annuler, avec le créneau réservé à libérer dans le même lot. */
export interface AnnulationRendezVous {
  rdv: RendezVousAvecId;
  creneauId: string | null;
}

/**
 * Rendez-vous à venir (planifiés ou confirmés) d'un dossier, avec leur créneau à libérer : lecture
 * ponctuelle (cache si hors-ligne), même forme de requête que `useRendezVousDossier`.
 * @throws {FirestoreError} si la requête est refusée (rôle sans lecture de ces rendez-vous).
 */
export async function chargerAnnulationsDossier(
  dossierId: string,
  maintenant = new Date(),
): Promise<AnnulationRendezVous[]> {
  const res = await getDocs(query(refs.rendezVous(), where('dossierId', '==', dossierId), orderBy('debut')));
  const aAnnuler = rendezVousAAnnuler(
    res.docs.map((d) => d.data()),
    maintenant,
  );
  return Promise.all(aAnnuler.map(async (rdv) => ({ rdv, creneauId: await lireCreneauALiberer(rdv) })));
}

/**
 * Ajoute à `lot` l'annulation de ces rendez-vous et la libération de leurs créneaux (sans journal : à
 * l'appelant de journaliser l'opération d'ensemble dans le même lot).
 */
export function annulerRendezVousDansLot(
  lot: WriteBatch,
  annulations: readonly AnnulationRendezVous[],
  uid: string,
): void {
  for (const { rdv, creneauId } of annulations) {
    modifierDocument(refs.unRendezVous(rdv.id), { statut: 'annule', ...champsModification(uid) }, { lot });
    if (creneauId) libererCreneauDansLot(lot, creneauId, uid);
  }
}

function ecrirePointage(
  rdv: RendezVousAvecId,
  statut: StatutRendezVous,
  ctx: { acteur: Acteur; peut: (c: Capacite, contexte?: ContextePermission) => boolean; fuseau: string },
  creneauLibere: string | null,
): void {
  const lot = nouveauLot();
  modifierDocument(refs.unRendezVous(rdv.id), { statut, ...champsModification(ctx.acteur.uid) }, { lot });
  if (creneauLibere) libererCreneauDansLot(lot, creneauLibere, ctx.acteur.uid);
  journaliser(
    {
      action: 'modification',
      cible: { type: 'rendezVous', id: rdv.id, ...(rdv.dossierId ? { dossierId: rdv.dossierId } : {}) },
      details: `Pointage : ${statut}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le pointage n’a pas pu être enregistré.' });

  if (statut === 'realise') void majDernierContact(rdv, ctx);
  if (statut === 'manque' && rdv.dossierId) void signalerManque(rdv, rdv.dossierId, ctx);
}

async function lireDossier(id: string): Promise<AvecId<Dossier> | null> {
  try {
    const snap = await getDoc(refs.dossier(id));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null; // dossier illisible pour ce rôle, ou absent du cache hors-ligne
  }
}

async function majDernierContact(
  rdv: RendezVousAvecId,
  ctx: { acteur: Acteur; peut: (c: Capacite, contexte?: ContextePermission) => boolean },
): Promise<void> {
  // L'accueil ne peut pas écrire `dernierContactLe` (règles) : inutile d'essayer.
  if (ctx.acteur.role === 'accueil') return;
  const ids = [
    ...new Set([rdv.dossierId, ...(rdv.participantsDossierIds ?? [])].filter((x): x is string => !!x)),
  ];
  const contact = enDate(rdv.debut);
  let ignores = 0;
  for (const id of ids) {
    const dossier = await lireDossier(id);
    if (!dossier || !ctx.peut('dossier.modifierBase', { dossier })) {
      ignores++;
      continue;
    }
    if (dossier.dernierContactLe && enDate(dossier.dernierContactLe) >= contact) continue;
    const lot = nouveauLot();
    modifierDocument(
      refs.dossier(id),
      { dernierContactLe: Timestamp.fromDate(contact), ...champsModification(ctx.acteur.uid) },
      { lot },
    );
    journaliser(
      {
        action: 'modification',
        cible: { type: 'dossier', id, dossierId: id },
        details: 'Dernier contact (rendez-vous réalisé)',
      },
      lot,
    );
    validerLot(lot, { messageErreur: 'La date de dernier contact du dossier n’a pas pu être mise à jour.' });
  }
  if (ignores > 0 && ids.length > 0) {
    toast.info('Date de dernier contact non mise à jour', {
      description: `${ignores} dossier(s) lié(s) hors de votre périmètre d’écriture.`,
    });
  }
}

async function signalerManque(
  rdv: RendezVousAvecId,
  dossierId: string,
  ctx: { acteur: Acteur; fuseau: string },
): Promise<void> {
  const dossier = await lireDossier(dossierId);
  const referent = dossier?.referentId ?? null;
  if (!dossier || !referent) {
    toast.info('Aucun·e référent·e à prévenir pour ce rendez-vous manqué.');
    return;
  }
  if (referent === ctx.acteur.uid) return;
  notifier({
    destinataireId: referent,
    type: 'rdv_manque',
    titre: 'Rendez-vous manqué',
    corps: `Dossier ${dossier.numero} : rendez-vous du ${formaterDateHeureFuseau(enDate(rdv.debut), ctx.fuseau, 'long')} non honoré.`,
    lien: lienFicheDossier(dossierId, ONGLET_RENDEZ_VOUS),
    dossierId,
  });
  toast.success('Le ou la référent·e du dossier a été prévenu·e.');
}

// ---------------------------------------------------------------------------
// Écritures : salles
// ---------------------------------------------------------------------------

/** Crée (`id` null) ou modifie une salle. Pas de suppression (règles) : désactiver avec `actif: false`. */
export function enregistrerSalle(uid: string, id: string | null, saisie: SalleSaisie): string {
  const donnees = {
    nom: saisie.nom.trim(),
    actif: saisie.actif,
    ...(saisie.capacite !== undefined ? { capacite: saisie.capacite } : {}),
    ...(saisie.emplacement?.trim() ? { emplacement: saisie.emplacement.trim() } : {}),
  };
  const lot = nouveauLot();
  let cible: string;
  if (id) {
    modifierDocument(
      refs.salle(id),
      {
        ...donnees,
        capacite: saisie.capacite ?? deleteField(),
        emplacement: saisie.emplacement?.trim() ? saisie.emplacement.trim() : deleteField(),
        ...champsModification(uid),
      },
      { lot },
    );
    cible = id;
  } else {
    cible = creerDocument(refs.salles(), { ...donnees, ...champsCreation(uid) }, { lot }).id;
  }
  journaliser(
    {
      action: id ? 'modification' : 'creation',
      cible: { type: 'salle', id: cible },
      details: `Salle « ${donnees.nom} »`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La salle n’a pas pu être enregistrée.' });
  return cible;
}

// ---------------------------------------------------------------------------
// Écritures : créneaux réservables en ligne
// ---------------------------------------------------------------------------

export interface NouveauCreneau {
  debut: Date;
  fin: Date;
  intervenantId: string;
  intervenantNom: string;
  categorie: CategorieCreneau;
  lieu: LieuRendezVous;
}

/** Publie des créneaux libres (un seul lot ; ≤ 200 créneaux + 1 entrée d'audit). */
export function creerCreneaux(uid: string, creneaux: readonly NouveauCreneau[]): void {
  if (creneaux.length === 0) return;
  const lot = nouveauLot();
  let premier = '';
  for (const c of creneaux) {
    const { id } = creerDocument(
      refs.creneaux(),
      {
        debut: Timestamp.fromDate(c.debut),
        fin: Timestamp.fromDate(c.fin),
        intervenantId: c.intervenantId,
        intervenantNom: c.intervenantNom.slice(0, 200),
        categorie: c.categorie,
        lieu: nettoyerLieu(c.lieu),
        statut: 'libre',
        ...champsCreation(uid),
      },
      { lot },
    );
    premier ||= id;
  }
  journaliser(
    {
      action: 'creation',
      cible: { type: 'creneau', ...(creneaux.length === 1 ? { id: premier } : {}) },
      details: creneaux.length === 1 ? 'Créneau publié' : `Série de ${creneaux.length} créneaux publiée`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Les créneaux n’ont pas pu être publiés.' });
}

/** Libère ou annule un créneau NON réservé (un créneau réservé n'est modifiable que par l'API). */
export function changerStatutCreneau(uid: string, creneau: CreneauAvecId, statut: 'libre' | 'annule'): void {
  if (creneau.statut === 'reserve') return;
  const lot = nouveauLot();
  modifierDocument(refs.creneau(creneau.id), { statut, ...champsModification(uid) }, { lot });
  journaliser(
    {
      action: 'modification',
      cible: { type: 'creneau', id: creneau.id },
      details: `Créneau ${statut === 'libre' ? 'rouvert' : 'annulé'}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le créneau n’a pas pu être modifié.' });
}

/** Supprime des créneaux NON réservés (par paquets de 400). */
export function supprimerCreneaux(creneaux: readonly CreneauAvecId[]): number {
  const supprimables = creneaux.filter((c) => c.statut !== 'reserve');
  for (let i = 0; i < supprimables.length; i += 400) {
    const paquet = supprimables.slice(i, i + 400);
    const lot = nouveauLot();
    for (const c of paquet) lot.delete(refs.creneau(c.id));
    journaliser(
      {
        action: 'suppression',
        cible: { type: 'creneau', ...(paquet.length === 1 ? { id: paquet[0]!.id } : {}) },
        details: `${paquet.length} créneau(x) supprimé(s)`,
      },
      lot,
    );
    validerLot(lot, { messageErreur: 'Les créneaux n’ont pas pu être supprimés.' });
  }
  return supprimables.length;
}
