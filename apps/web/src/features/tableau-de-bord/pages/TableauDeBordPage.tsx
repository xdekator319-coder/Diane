'use client';

import { AccesRefuse, EnTetePage } from '@/components/commun';
import { useAuth } from '@/lib/auth';

import {
  BlocAccesRapide,
  BlocConfiguration,
  BlocPilotage,
  BlocPreDossiers,
  BlocStatistiques,
} from '../BlocsCoordination';
import { BlocMesDossiers, BlocNotifications, BlocRendezVous, BlocTaches } from '../BlocsPersonnels';
import { blocsTableauDeBord } from '../calculs';

/** Tableau de bord par rôle (cahier des charges §3.1) : seuls les blocs permis sont affichés et interrogés. */
export default function TableauDeBordPage() {
  const { acteur, profil, peut, config } = useAuth();

  if (!acteur || acteur.role === 'benevole' || acteur.role === 'beneficiaire') {
    return (
      <AccesRefuse
        description="Le tableau de bord est réservé au personnel d’intervention, d’accueil et de coordination."
        retour={
          acteur?.role === 'benevole' ? { href: '/missions/', libelle: 'Voir mes missions' } : undefined
        }
      />
    );
  }

  const blocs = blocsTableauDeBord(acteur.role, peut);
  const uid = acteur.uid;

  return (
    <>
      <EnTetePage
        titre={profil?.prenom ? `Bonjour ${profil.prenom}` : 'Tableau de bord'}
        description="Vue d’ensemble de votre activité."
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {blocs.accesRapide && <BlocAccesRapide />}
        {blocs.mesDossiers && (
          <BlocMesDossiers uid={uid} seuilInactiviteJours={config.securite.inactiviteAlerteJours} />
        )}
        {blocs.pilotage && <BlocPilotage />}
        {blocs.rendezVous && <BlocRendezVous uid={uid} mode={blocs.rendezVous} />}
        {blocs.preDossiers && <BlocPreDossiers />}
        {blocs.taches && <BlocTaches uid={uid} />}
        {blocs.notifications && <BlocNotifications uid={uid} />}
        {blocs.statistiques && <BlocStatistiques />}
        {blocs.configuration && <BlocConfiguration />}
      </div>
    </>
  );
}
