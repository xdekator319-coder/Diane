import { ShieldAlertIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { EtatVide } from '@/components/commun/EtatVide';
import { Button } from '@/components/ui/button';

export interface AccesRefuseProps {
  titre?: string;
  description?: ReactNode;
  /** Lien de retour (défaut : accueil). `null` pour le masquer. */
  retour?: { href: string; libelle: string } | null;
  className?: string;
}

/** Message d'accès refusé (capacité manquante, règles Firestore). */
export function AccesRefuse({
  titre = 'Accès refusé',
  description = 'Vous n’avez pas l’autorisation de consulter cette page ou ces données. Si vous pensez qu’il s’agit d’une erreur, communiquez avec l’administration de votre organisme.',
  retour = { href: '/', libelle: 'Retour à l’accueil' },
  className,
}: AccesRefuseProps) {
  return (
    <EtatVide
      icone={ShieldAlertIcon}
      titre={titre}
      description={description}
      className={className}
      action={
        retour ? (
          <Button asChild variant="outline">
            <Link href={retour.href}>{retour.libelle}</Link>
          </Button>
        ) : undefined
      }
    />
  );
}
