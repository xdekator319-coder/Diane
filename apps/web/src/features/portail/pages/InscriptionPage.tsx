'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { adresseCourrielSchema, reponseInscriptionSchema } from '@diane/shared';
import { CheckCircle2Icon, EyeIcon, EyeOffIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { Chargement } from '@/components/commun';
import { CadreAuthentification } from '@/features/auth';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { appelApi, ErreurApi } from '@/lib/api';
import { CHEMINS, connecter, destinationParDefaut, useAuth } from '@/lib/auth';
import { refs, useDocument } from '@/lib/firestore';

import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import { IndicateurMotDePasse } from '../composants/IndicateurMotDePasse';
import { messageErreurPortail } from '../logique/erreurs';
import { messageMotDePasse } from '../logique/motDePasse';

const schema = z
  .object({
    prenom: z.string().trim().min(1, 'Indiquez votre prénom.').max(200),
    nom: z.string().trim().min(1, 'Indiquez votre nom de famille.').max(200),
    courriel: adresseCourrielSchema,
    motDePasse: z.string().superRefine((v, ctx) => {
      const message = messageMotDePasse(v);
      if (message) ctx.addIssue({ code: 'custom', message });
    }),
    confirmation: z.string(),
    accepte: z.boolean().refine((v) => v, 'Cochez la case pour continuer.'),
    piege: z.string().max(0).optional(),
  })
  .refine((v) => v.confirmation === v.motDePasse, {
    path: ['confirmation'],
    message: 'Les deux mots de passe ne sont pas identiques.',
  });
type Valeurs = z.input<typeof schema>;

const CHAMPS_API: Record<string, keyof Valeurs> = {
  prenom: 'prenom',
  nom: 'nom',
  courriel: 'courriel',
  motDePasse: 'motDePasse',
};

const lien = 'text-primary underline-offset-4 hover:underline';

const sansAbonnement = () => () => undefined;

/** Vrai dans le navigateur, faux pendant le rendu statique (Firestore n'existe que côté navigateur). */
function useNavigateur(): boolean {
  return useSyncExternalStore(
    sansAbonnement,
    () => true,
    () => false,
  );
}

/** `/inscription/` : création d'un compte sur l'espace en ligne (module « auto-inscription »). */
export default function InscriptionPage() {
  const { statut, profil } = useAuth();
  const navigateur = useNavigateur();
  const portail = useDocument(useMemo(() => (navigateur ? refs.config('portail') : null), [navigateur]));
  const organisme = useDocument(useMemo(() => (navigateur ? refs.config('organisme') : null), [navigateur]));

  if (!navigateur || portail.chargement || organisme.chargement || statut === 'chargement') {
    return <Chargement variante="page" />;
  }

  if (statut === 'pret' && profil) {
    return (
      <CadreAuthentification titre="Vous êtes déjà connecté·e">
        <Button asChild className="h-12 text-base">
          <Link href={destinationParDefaut(profil.role)}>Aller à mon espace</Link>
        </Button>
      </CadreAuthentification>
    );
  }

  if (portail.erreur) {
    return (
      <CadreAuthentification titre="Créer mon compte">
        <Alert variant="destructive">
          <AlertTitle>La page n’a pas pu se charger</AlertTitle>
          <AlertDescription>Vérifiez votre connexion à Internet, puis rechargez la page.</AlertDescription>
        </Alert>
      </CadreAuthentification>
    );
  }

  const actif = portail.donnees?.modules.autoInscription.actif ?? false;
  if (!actif) {
    return (
      <CadreAuthentification
        titre="Créer mon compte"
        pied={
          <p className="text-muted-foreground">
            Vous avez déjà un compte ?{' '}
            <Link href={CHEMINS.connexion} className={lien}>
              Me connecter
            </Link>
          </p>
        }
      >
        <Alert role="status">
          <AlertTitle>L’ouverture d’un dossier en ligne n’est pas disponible pour le moment</AlertTitle>
          <AlertDescription>Contactez-nous directement : nous vous aiderons.</AlertDescription>
        </Alert>
        {organisme.donnees && <CoordonneesOrganisme organisme={organisme.donnees} />}
      </CadreAuthentification>
    );
  }
  return <FormulaireInscription mentions={organisme.donnees?.mentionsConsentement ?? null} />;
}

function FormulaireInscription({ mentions }: { mentions: string | null }) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [identifiants, setIdentifiants] = useState<{ courriel: string; motDePasse: string } | null>(null);
  const [connexion, setConnexion] = useState<'non' | 'en_cours' | 'echec'>('non');

  const form = useForm<Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: {
      prenom: '',
      nom: '',
      courriel: '',
      motDePasse: '',
      confirmation: '',
      accepte: false,
      piege: '',
    },
  });
  const motDePasse = useWatch({ control: form.control, name: 'motDePasse' });

  const soumettre = form.handleSubmit(async (v) => {
    setErreur(null);
    setEnvoi(true);
    try {
      await appelApi('POST', '/portail/inscription', {
        authentifie: false,
        schema: reponseInscriptionSchema,
        corps: {
          prenom: v.prenom.trim(),
          nom: v.nom.trim(),
          courriel: v.courriel.trim(),
          motDePasse: v.motDePasse,
          langue: 'fr',
          accepteConditions: true,
          ...(v.piege ? { piege: v.piege } : {}),
        },
      });
      setIdentifiants({ courriel: v.courriel.trim(), motDePasse: v.motDePasse });
      form.reset();
    } catch (e) {
      if (e instanceof ErreurApi && e.code === 'requete_invalide' && e.champs?.length) {
        for (const c of e.champs) {
          const champ = CHAMPS_API[c.chemin];
          if (champ) form.setError(champ, { message: c.message });
        }
      }
      setErreur(messageErreurPortail(e, 'inscription'));
    } finally {
      setEnvoi(false);
    }
  });

  const continuer = async () => {
    if (!identifiants) return;
    setConnexion('en_cours');
    try {
      const resultat = await connecter(identifiants.courriel, identifiants.motDePasse);
      setIdentifiants(null);
      router.replace(resultat === 'second_facteur' ? CHEMINS.secondFacteur : CHEMINS.portail);
    } catch {
      setConnexion('echec');
    }
  };

  if (identifiants) {
    return (
      <CadreAuthentification titre="Merci !">
        <div className="flex items-start gap-3" role="status">
          <CheckCircle2Icon
            className="mt-0.5 size-6 shrink-0 text-green-700 dark:text-green-400"
            aria-hidden
          />
          <p className="text-base">
            Votre demande de compte est enregistrée. Si un compte existait déjà avec cette adresse, utilisez
            votre mot de passe habituel ou « Mot de passe oublié ».
          </p>
        </div>
        {connexion === 'echec' && (
          <Alert role="alert">
            <AlertDescription>
              Nous n’avons pas pu vous connecter automatiquement. Utilisez la page de connexion.
            </AlertDescription>
          </Alert>
        )}
        <Button
          className="h-12 text-base"
          onClick={() => void continuer()}
          disabled={connexion === 'en_cours'}
        >
          {connexion === 'en_cours' && <Spinner aria-hidden />}
          Continuer vers mon espace
        </Button>
        <Button asChild variant="outline" className="h-12 text-base">
          <Link href={CHEMINS.connexion}>Aller à la page de connexion</Link>
        </Button>
      </CadreAuthentification>
    );
  }

  return (
    <CadreAuthentification
      titre="Créer mon compte"
      description="Votre compte vous permet de faire une demande d’accompagnement et de suivre vos démarches."
      pied={
        <p className="text-muted-foreground">
          Vous avez déjà un compte ?{' '}
          <Link href={CHEMINS.connexion} className={lien}>
            Me connecter
          </Link>
        </p>
      }
    >
      {erreur && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{erreur}</AlertDescription>
        </Alert>
      )}
      <Form {...form}>
        <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-4">
          <FormField
            control={form.control}
            name="prenom"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-base">Prénom</FormLabel>
                <FormControl>
                  <Input autoComplete="given-name" className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="nom"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-base">Nom de famille</FormLabel>
                <FormControl>
                  <Input autoComplete="family-name" className="h-12 text-base" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="courriel"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-base">Adresse courriel</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    className="h-12 text-base"
                    {...field}
                  />
                </FormControl>
                <FormDescription>Elle vous servira à vous connecter.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="motDePasse"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-base">Mot de passe</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input
                      type={visible ? 'text' : 'password'}
                      autoComplete="new-password"
                      className="h-12 pr-12 text-base"
                      {...field}
                    />
                  </FormControl>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute top-0.5 right-0.5 size-11"
                    onClick={() => setVisible((x) => !x)}
                    aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={visible}
                  >
                    {visible ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
                  </Button>
                </div>
                <IndicateurMotDePasse motDePasse={motDePasse} />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirmation"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-base">Mot de passe, encore une fois</FormLabel>
                <FormControl>
                  <Input
                    type={visible ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="h-12 text-base"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {/* Champ piège anti-robot : invisible et ignoré par les lecteurs d'écran. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Ne pas remplir
              <input type="text" tabIndex={-1} autoComplete="off" {...form.register('piege')} />
            </label>
          </div>
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <p>
              Vos informations servent uniquement à votre accompagnement. Elles sont protégées et ne sont
              jamais vendues. Vous pourrez à tout moment demander à les consulter, à les corriger ou à les
              supprimer.
            </p>
            {mentions && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-medium">
                  Lire les conditions complètes
                </summary>
                <p className="mt-2 whitespace-pre-wrap">{mentions}</p>
              </details>
            )}
          </div>
          <FormField
            control={form.control}
            name="accepte"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-start gap-3">
                  <FormControl>
                    <Checkbox
                      className="mt-0.5 size-6"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                  </FormControl>
                  <FormLabel className="text-base leading-snug font-normal">
                    J’ai lu et j’accepte les conditions d’utilisation.
                  </FormLabel>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="h-12 text-base" disabled={envoi}>
            {envoi && <Spinner aria-hidden />}
            {envoi ? 'Création du compte…' : 'Créer mon compte'}
          </Button>
        </form>
      </Form>
    </CadreAuthentification>
  );
}
