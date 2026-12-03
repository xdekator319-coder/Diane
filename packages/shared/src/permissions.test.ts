import { describe, expect, it } from 'vitest';

import { PRESETS_PERMISSIONS } from './constantes';
import {
  CAPACITES,
  capacitesAccordees,
  estPersonnel,
  lectureAgendaComplete,
  NIVEAUX_PERMISSION,
  peut,
  permissionsEffectives,
  peutTraiterPreDossiers,
  type Acteur,
  type Capacite,
  type ContextePermission,
} from './permissions';
import type { Permissions } from './types';

// ---------------------------------------------------------------------------
// Jeu d'acteurs
// ---------------------------------------------------------------------------

const coordination = PRESETS_PERMISSIONS[0].permissions;
const logistique = PRESETS_PERMISSIONS[1].permissions;
const aucune: Permissions = {
  dossiers: 0,
  notes: 0,
  plans: 0,
  assignations: 0,
  statistiques: 0,
  basculePortail: false,
};

const superadmin: Acteur = { uid: 'sa', role: 'superadmin', actif: true };
const adminEtendu: Acteur = { uid: 'ae', role: 'admin', actif: true, permissions: coordination };
const adminRestreint: Acteur = {
  uid: 'ar',
  role: 'admin',
  actif: true,
  permissions: logistique,
  poles: ['aide_materielle'],
};
const adminSansDroit: Acteur = { uid: 'an', role: 'admin', actif: true, permissions: aucune };
const adminSansDocument: Acteur = { uid: 'ax', role: 'admin', actif: true };
const adminNotes3: Acteur = {
  uid: 'a3',
  role: 'admin',
  actif: true,
  permissions: { ...coordination, notes: 3, plans: 3 },
};
const intervenant: Acteur = { uid: 'int1', role: 'intervenant', actif: true };
const autreIntervenant: Acteur = { uid: 'int2', role: 'intervenant', actif: true };
const accueil: Acteur = { uid: 'acc', role: 'accueil', actif: true };
const benevole: Acteur = { uid: 'ben', role: 'benevole', actif: true };
const beneficiaire: Acteur = { uid: 'benef1', role: 'beneficiaire', actif: true };
const autreBeneficiaire: Acteur = { uid: 'benef2', role: 'beneficiaire', actif: true };

const dossier = { equipeIds: ['int1'], beneficiaireUid: 'benef1' };
const ctxDossier: ContextePermission = { dossier };
const sansPartage: ContextePermission['config'] = { securite: { partageEquipeBase: false } };
const portailInactif: ContextePermission['config'] = {
  portail: {
    modules: {
      depotPieces: { actif: false },
      planPartage: { actif: false },
      messagerie: { actif: false },
      ari: { actif: false },
    },
  },
};

const noteEquipe = { confidentialite: 'equipe' as const, cercle: [], auteurId: 'int1' };
const noteConfidentielle = {
  confidentialite: 'confidentielle' as const,
  cercle: ['int1', 'int3'],
  auteurId: 'int1',
};

// ---------------------------------------------------------------------------
// Règles générales
// ---------------------------------------------------------------------------

describe('règles générales', () => {
  it('un compte inactif est refusé pour toutes les capacités, quel que soit son rôle', () => {
    for (const a of [superadmin, adminEtendu, intervenant, accueil, benevole, beneficiaire]) {
      const inactif = { ...a, actif: false };
      for (const c of CAPACITES) {
        expect(peut(inactif, c, ctxDossier), `${a.role} inactif / ${c}`).toBe(false);
      }
    }
  });

  it('le superadmin peut tout, sauf portail.acces', () => {
    for (const c of CAPACITES) {
      expect(peut(superadmin, c, ctxDossier), c).toBe(c !== 'portail.acces');
      expect(peut(superadmin, c), c).toBe(c !== 'portail.acces');
    }
    expect(peut(superadmin, 'note.lire', { ...ctxDossier, note: noteConfidentielle })).toBe(true);
  });

  it('estPersonnel : tous les rôles sauf bénéficiaire', () => {
    expect(estPersonnel('superadmin')).toBe(true);
    expect(estPersonnel('admin')).toBe(true);
    expect(estPersonnel('intervenant')).toBe(true);
    expect(estPersonnel('accueil')).toBe(true);
    expect(estPersonnel('benevole')).toBe(true);
    expect(estPersonnel('beneficiaire')).toBe(false);
  });

  it('le bénévole n’accède à aucun dossier ni à aucune donnée de dossier', () => {
    const capacitesDossier: Capacite[] = CAPACITES.filter((c) =>
      /^(dossier|document|note|plan|orientation|message)\./.test(c),
    );
    const contextes: ContextePermission[] = [
      {},
      ctxDossier,
      { dossier: { equipeIds: ['ben'], beneficiaireUid: null } },
      { ...ctxDossier, document: { sensibilite: 'administratif', visiblePortail: true } },
      { ...ctxDossier, note: { ...noteConfidentielle, cercle: ['ben'] } },
    ];
    for (const c of capacitesDossier)
      for (const ctx of contextes) expect(peut(benevole, c, ctx), c).toBe(false);
    expect(peut(benevole, 'agenda.lire')).toBe(false);
    expect(peut(benevole, 'partenaire.lire')).toBe(false);
  });

  it('le bénéficiaire n’accède qu’à son propre dossier', () => {
    const autreDossier = { dossier: { equipeIds: ['int1'], beneficiaireUid: 'benef2' } };
    expect(peut(beneficiaire, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(beneficiaire, 'dossier.lireBase', autreDossier)).toBe(false);
    expect(peut(autreBeneficiaire, 'dossier.lireBase', ctxDossier)).toBe(false);
    expect(peut(beneficiaire, 'dossier.lireBase')).toBe(false); // contexte obligatoire
    for (const c of [
      'dossier.modifierBase',
      'dossier.piloter',
      'dossier.creer',
      'dossier.lireSensible',
    ] as const) {
      expect(peut(beneficiaire, c, ctxDossier), c).toBe(false);
    }
    expect(peut(beneficiaire, 'note.lire', { ...ctxDossier, note: noteEquipe })).toBe(false);
  });

  it('capacitesAccordees liste les capacités sans contexte', () => {
    expect(capacitesAccordees(benevole)).toEqual(['tache.lire']);
    expect(capacitesAccordees(beneficiaire)).toEqual(['portail.acces']);
  });
});

// ---------------------------------------------------------------------------
// Permissions effectives et libellés
// ---------------------------------------------------------------------------

describe('permissionsEffectives', () => {
  it('superadmin : niveaux maximaux', () => {
    expect(permissionsEffectives(superadmin)).toEqual({
      dossiers: 2,
      notes: 3,
      plans: 3,
      assignations: 2,
      statistiques: 3,
      basculePortail: true,
    });
  });
  it('admin : permissions du document, bornées', () => {
    expect(permissionsEffectives(adminEtendu)).toEqual(coordination);
    const horsBornes = { ...coordination, dossiers: 9, notes: -1 } as unknown as Permissions;
    expect(permissionsEffectives({ ...adminEtendu, permissions: horsBornes })).toMatchObject({
      dossiers: 2,
      notes: 0,
    });
    expect(permissionsEffectives(adminSansDocument)).toEqual(aucune);
  });
  it('autres rôles et comptes inactifs : aucune permission granulaire', () => {
    expect(permissionsEffectives(intervenant)).toEqual(aucune);
    expect(permissionsEffectives({ ...superadmin, actif: false })).toEqual(aucune);
  });
  it('préréglages conformes au contrat', () => {
    expect(coordination).toEqual({
      dossiers: 2,
      notes: 2,
      plans: 2,
      assignations: 2,
      statistiques: 3,
      basculePortail: false,
    });
    expect(logistique).toEqual({
      dossiers: 1,
      notes: 0,
      plans: 1,
      assignations: 1,
      statistiques: 1,
      basculePortail: false,
    });
  });
  it('NIVEAUX_PERMISSION couvre chaque niveau', () => {
    expect(NIVEAUX_PERMISSION.dossiers.niveaux.map((n) => n.valeur)).toEqual([0, 1, 2]);
    expect(NIVEAUX_PERMISSION.notes.niveaux.map((n) => n.valeur)).toEqual([0, 1, 2, 3]);
    expect(NIVEAUX_PERMISSION.plans.niveaux.map((n) => n.valeur)).toEqual([0, 1, 2, 3]);
    expect(NIVEAUX_PERMISSION.assignations.niveaux.map((n) => n.valeur)).toEqual([0, 1, 2]);
    expect(NIVEAUX_PERMISSION.statistiques.niveaux.map((n) => n.valeur)).toEqual([0, 1, 2, 3]);
    expect(NIVEAUX_PERMISSION.basculePortail.niveaux.map((n) => n.valeur)).toEqual([false, true]);
  });
});

// ---------------------------------------------------------------------------
// Matrice §3.2, ligne par ligne
// ---------------------------------------------------------------------------

describe('dossiers/{id} — fiche de base', () => {
  it('lecture', () => {
    expect(peut(superadmin, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(adminRestreint, 'dossier.lireBase', ctxDossier)).toBe(true); // dossiers ≥ 1
    expect(peut(adminSansDroit, 'dossier.lireBase', ctxDossier)).toBe(false);
    expect(peut(adminSansDocument, 'dossier.lireBase', ctxDossier)).toBe(false);
    expect(peut(intervenant, 'dossier.lireBase', ctxDossier)).toBe(true);
    // partage d'équipe de base activé (défaut) : tout intervenant lit la fiche de base
    expect(peut(autreIntervenant, 'dossier.lireBase', ctxDossier)).toBe(true);
    // désactivé : seulement l'équipe
    expect(peut(autreIntervenant, 'dossier.lireBase', { ...ctxDossier, config: sansPartage })).toBe(false);
    expect(peut(intervenant, 'dossier.lireBase', { ...ctxDossier, config: sansPartage })).toBe(true);
    expect(peut(accueil, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(beneficiaire, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(benevole, 'dossier.lireBase', ctxDossier)).toBe(false);
  });

  it('création', () => {
    expect(peut(superadmin, 'dossier.creer')).toBe(true);
    expect(peut(adminRestreint, 'dossier.creer')).toBe(true);
    expect(peut(adminSansDroit, 'dossier.creer')).toBe(false);
    expect(peut(intervenant, 'dossier.creer')).toBe(true);
    expect(peut(accueil, 'dossier.creer')).toBe(true);
    expect(peut(benevole, 'dossier.creer')).toBe(false);
    expect(peut(beneficiaire, 'dossier.creer')).toBe(false);
  });

  it('mise à jour de la fiche', () => {
    expect(peut(adminRestreint, 'dossier.modifierBase', ctxDossier)).toBe(true);
    expect(peut(adminSansDroit, 'dossier.modifierBase', ctxDossier)).toBe(false);
    expect(peut(intervenant, 'dossier.modifierBase', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'dossier.modifierBase', ctxDossier)).toBe(false);
    expect(peut(accueil, 'dossier.modifierBase', ctxDossier)).toBe(true);
    expect(peut(beneficiaire, 'dossier.modifierBase', ctxDossier)).toBe(false);
  });

  it('pilotage (statut, clôture, référent, validation du pré-dossier)', () => {
    expect(peut(adminEtendu, 'dossier.piloter', ctxDossier)).toBe(true);
    expect(peut(adminRestreint, 'dossier.piloter', ctxDossier)).toBe(false); // dossiers 1, assignations 1
    const adminAssignations: Acteur = { ...adminRestreint, permissions: { ...logistique, assignations: 2 } };
    expect(peut(adminAssignations, 'dossier.piloter', ctxDossier)).toBe(true);
    const adminDossiers2: Acteur = { ...adminRestreint, permissions: { ...logistique, dossiers: 2 } };
    expect(peut(adminDossiers2, 'dossier.piloter', ctxDossier)).toBe(true);
    expect(peut(intervenant, 'dossier.piloter', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'dossier.piloter', ctxDossier)).toBe(false);
    // accueil : référent et validation du pré-dossier uniquement
    expect(peut(accueil, 'dossier.piloter', { ...ctxDossier, pilotage: 'referent' })).toBe(true);
    expect(peut(accueil, 'dossier.piloter', { ...ctxDossier, pilotage: 'validation_pre_dossier' })).toBe(
      true,
    );
    expect(peut(accueil, 'dossier.piloter', { ...ctxDossier, pilotage: 'cloture' })).toBe(false);
    expect(peut(accueil, 'dossier.piloter', { ...ctxDossier, pilotage: 'statut' })).toBe(false);
    expect(peut(accueil, 'dossier.piloter', ctxDossier)).toBe(false);
  });
});

describe('…/contacts, …/foyer, …/consentements, …/interne', () => {
  it('lecture : base (personnel) et bénéficiaire propriétaire', () => {
    expect(peut(accueil, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'dossier.lireBase', ctxDossier)).toBe(true);
    expect(peut(beneficiaire, 'dossier.lireBase', ctxDossier)).toBe(true);
  });
  it('écriture : rédacteurs de la fiche de base (jamais le bénéficiaire)', () => {
    expect(peut(accueil, 'dossier.modifierBase', ctxDossier)).toBe(true);
    expect(peut(intervenant, 'dossier.modifierBase', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'dossier.modifierBase', ctxDossier)).toBe(false);
    expect(peut(beneficiaire, 'dossier.modifierBase', ctxDossier)).toBe(false);
  });
});

describe('…/evaluations, …/historique', () => {
  it('lecture et écriture : superadmin, admin dossiers ≥ 2, intervenant de l’équipe', () => {
    for (const c of ['dossier.lireSensible', 'dossier.ecrireSensible'] as const) {
      expect(peut(superadmin, c, ctxDossier)).toBe(true);
      expect(peut(adminEtendu, c, ctxDossier)).toBe(true);
      expect(peut(adminRestreint, c, ctxDossier)).toBe(false);
      expect(peut(intervenant, c, ctxDossier)).toBe(true);
      expect(peut(autreIntervenant, c, ctxDossier)).toBe(false);
      expect(peut(accueil, c, ctxDossier)).toBe(false);
      expect(peut(beneficiaire, c, ctxDossier)).toBe(false);
    }
  });
  it('validation des bilans : admin plans ≥ 3 (avec dossier complet), intervenant de l’équipe', () => {
    expect(peut(adminNotes3, 'plan.validerBilan', ctxDossier)).toBe(true);
    expect(peut(adminEtendu, 'plan.validerBilan', ctxDossier)).toBe(false); // plans 2
    expect(peut(intervenant, 'plan.validerBilan', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'plan.validerBilan', ctxDossier)).toBe(false);
  });
});

describe('…/documents', () => {
  const administratif = { ...ctxDossier, document: { sensibilite: 'administratif' as const } };
  const sensible = { ...ctxDossier, document: { sensibilite: 'sensible' as const } };

  it('administratif : lisible par la base (personnel)', () => {
    expect(peut(accueil, 'document.lire', administratif)).toBe(true);
    expect(peut(adminRestreint, 'document.lire', administratif)).toBe(true);
    expect(peut(autreIntervenant, 'document.lire', administratif)).toBe(true);
    expect(peut(benevole, 'document.lire', administratif)).toBe(false);
  });

  it('sensible : superadmin, admin dossiers ≥ 2, intervenant de l’équipe', () => {
    expect(peut(superadmin, 'document.lire', sensible)).toBe(true);
    expect(peut(adminEtendu, 'document.lire', sensible)).toBe(true);
    expect(peut(adminRestreint, 'document.lire', sensible)).toBe(false);
    expect(peut(intervenant, 'document.lire', sensible)).toBe(true);
    expect(peut(autreIntervenant, 'document.lire', sensible)).toBe(false);
    expect(peut(accueil, 'document.lire', sensible)).toBe(false);
  });

  it('bénéficiaire propriétaire : uniquement les pièces visibles sur le portail', () => {
    const visible = { ...ctxDossier, document: { sensibilite: 'sensible' as const, visiblePortail: true } };
    const masque = {
      ...ctxDossier,
      document: { sensibilite: 'administratif' as const, visiblePortail: false },
    };
    expect(peut(beneficiaire, 'document.lire', visible)).toBe(true);
    expect(peut(beneficiaire, 'document.lire', masque)).toBe(false);
    expect(peut(autreBeneficiaire, 'document.lire', visible)).toBe(false);
  });

  it('écriture : personnel de la même classe ; bénéficiaire via le module depotPieces (origine portail)', () => {
    expect(peut(accueil, 'document.ecrire', administratif)).toBe(true);
    expect(peut(accueil, 'document.ecrire', sensible)).toBe(false);
    expect(peut(intervenant, 'document.ecrire', sensible)).toBe(true);
    expect(peut(autreIntervenant, 'document.ecrire', sensible)).toBe(false);
    expect(peut(adminRestreint, 'document.ecrire', sensible)).toBe(false);
    const depot = {
      ...ctxDossier,
      document: { sensibilite: 'administratif' as const, origine: 'portail' as const },
    };
    expect(peut(beneficiaire, 'document.ecrire', depot)).toBe(true);
    expect(peut(beneficiaire, 'document.ecrire', { ...depot, config: portailInactif })).toBe(false);
    expect(
      peut(beneficiaire, 'document.ecrire', {
        ...depot,
        document: { sensibilite: 'administratif', origine: 'equipe' },
      }),
    ).toBe(false);
    expect(peut(autreBeneficiaire, 'document.ecrire', depot)).toBe(false);
  });
});

describe('…/notes', () => {
  const ctxEquipe = { ...ctxDossier, note: noteEquipe };
  const ctxConf = { ...ctxDossier, note: noteConfidentielle };

  it('notes d’équipe : superadmin, admin notes ≥ 1, intervenant de l’équipe', () => {
    expect(peut(superadmin, 'note.lire', ctxEquipe)).toBe(true);
    expect(peut(adminEtendu, 'note.lire', ctxEquipe)).toBe(true);
    expect(
      peut({ ...adminRestreint, permissions: { ...logistique, notes: 1 } }, 'note.lire', ctxEquipe),
    ).toBe(true);
    expect(peut(adminRestreint, 'note.lire', ctxEquipe)).toBe(false); // notes 0
    expect(peut(intervenant, 'note.lire', ctxEquipe)).toBe(true);
    expect(peut(autreIntervenant, 'note.lire', ctxEquipe)).toBe(false);
    expect(peut(accueil, 'note.lire', ctxEquipe)).toBe(false);
    expect(peut(benevole, 'note.lire', ctxEquipe)).toBe(false);
    expect(peut(beneficiaire, 'note.lire', ctxEquipe)).toBe(false);
  });

  it('notes confidentielles : cercle (dont l’auteur), admin notes == 3, superadmin', () => {
    expect(peut(intervenant, 'note.lire', ctxConf)).toBe(true); // auteur
    const int3 = { uid: 'int3', role: 'intervenant', actif: true } as const;
    // S-08 : du cercle ET de l'équipe actuelle.
    expect(
      peut(int3, 'note.lire', {
        ...ctxConf,
        dossier: { equipeIds: ['int1', 'int3'], beneficiaireUid: null },
      }),
    ).toBe(true);
    expect(peut(int3, 'note.lire', ctxConf)).toBe(false); // cercle, hors équipe
    // L'auteur retiré de l'équipe perd l'accès à sa propre note (aligné sur les règles Firestore).
    expect(
      peut(intervenant, 'note.lire', { ...ctxConf, dossier: { equipeIds: ['int3'], beneficiaireUid: null } }),
    ).toBe(false);
    expect(
      peut(autreIntervenant, 'note.lire', {
        ...ctxConf,
        dossier: { equipeIds: ['int1', 'int2'], beneficiaireUid: null },
      }),
    ).toBe(false);
    expect(peut(adminNotes3, 'note.lire', ctxConf)).toBe(true);
    expect(peut(adminEtendu, 'note.lire', ctxConf)).toBe(false); // notes 2
    expect(peut(superadmin, 'note.lire', ctxConf)).toBe(true);
    expect(peut(accueil, 'note.lire', ctxConf)).toBe(false);
  });

  it('un admin restreint ne lit aucune note confidentielle', () => {
    const contextes: ContextePermission[] = [
      ctxConf,
      { ...ctxDossier, note: { ...noteConfidentielle, cercle: ['int1'] } },
      { dossier: { equipeIds: ['ar'], beneficiaireUid: null }, note: noteConfidentielle },
      { note: noteConfidentielle },
    ];
    for (const admin of [adminRestreint, adminEtendu, adminSansDroit, adminSansDocument]) {
      for (const ctx of contextes) expect(peut(admin, 'note.lire', ctx), admin.uid).toBe(false);
    }
  });

  it('création : intervenant de l’équipe, admin notes ≥ 2, superadmin', () => {
    expect(peut(intervenant, 'note.ecrire', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'note.ecrire', ctxDossier)).toBe(false);
    expect(peut(adminEtendu, 'note.ecrire', ctxDossier)).toBe(true);
    expect(
      peut({ ...adminEtendu, permissions: { ...coordination, notes: 1 } }, 'note.ecrire', ctxDossier),
    ).toBe(false);
    expect(peut(accueil, 'note.ecrire', ctxDossier)).toBe(false);
    expect(peut(superadmin, 'note.ecrire', ctxDossier)).toBe(true);
  });

  it('modification : borne stricte de 24 h et droit d’écriture actuel (Q-26)', () => {
    const maintenant = new Date('2026-06-02T12:00:00Z');
    const pile = { ...noteEquipe, creeLe: new Date('2026-06-01T12:00:00Z') };
    const presque = { ...noteEquipe, creeLe: new Date('2026-06-01T12:00:01Z') };
    expect(peut(intervenant, 'note.ecrire', { ...ctxDossier, note: pile, maintenant })).toBe(false);
    expect(peut(intervenant, 'note.ecrire', { ...ctxDossier, note: presque, maintenant })).toBe(true);
    // Auteur retiré de l'équipe : plus de modification.
    expect(
      peut(intervenant, 'note.ecrire', {
        dossier: { equipeIds: ['int2'], beneficiaireUid: null },
        note: presque,
        maintenant,
      }),
    ).toBe(false);
    // Admin auteur dont le niveau « notes » est retombé à 1 : plus de modification.
    const adminAuteur: Acteur = { ...adminEtendu, permissions: { ...coordination, notes: 1 } as Permissions };
    expect(
      peut(adminAuteur, 'note.ecrire', {
        ...ctxDossier,
        note: { ...presque, auteurId: adminAuteur.uid },
        maintenant,
      }),
    ).toBe(false);
  });

  it('modification : l’auteur seul, dans les 24 h', () => {
    const maintenant = new Date('2026-06-02T12:00:00Z');
    const recente = { ...noteEquipe, creeLe: new Date('2026-06-02T08:00:00Z') };
    const ancienne = {
      ...noteEquipe,
      creeLe: { seconds: Date.parse('2026-06-01T10:00:00Z') / 1000, nanoseconds: 0 },
    };
    expect(peut(intervenant, 'note.ecrire', { ...ctxDossier, note: recente, maintenant })).toBe(true);
    expect(peut(intervenant, 'note.ecrire', { ...ctxDossier, note: ancienne, maintenant })).toBe(false);
    expect(peut(autreIntervenant, 'note.ecrire', { ...ctxDossier, note: recente, maintenant })).toBe(false);
    expect(peut(adminEtendu, 'note.ecrire', { ...ctxDossier, note: recente, maintenant })).toBe(false);
  });
});

describe('…/objectifs, …/etapes, …/planRevisions', () => {
  const partage = { ...ctxDossier, plan: { partageBeneficiaire: true } };
  it('lecture', () => {
    expect(peut(superadmin, 'plan.lire', ctxDossier)).toBe(true);
    expect(peut(adminRestreint, 'plan.lire', ctxDossier)).toBe(true); // plans 1
    expect(peut(adminSansDroit, 'plan.lire', ctxDossier)).toBe(false);
    expect(peut(intervenant, 'plan.lire', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'plan.lire', ctxDossier)).toBe(false);
    expect(peut(accueil, 'plan.lire', ctxDossier)).toBe(false);
    expect(peut(beneficiaire, 'plan.lire', partage)).toBe(true);
    expect(peut(beneficiaire, 'plan.lire', { ...ctxDossier, plan: { partageBeneficiaire: false } })).toBe(
      false,
    );
    expect(peut(beneficiaire, 'plan.lire', { ...partage, config: portailInactif })).toBe(false);
    expect(peut(autreBeneficiaire, 'plan.lire', partage)).toBe(false);
  });
  it('écriture : admin plans ≥ 2, intervenant de l’équipe, superadmin', () => {
    expect(peut(adminEtendu, 'plan.ecrire', ctxDossier)).toBe(true);
    expect(peut(adminRestreint, 'plan.ecrire', ctxDossier)).toBe(false);
    expect(peut(intervenant, 'plan.ecrire', ctxDossier)).toBe(true);
    expect(peut(autreIntervenant, 'plan.ecrire', ctxDossier)).toBe(false);
    expect(peut(beneficiaire, 'plan.ecrire', partage)).toBe(false);
    expect(peut(superadmin, 'plan.ecrire', ctxDossier)).toBe(true);
  });
});

describe('…/orientations', () => {
  it('superadmin ; admin assignations ≥ 2 ou dossiers ≥ 2 ; intervenant de l’équipe', () => {
    for (const c of ['orientation.lire', 'orientation.ecrire'] as const) {
      expect(peut(superadmin, c, ctxDossier)).toBe(true);
      expect(peut(adminEtendu, c, ctxDossier)).toBe(true);
      expect(peut({ ...adminRestreint, permissions: { ...logistique, dossiers: 2 } }, c, ctxDossier)).toBe(
        true,
      );
      expect(
        peut({ ...adminRestreint, permissions: { ...logistique, assignations: 2 } }, c, ctxDossier),
      ).toBe(true);
      expect(peut(adminRestreint, c, ctxDossier)).toBe(false);
      expect(peut(intervenant, c, ctxDossier)).toBe(true);
      expect(peut(autreIntervenant, c, ctxDossier)).toBe(false);
      expect(peut(accueil, c, ctxDossier)).toBe(false);
    }
  });
});

describe('…/messages', () => {
  it('intervenant de l’équipe ; admin dossiers ≥ 2 ; superadmin ; bénéficiaire (module messagerie)', () => {
    for (const c of ['message.lire', 'message.ecrire'] as const) {
      expect(peut(intervenant, c, ctxDossier)).toBe(true);
      expect(peut(autreIntervenant, c, ctxDossier)).toBe(false);
      expect(peut(adminEtendu, c, ctxDossier)).toBe(true);
      expect(peut(adminRestreint, c, ctxDossier)).toBe(false);
      expect(peut(superadmin, c, ctxDossier)).toBe(true);
      expect(peut(beneficiaire, c, ctxDossier)).toBe(true);
      expect(peut(beneficiaire, c, { ...ctxDossier, config: portailInactif })).toBe(false);
      expect(peut(autreBeneficiaire, c, ctxDossier)).toBe(false);
      expect(peut(accueil, c, ctxDossier)).toBe(false);
    }
  });
});

describe('lectureAgendaComplete (S-07)', () => {
  it('superadmin, accueil, admin dossiers ≥ 1, intervenant si partageEquipeBase', () => {
    expect(lectureAgendaComplete(superadmin)).toBe(true);
    expect(lectureAgendaComplete(accueil)).toBe(true);
    expect(lectureAgendaComplete(adminRestreint)).toBe(true); // dossiers 1
    expect(lectureAgendaComplete(adminSansDroit)).toBe(false);
    expect(lectureAgendaComplete(intervenant)).toBe(true);
    expect(lectureAgendaComplete(intervenant, sansPartage)).toBe(false);
    expect(lectureAgendaComplete(benevole)).toBe(false);
    expect(lectureAgendaComplete(beneficiaire)).toBe(false);
    expect(lectureAgendaComplete({ ...superadmin, actif: false })).toBe(false);
  });
});

describe('rendezVous/{id}', () => {
  it('lecture : superadmin, admin, intervenant, accueil ; bénéficiaire concerné', () => {
    expect(peut(superadmin, 'agenda.lire')).toBe(true);
    expect(peut(adminSansDroit, 'agenda.lire')).toBe(true);
    expect(peut(intervenant, 'agenda.lire')).toBe(true);
    expect(peut(accueil, 'agenda.lire')).toBe(true);
    expect(peut(benevole, 'agenda.lire')).toBe(false);
    expect(peut(beneficiaire, 'agenda.lire', { rendezVous: { beneficiaireUid: 'benef1' } })).toBe(true);
    expect(peut(beneficiaire, 'agenda.lire', { rendezVous: { beneficiaireUid: 'benef2' } })).toBe(false);
    expect(peut(beneficiaire, 'agenda.lire')).toBe(false);
  });
  it('écriture : admin (dossiers ≥ 1 ou assignations ≥ 1), intervenant, accueil ; bénéficiaire via l’API', () => {
    expect(peut(adminRestreint, 'agenda.ecrire')).toBe(true);
    expect(peut({ ...adminSansDroit, permissions: { ...aucune, assignations: 1 } }, 'agenda.ecrire')).toBe(
      true,
    );
    expect(peut(adminSansDroit, 'agenda.ecrire')).toBe(false);
    expect(peut(intervenant, 'agenda.ecrire')).toBe(true);
    expect(peut(accueil, 'agenda.ecrire')).toBe(true);
    expect(peut(benevole, 'agenda.ecrire')).toBe(false);
    expect(peut(beneficiaire, 'agenda.ecrire', { rendezVous: { beneficiaireUid: 'benef1' } })).toBe(false);
  });
});

describe('partenaires/{id}', () => {
  it('lecture : personnel sauf bénévole', () => {
    expect(peut(adminSansDroit, 'partenaire.lire')).toBe(true);
    expect(peut(intervenant, 'partenaire.lire')).toBe(true);
    expect(peut(accueil, 'partenaire.lire')).toBe(true);
    expect(peut(benevole, 'partenaire.lire')).toBe(false);
    expect(peut(beneficiaire, 'partenaire.lire')).toBe(false);
  });
  it('écriture : superadmin, admin assignations ≥ 2, intervenant', () => {
    expect(peut(superadmin, 'partenaire.ecrire')).toBe(true);
    expect(peut(adminEtendu, 'partenaire.ecrire')).toBe(true);
    expect(peut(adminRestreint, 'partenaire.ecrire')).toBe(false);
    expect(peut(intervenant, 'partenaire.ecrire')).toBe(true);
    expect(peut(accueil, 'partenaire.ecrire')).toBe(false);
  });
});

describe('taches/{id}', () => {
  const tacheBenevole = { tache: { assigneIds: ['ben'], creePar: 'int1', pole: 'aide_materielle' as const } };
  it('lecture : assigné, créateur, admin assignations ≥ 1, superadmin', () => {
    expect(peut(benevole, 'tache.lire', tacheBenevole)).toBe(true);
    expect(peut(intervenant, 'tache.lire', tacheBenevole)).toBe(true); // créateur
    expect(peut(autreIntervenant, 'tache.lire', tacheBenevole)).toBe(false);
    expect(peut(accueil, 'tache.lire', tacheBenevole)).toBe(false);
    expect(peut({ ...benevole, uid: 'ben2' }, 'tache.lire', tacheBenevole)).toBe(false);
    expect(peut(adminRestreint, 'tache.lire', tacheBenevole)).toBe(true);
    expect(peut(adminSansDroit, 'tache.lire', tacheBenevole)).toBe(false);
    expect(peut(superadmin, 'tache.lire', tacheBenevole)).toBe(true);
    expect(peut(beneficiaire, 'tache.lire')).toBe(false);
  });
  it('création : superadmin, admin assignations ≥ 1 (pôle pour le niveau 1), intervenant', () => {
    expect(peut(intervenant, 'tache.creer')).toBe(true);
    expect(peut(adminEtendu, 'tache.creer', { tache: { assigneIds: [], pole: 'logement' } })).toBe(true);
    expect(peut(adminRestreint, 'tache.creer', { tache: { assigneIds: [], pole: 'aide_materielle' } })).toBe(
      true,
    );
    expect(peut(adminRestreint, 'tache.creer', { tache: { assigneIds: [], pole: 'logement' } })).toBe(false);
    expect(peut(adminSansDroit, 'tache.creer')).toBe(false);
    expect(peut(accueil, 'tache.creer')).toBe(false);
    expect(peut(benevole, 'tache.creer')).toBe(false);
  });
  it('attribution des dossiers : admin assignations ≥ 2', () => {
    expect(peut(adminEtendu, 'tache.assignerDossiers')).toBe(true);
    expect(peut(adminRestreint, 'tache.assignerDossiers')).toBe(false);
    expect(peut(intervenant, 'tache.assignerDossiers')).toBe(false);
    expect(peut(superadmin, 'tache.assignerDossiers')).toBe(true);
  });
});

describe('utilisateurs, config, audit, effacement (non délégables)', () => {
  it('réservé au superadmin', () => {
    for (const c of ['admin.utilisateurs', 'admin.config', 'admin.audit', 'admin.effacement'] as const) {
      expect(peut(superadmin, c)).toBe(true);
      expect(peut(adminNotes3, c)).toBe(false);
      expect(peut({ ...adminEtendu, permissions: { ...coordination, basculePortail: true } }, c)).toBe(false);
      expect(peut(intervenant, c)).toBe(false);
    }
  });
  it('basculePortail : délégable à un admin', () => {
    expect(
      peut(
        { ...adminEtendu, permissions: { ...coordination, basculePortail: true } },
        'admin.basculePortail',
      ),
    ).toBe(true);
    expect(peut(adminEtendu, 'admin.basculePortail')).toBe(false);
    expect(peut(intervenant, 'admin.basculePortail')).toBe(false);
    expect(peut(superadmin, 'admin.basculePortail')).toBe(true);
  });
});

describe('statistiques/*', () => {
  it('global : superadmin, admin statistiques ≥ 2', () => {
    expect(peut(superadmin, 'stats.global')).toBe(true);
    expect(peut(adminEtendu, 'stats.global')).toBe(true);
    expect(peut(adminRestreint, 'stats.global')).toBe(false);
    expect(peut(intervenant, 'stats.global')).toBe(false);
  });
  it('pôle : admin statistiques ≥ 1 dont les pôles contiennent le domaine ; niveaux ≥ 2', () => {
    expect(peut(adminRestreint, 'stats.perimetre', { stats: { domaine: 'aide_materielle' } })).toBe(true);
    expect(peut(adminRestreint, 'stats.perimetre', { stats: { domaine: 'logement' } })).toBe(false);
    expect(peut(adminEtendu, 'stats.perimetre', { stats: { domaine: 'logement' } })).toBe(true);
    expect(peut(adminSansDroit, 'stats.perimetre', { stats: { domaine: 'logement' } })).toBe(false);
  });
  it('intervenant : ses propres statistiques ; superadmin ; admin statistiques ≥ 2', () => {
    expect(peut(intervenant, 'stats.perimetre', { stats: { intervenantUid: 'int1' } })).toBe(true);
    expect(peut(intervenant, 'stats.perimetre', { stats: { intervenantUid: 'int2' } })).toBe(false);
    expect(peut(adminEtendu, 'stats.perimetre', { stats: { intervenantUid: 'int2' } })).toBe(true);
    expect(peut(adminRestreint, 'stats.perimetre', { stats: { intervenantUid: 'int2' } })).toBe(false);
    expect(peut(accueil, 'stats.perimetre')).toBe(false);
  });
  it('exports : admin statistiques ≥ 3', () => {
    expect(peut(adminEtendu, 'stats.export')).toBe(true);
    expect(peut({ ...adminEtendu, permissions: { ...coordination, statistiques: 2 } }, 'stats.export')).toBe(
      false,
    );
  });
});

describe('portail et Ari', () => {
  it('portail.acces : bénéficiaire uniquement', () => {
    expect(peut(beneficiaire, 'portail.acces')).toBe(true);
    expect(peut(superadmin, 'portail.acces')).toBe(false);
    expect(peut(intervenant, 'portail.acces')).toBe(false);
  });
  it('ari.utiliser : selon config/ari (désactivée par défaut) et l’audience du rôle', () => {
    expect(peut(intervenant, 'ari.utiliser')).toBe(false);
    const ari = {
      actif: true,
      audiences: { beneficiaires: false, intervenants: true, administration: false, benevoles: true },
    };
    expect(peut(intervenant, 'ari.utiliser', { config: { ari } })).toBe(true);
    expect(peut(adminEtendu, 'ari.utiliser', { config: { ari } })).toBe(false);
    expect(peut(accueil, 'ari.utiliser', { config: { ari } })).toBe(true);
    expect(peut(beneficiaire, 'ari.utiliser', { config: { ari } })).toBe(false);
    const ariBenef = { ...ari, audiences: { ...ari.audiences, beneficiaires: true } };
    expect(peut(beneficiaire, 'ari.utiliser', { config: { ari: ariBenef } })).toBe(true);
    expect(peut(beneficiaire, 'ari.utiliser', { config: { ari: ariBenef, ...portailInactif } })).toBe(false);
  });
});

describe('peutTraiterPreDossiers (page /pre-dossiers/, navigation, notifications)', () => {
  const traite = (a: Acteur) => peutTraiterPreDossiers((c, ctx) => peut(a, c, ctx));

  it('superadmin, accueil, admin aux droits étendus', () => {
    expect(traite(superadmin)).toBe(true);
    expect(traite(accueil)).toBe(true);
    expect(traite(adminEtendu)).toBe(true);
  });

  it('jamais un intervenant (pré-dossier sans équipe), un bénévole, un bénéficiaire, un admin sans droit', () => {
    expect(traite(intervenant)).toBe(false);
    expect(traite(benevole)).toBe(false);
    expect(traite(beneficiaire)).toBe(false);
    expect(traite(adminSansDroit)).toBe(false);
    expect(traite(adminRestreint)).toBe(false);
    // Pilotage par les assignations sans lecture des dossiers : pas d'accès à la file.
    expect(traite({ ...adminSansDroit, permissions: { ...aucune, assignations: 2 } })).toBe(false);
  });
});
