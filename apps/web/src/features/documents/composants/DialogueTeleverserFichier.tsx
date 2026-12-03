'use client';

import type { DocumentDossierAvecId } from '@diane/shared';
import { toast } from 'sonner';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErreurApi } from '@/lib/api';

import { envoyerFichierPiece } from '../donnees';
import { SelecteurFichier, type FichierPrepare } from '../SelecteurFichier';

/**
 * Téléverse (ou remplace) le fichier d'une pièce existante : pièce demandée apportée sur papier,
 * fichier manquant, ou nouvelle version d'une pièce refusée.
 */
export function DialogueTeleverserFichier({
  dossierId,
  piece,
  ouvert,
  surChangementOuvert,
}: {
  dossierId: string;
  piece: DocumentDossierAvecId;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  const envoyer = async ([prepare]: FichierPrepare[]) => {
    if (!prepare) return;
    // Le dialogue se ferme tout de suite : l'état d'envoi s'affiche sur la pièce.
    surChangementOuvert(false);
    try {
      const resultat = await envoyerFichierPiece({
        dossierId,
        documentId: piece.id,
        fichier: prepare.fichier,
        nom: prepare.nom,
      });
      if (resultat === 'envoye') toast.success('Fichier enregistré', { description: piece.nom });
      else
        toast.info('Fichier en attente d’envoi', {
          description: 'Il sera envoyé automatiquement au retour du réseau.',
        });
    } catch (e) {
      toast.error('Le fichier n’a pas pu être envoyé.', {
        description: e instanceof ErreurApi ? e.message : undefined,
      });
    }
  };

  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[95dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{piece.fichier ? 'Remplacer le fichier' : 'Téléverser le fichier'}</DialogTitle>
          <DialogDescription>
            « {piece.nom} »{piece.fichier ? ' — le fichier actuel sera remplacé.' : ''}
          </DialogDescription>
        </DialogHeader>
        <SelecteurFichier multiple={false} surSelection={(f) => void envoyer(f)} />
      </DialogContent>
    </Dialog>
  );
}
