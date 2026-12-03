import { describe, expect, it } from 'vitest';

import { ErreurApi } from '@/lib/api';

import { ErreurPortail, messageErreurPortail } from './erreurs';

describe('messageErreurPortail', () => {
  it('N-03 : pré-demande refusée faute d’adresse confirmée', () => {
    expect(messageErreurPortail(new ErreurApi('acces_refuse'), 'pre_demande')).toMatch(
      /Confirmez d’abord votre adresse courriel/,
    );
  });

  it('N-03 : réservation refusée (pré-dossier non confirmé ou statut fermé)', () => {
    const m = messageErreurPortail(new ErreurApi('acces_refuse'), 'reservation');
    expect(m).toMatch(/confirmez d’abord votre adresse courriel/);
    expect(m).toMatch(/appelez-nous/);
  });

  it('N-11 : dossier fermé et plafond quotidien, en langage simple', () => {
    const ferme = new ErreurApi('conflit', 'Ce dossier est clos, refusé ou archivé.');
    expect(messageErreurPortail(ferme, 'envoi_fichier')).toMatch(/n’accepte plus de nouveaux documents/);
    expect(messageErreurPortail(new ErreurApi('quota_depasse'), 'envoi_fichier')).toMatch(
      /limite du jour est atteinte/,
    );
  });

  it('ailleurs, un conflit garde le message du serveur et un refus reste générique', () => {
    expect(messageErreurPortail(new ErreurApi('conflit', 'Déjà fait.'), 'annulation')).toBe('Déjà fait.');
    expect(messageErreurPortail(new ErreurApi('acces_refuse'), 'general')).toBe(
      'Cette action n’est pas possible pour le moment.',
    );
  });

  it('message déjà rédigé pour la personne : affiché tel quel, quel que soit le contexte', () => {
    const e = new ErreurPortail('quota_depasse', 'Limite de votre demande atteinte.');
    expect(messageErreurPortail(e, 'envoi_fichier')).toBe('Limite de votre demande atteinte.');
  });

  it('erreur inconnue : message de repli', () => {
    expect(messageErreurPortail(new Error('x'))).toMatch(/Un problème est survenu/);
  });
});
