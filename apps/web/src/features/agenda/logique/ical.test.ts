import { describe, expect, it } from 'vitest';

import { echapperTexte, genererIcs, lieuGenerique, nomFichierIcs, plierLigne, TITRE_ICS } from './ical';

const maintenant = new Date('2026-12-03T12:00:00Z');

describe('export iCalendar', () => {
  const ics = genererIcs(
    [
      {
        id: 'rdv1',
        debut: new Date('2026-12-04T15:00:00Z'),
        fin: new Date('2026-12-04T16:00:00Z'),
        lieu: { type: 'salle', salleId: 's1', salleNom: 'Salle A, 2e étage' },
        statut: 'confirme',
      },
      {
        id: 'rdv2',
        debut: new Date('2026-12-05T15:00:00Z'),
        fin: new Date('2026-12-05T15:30:00Z'),
        lieu: { type: 'domicile', adresse: '123 rue Secrète', details: 'code 1234' },
        statut: 'annule',
      },
    ],
    maintenant,
  );

  it('produit un calendrier valide (CRLF, enveloppe, un VEVENT par rendez-vous)', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).not.toMatch(/[^\r]\n/);
  });

  it('heures en UTC et statut', () => {
    expect(ics).toContain('DTSTART:20261204T150000Z');
    expect(ics).toContain('DTEND:20261204T160000Z');
    expect(ics).toContain('UID:rdv1@diane');
    expect(ics).toContain('STATUS:CONFIRMED');
    expect(ics).toContain('STATUS:CANCELLED');
  });

  it('contenu minimal : titre générique, aucune adresse ni détail', () => {
    expect(ics.match(/SUMMARY:/g)).toHaveLength(2);
    expect(ics).toContain(`SUMMARY:${TITRE_ICS}`);
    expect(ics).toContain('LOCATION:Salle A\\, 2e étage');
    expect(ics).toContain('LOCATION:À domicile');
    expect(ics).not.toContain('Secrète');
    expect(ics).not.toContain('1234');
    expect(ics).not.toContain('DESCRIPTION');
  });

  it('lieu générique', () => {
    expect(lieuGenerique({ type: 'exterieur', adresse: 'Palais de justice' })).toBe('À l’extérieur');
    expect(lieuGenerique({ type: 'salle' })).toBe('Salle (dans nos locaux)');
  });

  it('échappe les caractères spéciaux', () => {
    expect(echapperTexte('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
  });

  it('plie les lignes longues à 75 octets sans couper un caractère multioctet', () => {
    const ligne = `LOCATION:${'é'.repeat(80)}`;
    const pliee = plierLigne(ligne);
    const morceaux = pliee.split('\r\n');
    const enc = new TextEncoder();
    expect(morceaux.length).toBeGreaterThan(1);
    expect(enc.encode(morceaux[0]).length).toBeLessThanOrEqual(75);
    for (const m of morceaux.slice(1)) {
      expect(m.startsWith(' ')).toBe(true);
      expect(enc.encode(m).length).toBeLessThanOrEqual(75);
    }
    expect(morceaux.map((m, i) => (i === 0 ? m : m.slice(1))).join('')).toBe(ligne);
  });

  it('nom de fichier neutre', () => {
    expect(nomFichierIcs('2026-12-01_2026-12-31')).toBe('diane-agenda-2026-12-01_2026-12-31.ics');
    expect(nomFichierIcs('../x y')).toBe('diane-agenda-xy.ics');
  });
});
