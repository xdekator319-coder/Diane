import { describe, expect, it } from 'vitest';

import { echapperCellule, ligneCsv, neutraliserFormule } from './csv';

describe('neutraliserFormule', () => {
  it.each(['=SOMME(A1:A2)', '+33 1', '-2+3', '@cmd', '\tcache', '\rretour'])('neutralise « %s »', (v) => {
    expect(neutraliserFormule(v)).toBe(`'${v}`);
  });

  it('laisse le texte ordinaire intact', () => {
    expect(neutraliserFormule('Connexion')).toBe('Connexion');
    expect(neutraliserFormule('2026-12-03 10:00:00')).toBe('2026-12-03 10:00:00');
    expect(neutraliserFormule('a=b')).toBe('a=b');
  });
});

describe('echapperCellule', () => {
  it('encadre les cellules contenant séparateur, guillemets ou fins de ligne', () => {
    expect(echapperCellule('a;b')).toBe('"a;b"');
    expect(echapperCellule('dit "bonjour"')).toBe('"dit ""bonjour"""');
    expect(echapperCellule('ligne 1\nligne 2')).toBe('"ligne 1\nligne 2"');
    expect(echapperCellule('a,b')).toBe('a,b');
    expect(echapperCellule('a,b', { separateur: ',' })).toBe('"a,b"');
  });

  it('neutralise avant d’encadrer', () => {
    expect(echapperCellule('=HYPERLINK("http://x";"y")')).toBe('"\'=HYPERLINK(""http://x"";""y"")"');
    expect(echapperCellule('-1;2')).toBe('"\'-1;2"');
  });

  it('gère les valeurs vides et non textuelles', () => {
    expect(echapperCellule(null)).toBe('');
    expect(echapperCellule(undefined)).toBe('');
    expect(echapperCellule(12)).toBe('12');
    expect(echapperCellule(-12)).toBe("'-12");
    expect(echapperCellule(true)).toBe('true');
  });
});

describe('ligneCsv', () => {
  it('assemble les cellules avec le séparateur', () => {
    expect(ligneCsv(['a', 'b;c', '=1'])).toBe('a;"b;c";\'=1');
    expect(ligneCsv(['a', 'b'], { separateur: ',' })).toBe('a,b');
  });
});
