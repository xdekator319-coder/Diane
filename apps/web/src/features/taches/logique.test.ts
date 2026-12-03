import type { Acteur, Tache } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  actionsAssigne,
  classerMissions,
  construireTache,
  contraintesCreation,
  descripteurRequeteMissions,
  descripteurRequeteTaches,
  estEnRetard,
  filtrerTaches,
  FILTRES_TACHES_DEFAUT,
  formulaireTacheSchema,
  modificationAssigne,
  peutGererTache,
  rolesAssignables,
  trierParEcheance,
  valeursInitialesTache,
  vuesDisponibles,
  type FormulaireTache,
} from './logique';

const perm = (assignations: 0 | 1 | 2) => ({
  dossiers: 0 as const,
  notes: 0 as const,
  plans: 0 as const,
  assignations,
  statistiques: 0 as const,
  basculePortail: false,
});

const superadmin: Acteur = { uid: 'sa', role: 'superadmin', actif: true };
const coordination: Acteur = { uid: 'co', role: 'admin', actif: true, permissions: perm(2) };
const logistique: Acteur = {
  uid: 'lo',
  role: 'admin',
  actif: true,
  permissions: perm(1),
  poles: ['aide_materielle'],
};
const logistiqueSansPole: Acteur = { uid: 'lx', role: 'admin', actif: true, permissions: perm(1), poles: [] };
const adminSansAssignation: Acteur = { uid: 'a0', role: 'admin', actif: true, permissions: perm(0) };
const intervenant: Acteur = { uid: 'in', role: 'intervenant', actif: true };
const accueil: Acteur = { uid: 'ac', role: 'accueil', actif: true };
const benevole: Acteur = { uid: 'be', role: 'benevole', actif: true };

const h = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });

function tache(p: Partial<Tache> = {}): Tache {
  return {
    titre: 'Tâche',
    type: 'tache',
    assigneIds: ['in'],
    assigneNoms: ['Iris N.'],
    statut: 'a_faire',
    creeLe: h(0),
    creePar: 'co',
    modifieLe: h(0),
    modifiePar: 'co',
    ...p,
  };
}

describe('forme des requêtes par rôle', () => {
  it('« mes tâches » filtre toujours sur assigneIds array-contains uid (bénévole compris)', () => {
    for (const a of [superadmin, coordination, logistique, intervenant, accueil, benevole]) {
      const d = descripteurRequeteTaches(a, 'miennes', 'ouvertes');
      expect(d?.filtres[0]).toEqual({ champ: 'assigneIds', operateur: 'array-contains', valeur: a.uid });
      expect(d?.filtres[1]).toEqual({ champ: 'statut', operateur: 'in', valeur: ['a_faire', 'en_cours'] });
      expect(d?.limite).toBeNull();
    }
  });

  it('les tâches closes sont triées par modification et bornées', () => {
    const d = descripteurRequeteTaches(intervenant, 'miennes', 'closes');
    expect(d?.filtres[1]).toEqual({ champ: 'statut', operateur: 'in', valeur: ['terminee', 'annulee'] });
    expect(d?.triModifieLeDesc).toBe(true);
    expect(d?.limite).toBe(100);
  });

  it('« créées par moi » filtre sur creePar == uid', () => {
    const d = descripteurRequeteTaches(intervenant, 'creees', 'ouvertes');
    expect(d?.filtres[0]).toEqual({ champ: 'creePar', operateur: '==', valeur: 'in' });
  });

  it('vue d’ensemble libre pour le superadmin et l’admin assignations ≥ 2', () => {
    for (const a of [superadmin, coordination]) {
      const d = descripteurRequeteTaches(a, 'ensemble', 'ouvertes');
      expect(d?.filtres).toEqual([{ champ: 'statut', operateur: 'in', valeur: ['a_faire', 'en_cours'] }]);
    }
  });

  it('admin assignations == 1 : vue d’ensemble restreinte à pole in SES pôles', () => {
    const d = descripteurRequeteTaches(logistique, 'ensemble', 'ouvertes');
    expect(d?.filtres[0]).toEqual({ champ: 'pole', operateur: 'in', valeur: ['aide_materielle'] });
    expect(descripteurRequeteTaches(logistiqueSansPole, 'ensemble', 'ouvertes')).toBeNull();
  });

  it('aucune vue d’ensemble ni « créées » pour l’accueil et le bénévole', () => {
    expect(vuesDisponibles(accueil)).toEqual(['miennes']);
    expect(vuesDisponibles(benevole)).toEqual(['miennes']);
    expect(descripteurRequeteTaches(benevole, 'ensemble', 'ouvertes')).toBeNull();
    expect(descripteurRequeteTaches(accueil, 'creees', 'ouvertes')).toBeNull();
    expect(vuesDisponibles(adminSansAssignation)).toEqual(['miennes', 'creees']);
    expect(vuesDisponibles({ ...superadmin, actif: false })).toEqual([]);
  });

  it('espace bénévole : uniquement ses missions', () => {
    expect(descripteurRequeteMissions('be').filtres).toEqual([
      { champ: 'assigneIds', operateur: 'array-contains', valeur: 'be' },
    ]);
  });
});

describe('contraintes de création', () => {
  it('admin assignations == 1 : pôle obligatoire parmi les siens, jamais de dossier', () => {
    const c = contraintesCreation(logistique);
    expect(c).toMatchObject({
      autorise: true,
      poles: ['aide_materielle'],
      poleObligatoire: true,
      lienDossier: false,
    });
    expect(contraintesCreation(logistiqueSansPole).autorise).toBe(false);
  });

  it('accueil, bénévole et admin sans assignation ne créent pas', () => {
    for (const a of [accueil, benevole, adminSansAssignation])
      expect(contraintesCreation(a).autorise).toBe(false);
  });

  it('intervenant et coordination : tous types, lien au dossier possible', () => {
    for (const a of [intervenant, coordination, superadmin]) {
      expect(contraintesCreation(a)).toMatchObject({ autorise: true, poles: null, lienDossier: true });
    }
  });

  it('missions : bénévoles uniquement', () => {
    expect(rolesAssignables('mission_benevole')).toEqual(['benevole']);
    expect(rolesAssignables('tache')).not.toContain('benevole');
  });
});

function saisie(p: Partial<FormulaireTache> = {}): FormulaireTache {
  return formulaireTacheSchema.parse({
    ...valeursInitialesTache('tache'),
    titre: 'Appeler',
    assigneIds: ['in'],
    ...p,
  });
}

describe('construction d’une tâche', () => {
  const noms = (uid: string) => `Nom ${uid}`;

  it('refuse un pôle hors périmètre et l’absence de pôle pour l’admin de pôle', () => {
    const c = contraintesCreation(logistique);
    expect(construireTache(saisie(), c, noms)).toEqual({ ok: false, erreur: 'Le pôle est obligatoire.' });
    expect(construireTache(saisie({ pole: 'logement' }), c, noms).ok).toBe(false);
    const r = construireTache(saisie({ pole: 'aide_materielle', dossierId: 'D1' }), c, noms);
    expect(r.ok && r.tache.dossierId).toBeNull();
  });

  it('une mission ne garde ni description ni dossier (cloisonnement du bénévole)', () => {
    const v = saisie({
      type: 'mission_benevole',
      categorie: 'accompagnement',
      dateDebut: '2026-12-10',
      heureDebut: '09:30',
      description: 'Historique social à ne pas transmettre',
      dossierId: 'D1',
      lieu: 'Hall',
      consignes: 'Accueillir Marie',
    });
    const r = construireTache(v, contraintesCreation(intervenant), noms);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tache.description).toBeUndefined();
    expect(r.tache.dossierId).toBeNull();
    expect(r.tache.debut).toEqual(new Date(2026, 11, 10, 9, 30));
    expect(r.tache.assigneNoms).toEqual(['Nom in']);
    expect(r.tache.statut).toBe('a_faire');
  });

  it('une tâche d’intervenant peut être liée à un dossier', () => {
    const r = construireTache(saisie({ dossierId: 'D1' }), contraintesCreation(intervenant), noms);
    expect(r.ok && r.tache.dossierId).toBe('D1');
  });

  it('le formulaire exige catégorie et date pour une mission', () => {
    const r = formulaireTacheSchema.safeParse({
      ...valeursInitialesTache('mission_benevole'),
      titre: 'Distribution',
      assigneIds: ['be'],
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(['categorie', 'dateDebut']));
  });
});

describe('gestion et avancement', () => {
  it('gestionnaire : miroir des règles', () => {
    expect(peutGererTache(coordination, tache())).toBe(true);
    expect(peutGererTache(intervenant, tache({ creePar: 'in' }))).toBe(true);
    expect(peutGererTache(intervenant, tache())).toBe(false);
    expect(peutGererTache(logistique, tache({ pole: 'aide_materielle' }))).toBe(true);
    expect(peutGererTache(logistique, tache({ pole: 'aide_materielle', dossierId: 'D1' }))).toBe(false);
    expect(peutGererTache(logistique, tache({ pole: 'logement' }))).toBe(false);
    expect(peutGererTache(benevole, tache({ creePar: 'be' }))).toBe(false);
  });

  it('l’assigné commence puis termine, avec commentaire de retour', () => {
    expect(actionsAssigne('a_faire')).toEqual(['commencer', 'terminer']);
    expect(actionsAssigne('en_cours')).toEqual(['terminer']);
    expect(actionsAssigne('terminee')).toEqual([]);
    expect(modificationAssigne('commencer')).toEqual({ statut: 'en_cours' });
    expect(modificationAssigne('terminer', '  RAS  ')).toEqual({
      statut: 'terminee',
      termineLe: 'serveur',
      commentaireAssigne: 'RAS',
    });
    expect(modificationAssigne('terminer', ' ')).toEqual({ statut: 'terminee', termineLe: 'serveur' });
  });
});

describe('filtres et tri', () => {
  const aujourdhui = '2026-12-03';
  const liste = [
    tache({ titre: 'B', echeance: '2026-12-01' }),
    tache({ titre: 'A', echeance: '2026-12-03', pole: 'logement' }),
    tache({ titre: 'C' }),
    tache({ titre: 'D', echeance: '2026-12-08', statut: 'en_cours', assigneIds: ['x'] }),
    tache({ titre: 'E', echeance: '2026-11-01', statut: 'terminee' }),
  ];

  it('filtre par échéance', () => {
    const titres = (f: Partial<typeof FILTRES_TACHES_DEFAUT>) =>
      filtrerTaches(liste, { ...FILTRES_TACHES_DEFAUT, ...f }, aujourdhui).map((t) => t.titre);
    expect(titres({ echeance: 'en_retard' })).toEqual(['B']);
    expect(titres({ echeance: 'aujourdhui' })).toEqual(['A']);
    expect(titres({ echeance: 'semaine' })).toEqual(['A', 'D']);
    expect(titres({ echeance: 'sans' })).toEqual(['C']);
    expect(titres({ pole: 'logement' })).toEqual(['A']);
    expect(titres({ assigne: 'x' })).toEqual(['D']);
    expect(titres({ statut: 'terminee' })).toEqual(['E']);
  });

  it('une tâche close n’est jamais « en retard »', () => {
    expect(estEnRetard(liste[4]!, aujourdhui)).toBe(false);
  });

  it('tri par date de référence (début de mission compris), sans date en dernier', () => {
    const debut = h(new Date(2026, 11, 2, 10).getTime());
    const t = trierParEcheance([...liste.slice(0, 3), tache({ titre: 'M', debut })]).map((x) => x.titre);
    expect(t).toEqual(['B', 'M', 'A', 'C']);
  });

  it('classe les missions à venir et passées', () => {
    const { aVenir, passees } = classerMissions(liste);
    expect(aVenir.map((t) => t.titre)).toEqual(['B', 'A', 'D', 'C']);
    expect(passees.map((t) => t.titre)).toEqual(['E']);
  });
});
