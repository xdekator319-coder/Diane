'use client';

/**
 * « Structurer / reformuler avec Ari » dans le formulaire de note (`OngletNotes.actionsFormulaire`).
 * Jamais pour une note confidentielle : le bouton est alors masqué et remplacé par une explication.
 * À l'insertion : le contenu est remplacé et la note marquée « brouillon Ari » ; l'humain relit puis enregistre.
 */
import type { DossierAvecId } from '@diane/shared';

import { useFormulaireNote } from '@/features/notes';
import { useAuth } from '@/lib/auth';

import { ActionAri } from '../ActionAri';
import { useAriProposee } from './commun';
import { chargerPersonnesDossier } from './donnees';
import { contexteNote, nettoyerTexteInsere, preparerProtection } from './logique';

export function ActionAriNote({ dossier }: { dossier: DossierAvecId }) {
  const proposee = useAriProposee('structurer_note', { contexteDossier: true });
  if (!proposee) return null;
  return <ActionNote dossier={dossier} />;
}

function ActionNote({ dossier }: { dossier: DossierAvecId }) {
  const note = useFormulaireNote();
  const { peut, profil } = useAuth();

  // Bouton masqué, remplacé par l'explication.
  if (note.confidentialite !== 'equipe') {
    return (
      <span className="text-xs text-muted-foreground">
        Ari n’est pas proposée pour une note confidentielle.
      </span>
    );
  }

  return (
    <ActionAri
      fonction="structurer_note"
      libelle="Structurer avec Ari"
      dossierId={dossier.id}
      desactive={!note.contenu.trim()}
      className="min-h-11 md:min-h-8"
      libelleInserer="Remplacer le contenu"
      construireContexte={async () => {
        // Revérifié à l'ouverture : la confidentialité a pu changer entre le rendu et le clic.
        if (note.confidentialite !== 'equipe') throw new Error('Note confidentielle');
        const personnes = await chargerPersonnesDossier(dossier, {
          lireBase: peut('dossier.lireBase', { dossier }),
          personnel: profil ? [{ prenom: profil.prenom, nom: profil.nom }] : [],
        });
        return contexteNote(note.contenu, preparerProtection(personnes));
      }}
      surResultat={(texte) => {
        note.definirContenu(nettoyerTexteInsere(texte));
        note.marquerBrouillonAri();
      }}
    />
  );
}
