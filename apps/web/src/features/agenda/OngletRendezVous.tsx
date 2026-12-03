'use client';

import type { DossierAvecId } from '@diane/shared';
import { CalendarDaysIcon, CalendarPlusIcon } from 'lucide-react';
import { useState } from 'react';

import { AccesRefuse, Chargement, EtatVide } from '@/components/commun';
import { Button } from '@/components/ui/button';

import { DetailRendezVous } from './composants/DetailRendezVous';
import { DialogueRendezVous } from './composants/DialogueRendezVous';
import { useMaintenant } from './composants/useMaintenant';
import { VueListe } from './composants/VueListe';
import { enDate, useDroitsAgenda, useFuseau, useRendezVousDossier, type RendezVousAvecId } from './donnees';
import { dateCivileDansFuseau } from './logique/fuseau';

/** Onglet « Rendez-vous » de la fiche dossier : à venir, passés, création rapide pré-liée, pointage. */
export function OngletRendezVous({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsAgenda();
  const fuseau = useFuseau();
  const maintenant = useMaintenant();
  const { donnees, chargement, erreur, accesRefuse } = useRendezVousDossier(dossier.id, droits.lire);
  const [creation, setCreation] = useState(false);
  const [edition, setEdition] = useState<RendezVousAvecId | null>(null);
  const [detail, setDetail] = useState<RendezVousAvecId | null>(null);
  const [voirTousPasses, setVoirTousPasses] = useState(false);

  if (!droits.lire || accesRefuse) {
    return <AccesRefuse retour={null} description="Vous n’avez pas accès aux rendez-vous de ce dossier." />;
  }
  if (chargement) return <Chargement variante="lignes" libelle="Chargement des rendez-vous…" />;

  const t = maintenant.getTime();
  const aVenir = donnees.filter((r) => enDate(r.fin).getTime() >= t);
  // Passés : du plus récent au plus ancien.
  const passes = donnees.filter((r) => enDate(r.fin).getTime() < t).reverse();
  const passesAffiches = voirTousPasses ? passes : passes.slice(0, 10);
  const aujourdhui = dateCivileDansFuseau(maintenant, fuseau);
  const dossierOuvert =
    dossier.statut !== 'clos' && dossier.statut !== 'archive' && dossier.statut !== 'refuse';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold">Rendez-vous</h2>
        {droits.ecrire && dossierOuvert && (
          <Button className="h-11 md:h-9" onClick={() => setCreation(true)}>
            <CalendarPlusIcon aria-hidden />
            Nouveau rendez-vous
          </Button>
        )}
      </div>

      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur.message}
        </p>
      )}

      <section aria-labelledby="rdv-a-venir" className="flex flex-col gap-3">
        <h3 id="rdv-a-venir" className="font-semibold">
          À venir ({aVenir.length})
        </h3>
        {aVenir.length === 0 ? (
          <EtatVide icone={CalendarDaysIcon} titre="Aucun rendez-vous à venir" />
        ) : (
          <VueListe
            rendezVous={aVenir}
            fuseau={fuseau}
            aujourdhui={aujourdhui}
            onOuvrir={setDetail}
            titreNiveau="h4"
          />
        )}
      </section>

      <section aria-labelledby="rdv-passes" className="flex flex-col gap-3">
        <h3 id="rdv-passes" className="font-semibold">
          Passés ({passes.length})
        </h3>
        {passes.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun rendez-vous passé.</p>
        ) : (
          <>
            <VueListe
              rendezVous={[...passesAffiches].reverse()}
              fuseau={fuseau}
              aujourdhui={aujourdhui}
              onOuvrir={setDetail}
              titreNiveau="h4"
            />
            {passes.length > passesAffiches.length && (
              <Button variant="outline" className="h-11 w-fit md:h-9" onClick={() => setVoirTousPasses(true)}>
                Afficher les {passes.length - passesAffiches.length} plus anciens
              </Button>
            )}
          </>
        )}
      </section>

      <DetailRendezVous rendezVous={detail} onFermer={() => setDetail(null)} onModifier={setEdition} />
      {droits.ecrire && (
        <DialogueRendezVous
          ouvert={creation || edition !== null}
          onOuvertChange={(o) => {
            if (!o) {
              setCreation(false);
              setEdition(null);
            }
          }}
          rendezVous={edition}
          dossierInitial={edition ? null : dossier}
        />
      )}
    </div>
  );
}
