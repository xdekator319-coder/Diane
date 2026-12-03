'use client';

import { CalendarCheckIcon, HandHeartIcon, HistoryIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { AccesRefuse, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';

import { CarteTache } from '../composants/CarteTache';
import { DetailTache } from '../composants/DetailTache';
import { useTachesRequete } from '../donnees';
import { classerMissions, descripteurRequeteMissions, type TacheAvecId } from '../logique';

/**
 * Espace bénévole : missions à venir et passées, détail pratique, « Je commence » / « Terminé ».
 * Requête unique `assigneIds array-contains uid` : le bénévole ne lit rien d'autre.
 */
export default function MissionsPage() {
  const { acteur } = useAuth();
  const uid = acteur?.uid ?? null;
  const descripteur = useMemo(() => (uid ? descripteurRequeteMissions(uid) : null), [uid]);
  const { donnees, chargement, erreur, accesRefuse } = useTachesRequete(descripteur);
  const { aVenir, passees } = useMemo(() => classerMissions(donnees), [donnees]);
  const [selection, setSelection] = useState<TacheAvecId | null>(null);
  const aujourdhui = dateCivileAujourdhui();

  if (!acteur) return <Chargement variante="page" />;
  // Même condition que l'entrée de navigation « Mes missions » (lib/navigation.ts) : bénévoles seulement.
  if (acteur.role !== 'benevole')
    return <AccesRefuse retour={{ href: '/taches/', libelle: 'Voir les tâches' }} />;
  const tacheOuverte = selection ? (donnees.find((t) => t.id === selection.id) ?? selection) : null;

  const contenu = (liste: TacheAvecId[], vide: { titre: string; description: string }) =>
    liste.length === 0 ? (
      <EtatVide icone={HandHeartIcon} titre={vide.titre} description={vide.description} />
    ) : (
      <ul className="grid gap-3 md:grid-cols-2">
        {liste.map((t) => (
          <CarteTache key={t.id} tache={t} aujourdhui={aujourdhui} masquerAssignes onOuvrir={setSelection} />
        ))}
      </ul>
    );

  return (
    <>
      <EnTetePage
        titre="Mes missions"
        description="Les missions qui vous sont confiées, avec les consignes pratiques."
      />
      {chargement ? (
        <Chargement variante="lignes" libelle="Chargement de vos missions…" />
      ) : accesRefuse ? (
        <AccesRefuse retour={null} />
      ) : erreur ? (
        <EtatVide titre="Impossible d’afficher vos missions" description={erreur.message} />
      ) : (
        <Tabs defaultValue="a-venir" className="gap-4">
          <TabsList className="w-full sm:w-fit" aria-label="Mes missions">
            <TabsTrigger value="a-venir" className="min-h-11 md:min-h-0">
              <CalendarCheckIcon aria-hidden /> À venir ({aVenir.length})
            </TabsTrigger>
            <TabsTrigger value="passees" className="min-h-11 md:min-h-0">
              <HistoryIcon aria-hidden /> Passées ({passees.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="a-venir">
            {contenu(aVenir, {
              titre: 'Aucune mission à venir',
              description: 'Vous recevrez une notification dès qu’une mission vous sera confiée.',
            })}
          </TabsContent>
          <TabsContent value="passees">
            {contenu(passees, {
              titre: 'Aucune mission passée',
              description: 'Vos missions terminées ou annulées apparaîtront ici.',
            })}
          </TabsContent>
        </Tabs>
      )}
      <DetailTache tache={tacheOuverte} onFermer={() => setSelection(null)} espaceBenevole />
    </>
  );
}
