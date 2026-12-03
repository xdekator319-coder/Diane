'use client';

/**
 * Aide à la rédaction d'un message, à côté du bouton « Envoyer » du fil (`actionsSupplementaires`).
 *
 * - Personnel (`OngletMessages`) : « Reformuler mon message » (ton clair, simple, bienveillant) — fonction
 *   `fiche_liaison`, dont la consigne couvre les brouillons de message à la personne accompagnée.
 * - Portail (`EspaceMessages`) : « M'aider à formuler mon message » — fonction bénéficiaire `rediger_message`.
 *
 * Seul le brouillon saisi est envoyé (protégé : noms en jetons, coordonnées masquées). La proposition remplace le
 * brouillon dans le champ ; elle n'est jamais envoyée automatiquement.
 */
import type { DossierAvecId } from '@diane/shared';

import { useSaisieMessage } from '@/features/messagerie';
import { useAuth } from '@/lib/auth';

import { ActionAri } from '../ActionAri';
import { useAriProposee } from './commun';
import { chargerPersonnesDossier } from './donnees';
import {
  contexteMessagePersonnel,
  contexteMessagePortail,
  nettoyerTexteInsere,
  preparerProtection,
  protectionPersonne,
} from './logique';

/** Côté équipe (fiche dossier, onglet Messages). */
export function ActionAriMessage({ dossier }: { dossier: DossierAvecId }) {
  const saisie = useSaisieMessage();
  const proposee = useAriProposee('fiche_liaison');
  const { peut, profil } = useAuth();
  if (!saisie || saisie.cote !== 'personnel' || saisie.dossierId !== dossier.id || !proposee) return null;

  return (
    <ActionAri
      fonction="fiche_liaison"
      libelle="Reformuler mon message"
      dossierId={dossier.id}
      className="h-12 text-base md:h-9 md:text-sm"
      desactive={!saisie.texte.trim()}
      libelleInserer="Remplacer mon brouillon"
      construireContexte={async () => {
        const personnes = await chargerPersonnesDossier(dossier, {
          lireBase: peut('dossier.lireBase', { dossier }),
          personnel: profil ? [{ prenom: profil.prenom, nom: profil.nom }] : [],
        });
        return contexteMessagePersonnel(saisie.texte, preparerProtection(personnes));
      }}
      surResultat={(texte) => saisie.remplacerTexte(nettoyerTexteInsere(texte))}
    />
  );
}

/** Côté portail (personne accompagnée). */
export function ActionAriMessagePortail() {
  const saisie = useSaisieMessage();
  const proposee = useAriProposee('rediger_message');
  const { profil } = useAuth();
  if (!saisie || saisie.cote !== 'beneficiaire' || !proposee) return null;

  return (
    <ActionAri
      fonction="rediger_message"
      libelle="M’aider à formuler mon message"
      className="h-12 text-base"
      desactive={!saisie.texte.trim()}
      libelleInserer="Utiliser ce message"
      construireContexte={() =>
        contexteMessagePortail(saisie.texte, protectionPersonne(profil?.prenom, profil?.nom))
      }
      surResultat={(texte) => saisie.remplacerTexte(nettoyerTexteInsere(texte))}
    />
  );
}
