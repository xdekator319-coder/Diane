'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { MultiFactorResolver } from 'firebase/auth';
import { CheckIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import { useEtatReseau } from '@/lib/hors-ligne';

import { changementMotDePasseSchema, REGLES_MOT_DE_PASSE, type ChangementMotDePasse } from '../logique';
import {
  completerSecondFacteur,
  definirNouveauMotDePasse,
  messageErreurMotDePasse,
  reauthentifier,
} from '../motDePasse';

const VIDE: ChangementMotDePasse = { actuel: '', nouveau: '', confirmation: '' };

/** Changement de mot de passe : ré-authentification (mot de passe actuel + code TOTP) puis mise à jour. */
export function FormulaireMotDePasse() {
  const { utilisateurFirebase } = useAuth();
  const { enLigne } = useEtatReseau();
  const idCode = useId();
  const form = useForm<ChangementMotDePasse>({
    resolver: zodResolver(changementMotDePasseSchema),
    defaultValues: VIDE,
  });
  const [resolveur, setResolveur] = useState<MultiFactorResolver | null>(null);
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const nouveau = useWatch({ control: form.control, name: 'nouveau' });

  const terminer = async (nouveauMotDePasse: string) => {
    if (!utilisateurFirebase) return;
    await definirNouveauMotDePasse(utilisateurFirebase, nouveauMotDePasse);
    journaliser({
      action: 'modification',
      cible: { type: 'utilisateur', id: utilisateurFirebase.uid },
      details: 'Mot de passe modifié par l’utilisateur',
    });
    form.reset(VIDE);
    setResolveur(null);
    setCode('');
    toast.success('Votre mot de passe a été modifié.');
  };

  const soumettre = async (v: ChangementMotDePasse) => {
    if (!utilisateurFirebase) return;
    setErreur(null);
    setEnCours(true);
    try {
      const r = await reauthentifier(utilisateurFirebase, v.actuel);
      if (r.etape === 'second_facteur') setResolveur(r.resolveur);
      else await terminer(v.nouveau);
    } catch (e) {
      setErreur(messageErreurMotDePasse(e));
    } finally {
      setEnCours(false);
    }
  };

  const validerCode = async () => {
    if (!resolveur) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setErreur('Saisissez le code à 6 chiffres de votre application d’authentification.');
      return;
    }
    setErreur(null);
    setEnCours(true);
    try {
      await completerSecondFacteur(resolveur, code);
      await terminer(form.getValues('nouveau'));
    } catch (e) {
      setErreur(messageErreurMotDePasse(e));
    } finally {
      setEnCours(false);
    }
  };

  if (resolveur) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={idCode}>Code de votre application d’authentification</Label>
          <Input
            id={idCode}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            className="h-11 w-40 font-mono tracking-widest md:h-9"
            aria-describedby={erreur ? `${idCode}-erreur` : undefined}
            aria-invalid={!!erreur}
          />
        </div>
        {erreur ? (
          <p id={`${idCode}-erreur`} className="text-destructive text-sm" role="alert">
            {erreur}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="h-11 md:h-9" disabled={enCours} onClick={() => void validerCode()}>
            {enCours ? 'Vérification…' : 'Confirmer le changement'}
          </Button>
          <Button
            variant="outline"
            className="h-11 md:h-9"
            disabled={enCours}
            onClick={() => {
              setResolveur(null);
              setCode('');
              setErreur(null);
            }}
          >
            Annuler
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(soumettre)} noValidate className="flex max-w-md flex-col gap-4">
        <FormField
          control={form.control}
          name="actuel"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Mot de passe actuel</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="current-password" className="h-11 md:h-9" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="nouveau"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nouveau mot de passe</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="new-password" className="h-11 md:h-9" {...field} />
              </FormControl>
              <ul className="flex flex-col gap-1 text-sm" aria-label="Politique de mot de passe">
                {REGLES_MOT_DE_PASSE.map((r) => {
                  const ok = r.test(nouveau);
                  return (
                    <li key={r.id} className={ok ? 'text-foreground' : 'text-muted-foreground'}>
                      {ok ? (
                        <CheckIcon aria-hidden className="inline size-4" />
                      ) : (
                        <XIcon aria-hidden className="inline size-4" />
                      )}{' '}
                      {r.libelle}
                      <span className="sr-only">{ok ? ' : respecté' : ' : à respecter'}</span>
                    </li>
                  );
                })}
              </ul>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="confirmation"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Confirmer le nouveau mot de passe</FormLabel>
              <FormControl>
                <Input type="password" autoComplete="new-password" className="h-11 md:h-9" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {erreur ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{erreur}</AlertDescription>
          </Alert>
        ) : null}
        <div>
          <Button type="submit" className="h-11 md:h-9" disabled={enCours || !enLigne}>
            {enCours ? 'Vérification…' : 'Modifier le mot de passe'}
          </Button>
          {!enLigne ? (
            <p className="text-muted-foreground mt-2 text-sm">Connexion Internet requise.</p>
          ) : null}
        </div>
      </form>
    </Form>
  );
}
