/**
 * État des rappels automatiques d'un rendez-vous (envoyés par les tâches planifiées de l'API selon
 * `config/securite.rappelsHeures`, consignés dans `rendezVous.rappels.envoyes`).
 */
import type { StatutRendezVous } from '@diane/shared';

export type EtatRappel = 'envoye' | 'a_venir' | 'non_envoye' | 'sans_objet';

export interface RappelAffiche {
  heures: number;
  etat: EtatRappel;
  libelle: string;
}

const LIBELLES: Record<EtatRappel, string> = {
  envoye: 'envoyé',
  a_venir: 'prévu',
  non_envoye: 'non envoyé',
  sans_objet: 'sans objet',
};

/**
 * Un rappel est « envoyé » s'il figure dans `envoyes` ; « prévu » si son échéance (début − h) est à
 * venir ; « non envoyé » si l'échéance est passée sans trace ; « sans objet » pour un rendez-vous
 * annulé, ou déjà commencé sans que le rappel n'ait été dû (rendez-vous créé tardivement).
 */
export function etatRappels(params: {
  heuresConfig: readonly number[];
  envoyes: readonly number[];
  debut: Date;
  creeLe?: Date | null;
  statut: StatutRendezVous;
  maintenant?: Date;
}): RappelAffiche[] {
  const maintenant = (params.maintenant ?? new Date()).getTime();
  const heures = [...new Set([...params.heuresConfig, ...params.envoyes])]
    .filter((h) => Number.isFinite(h) && h > 0)
    .sort((a, b) => b - a);
  return heures.map((h) => {
    const echeance = params.debut.getTime() - h * 3_600_000;
    let etat: EtatRappel;
    if (params.envoyes.includes(h)) etat = 'envoye';
    else if (params.statut === 'annule') etat = 'sans_objet';
    else if (echeance > maintenant) etat = 'a_venir';
    else if (params.creeLe && params.creeLe.getTime() > echeance) etat = 'sans_objet';
    else etat = 'non_envoye';
    return { heures: h, etat, libelle: `Rappel ${h} h avant : ${LIBELLES[etat]}` };
  });
}

/** Statuts de pointage proposés selon l'état d'un rendez-vous (réalisé / manqué seulement une fois commencé). */
export function statutsPointage(
  statut: StatutRendezVous,
  debut: Date,
  maintenant: Date = new Date(),
): StatutRendezVous[] {
  const commence = debut.getTime() <= maintenant.getTime();
  const tous: StatutRendezVous[] = commence
    ? ['confirme', 'realise', 'manque', 'annule', 'planifie']
    : ['confirme', 'annule', 'planifie'];
  return tous.filter((s) => s !== statut);
}
