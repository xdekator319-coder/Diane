'use client';

import { CalendarDaysIcon, ClockIcon, DoorOpenIcon } from 'lucide-react';

import { AccesRefuse, Chargement, EnTetePage } from '@/components/commun';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth';

import { Calendrier } from '../composants/Calendrier';
import { GestionCreneaux } from '../composants/GestionCreneaux';
import { GestionSalles } from '../composants/GestionSalles';
import { useDroitsAgenda, useFuseau } from '../donnees';

/** Agenda : rendez-vous individuels et collectifs, créneaux réservables en ligne, salles. */
export default function AgendaPage() {
  const { acteur } = useAuth();
  const droits = useDroitsAgenda();
  const fuseau = useFuseau();

  const enTete = (
    <EnTetePage
      titre="Agenda"
      description={`Rendez-vous individuels et collectifs, créneaux et salles. Heures affichées : ${fuseau}.`}
    />
  );

  if (!acteur) {
    return (
      <>
        {enTete}
        <Chargement variante="page" />
      </>
    );
  }
  if (!droits.lire) {
    return (
      <>
        {enTete}
        <AccesRefuse description="Votre rôle ne donne pas accès à l’agenda." />
      </>
    );
  }

  return (
    <>
      {enTete}
      <Tabs defaultValue="calendrier" className="gap-4">
        {/* Mobile : les trois onglets dépassent 343 px → défilement horizontal de la liste, pas de la page. */}
        <TabsList className="h-11 max-w-full justify-start overflow-x-auto md:h-8">
          <TabsTrigger value="calendrier" className="px-3">
            <CalendarDaysIcon aria-hidden />
            Calendrier
          </TabsTrigger>
          {droits.lireRessources && (
            <TabsTrigger value="creneaux" className="px-3">
              <ClockIcon aria-hidden />
              Créneaux en ligne
            </TabsTrigger>
          )}
          {droits.lireRessources && (
            <TabsTrigger value="salles" className="px-3">
              <DoorOpenIcon aria-hidden />
              Salles
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="calendrier">
          <Calendrier />
        </TabsContent>
        {droits.lireRessources && (
          <TabsContent value="creneaux">
            <GestionCreneaux />
          </TabsContent>
        )}
        {droits.lireRessources && (
          <TabsContent value="salles">
            <GestionSalles />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
