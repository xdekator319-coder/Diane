/**
 * Envoi de courriels (docs/ARCHITECTURE.md §1) : interface `FournisseurCourriel`, adaptateur Resend,
 * journal `courriels/{id}` (`envoye | echec | non_envoye`).
 *
 * Sans `RESEND_API_KEY` (ou sans expéditeur), aucun envoi : statut `non_envoye`, sans erreur.
 * Les courriels ne contiennent jamais de donnée sensible (voir gabarits.ts).
 */
import type { StatutCourriel } from '@diane/shared';

import type { Env } from '../env';
import { HEURE_SERVEUR, idAleatoire, type Ecriture } from '../lib/firestore';

export interface MessageCourriel {
  a: string;
  sujet: string;
  texte: string;
  html: string;
}

export interface ResultatEnvoi {
  statut: StatutCourriel;
  /** Message technique court (jamais le contenu du courriel). */
  erreur?: string;
}

export interface FournisseurCourriel {
  readonly nom: string;
  /** Vrai si l'envoi est possible (configuration présente). */
  readonly actif: boolean;
  /** `cleIdempotence` : un même envoi rejoué (tâche reprise) n'est délivré qu'une fois (Q-15). */
  envoyer(m: MessageCourriel, o?: { cleIdempotence?: string }): Promise<ResultatEnvoi>;
}

/** Aucun fournisseur configuré : rien n'est envoyé. */
export class FournisseurAbsent implements FournisseurCourriel {
  readonly nom = 'aucun';
  readonly actif = false;
  async envoyer(): Promise<ResultatEnvoi> {
    return { statut: 'non_envoye' };
  }
}

/** Adaptateur Resend (API HTTP `POST https://api.resend.com/emails`). */
export class FournisseurResend implements FournisseurCourriel {
  readonly nom = 'resend';
  readonly actif = true;
  private readonly cle: string;
  private readonly expediteur: string;

  constructor(cle: string, expediteur: string) {
    this.cle = cle;
    this.expediteur = expediteur;
  }

  async envoyer(m: MessageCourriel, o: { cleIdempotence?: string } = {}): Promise<ResultatEnvoi> {
    try {
      const rep = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.cle}`,
          'content-type': 'application/json',
          // Resend : même clé pendant 24 h ⇒ même envoi, jamais un doublon.
          ...(o.cleIdempotence ? { 'Idempotency-Key': o.cleIdempotence.slice(0, 256) } : {}),
        },
        body: JSON.stringify({
          from: this.expediteur,
          to: [m.a],
          subject: m.sujet,
          text: m.texte,
          html: m.html,
        }),
      });
      if (rep.ok) return { statut: 'envoye' };
      let code = `HTTP ${rep.status}`;
      try {
        const e = (await rep.json()) as { name?: string };
        if (e.name) code += ` ${e.name}`;
      } catch {
        /* ignoré */
      }
      return { statut: 'echec', erreur: code.slice(0, 200) };
    } catch {
      return { statut: 'echec', erreur: 'Erreur réseau' };
    }
  }
}

export function fournisseurCourriel(env: Env): FournisseurCourriel {
  if (env.RESEND_API_KEY && env.COURRIEL_EXPEDITEUR) {
    return new FournisseurResend(env.RESEND_API_KEY, env.COURRIEL_EXPEDITEUR);
  }
  return new FournisseurAbsent();
}

/** Masque une adresse pour le journal : `j***@exemple.org`. */
export function masquerCourriel(a: string): string {
  const [local = '', domaine = ''] = a.split('@');
  return `${local.slice(0, 1)}***@${domaine}`.slice(0, 254);
}

/** Écriture du journal d'envoi (à inclure dans un commit groupé). */
export function ecritureJournalCourriel(o: {
  a: string;
  gabarit: string;
  sujet: string;
  resultat: ResultatEnvoi;
  lie?: { type: string; id: string };
}): Ecriture {
  return {
    type: 'creer',
    chemin: `courriels/${idAleatoire()}`,
    donnees: {
      a: masquerCourriel(o.a),
      gabarit: o.gabarit.slice(0, 100),
      sujet: o.sujet.slice(0, 300),
      statut: o.resultat.statut,
      ...(o.resultat.erreur ? { erreur: o.resultat.erreur.slice(0, 2000) } : {}),
      ...(o.lie ? { lie: o.lie } : {}),
      creeLe: HEURE_SERVEUR,
    },
  };
}

export * from './gabarits';
