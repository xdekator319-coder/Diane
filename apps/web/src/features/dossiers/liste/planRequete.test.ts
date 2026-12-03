import type { Dossier, Horodatage } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { filtresDepuisUrl, lienListeDossiers } from './filtresUrl';
import {
  FILTRES_DEFAUT,
  filtrerLocalement,
  peutChargerPlus,
  planRequete,
  statutConsentementAffiche,
  termesRecherche,
  trierDossiers,
  type FiltresListe,
} from './planRequete';

const libre = { uid: 'u1', restreintEquipe: false };
const restreint = { uid: 'u1', restreintEquipe: true };
const filtres = (f: Partial<FiltresListe>): FiltresListe => ({ ...FILTRES_DEFAUT, ...f });
const h = (secondes: number): Horodatage => ({ seconds: secondes, nanoseconds: 0 });

describe('termesRecherche', () => {
  it('découpe un nom en mots normalisés d’au moins deux caractères', () => {
    expect(termesRecherche('  Éloïse  Tremblay-Côté ')).toEqual(['eloise', 'tremblay', 'cote']);
  });
  it('reconnaît un numéro de dossier, une date et un téléphone', () => {
    expect(termesRecherche('D-261203-AB12')).toEqual(['d-261203-ab12']);
    expect(termesRecherche('1990-04-05')).toEqual(['1990-04-05']);
    expect(termesRecherche('(514) 555-1234')).toEqual(['5145551234']);
  });
  it('ignore une saisie vide', () => {
    expect(termesRecherche('   ')).toEqual([]);
  });
});

describe('planRequete', () => {
  it('liste par défaut : statut actif, tri serveur, aucune clause array-contains', () => {
    expect(planRequete(FILTRES_DEFAUT, libre)).toEqual({
      contient: null,
      egalites: [{ champ: 'statut', valeur: 'actif' }],
      triServeur: true,
      local: { termes: [], domaine: null },
    });
  });

  it('intervenant restreint : equipeIds obligatoire, même avec une recherche', () => {
    const plan = planRequete(filtres({ recherche: 'Tremblay' }), restreint);
    expect(plan.contient).toEqual({ champ: 'equipeIds', valeur: 'u1' });
    expect(plan.local.termes).toEqual(['tremblay']);
    expect(plan.triServeur).toBe(true);
  });

  it('« Mes dossiers » utilise equipeIds', () => {
    expect(planRequete(filtres({ mesDossiers: true }), libre).contient).toEqual({
      champ: 'equipeIds',
      valeur: 'u1',
    });
  });

  it('recherche : jeton le plus long côté serveur, sans tri serveur', () => {
    const plan = planRequete(filtres({ recherche: 'Lea Tremblay' }), libre);
    expect(plan.contient).toEqual({ champ: 'recherche', valeur: 'tremblay' });
    expect(plan.local.termes).toEqual(['lea', 'tremblay']);
    expect(plan.triServeur).toBe(false);
  });

  it('domaine seul : clause serveur sur domaines, plus de filtre local', () => {
    const plan = planRequete(filtres({ domaine: 'logement' }), libre);
    expect(plan.contient).toEqual({ champ: 'domaines', valeur: 'logement' });
    expect(plan.local.domaine).toBeNull();
  });

  it('domaine combiné à une recherche : filtré localement', () => {
    const plan = planRequete(filtres({ domaine: 'logement', recherche: 'tremblay' }), libre);
    expect(plan.contient?.champ).toBe('recherche');
    expect(plan.local.domaine).toBe('logement');
  });

  it('urgence « non évaluée » → égalité à null ; tri serveur abandonné', () => {
    const plan = planRequete(filtres({ urgence: 'non_evaluee', referentId: 'r1' }), libre);
    expect(plan.egalites).toEqual([
      { champ: 'statut', valeur: 'actif' },
      { champ: 'urgenceGlobale', valeur: null },
      { champ: 'referentId', valeur: 'r1' },
    ]);
    expect(plan.triServeur).toBe(false);
  });

  it('statut « tous » : aucune égalité', () => {
    expect(planRequete(filtres({ statut: 'tous' }), libre).egalites).toEqual([]);
  });
});

describe('filtrerLocalement', () => {
  const dossiers = [
    { id: 'a', recherche: ['lea', 'tremblay'], domaines: ['logement'] },
    { id: 'b', recherche: ['lea', 'roy'], domaines: ['insertion'] },
  ] as unknown as Pick<Dossier, 'recherche' | 'domaines'>[];

  it('exige tous les termes et le domaine', () => {
    expect(filtrerLocalement(dossiers, { termes: ['lea'], domaine: null })).toHaveLength(2);
    expect(filtrerLocalement(dossiers, { termes: ['lea', 'roy'], domaine: null })).toHaveLength(1);
    expect(filtrerLocalement(dossiers, { termes: [], domaine: 'logement' })).toHaveLength(1);
  });
});

describe('trierDossiers', () => {
  const d = (numero: string, nom: string, urgence: Dossier['urgenceGlobale'], modifie: number) =>
    ({
      numero,
      identite: { nom, prenom: 'X' },
      urgenceGlobale: urgence,
      modifieLe: h(modifie),
    }) as Pick<Dossier, 'identite' | 'numero' | 'urgenceGlobale' | 'modifieLe'>;
  const liste = [d('D-2', 'Roy', null, 3), d('D-1', 'Bédard', 'critique', 1), d('D-3', 'Côté', 'faible', 2)];

  it('trie par urgence décroissante (non évaluée en dernier)', () => {
    expect(trierDossiers(liste, 'urgence').map((x) => x.numero)).toEqual(['D-1', 'D-3', 'D-2']);
  });
  it('trie par modification récente', () => {
    expect(trierDossiers(liste, 'modification').map((x) => x.numero)).toEqual(['D-2', 'D-3', 'D-1']);
  });
  it('trie par nom', () => {
    expect(trierDossiers(liste, 'nom').map((x) => x.identite.nom)).toEqual(['Bédard', 'Côté', 'Roy']);
  });
  it('ne modifie pas la liste d’origine', () => {
    trierDossiers(liste, 'numero');
    expect(liste[0]?.numero).toBe('D-2');
  });
});

describe('pagination et consentement', () => {
  it('« Charger plus » seulement si la limite est atteinte', () => {
    expect(peutChargerPlus(25, 25)).toBe(true);
    expect(peutChargerPlus(24, 25)).toBe(false);
  });
  it('un consentement valide échu s’affiche comme expiré', () => {
    const c = {
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: false,
      expireLe: '2026-01-01',
    } as const;
    expect(statutConsentementAffiche(c, '2026-12-03')).toBe('expire');
    expect(statutConsentementAffiche(c, '2025-12-03')).toBe('valide');
    expect(statutConsentementAffiche(undefined, '2026-12-03')).toBe('absent');
  });
});

describe('filtres d’URL', () => {
  it('lit uniquement des paramètres non sensibles et valides', () => {
    const p = new URLSearchParams('statut=en_attente&urgence=critique&mes=1&q=Tremblay');
    expect(filtresDepuisUrl(p)).toEqual({
      ...FILTRES_DEFAUT,
      statut: 'en_attente',
      urgence: 'critique',
      mesDossiers: true,
    });
  });
  it('ignore les valeurs inconnues', () => {
    const p = new URLSearchParams('statut=nimporte&urgence=xyz&mes=oui');
    expect(filtresDepuisUrl(p)).toEqual(FILTRES_DEFAUT);
  });
  it('construit un lien avec barre finale', () => {
    expect(lienListeDossiers({})).toBe('/dossiers/');
    expect(lienListeDossiers({ statut: 'actif', urgence: 'eleve', mesDossiers: true })).toBe(
      '/dossiers/?statut=actif&urgence=eleve&mes=1',
    );
  });
});
