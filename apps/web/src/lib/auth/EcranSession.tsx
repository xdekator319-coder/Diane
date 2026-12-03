'use client';

import { LogOutIcon, RefreshCwIcon, ShieldAlertIcon, UserXIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth/AuthProvider';
import { deconnecter } from '@/lib/auth/session';

const TEXTES = {
  synchronisation_droits: {
    titre: 'Mise à jour de vos droits',
    description:
      'Vos droits d’accès viennent d’être modifiés. Diane actualise votre session ; cela prend en général quelques secondes.',
    icone: RefreshCwIcon,
  },
  compte_inactif: {
    titre: 'Compte désactivé',
    description:
      'Votre compte a été désactivé. Si vous pensez qu’il s’agit d’une erreur, communiquez avec l’administration de votre organisme.',
    icone: UserXIcon,
  },
  profil_absent: {
    titre: 'Profil introuvable',
    description:
      'Votre compte existe mais aucun profil Diane ne lui est associé. Communiquez avec l’administration de votre organisme.',
    icone: ShieldAlertIcon,
  },
} as const;

/** Écran plein des états de session bloquants ou d'attente explicite. */
export function EcranSession({ motif }: { motif: keyof typeof TEXTES }) {
  const { rafraichir } = useAuth();
  const [enCours, setEnCours] = useState(false);
  const t = TEXTES[motif];
  const Icone = t.icone;

  return (
    <main id="contenu-principal" className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-md" role={motif === 'synchronisation_droits' ? 'status' : 'alert'}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            {motif === 'synchronisation_droits' ? (
              <Spinner aria-hidden className="size-5" />
            ) : (
              <Icone aria-hidden />
            )}
            <h1>{t.titre}</h1>
          </CardTitle>
          <CardDescription>{t.description}</CardDescription>
        </CardHeader>
        <CardContent />
        <CardFooter className="flex flex-wrap gap-2">
          {motif !== 'compte_inactif' && (
            <Button
              variant="outline"
              className="min-h-11 md:min-h-9"
              disabled={enCours}
              onClick={async () => {
                setEnCours(true);
                try {
                  await rafraichir();
                } finally {
                  setEnCours(false);
                }
              }}
            >
              <RefreshCwIcon aria-hidden /> Réessayer
            </Button>
          )}
          <Button className="min-h-11 md:min-h-9" onClick={() => void deconnecter()}>
            <LogOutIcon aria-hidden /> Se déconnecter
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
