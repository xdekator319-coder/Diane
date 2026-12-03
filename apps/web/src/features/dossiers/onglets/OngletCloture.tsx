'use client';

import {
  enMillisecondes,
  LIBELLES_MOTIF_CLOTURE,
  LIBELLES_STATUT_DOSSIER,
  type DossierAvecId,
} from '@diane/shared';
import { ArchiveIcon, PauseCircleIcon, PlayCircleIcon, RotateCcwIcon } from 'lucide-react';
import { useMemo } from 'react';
import { toast } from 'sonner';

import { BadgeStatutDossier, nomMembre, useConfirmation, useMembresEquipe } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { formaterDate, formaterDateHeure, versDateCivile } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { Info, ListeInfos, Section } from '../fiche/composants';
import { archiverDossier, changerStatutSuivi, rouvrirDossier } from '../fiche/donnees';
import { useDroitsFiche } from '../fiche/droits';
import { statutPermetCloture } from '../fiche/logique';
import { ProcedureCloture } from '../fiche/ProcedureCloture';

/**
 * Onglet « Clôture » (capacité `dossier.piloter`, aspect `cloture`) : statut du suivi, procédure
 * guidée de clôture, archivage et réouverture simplifiée (l'historique du dossier est conservé).
 */
export function OngletCloture({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const confirmer = useConfirmation();
  const { parUid } = useMembresEquipe({ actif: true });
  const uid = droits.uid;
  const enSuivi = statutPermetCloture(dossier.statut);
  const ferme = dossier.statut === 'clos' || dossier.statut === 'archive';
  const auteurCloture = dossier.cloture ? parUid.get(dossier.cloture.par) : undefined;
  // Clôtures antérieures archivées à chaque réouverture (Q-04) ; lecture réservée aux droits « sensible ».
  const requeteClotures = useMemo(
    () => (droits.lireSensible ? refs.clotures(dossier.id) : null),
    [droits.lireSensible, dossier.id],
  );
  const clotures = useCollection(requeteClotures);
  const anterieures = useMemo(
    () => [...clotures.donnees].sort((a, b) => enMillisecondes(b.date) - enMillisecondes(a.date)),
    [clotures.donnees],
  );

  const basculerAttente = async () => {
    if (!uid) return;
    const cible = dossier.statut === 'actif' ? 'en_attente' : 'actif';
    const ok = await confirmer({
      titre: cible === 'en_attente' ? 'Mettre le suivi en attente ?' : 'Réactiver le suivi ?',
      description:
        cible === 'en_attente'
          ? 'Le dossier reste modifiable ; les alertes d’inactivité sont suspendues.'
          : 'Le dossier redevient actif.',
      libelleConfirmer: cible === 'en_attente' ? 'Mettre en attente' : 'Réactiver',
    });
    if (!ok) return;
    changerStatutSuivi(dossier, uid, cible);
    toast.success(`Statut : ${LIBELLES_STATUT_DOSSIER[cible]}`);
  };

  const archiver = async () => {
    if (!uid) return;
    const ok = await confirmer({
      titre: 'Archiver ce dossier ?',
      description:
        'Le dossier archivé n’apparaît plus dans les listes courantes. Il reste consultable et peut être rouvert.',
      libelleConfirmer: 'Archiver',
    });
    if (!ok) return;
    archiverDossier(dossier, uid);
    toast.success('Dossier archivé');
  };

  const rouvrir = async () => {
    if (!uid) return;
    const ok = await confirmer({
      titre: 'Rouvrir ce dossier ?',
      description: dossier.cloture
        ? 'Le dossier redevient actif. Les notes, évaluations, plans et documents sont conservés ; le motif et le bilan de la clôture précédente sont archivés (section « Clôtures antérieures »).'
        : 'Le dossier redevient actif. Les notes, évaluations, plans et documents sont conservés ; la clôture précédente reste tracée dans le journal.',
      libelleConfirmer: 'Rouvrir',
    });
    if (!ok) return;
    rouvrirDossier(dossier, uid, dossier.cloture ? versDateCivile(dossier.cloture.date) : null);
    toast.success('Dossier rouvert');
  };

  return (
    <div className="space-y-4">
      <Section
        id="statut-suivi"
        titre="Statut du dossier"
        actions={
          uid && droits.piloterStatut && enSuivi ? (
            <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => void basculerAttente()}>
              {dossier.statut === 'actif' ? <PauseCircleIcon aria-hidden /> : <PlayCircleIcon aria-hidden />}
              {dossier.statut === 'actif' ? 'Mettre en attente' : 'Réactiver'}
            </Button>
          ) : null
        }
      >
        <ListeInfos>
          <Info libelle="Statut">
            <BadgeStatutDossier statut={dossier.statut} />
          </Info>
          <Info libelle="Ouvert le">{dossier.ouvertLe ? formaterDate(dossier.ouvertLe) : undefined}</Info>
          {dossier.conservationJusquau && (
            <Info libelle="Conservation jusqu’au">{formaterDate(dossier.conservationJusquau)}</Info>
          )}
          {dossier.archiveLe && <Info libelle="Archivé le">{formaterDate(dossier.archiveLe)}</Info>}
        </ListeInfos>
        {dossier.statut === 'pre_dossier' && (
          <p className="text-muted-foreground mt-3 text-sm">
            Ce pré-dossier doit d’abord être validé ou refusé depuis la file des pré-dossiers.
          </p>
        )}
        {dossier.statut === 'refuse' && (
          <p className="text-muted-foreground mt-3 text-sm">
            Cette demande a été refusée : aucune clôture n’est requise.
          </p>
        )}
      </Section>

      {enSuivi && droits.piloterCloture && <ProcedureCloture dossier={dossier} droits={droits} />}

      {ferme && (
        <Section
          id="cloture"
          titre="Clôture"
          actions={
            uid && droits.piloterCloture ? (
              <>
                {dossier.statut === 'clos' && (
                  <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => void archiver()}>
                    <ArchiveIcon aria-hidden />
                    Archiver
                  </Button>
                )}
                <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => void rouvrir()}>
                  <RotateCcwIcon aria-hidden />
                  Rouvrir
                </Button>
              </>
            ) : null
          }
        >
          {dossier.cloture ? (
            <ListeInfos>
              <Info libelle="Motif">{LIBELLES_MOTIF_CLOTURE[dossier.cloture.motif]}</Info>
              <Info libelle="Date">{formaterDateHeure(dossier.cloture.date)}</Info>
              <Info libelle="Clos par">
                {auteurCloture ? nomMembre(auteurCloture) : 'Membre de l’équipe'}
              </Info>
              <Info libelle="Bilan de clôture" large>
                <span className="whitespace-pre-line">{dossier.cloture.bilan}</span>
              </Info>
            </ListeInfos>
          ) : (
            <p className="text-muted-foreground text-sm">
              Les informations de clôture ne sont pas disponibles.
            </p>
          )}
        </Section>
      )}

      {anterieures.length > 0 && (
        <Section id="clotures-anterieures" titre="Clôtures antérieures">
          <ul className="space-y-4">
            {anterieures.map((c) => {
              const auteur = parUid.get(c.par);
              return (
                <li key={c.id}>
                  <ListeInfos>
                    <Info libelle="Motif">{LIBELLES_MOTIF_CLOTURE[c.motif]}</Info>
                    <Info libelle="Clos le">{formaterDateHeure(c.date)}</Info>
                    <Info libelle="Clos par">{auteur ? nomMembre(auteur) : 'Membre de l’équipe'}</Info>
                    <Info libelle="Rouvert le">{formaterDateHeure(c.rouvertLe)}</Info>
                    <Info libelle="Bilan de clôture" large>
                      <span className="whitespace-pre-line">{c.bilan}</span>
                    </Info>
                  </ListeInfos>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </div>
  );
}
