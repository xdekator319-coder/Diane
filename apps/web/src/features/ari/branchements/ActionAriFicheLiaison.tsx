'use client';

/**
 * « Rédiger un brouillon avec Ari » dans l'éditeur de fiche de liaison (`OngletOrientations.actionsFicheLiaison`).
 * N'apparaît que dans l'éditeur (lui-même rendu seulement si le consentement au partage avec les partenaires est
 * valide) et revérifie ce consentement. L'insertion passe par `injecterBrouillon`, qui décoche la vérification du
 * consentement : rien n'est enregistré ni exporté sans nouvelle relecture.
 */
import type { DossierAvecId } from '@diane/shared';

import { etatConsentementPartage, useFicheLiaison } from '@/features/orientations';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';

import { ActionAri } from '../ActionAri';
import { useAriProposee } from './commun';
import { chargerPersonnesDossier } from './donnees';
import { contexteFicheLiaison, nettoyerTexteInsere, preparerProtection } from './logique';

export function ActionAriFicheLiaison({ dossier }: { dossier: DossierAvecId }) {
  const fiche = useFicheLiaison();
  const proposee = useAriProposee('fiche_liaison', { contexteDossier: true });
  const { peut, profil } = useAuth();
  const consentement = etatConsentementPartage(dossier.consentement, dateCivileAujourdhui());
  if (!fiche || !proposee || !consentement.autorise || fiche.dossierId !== dossier.id) return null;

  return (
    <ActionAri
      fonction="fiche_liaison"
      libelle="Rédiger un brouillon avec Ari"
      dossierId={dossier.id}
      className="min-h-11 md:min-h-9"
      libelleInserer="Remplacer le texte de la fiche"
      construireContexte={async () => {
        const personnes = await chargerPersonnesDossier(dossier, {
          lireBase: peut('dossier.lireBase', { dossier }),
          personnel: profil ? [{ prenom: profil.prenom, nom: profil.nom }] : [],
        });
        return contexteFicheLiaison(
          {
            partenaireNom: fiche.partenaireNom,
            domaine: fiche.domaine,
            motif: fiche.motif,
            texte: fiche.texte,
          },
          preparerProtection(personnes),
        );
      }}
      surResultat={(texte) => fiche.injecterBrouillon(nettoyerTexteInsere(texte))}
    />
  );
}
