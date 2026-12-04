import { DEFAUT_CONFIG_PORTAIL, peut, peutTraiterPreDossiers, type Acteur, type Role } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  cheminAutorise,
  entreesMobile,
  entreesVisibles,
  ROUTES_PERSONNEL,
  ROUTES_PORTAIL,
  routePourChemin,
  type ContexteNavigation,
} from './navigation';

function contexte(role: Role, extra: Partial<ContexteNavigation> = {}): ContexteNavigation {
  const acteur: Acteur = { uid: 'u1', role, actif: true };
  return {
    role,
    peut: (c, ctx) => peut(acteur, c, ctx),
    portail: DEFAUT_CONFIG_PORTAIL,
    dossierId: null,
    ...extra,
  };
}

describe('navigation', () => {
  it('trouve la route la plus spécifique', () => {
    expect(routePourChemin(ROUTES_PERSONNEL, '/dossiers/fiche/?id=1')?.href).toBe('/dossiers/fiche/');
    expect(routePourChemin(ROUTES_PERSONNEL, '/dossiers')?.href).toBe('/dossiers/');
    expect(routePourChemin(ROUTES_PERSONNEL, '/inconnue/')).toBeNull();
  });

  it('limite le bénévole à ses missions', () => {
    const ctx = contexte('benevole');
    expect(cheminAutorise(ROUTES_PERSONNEL, '/missions/', ctx)).toBe(true);
    expect(cheminAutorise(ROUTES_PERSONNEL, '/dossiers/', ctx)).toBe(false);
    expect(cheminAutorise(ROUTES_PERSONNEL, '/tableau-de-bord/', ctx)).toBe(false);
    expect(cheminAutorise(ROUTES_PERSONNEL, '/admin/utilisateurs/', ctx)).toBe(false);
    expect(entreesVisibles(ROUTES_PERSONNEL, 'principal', ctx).map((e) => e.href)).toContain('/missions/');
    expect(entreesVisibles(ROUTES_PERSONNEL, 'administration', ctx)).toEqual([]);
  });

  it('montre l’administration au superadmin seulement parmi ces rôles', () => {
    expect(
      entreesVisibles(ROUTES_PERSONNEL, 'administration', contexte('superadmin')).length,
    ).toBeGreaterThan(0);
    expect(entreesVisibles(ROUTES_PERSONNEL, 'administration', contexte('intervenant'))).toEqual([]);
    expect(cheminAutorise(ROUTES_PERSONNEL, '/admin/audit/', contexte('accueil'))).toBe(false);
  });

  it('pré-dossiers : même condition que la page (jamais un intervenant)', () => {
    const visible = (role: Role) =>
      entreesVisibles(ROUTES_PERSONNEL, 'principal', contexte(role)).some((e) => e.href === '/pre-dossiers/');
    expect(visible('accueil')).toBe(true);
    expect(visible('superadmin')).toBe(true);
    expect(visible('intervenant')).toBe(false);
    expect(visible('benevole')).toBe(false);
    expect(cheminAutorise(ROUTES_PERSONNEL, '/pre-dossiers/', contexte('intervenant'))).toBe(false);
    for (const role of ['accueil', 'superadmin', 'intervenant', 'admin', 'benevole'] as const) {
      const ctx = contexte(role);
      expect(cheminAutorise(ROUTES_PERSONNEL, '/pre-dossiers/', ctx)).toBe(peutTraiterPreDossiers(ctx.peut));
    }
  });

  it('limite la barre mobile à 4 entrées', () => {
    expect(entreesMobile(ROUTES_PERSONNEL, contexte('superadmin')).length).toBeLessThanOrEqual(4);
  });

  it('adapte le portail aux modules actifs et au dossier', () => {
    const sansDossier = contexte('beneficiaire');
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/plan/', sansDossier)).toBe(false);
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/pre-demande/', sansDossier)).toBe(false); // autoInscription inactif
    const autoInscription = {
      ...DEFAUT_CONFIG_PORTAIL,
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: [], quotaMensuel: null },
      },
    };
    expect(
      cheminAutorise(ROUTES_PORTAIL, '/portail/pre-demande/', { ...sansDossier, portail: autoInscription }),
    ).toBe(true);
    const avecDossier = contexte('beneficiaire', { dossierId: 'd1' });
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/plan/', avecDossier)).toBe(true);
    const sansPlan = {
      ...DEFAUT_CONFIG_PORTAIL,
      modules: { ...DEFAUT_CONFIG_PORTAIL.modules, planPartage: { actif: false } },
    };
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/plan/', { ...avecDossier, portail: sansPlan })).toBe(
      false,
    );
  });

  it('« Ma demande » déjà déposée : page accessible (état de la demande), mais masquée de la navigation', () => {
    const autoInscription = {
      ...DEFAUT_CONFIG_PORTAIL,
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: [], quotaMensuel: null },
      },
    };
    // Profil rafraîchi avec le pré-dossier (dépôt depuis cet écran, un autre onglet ou un autre appareil).
    const deposee = { ...contexte('beneficiaire', { dossierId: 'pd1' }), portail: autoInscription };
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/pre-demande/', deposee)).toBe(true);
    expect(entreesVisibles(ROUTES_PORTAIL, 'principal', deposee).map((e) => e.href)).not.toContain(
      '/portail/pre-demande/',
    );
    expect(entreesMobile(ROUTES_PORTAIL, deposee, 5).map((e) => e.href)).not.toContain(
      '/portail/pre-demande/',
    );
    // Module fermé ensuite : la personne qui a un dossier n'a toujours pas d'« Accès refusé ».
    expect(
      cheminAutorise(ROUTES_PORTAIL, '/portail/pre-demande/', contexte('beneficiaire', { dossierId: 'd1' })),
    ).toBe(true);
  });

  it('garde « Documents » accessible quand le dépôt est fermé : lire n’est pas déposer (Q-27)', () => {
    const depotFerme = {
      ...DEFAUT_CONFIG_PORTAIL,
      modules: { ...DEFAUT_CONFIG_PORTAIL.modules, depotPieces: { actif: false } },
    };
    const ctx = { ...contexte('beneficiaire', { dossierId: 'd1' }), portail: depotFerme };
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/documents/', ctx)).toBe(true);
    expect(entreesVisibles(ROUTES_PORTAIL, 'principal', ctx).map((e) => e.href)).toContain(
      '/portail/documents/',
    );
    expect(cheminAutorise(ROUTES_PORTAIL, '/portail/documents/', contexte('beneficiaire'))).toBe(false);
  });
});
