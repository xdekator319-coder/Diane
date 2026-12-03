import { peut as peutPartage, type Acteur, type Capacite, type ContextePermission } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  blocsTableauDeBord,
  bornesJour,
  dossiersSansContact,
  dossiersUrgents,
  estEnRetard,
  joursSansContact,
  referenceContact,
  trierTaches,
  type DossierIndicateurs,
} from './calculs';

const JOUR = 86_400;
const maintenant = new Date('2026-12-03T15:00:00Z');
const ilYa = (jours: number) => ({
  seconds: Math.floor(maintenant.getTime() / 1000) - jours * JOUR,
  nanoseconds: 0,
});

describe('bornesJour', () => {
  it('couvre le jour local complet', () => {
    const { debut, fin } = bornesJour(new Date(2026, 11, 3, 15, 30));
    expect(debut).toEqual(new Date(2026, 11, 3));
    expect(fin).toEqual(new Date(2026, 11, 4));
  });
});

describe('dernier contact', () => {
  it('prend le dernier contact, sinon l’ouverture, sinon la création', () => {
    const base: DossierIndicateurs = { urgenceGlobale: null, creeLe: ilYa(30) };
    expect(referenceContact({ ...base, ouvertLe: ilYa(20), dernierContactLe: ilYa(2) })).toBe(
      ilYa(2).seconds * 1000,
    );
    expect(referenceContact({ ...base, ouvertLe: ilYa(20) })).toBe(ilYa(20).seconds * 1000);
    expect(joursSansContact(base, maintenant)).toBe(30);
    expect(referenceContact({ urgenceGlobale: null })).toBeNull();
  });

  it('liste les dossiers au-delà du seuil, le plus ancien contact d’abord', () => {
    const dossiers = [
      { id: 'a', urgenceGlobale: null, dernierContactLe: ilYa(40) },
      { id: 'b', urgenceGlobale: null, dernierContactLe: ilYa(5) },
      { id: 'c', urgenceGlobale: null, dernierContactLe: ilYa(90) },
      { id: 'd', urgenceGlobale: null, dernierContactLe: ilYa(30) },
      { id: 'e', urgenceGlobale: null },
    ];
    expect(dossiersSansContact(dossiers, 30, maintenant).map((d) => d.id)).toEqual(['c', 'a', 'd']);
  });
});

describe('dossiersUrgents', () => {
  it('garde élevées et critiques, critiques d’abord', () => {
    const dossiers = [
      { id: 'a', urgenceGlobale: 'eleve' as const },
      { id: 'b', urgenceGlobale: 'faible' as const },
      { id: 'c', urgenceGlobale: 'critique' as const },
      { id: 'd', urgenceGlobale: null },
    ];
    expect(dossiersUrgents(dossiers).map((d) => d.id)).toEqual(['c', 'a']);
  });
});

describe('tâches', () => {
  it('échéances les plus proches d’abord, puis sans échéance par titre', () => {
    const taches = [
      { titre: 'B', statut: 'a_faire' as const },
      { titre: 'C', statut: 'a_faire' as const, echeance: '2026-12-10' },
      { titre: 'A', statut: 'a_faire' as const },
      { titre: 'D', statut: 'a_faire' as const, echeance: '2026-12-01' },
    ];
    expect(trierTaches(taches).map((t) => t.titre)).toEqual(['D', 'C', 'A', 'B']);
  });
  it('détecte le retard au jour civil', () => {
    expect(estEnRetard('2026-12-02', '2026-12-03')).toBe(true);
    expect(estEnRetard('2026-12-03', '2026-12-03')).toBe(false);
    expect(estEnRetard(undefined, '2026-12-03')).toBe(false);
  });
});

describe('blocsTableauDeBord', () => {
  const blocs = (acteur: Acteur) =>
    blocsTableauDeBord(acteur.role, (c: Capacite, ctx?: ContextePermission) => peutPartage(acteur, c, ctx));
  const permissions = {
    dossiers: 2,
    notes: 0,
    plans: 0,
    assignations: 0,
    statistiques: 2,
    basculePortail: false,
  } as const;

  it('intervenant : ses dossiers et ses rendez-vous, pas de pré-dossiers ni de pilotage', () => {
    const b = blocs({ uid: 'u', role: 'intervenant', actif: true });
    expect(b).toMatchObject({
      mesDossiers: true,
      rendezVous: 'mes',
      taches: true,
      preDossiers: false,
      pilotage: false,
      accesRapide: false,
      configuration: false,
    });
  });

  it('accueil : rendez-vous du jour, pré-dossiers et accès rapide', () => {
    const b = blocs({ uid: 'u', role: 'accueil', actif: true });
    expect(b).toMatchObject({
      mesDossiers: false,
      rendezVous: 'jour',
      preDossiers: true,
      accesRapide: true,
      pilotage: false,
    });
  });

  it('admin coordination : pilotage, pré-dossiers et statistiques', () => {
    const b = blocs({ uid: 'u', role: 'admin', actif: true, permissions });
    expect(b).toMatchObject({ pilotage: true, preDossiers: true, statistiques: true, configuration: false });
  });

  it('admin sans accès aux dossiers : ni pilotage ni pré-dossiers', () => {
    const b = blocs({ uid: 'u', role: 'admin', actif: true, permissions: { ...permissions, dossiers: 0 } });
    expect(b).toMatchObject({ pilotage: false, preDossiers: false });
  });

  it('superadmin : tout, y compris la configuration', () => {
    const b = blocs({ uid: 'u', role: 'superadmin', actif: true });
    expect(b).toMatchObject({ pilotage: true, preDossiers: true, statistiques: true, configuration: true });
  });
});
