/**
 * Gabarits de courriel (français, sobres, texte + HTML minimal).
 *
 * Règle absolue : aucune donnée sensible. Jamais de motif, de situation, de nom de pièce ni de note ;
 * seulement la date, l'heure et le lieu du rendez-vous, et le nom de l'organisme.
 */
import { LIBELLES_TYPE_LIEU_RDV, type TypeLieuRendezVous } from '@diane/shared';

import type { MessageCourriel } from './index';

export function echapperHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** Date et heure lisibles dans le fuseau de l'organisme (« mardi 3 décembre 2026 à 14 h 30 »). */
export function formaterDateHeure(d: Date, fuseau: string): string {
  let date: string;
  let heure: string;
  try {
    date = new Intl.DateTimeFormat('fr-CA', {
      timeZone: fuseau,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
    const p = new Intl.DateTimeFormat('fr-CA', {
      timeZone: fuseau,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const h = p.find((x) => x.type === 'hour')?.value ?? '00';
    const m = p.find((x) => x.type === 'minute')?.value ?? '00';
    heure = `${Number(h)} h ${m}`;
  } catch {
    return d.toISOString();
  }
  return `${date} à ${heure}`;
}

export interface LieuCourriel {
  type: TypeLieuRendezVous | string;
  salleNom?: string;
  adresse?: string;
}

/** Libellé du lieu (sans détails internes). */
export function libelleLieu(l: LieuCourriel | null | undefined): string | null {
  if (!l) return null;
  const type = LIBELLES_TYPE_LIEU_RDV[l.type as TypeLieuRendezVous] ?? null;
  if (l.type === 'salle' && l.salleNom) return l.salleNom;
  if ((l.type === 'exterieur' || l.type === 'domicile') && l.adresse) return l.adresse;
  return type;
}

function enveloppeHtml(organisme: string, paragraphes: string[]): string {
  const corps = paragraphes.map((p) => `<p style="margin:0 0 12px">${p}</p>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapperHtml(organisme)}</title></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px;margin:0 auto;padding:16px">${corps}<p style="margin:24px 0 0;font-size:12px;color:#666">${echapperHtml(organisme)} — message automatique, merci de ne pas y répondre.</p></body></html>`;
}

/** Rappel de rendez-vous destiné à la personne accompagnée. */
/**
 * Rappel de rendez-vous (S-15) : ni lieu (une adresse peut être le domicile), ni motif, ni intervenant·e —
 * seulement l'organisme et la date. Les détails restent dans le portail.
 */
export function gabaritRappelRendezVous(o: {
  a: string;
  organisme: string;
  debut: Date;
  fuseau: string;
}): MessageCourriel {
  const quand = formaterDateHeure(o.debut, o.fuseau);
  const sujet = `Rappel : rendez-vous le ${quand}`;
  const lignes = [
    'Bonjour,',
    `Nous vous rappelons votre rendez-vous avec ${o.organisme} le ${quand}.`,
    'Si vous ne pouvez pas venir, merci de nous prévenir dès que possible.',
    'Bonne journée.',
  ];
  const texte = `${lignes.join('\n\n')}\n\n— ${o.organisme} (message automatique, merci de ne pas y répondre)`;
  const html = enveloppeHtml(o.organisme, [
    'Bonjour,',
    `Nous vous rappelons votre rendez-vous avec <strong>${echapperHtml(o.organisme)}</strong> le <strong>${echapperHtml(quand)}</strong>.`,
    'Si vous ne pouvez pas venir, merci de nous prévenir dès que possible.',
    'Bonne journée.',
  ]);
  return { a: o.a, sujet, texte, html };
}
