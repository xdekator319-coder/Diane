'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { adresseCourrielSchema } from '@diane/shared';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Chargement } from '@/components/commun/Chargement';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth/AuthProvider';
import { EcranSession } from '@/lib/auth/EcranSession';
import { messageErreurConnexion } from '@/lib/auth/erreurs';
import { GardeRoute } from '@/lib/auth/GardeRoute';
import { CHEMINS, cheminRetourSur, MOTIFS_CONNEXION, type MotifConnexion } from '@/lib/auth/redirections';
import { connecter } from '@/lib/auth/session';

import { CadreAuthentification } from '../composants/CadreAuthentification';

const schema = z.object({
  courriel: adresseCourrielSchema,
  motDePasse: z.string().min(1, 'Saisissez votre mot de passe.'),
});
type Valeurs = z.input<typeof schema>;

function estMotif(v: string | null): v is MotifConnexion {
  return v !== null && Object.hasOwn(MOTIFS_CONNEXION, v);
}

function FormulaireConnexion() {
  const params = useSearchParams();
  const router = useRouter();
  const { statut, erreurConfiguration } = useAuth();
  const motif = params.get('motif');
  const retour = cheminRetourSur(params.get('retour'));
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [visible, setVisible] = useState(false);

  const form = useForm<Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: { courriel: '', motDePasse: '' },
  });

  if (statut === 'compte_inactif' || statut === 'profil_absent' || statut === 'synchronisation_droits') {
    return <EcranSession motif={statut} />;
  }

  const soumettre = form.handleSubmit(async (v) => {
    setErreur(null);
    setEnvoi(true);
    try {
      const resultat = await connecter(v.courriel, v.motDePasse);
      if (resultat === 'second_facteur') {
        router.push(`${CHEMINS.secondFacteur}${retour ? `?retour=${encodeURIComponent(retour)}` : ''}`);
      }
      // `connecte` : la garde du groupe redirige dès que la session est prête (le bouton reste occupé).
    } catch (e) {
      setErreur(messageErreurConnexion(e));
      setEnvoi(false);
      form.setFocus('motDePasse');
    }
  });

  return (
    <CadreAuthentification
      titre="Connexion"
      description="Accédez à votre espace Diane."
      pied={
        <>
          <Link href={CHEMINS.motDePasseOublie} className="text-primary underline-offset-4 hover:underline">
            Mot de passe oublié ?
          </Link>
          <p className="text-muted-foreground">
            Personne accompagnée et pas encore de compte ?{' '}
            <Link href={CHEMINS.inscription} className="text-primary underline-offset-4 hover:underline">
              Créer mon compte
            </Link>
          </p>
        </>
      }
    >
      {estMotif(motif) && (
        <Alert>
          <AlertDescription>{MOTIFS_CONNEXION[motif]}</AlertDescription>
        </Alert>
      )}
      {erreur && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{erreur}</AlertDescription>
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
                  <Input type="email" autoComplete="username" inputMode="email" className="h-11" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="motDePasse"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mot de passe</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input
                      type={visible ? 'text' : 'password'}
                      autoComplete="current-password"
                      className="h-11 pr-12"
                      {...field}
                    />
                  </FormControl>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute top-0 right-0 size-11"
                    onClick={() => setVisible((x) => !x)}
                    aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={visible}
                  >
                    {visible ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
                  </Button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="h-11" disabled={envoi || erreurConfiguration !== null}>
            {envoi && <Spinner aria-hidden />}
            {envoi ? 'Connexion…' : 'Se connecter'}
          </Button>
        </form>
      </Form>
    </CadreAuthentification>
  );
}

/** `/connexion/?retour=…&motif=…` — `useSearchParams` impose `<Suspense>` en export statique. */
export default function ConnexionPage() {
  return (
    <GardeRoute groupe="connexion">
      <Suspense fallback={<Chargement variante="page" />}>
        <FormulaireConnexion />
      </Suspense>
    </GardeRoute>
  );
}
