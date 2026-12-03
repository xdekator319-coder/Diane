import { FileQuestionIcon } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';

export const metadata = { title: 'Page introuvable' };

/** Page 404 (servie par l'hébergement pour toute route inconnue). */
export default function PageIntrouvable() {
  return (
    <main
      id="contenu-principal"
      className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <FileQuestionIcon aria-hidden className="text-muted-foreground size-12" />
      <h1 className="text-2xl font-semibold">Page introuvable</h1>
      <p className="text-muted-foreground max-w-prose">
        L’adresse demandée n’existe pas ou a été déplacée. Vérifiez le lien, ou revenez à l’accueil.
      </p>
      <Button asChild>
        <Link href="/">Revenir à l’accueil</Link>
      </Button>
    </main>
  );
}
