'use client';

import { LIBELLES_DOMAINE, type DossierAvecId } from '@diane/shared';
import { ShieldAlertIcon, SignpostIcon, SplitIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';

import { BadgeStatutOrientation } from './composants/BadgeStatutOrientation';
import { DetailOrientation } from './composants/DetailOrientation';
import { FormulaireOrientation } from './composants/FormulaireOrientation';
import { useOrientations } from './donnees';
import { classerOrientations, etatConsentementPartage, type OrientationAvecId } from './logique';

export interface OngletOrientationsProps {
  dossier: DossierAvecId;
  /**
   * Point d'extension (assistante Ari) : actions affichées à côté du texte de la fiche de liaison.
   * Les composants fournis accèdent au contexte de l'éditeur avec `useFicheLiaison()`.
   */
  actionsFicheLiaison?: ReactNode;
}

/** Onglet « Orientations » de la fiche dossier (§4.4). */
export function OngletOrientations({ dossier, actionsFicheLiaison }: OngletOrientationsProps) {
  const { acteur, peut } = useAuth();
  const contexte = { dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid } };
  const lecture = peut('orientation.lire', contexte);
  // Dossier clos, archivé ou refusé : lecture seule (les règles refusent toute écriture).
  const fige = dossier.statut === 'clos' || dossier.statut === 'archive' || dossier.statut === 'refuse';
  const ecriture = !fige && peut('orientation.ecrire', contexte);
  const { donnees, chargement, erreur, accesRefuse } = useOrientations(dossier.id, lecture);
  const { enCours, terminees } = useMemo(() => classerOrientations(donnees), [donnees]);
  const [idOuvert, setIdOuvert] = useState<string | null>(null);
  const [creation, setCreation] = useState(false);

  if (!acteur) return <Chargement />;
  if (!lecture || accesRefuse) {
    return (
      <AccesRefuse
        retour={null}
        description="Les orientations de ce dossier ne sont pas accessibles avec vos droits."
      />
    );
  }
  const consentement = etatConsentementPartage(dossier.consentement, dateCivileAujourdhui());
  const ouverte = donnees.find((o) => o.id === idOuvert) ?? null;

  const liste = (titre: string, elements: OrientationAvecId[]) =>
    elements.length > 0 && (
      <section className="flex flex-col gap-2" aria-label={titre}>
        <h3 className="text-base font-medium">
          {titre} ({elements.length})
        </h3>
        <ul className="grid gap-3 md:grid-cols-2">
          {elements.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => setIdOuvert(o.id)}
                className="bg-card hover:bg-muted/50 focus-visible:ring-ring flex h-full w-full flex-col gap-2 rounded-xl border p-4 text-left outline-none focus-visible:ring-3"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <BadgeStatutOrientation statut={o.statut} />
                  <span className="text-muted-foreground text-xs">{LIBELLES_DOMAINE[o.domaine]}</span>
                </span>
                <span className="font-medium">{o.partenaireNom}</span>
                <span className="text-muted-foreground line-clamp-2 text-sm">{o.motif}</span>
                <span className="text-muted-foreground text-xs">Envoyée le {formaterDate(o.dateEnvoi)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Orientations</h2>
        {ecriture && (
          <Button className="h-11 md:h-9" onClick={() => setCreation(true)}>
            <SplitIcon aria-hidden /> Nouvelle orientation
          </Button>
        )}
      </div>

      {!consentement.autorise && (
        <Alert>
          <ShieldAlertIcon aria-hidden />
          <AlertTitle>Fiches de liaison indisponibles</AlertTitle>
          <AlertDescription>
            {consentement.motifs.join(' ')} Les orientations peuvent être suivies, mais aucun renseignement ne
            peut être transmis au partenaire.
          </AlertDescription>
        </Alert>
      )}

      {chargement ? (
        <Chargement variante="lignes" libelle="Chargement des orientations…" />
      ) : erreur ? (
        <EtatVide titre="Impossible d’afficher les orientations" description={erreur.message} />
      ) : donnees.length === 0 ? (
        <EtatVide
          icone={SignpostIcon}
          titre="Aucune orientation"
          description="Orientez la personne vers un organisme de l’annuaire des partenaires et suivez la réponse."
        />
      ) : (
        <>
          {liste('En cours', enCours)}
          {liste('Terminées', terminees)}
        </>
      )}

      <DetailOrientation
        dossier={dossier}
        orientation={ouverte}
        onFermer={() => setIdOuvert(null)}
        actionsFicheLiaison={actionsFicheLiaison}
      />
      {ecriture && (
        <FormulaireOrientation
          dossier={dossier}
          ouvert={creation}
          onOuvertChange={setCreation}
          onCree={setIdOuvert}
        />
      )}
    </div>
  );
}
