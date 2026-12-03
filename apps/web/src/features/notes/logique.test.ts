import { peut as peutPartage, type Acteur, type Capacite, type ContextePermission } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  auteursDesNotes,
  cercleEffectif,
  DELAI_MODIFICATION_MS,
  dateNoteValide,
  etatModification,
  filtrerNotes,
  formaterDelaiRestant,
  fusionnerNotes,
  grouperParJour,
  lectureAutorisee,
  lectureNotes,
  nombreFiltresActifs,
  nouveauDernierContact,
  texteComplement,
  thematiquesNormalisees,
  type NoteAvecId,
} from './logique';

const h = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });

function note(id: string, date: Date, partiel: Partial<NoteAvecId> = {}): NoteAvecId {
  return {
    id,
    auteurId: 'u1',
    auteurNom: 'Léa Tremblay',
    date: h(date),
    modalite: 'entretien',
    thematiques: [],
    contenu: 'Contenu',
    confidentialite: 'equipe',
    cercle: [],
    creeLe: h(date),
    creePar: 'u1',
    modifieLe: h(date),
    modifiePar: 'u1',
    ...partiel,
  };
}

const dossier = { equipeIds: ['inter', 'autre'], beneficiaireUid: null };
const peutPour =
  (acteur: Acteur) =>
  (c: Capacite, ctx?: ContextePermission): boolean =>
    peutPartage(acteur, c, ctx);
const permissions = (notes: 0 | 1 | 2 | 3) => ({
  dossiers: 1 as const,
  notes,
  plans: 1 as const,
  assignations: 0 as const,
  statistiques: 0 as const,
  basculePortail: false,
});

describe('lectureNotes (requêtes conformes au contrat)', () => {
  it('superadmin et admin notes == 3 : une requête libre', () => {
    expect(lectureNotes(peutPour({ uid: 's', role: 'superadmin', actif: true }), dossier, 's')).toEqual({
      libre: true,
      equipe: false,
      confidentielles: false,
    });
    const admin3: Acteur = { uid: 'a', role: 'admin', actif: true, permissions: permissions(3) };
    expect(lectureNotes(peutPour(admin3), dossier, 'a').libre).toBe(true);
  });

  it('intervenant de l’équipe : deux requêtes distinctes', () => {
    const l = lectureNotes(peutPour({ uid: 'inter', role: 'intervenant', actif: true }), dossier, 'inter');
    expect(l).toEqual({ libre: false, equipe: true, confidentielles: true });
  });

  it('intervenant hors équipe : aucune requête, même pour ses propres notes confidentielles (S-08)', () => {
    const l = lectureNotes(peutPour({ uid: 'x', role: 'intervenant', actif: true }), dossier, 'x');
    expect(l).toEqual({ libre: false, equipe: false, confidentielles: false });
    expect(lectureAutorisee(l)).toBe(false);
  });

  it('admin notes 1 ou 2 : équipe + cercle ; notes 0 : rien', () => {
    const admin1: Acteur = { uid: 'a', role: 'admin', actif: true, permissions: permissions(1) };
    expect(lectureNotes(peutPour(admin1), dossier, 'a')).toEqual({
      libre: false,
      equipe: true,
      confidentielles: true,
    });
    const admin0: Acteur = { uid: 'a', role: 'admin', actif: true, permissions: permissions(0) };
    expect(lectureAutorisee(lectureNotes(peutPour(admin0), dossier, 'a'))).toBe(false);
  });

  it('accueil, bénévole, bénéficiaire : aucune requête', () => {
    for (const role of ['accueil', 'benevole', 'beneficiaire'] as const) {
      expect(lectureAutorisee(lectureNotes(peutPour({ uid: 'z', role, actif: true }), dossier, 'z'))).toBe(
        false,
      );
    }
  });
});

describe('fusionnerNotes', () => {
  it('dédoublonne et trie du plus récent au plus ancien', () => {
    const a = note('a', new Date(2026, 10, 1, 9));
    const b = note('b', new Date(2026, 10, 3, 9), { confidentialite: 'confidentielle', cercle: ['u1'] });
    const c = note('c', new Date(2026, 10, 2, 9));
    const r = fusionnerNotes([
      [a, c],
      [b, a],
    ]);
    expect(r.map((n) => n.id)).toEqual(['b', 'c', 'a']);
  });

  it('départage deux notes de même date par la création', () => {
    const d = new Date(2026, 10, 1, 9);
    const a = note('a', d, { creeLe: h(new Date(2026, 10, 1, 10)) });
    const b = note('b', d, { creeLe: h(new Date(2026, 10, 1, 11)) });
    expect(fusionnerNotes([[a, b]]).map((n) => n.id)).toEqual(['b', 'a']);
  });
});

describe('grouperParJour', () => {
  it('regroupe les notes consécutives d’un même jour local', () => {
    const notes = fusionnerNotes([
      [
        note('a', new Date(2026, 10, 3, 18)),
        note('b', new Date(2026, 10, 3, 8)),
        note('c', new Date(2026, 10, 1, 12)),
      ],
    ]);
    const g = grouperParJour(notes);
    expect(g.map((x) => [x.jour, x.notes.map((n) => n.id)])).toEqual([
      ['2026-11-03', ['a', 'b']],
      ['2026-11-01', ['c']],
    ]);
  });
});

describe('filtrerNotes', () => {
  const notes = [
    note('a', new Date(2026, 10, 3, 10), {
      contenu: 'Démarches au CLSC pour la carte d’assurance maladie',
      modalite: 'appel',
      thematiques: ['social'],
    }),
    note('b', new Date(2026, 10, 1, 10), {
      auteurId: 'u2',
      auteurNom: 'Marc Côté',
      contenu: 'Visite : logement insalubre, propriétaire injoignable',
      modalite: 'visite_domicile',
      thematiques: ['logement'],
      confidentialite: 'confidentielle',
      cercle: ['u2'],
    }),
  ];

  it('mots-clés insensibles aux accents et à la casse, préfixes acceptés', () => {
    expect(filtrerNotes(notes, { motsCles: 'demarche clsc' }).map((n) => n.id)).toEqual(['a']);
    expect(filtrerNotes(notes, { motsCles: 'PROPRIÉTAIRE' }).map((n) => n.id)).toEqual(['b']);
    expect(filtrerNotes(notes, { motsCles: 'loge' }).map((n) => n.id)).toEqual(['b']);
    expect(filtrerNotes(notes, { motsCles: 'cote' }).map((n) => n.id)).toEqual(['b']); // nom de l'auteur
    expect(filtrerNotes(notes, { motsCles: 'ement' })).toEqual([]); // milieu de mot : non
  });

  it('période inclusive, intervenant, modalité, thématique, confidentialité', () => {
    expect(filtrerNotes(notes, { du: '2026-11-02' }).map((n) => n.id)).toEqual(['a']);
    expect(filtrerNotes(notes, { au: '2026-11-01' }).map((n) => n.id)).toEqual(['b']);
    expect(filtrerNotes(notes, { du: '2026-11-01', au: '2026-11-03' })).toHaveLength(2);
    expect(filtrerNotes(notes, { auteurId: 'u2' }).map((n) => n.id)).toEqual(['b']);
    expect(filtrerNotes(notes, { modalite: 'appel' }).map((n) => n.id)).toEqual(['a']);
    expect(filtrerNotes(notes, { thematique: 'logement' }).map((n) => n.id)).toEqual(['b']);
    expect(filtrerNotes(notes, { confidentialite: 'equipe' }).map((n) => n.id)).toEqual(['a']);
    expect(filtrerNotes(notes, {})).toHaveLength(2);
  });

  it('compte les filtres actifs et liste les auteurs', () => {
    expect(nombreFiltresActifs({ du: '2026-01-01', modalite: 'appel', motsCles: 'x' })).toBe(2);
    expect(auteursDesNotes(notes)).toEqual([
      { id: 'u1', nom: 'Léa Tremblay' },
      { id: 'u2', nom: 'Marc Côté' },
    ]);
  });
});

describe('fenêtre de modification de 24 h', () => {
  const creation = new Date(2026, 10, 3, 10).getTime();
  const n = note('a', new Date(creation));

  it('l’auteur peut modifier pendant 24 h, avec le temps restant', () => {
    expect(etatModification(n, 'u1', creation + 60_000)).toEqual({
      modifiable: true,
      resteMs: DELAI_MODIFICATION_MS - 60_000,
    });
    expect(etatModification(n, 'u1', creation + DELAI_MODIFICATION_MS).modifiable).toBe(false);
  });

  it('un autre membre ne peut jamais modifier', () => {
    expect(etatModification(n, 'u2', creation).modifiable).toBe(false);
  });

  it('une note pas encore horodatée par le serveur est modifiable', () => {
    expect(etatModification({ auteurId: 'u1', creeLe: undefined as never }, 'u1', creation).modifiable).toBe(
      true,
    );
  });

  it('formate le compte à rebours', () => {
    expect(formaterDelaiRestant(30_000)).toBe('moins d’une minute');
    expect(formaterDelaiRestant(45 * 60_000)).toBe('45 min');
    expect(formaterDelaiRestant(3 * 3600_000)).toBe('3 h');
    expect(formaterDelaiRestant(3 * 3600_000 + 12 * 60_000)).toBe('3 h 12 min');
  });
});

describe('écriture', () => {
  it('cercle : vide pour une note d’équipe ; auteur toujours inclus, sans doublon, borné', () => {
    expect(cercleEffectif('equipe', ['u2'], 'u1')).toEqual([]);
    expect(cercleEffectif('confidentielle', [], 'u1')).toEqual(['u1']);
    expect(cercleEffectif('confidentielle', ['u2', 'u1', 'u2'], 'u1')).toEqual(['u1', 'u2']);
    const beaucoup = Array.from({ length: 80 }, (_, i) => `m${i}`);
    expect(cercleEffectif('confidentielle', beaucoup, 'u1')).toHaveLength(50);
    expect(cercleEffectif('confidentielle', beaucoup, 'u1')[0]).toBe('u1');
  });

  it('thématiques dédoublonnées dans l’ordre canonique', () => {
    expect(thematiquesNormalisees(['psychosocial', 'social', 'social'])).toEqual(['social', 'psychosocial']);
  });

  it('dernier contact : avance seulement, jamais dans le futur', () => {
    const maintenant = 1_000_000;
    expect(nouveauDernierContact(null, 900_000, maintenant)).toBe(900_000);
    expect(nouveauDernierContact(950_000, 900_000, maintenant)).toBeNull();
    expect(nouveauDernierContact(800_000, 900_000, maintenant)).toBe(900_000);
    expect(nouveauDernierContact(800_000, 2_000_000, maintenant)).toBe(maintenant);
  });

  it('refuse une date d’intervention dans le futur (tolérance de 5 min)', () => {
    const maintenant = new Date(2026, 10, 3, 12).getTime();
    expect(dateNoteValide(new Date(maintenant + 4 * 60_000), maintenant)).toBe(true);
    expect(dateNoteValide(new Date(maintenant + 60 * 60_000), maintenant)).toBe(false);
  });

  it('le complément mentionne la note d’origine sans la recopier', () => {
    const t = texteComplement(note('a', new Date(2026, 11, 3, 14, 5), { contenu: 'secret' }));
    expect(t).toContain('Complément à la note du 3 déc. 2026, 14 h 05 (Léa Tremblay)');
    expect(t).not.toContain('secret');
  });
});
