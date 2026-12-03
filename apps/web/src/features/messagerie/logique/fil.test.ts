import type { RoleAuteurMessage } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { etatLecture, idsAMarquerLus, messagesNonLus, regrouperParJour } from './fil';

const h = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });
const message = (
  id: string,
  auteurId: string,
  quand: Date,
  luPar: string[],
  role: RoleAuteurMessage = 'personnel',
) => ({
  id,
  auteurId,
  auteurRole: role,
  auteurNom: auteurId,
  creeLe: h(quand),
  luPar,
});

describe('fil de messages', () => {
  const fil = [
    message('m3', 'benef', new Date(2026, 11, 3, 9, 0), ['benef'], 'beneficiaire'),
    message('m1', 'inter', new Date(2026, 11, 1, 14, 0), ['inter', 'benef']),
    message('m2', 'inter', new Date(2026, 11, 1, 16, 0), ['inter']),
  ];

  it('repère les messages non lus d’autrui', () => {
    expect(messagesNonLus(fil, 'benef').map((m) => m.id)).toEqual(['m2']);
    expect(idsAMarquerLus(fil, 'inter')).toEqual(['m3']);
  });

  it('regroupe par jour dans l’ordre chronologique', () => {
    const jours = regrouperParJour(fil);
    expect(jours.map((j) => j.jour)).toEqual(['2026-12-01', '2026-12-03']);
    expect(jours[0]?.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('calcule les accusés de lecture selon le côté', () => {
    const [m3, m1, m2] = fil;
    expect(etatLecture(m3!, { cote: 'beneficiaire' })).toBe('non_lu');
    expect(etatLecture(m1!, { cote: 'personnel', beneficiaireUid: 'benef' })).toBe('lu');
    expect(etatLecture(m2!, { cote: 'personnel', beneficiaireUid: 'benef' })).toBe('non_lu');
    expect(
      etatLecture({ ...m2!, luPar: ['inter', 'collegue'] }, { cote: 'personnel', beneficiaireUid: null }),
    ).toBe('lu_equipe');
  });
});
