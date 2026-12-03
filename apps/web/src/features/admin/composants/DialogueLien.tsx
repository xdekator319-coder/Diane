'use client';

import { CopyIcon } from 'lucide-react';
import { useId } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Affiche UNE fois un lien de définition du mot de passe quand le courriel n'a pas pu être envoyé.
 * Le lien n'est conservé nulle part (ni stockage local, ni console, ni URL).
 */
export function DialogueLien({ lien, onFermer }: { lien: string | null; onFermer: () => void }) {
  const id = useId();
  const copier = () => {
    if (!lien) return;
    navigator.clipboard
      .writeText(lien)
      .then(() => toast.success('Lien copié dans le presse-papiers.'))
      .catch(() => toast.error('Copie impossible : sélectionnez le lien et copiez-le manuellement.'));
  };

  return (
    <Dialog open={lien !== null} onOpenChange={(ouvert) => !ouvert && onFermer()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lien de définition du mot de passe</DialogTitle>
          <DialogDescription>
            Aucun courriel n’a été envoyé (envoi non demandé, ou service de courriel non configuré ou
            indisponible). Transmettez ce lien à la personne par un canal sûr, en main propre de préférence.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id}>Lien personnel (usage unique, durée limitée)</Label>
          <div className="flex gap-2">
            <Input
              id={id}
              readOnly
              value={lien ?? ''}
              className="h-11 font-mono text-xs md:h-9"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button type="button" variant="outline" className="h-11 md:h-9" onClick={copier}>
              <CopyIcon aria-hidden /> Copier
            </Button>
          </div>
        </div>
        <Alert>
          <AlertDescription>
            Ce lien donne accès au compte : ne l’envoyez pas par un canal partagé et ne le conservez pas. Il
            ne sera plus affiché après la fermeture de cette fenêtre.
          </AlertDescription>
        </Alert>
        <DialogFooter>
          <Button type="button" className="h-11 md:h-9" onClick={onFermer}>
            J’ai transmis le lien
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
