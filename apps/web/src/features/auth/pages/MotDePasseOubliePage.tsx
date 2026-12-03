'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { adresseCourrielSchema } from '@diane/shared';
import { MailCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { CHEMINS } from '@/lib/auth/redirections';
import { demanderReinitialisation } from '@/lib/auth/session';

import { CadreAuthentification } from '../composants/CadreAuthentification';

const schema = z.object({ courriel: adresseCourrielSchema });
type Valeurs = z.input<typeof schema>;

/**
 * `/mot-de-passe-oublie/` — message volontairement neutre : on ne révèle jamais si un compte existe.
 */
export default function MotDePasseOubliePage() {
  const [etat, setEtat] = useState<'saisie' | 'envoi' | 'envoye' | 'reseau'>('saisie');
  const form = useForm<Valeurs>({ resolver: zodResolver(schema), defaultValues: { courriel: '' } });

  const soumettre = form.handleSubmit(async (v) => {
    setEtat('envoi');
    setEtat((await demanderReinitialisation(v.courriel)) === 'ok' ? 'envoye' : 'reseau');
  });

  const retour = (
    <Link href={CHEMINS.connexion} className="text-primary underline-offset-4 hover:underline">
      Retour à la connexion
    </Link>
  );

  if (etat === 'envoye') {
    return (
      <CadreAuthentification titre="Vérifiez vos courriels" pied={retour}>
        <div role="status" className="flex items-start gap-3 text-sm">
          <MailCheckIcon aria-hidden className="text-primary mt-0.5 size-5 shrink-0" />
          <p>
            Si un compte correspond à cette adresse, un courriel contenant un lien de réinitialisation vient
            d’être envoyé. Pensez à vérifier vos courriels indésirables. Le lien expire après un certain
            temps.
          </p>
        </div>
      </CadreAuthentification>
    );
  }

  return (
    <CadreAuthentification
      titre="Mot de passe oublié"
      description="Indiquez votre adresse courriel : nous vous enverrons un lien pour choisir un nouveau mot de passe."
      pied={retour}
    >
      {etat === 'reseau' && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            Envoi impossible : vérifiez votre accès à Internet et réessayez.
          </AlertDescription>
        </Alert>
      )}
      <Form {...form}>
        <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-4">
          <FormField
            control={form.control}
            name="courriel"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Adresse courriel</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="email" inputMode="email" className="h-11" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="h-11" disabled={etat === 'envoi'}>
            {etat === 'envoi' && <Spinner aria-hidden />}
            Envoyer le lien
          </Button>
        </form>
      </Form>
    </CadreAuthentification>
  );
}
