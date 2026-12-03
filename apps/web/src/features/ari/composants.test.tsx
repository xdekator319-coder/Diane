/**
 * Rendu assaini des réponses d'Ari et ressources d'urgence.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MentionAri, RenduMarkdown, RessourcesUrgence } from './composants';

describe('RenduMarkdown', () => {
  it('rend le Markdown mais jamais le HTML brut ni les images', () => {
    const { container } = render(
      <RenduMarkdown
        texte={
          '# Titre\n\n- **un**\n- deux\n\n<script>alert(1)</script><b>gras html</b>\n\n![img](https://exemple.test/x.png)\n\n[lien](javascript:alert(1))'
        }
      />,
    );
    expect(container.querySelector('h1')?.textContent).toBe('Titre');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    const lien = container.querySelector('a');
    expect(lien?.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
  });
});

describe('RessourcesUrgence', () => {
  it('affiche 911, 988, 811 et 211 en liens téléphoniques', () => {
    render(<RessourcesUrgence audience="beneficiaires" />);
    for (const n of ['911', '988', '811', '211']) {
      expect(screen.getByRole('link', { name: n })).toHaveAttribute('href', `tel:${n}`);
    }
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('mention permanente', () => {
    render(<MentionAri />);
    expect(screen.getByText(/Ari peut se tromper/)).toBeInTheDocument();
  });
});
