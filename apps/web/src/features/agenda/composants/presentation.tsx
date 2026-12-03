'use client';

import {
  LIBELLES_CATEGORIE_RDV,
  LIBELLES_STATUT_CRENEAU,
  LIBELLES_STATUT_RDV,
  LIBELLES_TYPE_LIEU_RDV,
  type CategorieRendezVous,
  type LieuRendezVous,
  type StatutCreneau,
  type StatutRendezVous,
} from '@diane/shared';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import { formaterPlageHoraire } from '../logique/fuseau';
import { enDate, type RendezVousAvecId } from '../donnees';

/** Bordure de couleur par catégorie (repère visuel doublé du libellé : jamais la couleur seule). */
export const COULEUR_CATEGORIE: Record<CategorieRendezVous, string> = {
  accueil: 'border-l-sky-600',
  evaluation: 'border-l-violet-600',
  suivi: 'border-l-emerald-600',
  atelier: 'border-l-amber-600',
  accompagnement: 'border-l-rose-600',
  autre: 'border-l-slate-500',
};

const VARIANTE_STATUT: Record<StatutRendezVous, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  planifie: 'outline',
  confirme: 'default',
  realise: 'secondary',
  manque: 'destructive',
  annule: 'outline',
};

export function BadgeStatutRendezVous({
  statut,
  className,
}: {
  statut: StatutRendezVous;
  className?: string;
}) {
  return (
    <Badge variant={VARIANTE_STATUT[statut]} className={cn(statut === 'annule' && 'line-through', className)}>
      {LIBELLES_STATUT_RDV[statut]}
    </Badge>
  );
}

const VARIANTE_CRENEAU: Record<StatutCreneau, 'default' | 'secondary' | 'outline'> = {
  libre: 'secondary',
  reserve: 'default',
  annule: 'outline',
};

export function BadgeStatutCreneau({ statut }: { statut: StatutCreneau }) {
  return <Badge variant={VARIANTE_CRENEAU[statut]}>{LIBELLES_STATUT_CRENEAU[statut]}</Badge>;
}

/** Résumé du lieu pour l'interface interne (le nom de la salle, sinon le type, plus l'adresse extérieure). */
export function resumeLieu(lieu: LieuRendezVous): string {
  if (lieu.type === 'salle') return lieu.salleNom ? `Salle : ${lieu.salleNom}` : LIBELLES_TYPE_LIEU_RDV.salle;
  if (lieu.type === 'exterieur' && lieu.adresse)
    return `${LIBELLES_TYPE_LIEU_RDV.exterieur} : ${lieu.adresse}`;
  return LIBELLES_TYPE_LIEU_RDV[lieu.type];
}

/** Libellé principal d'un rendez-vous dans les vues (titre + personne ou nombre de participants). */
export function libelleRendezVous(r: RendezVousAvecId): string {
  if (r.type === 'collectif') {
    const n = r.participantsDossierIds?.length ?? 0;
    return `${r.titre}${n > 0 ? ` (${n} participant${n > 1 ? 's' : ''})` : ''}`;
  }
  return r.beneficiaireNom ? `${r.titre} — ${r.beneficiaireNom}` : r.titre;
}

/** Nom accessible complet d'un rendez-vous (lecteurs d'écran). */
export function descriptionAccessible(r: RendezVousAvecId, fuseau: string): string {
  return [
    formaterPlageHoraire(enDate(r.debut), enDate(r.fin), fuseau),
    libelleRendezVous(r),
    LIBELLES_CATEGORIE_RDV[r.categorie],
    LIBELLES_STATUT_RDV[r.statut],
    resumeLieu(r.lieu),
  ].join(', ');
}
