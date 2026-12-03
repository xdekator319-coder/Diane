'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';

export interface OptionsConfirmation {
  titre: string;
  description?: ReactNode;
  /** Libellé du bouton de confirmation (défaut : « Confirmer »). */
  libelleConfirmer?: string;
  /** Libellé du bouton d'annulation (défaut : « Annuler »). */
  libelleAnnuler?: string;
  /** Action destructrice : bouton rouge. */
  destructif?: boolean;
}

type Confirmer = (options: OptionsConfirmation) => Promise<boolean>;

const ContexteConfirmation = createContext<Confirmer | null>(null);

/**
 * Fournit `useConfirmation()` à toute l'application (monté dans `Fournisseurs`).
 * Le dialogue (AlertDialog Radix) piège le focus, se ferme avec Échap et rend le focus au déclencheur.
 */
export function FournisseurConfirmation({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<OptionsConfirmation | null>(null);
  const resoudre = useRef<((v: boolean) => void) | null>(null);

  const confirmer = useCallback<Confirmer>((opts) => {
    resoudre.current?.(false);
    setOptions(opts);
    return new Promise<boolean>((r) => {
      resoudre.current = r;
    });
  }, []);

  const terminer = (valeur: boolean) => {
    resoudre.current?.(valeur);
    resoudre.current = null;
    setOptions(null);
  };

  return (
    <ContexteConfirmation.Provider value={confirmer}>
      {children}
      <AlertDialog open={options !== null} onOpenChange={(ouvert) => !ouvert && terminer(false)}>
        {options && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{options.titre}</AlertDialogTitle>
              {options.description && <AlertDialogDescription>{options.description}</AlertDialogDescription>}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => terminer(false)}>
                {options.libelleAnnuler ?? 'Annuler'}
              </AlertDialogCancel>
              <AlertDialogAction
                className={options.destructif ? buttonVariants({ variant: 'destructive' }) : undefined}
                onClick={() => terminer(true)}
              >
                {options.libelleConfirmer ?? 'Confirmer'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </ContexteConfirmation.Provider>
  );
}

/**
 * Dialogue de confirmation asynchrone :
 * ```tsx
 * const confirmer = useConfirmation();
 * if (await confirmer({ titre: 'Clore le dossier ?', destructif: true, libelleConfirmer: 'Clore' })) { … }
 * ```
 */
export function useConfirmation(): Confirmer {
  const c = useContext(ContexteConfirmation);
  if (!c) throw new Error('useConfirmation() doit être utilisé sous <FournisseurConfirmation>.');
  return c;
}

/**
 * Variante déclarative : enveloppe un déclencheur et appelle `onConfirmer` si l'utilisateur confirme.
 * ```tsx
 * <Confirmation titre="Supprimer ?" destructif onConfirmer={supprimer}><Button>Supprimer</Button></Confirmation>
 * ```
 */
export function Confirmation({
  children,
  onConfirmer,
  ...options
}: OptionsConfirmation & { children: ReactNode; onConfirmer: () => void | Promise<void> }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{options.titre}</AlertDialogTitle>
          {options.description && <AlertDialogDescription>{options.description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{options.libelleAnnuler ?? 'Annuler'}</AlertDialogCancel>
          <AlertDialogAction
            className={options.destructif ? buttonVariants({ variant: 'destructive' }) : undefined}
            onClick={() => void onConfirmer()}
          >
            {options.libelleConfirmer ?? 'Confirmer'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
