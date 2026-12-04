/**
 * N-15, R-03 : l'adresse envoyée est celle de la fiche (non modifiable) ; un refus 422 est expliqué.
 * T-01 : dossier venu du portail — confirmation de l'adresse avec la personne avant toute création, par un
 * geste distinct ; les autres canaux gardent le parcours inchangé.
 */
import type { DossierAvecId } from '@diane/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const appel = vi.fn();
vi.mock('@/lib/api', () => {
  class ErreurApi extends Error {
    constructor(
      readonly code: string,
      message?: string,
    ) {
      super(message ?? code);
    }
  }
  return {
    appelApi: (...a: unknown[]) => appel(...a),
    ErreurApi,
    messageErreurApi: (code: string) =>
      code === 'hors_ligne' ? 'Vous êtes hors-ligne. Cette action nécessite une connexion Internet.' : code,
  };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Contrôle `interne/controle` (abonnement simulé) et état du réseau.
const etatControle = {
  donnees: null as null | { adressePortail?: Record<string, unknown> },
  chargement: false,
  erreur: null as null | { message: string },
};
const reseau = { enLigne: true };
vi.mock('@/lib/firestore', () => ({
  refs: { controleDoublons: (id: string) => `dossiers/${id}/interne/controle` },
  useDocument: (ref: string | null) =>
    ref ? etatControle : { donnees: null, chargement: false, erreur: null },
}));
vi.mock('@/lib/hors-ligne', () => ({ useEtatReseau: () => reseau }));

import { ErreurApi } from '@/lib/api';

import { DialogueAccesPortail } from './DialogueAccesPortail';

const dossier = (statut: string, courriel: string | null, canal = 'accueil') =>
  ({ id: 'd1', statut, canal, coordonnees: { courriel, telephones: [] } }) as unknown as DossierAvecId;

beforeEach(() => {
  appel.mockReset();
  etatControle.donnees = null;
  etatControle.chargement = false;
  etatControle.erreur = null;
  reseau.enLigne = true;
  // La case à cocher (Radix) mesure sa taille : absent de jsdom.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe('DialogueAccesPortail', () => {
  it('adresse de la fiche en lecture seule, envoyée telle quelle', async () => {
    appel.mockResolvedValue({ uid: 'u1', existant: false, compteRemplace: true, courrielEnvoye: true });
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    const champ = screen.getByLabelText(/Courriel de la personne/);
    expect(champ).toHaveAttribute('readonly');
    expect(champ).toHaveValue('alex@exemple.test');
    expect(screen.getByText(/est supprimé et remplacé par un compte neuf/)).toBeInTheDocument();
    expect(screen.queryByText(/mot de passe sera remplacé|sessions/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(
      await screen.findByText(/supprimé et remplacé par un compte neuf, lié au dossier/),
    ).toBeInTheDocument();
    expect(appel).toHaveBeenCalledWith(
      'POST',
      '/portail/acces',
      expect.objectContaining({
        corps: { dossierId: 'd1', courriel: 'alex@exemple.test', envoyerInvitation: true },
      }),
    );
  });

  it('422 : message explicite', async () => {
    appel.mockRejectedValue(new ErreurApi('donnees_incoherentes'));
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(await screen.findByText(/ne correspond plus à celle de la fiche/)).toHaveAttribute(
      'role',
      'alert',
    );
  });

  it('409 : raison donnée par le serveur', async () => {
    appel.mockRejectedValue(
      new ErreurApi('conflit', 'Un pré-dossier en attente est lié au compte existant à cette adresse.'),
    );
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/pré-dossier en attente/);
  });

  it('fiche sans adresse ou dossier fermé : aucun envoi possible', () => {
    const { unmount } = render(
      <DialogueAccesPortail dossier={dossier('actif', null)} ouvert surChangementOuvert={() => {}} />,
    );
    expect(screen.getByText(/n’a pas d’adresse courriel valide/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Créer l’accès' })).toBeNull();
    unmount();
    render(
      <DialogueAccesPortail
        dossier={dossier('clos', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    expect(screen.getByText(/dossier actif ou en attente/)).toBeInTheDocument();
  });
});

describe('DialogueAccesPortail — dossier venu du portail (T-01)', () => {
  const ouvrir = (courriel = 'alex@exemple.test') =>
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', courriel, 'portail')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
  const caseAtteste = () =>
    screen.getByRole('checkbox', { name: 'J’ai confirmé cette adresse avec la personne elle-même' });

  it('adresse non confirmée : avertissement, case non cochée, pas de création possible', () => {
    ouvrir();
    expect(screen.getByRole('note')).toHaveTextContent(/saisie par l’auteur de la demande/);
    expect(screen.getByRole('note')).toHaveTextContent(/« Identité et coordonnées »/);
    expect(screen.getByLabelText('Adresse à confirmer (celle de la fiche)')).toHaveValue('alex@exemple.test');
    expect(caseAtteste()).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Créer l’accès' })).toBeNull();
    for (const libelle of [
      'En personne',
      'Par téléphone, à un numéro connu par une autre voie',
      'Autre moyen',
    ]) {
      expect(screen.getByRole('radio', { name: libelle })).not.toBeChecked();
    }
  });

  it('saisie incomplète : rien n’est envoyé', () => {
    ouvrir();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    expect(screen.getByText('Choisissez le moyen de confirmation.')).toBeInTheDocument();
    expect(screen.getByText('Cochez la case pour attester la confirmation.')).toBeInTheDocument();
    // Moyen choisi mais case non cochée : toujours rien.
    fireEvent.click(screen.getByRole('radio', { name: 'En personne' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    expect(appel).not.toHaveBeenCalled();
  });

  it('« Autre moyen » : précision obligatoire, envoyée avec la confirmation', async () => {
    appel.mockResolvedValue({ ok: true });
    ouvrir();
    fireEvent.click(screen.getByRole('radio', { name: 'Autre moyen' }));
    fireEvent.click(caseAtteste());
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    expect(screen.getByText('Précisez le moyen de confirmation.')).toBeInTheDocument();
    expect(appel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Précision'), { target: { value: 'Visioconférence' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    await vi.waitFor(() =>
      expect(appel).toHaveBeenCalledWith(
        'POST',
        '/portail/acces/adresse',
        expect.objectContaining({
          corps: {
            dossierId: 'd1',
            courriel: 'alex@exemple.test',
            moyen: 'autre',
            precision: 'Visioconférence',
          },
        }),
      ),
    );
  });

  it('confirmation, puis création par un second geste distinct', async () => {
    appel.mockResolvedValueOnce({ ok: true });
    ouvrir();
    fireEvent.click(screen.getByRole('radio', { name: 'En personne' }));
    fireEvent.click(caseAtteste());
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    const creer = await screen.findByRole('button', { name: 'Créer l’accès' });
    expect(appel).toHaveBeenCalledTimes(1);
    expect(appel).toHaveBeenCalledWith(
      'POST',
      '/portail/acces/adresse',
      expect.objectContaining({
        corps: { dossierId: 'd1', courriel: 'alex@exemple.test', moyen: 'en_personne' },
      }),
    );
    expect(
      screen.getByText(/Adresse confirmée avec la personne le .* \(en personne\)\./),
    ).toBeInTheDocument();
    // Aucune création sans le second clic.
    expect(appel.mock.calls.some((c) => c[1] === '/portail/acces')).toBe(false);
    appel.mockResolvedValueOnce({ uid: 'u1', existant: false, compteRemplace: false, courrielEnvoye: true });
    fireEvent.click(creer);
    await vi.waitFor(() =>
      expect(appel).toHaveBeenLastCalledWith(
        'POST',
        '/portail/acces',
        expect.objectContaining({
          corps: { dossierId: 'd1', courriel: 'alex@exemple.test', envoyerInvitation: true },
        }),
      ),
    );
  });

  it('422 à la confirmation : adresse modifiée entre-temps, rien de créé', async () => {
    appel.mockRejectedValue(new ErreurApi('donnees_incoherentes'));
    ouvrir();
    fireEvent.click(screen.getByRole('radio', { name: 'En personne' }));
    fireEvent.click(caseAtteste());
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
    expect(await screen.findByText(/modifiée entre-temps/)).toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('button', { name: 'Créer l’accès' })).toBeNull();
  });

  it('déjà confirmée pour l’adresse actuelle : création offerte, mention discrète', () => {
    etatControle.donnees = {
      adressePortail: {
        courriel: 'alex@exemple.test',
        confirmeLe: new Date(2026, 11, 4),
        confirmePar: 'acc1',
        moyen: 'telephone_connu',
      },
    };
    ouvrir();
    expect(screen.getByRole('button', { name: 'Créer l’accès' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Adresse confirmée avec la personne le 4 décembre 2026 (par téléphone, à un numéro connu par une autre voie).',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmer l’adresse' })).toBeNull();
  });

  it('courriel de la fiche changé depuis la confirmation : de nouveau à confirmer', () => {
    etatControle.donnees = {
      adressePortail: {
        courriel: 'ancien@exemple.test',
        confirmeLe: new Date(2026, 11, 4),
        confirmePar: 'acc1',
        moyen: 'en_personne',
      },
    };
    ouvrir('alex@exemple.test');
    expect(screen.queryByRole('button', { name: 'Créer l’accès' })).toBeNull();
    expect(screen.getByText(/a changé depuis la dernière confirmation/)).toBeInTheDocument();
  });

  it('hors connexion : confirmation indisponible, message habituel', () => {
    reseau.enLigne = false;
    ouvrir();
    expect(screen.getByRole('button', { name: 'Confirmer l’adresse' })).toBeDisabled();
    expect(screen.getByText(/Cette action nécessite une connexion Internet/)).toBeInTheDocument();
  });

  it('autre canal : parcours inchangé, aucune lecture du contrôle', () => {
    etatControle.chargement = true;
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test', 'intervenant')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Créer l’accès' })).toBeInTheDocument();
    expect(screen.queryByText(/Adresse à confirmer/)).toBeNull();
  });
});
