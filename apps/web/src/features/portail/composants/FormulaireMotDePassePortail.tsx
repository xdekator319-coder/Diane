'use client';

import type { MultiFactorResolver } from 'firebase/auth';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import { useEtatReseau } from '@/lib/hors-ligne';

import { changerMotDePasse, messageErreurCompte, reauthentifier, validerCode } from '../logique/compte';
import { messageMotDePasse } from '../logique/motDePasse';
import { IndicateurMotDePasse } from './IndicateurMotDePasse';

/** Changement du mot de passe : mot de passe actuel (et code si la validation en deux étapes est active). */
export function FormulaireMotDePassePortail() {
  const { utilisateurFirebase } = useAuth();
  const { enLigne } = useEtatReseau();
  const ids = {
    actuel: useId(),
    nouveau: useId(),
    confirmation: useId(),
    indicateur: useId(),
    code: useId(),
  };
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [resolveur, setResolveur] = useState<MultiFactorResolver | null>(null);
  const [code, setCode] = useState('');
  const [erreurs, setErreurs] = useState<
    Partial<Record<'actuel' | 'nouveau' | 'confirmation' | 'general', string>>
  >({});
  const [envoi, setEnvoi] = useState(false);

  const terminer = async () => {
    if (!utilisateurFirebase) return;
    await changerMotDePasse(utilisateurFirebase, nouveau);
    journaliser({
      action: 'modification',
      cible: { type: 'utilisateur', id: utilisateurFirebase.uid },
      details: 'Mot de passe modifié depuis le portail',
    });
    setActuel('');
    setNouveau('');
    setConfirmation('');
    setCode('');
    setResolveur(null);
    toast.success('Votre mot de passe est changé.');
  };

  const soumettre = async (e: FormEvent) => {
    e.preventDefault();
    if (!utilisateurFirebase) return;
    const err: typeof erreurs = {};
    if (!actuel) err.actuel = 'Saisissez votre mot de passe actuel.';
    const regle = messageMotDePasse(nouveau);
    if (regle) err.nouveau = regle;
    else if (nouveau === actuel) err.nouveau = 'Choisissez un mot de passe différent de l’actuel.';
    if (confirmation !== nouveau) err.confirmation = 'Les deux mots de passe ne sont pas identiques.';
    setErreurs(err);
    if (Object.keys(err).length > 0) return;
    setEnvoi(true);
    try {
      const r = await reauthentifier(utilisateurFirebase, actuel);
      if (r.etape === 'code') setResolveur(r.resolveur);
      else await terminer();
    } catch (ex) {
      setErreurs({ general: messageErreurCompte(ex) });
    } finally {
      setEnvoi(false);
    }
  };

  const soumettreCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!resolveur) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setErreurs({ general: 'Saisissez le code à 6 chiffres affiché dans votre application.' });
      return;
    }
    setEnvoi(true);
    setErreurs({});
    try {
      await validerCode(resolveur, code);
      await terminer();
    } catch (ex) {
      setErreurs({ general: messageErreurCompte(ex) });
    } finally {
      setEnvoi(false);
    }
  };

  const champ = (
    id: string,
    libelle: string,
    valeur: string,
    changer: (v: string) => void,
    erreur: string | undefined,
    autocomplete: string,
    decrit?: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-base">
        {libelle}
      </Label>
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        value={valeur}
        autoComplete={autocomplete}
        className="h-12 text-base"
        aria-invalid={erreur ? true : undefined}
        aria-describedby={[erreur ? `${id}-erreur` : null, decrit].filter(Boolean).join(' ') || undefined}
        onChange={(e) => changer(e.target.value)}
      />
      {erreur && (
        <p id={`${id}-erreur`} className="text-sm font-medium text-destructive">
          {erreur}
        </p>
      )}
    </div>
  );

  if (resolveur) {
    return (
      <form onSubmit={soumettreCode} className="space-y-3" noValidate>
        <p className="text-base">
          Saisissez le code à 6 chiffres affiché dans votre application d’authentification.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor={ids.code} className="text-base">
            Code de vérification
          </Label>
          <Input
            id={ids.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            className="h-12 max-w-48 text-center text-lg tracking-widest"
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        {erreurs.general && (
          <p className="text-sm font-medium text-destructive" role="alert">
            {erreurs.general}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="h-12 text-base" disabled={envoi || !enLigne}>
            {envoi && <Spinner aria-hidden />}
            Valider et changer
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12 text-base"
            onClick={() => setResolveur(null)}
            disabled={envoi}
          >
            Annuler
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={soumettre} className="space-y-4" noValidate>
      {champ(ids.actuel, 'Mot de passe actuel', actuel, setActuel, erreurs.actuel, 'current-password')}
      {champ(
        ids.nouveau,
        'Nouveau mot de passe',
        nouveau,
        setNouveau,
        erreurs.nouveau,
        'new-password',
        ids.indicateur,
      )}
      <IndicateurMotDePasse motDePasse={nouveau} id={ids.indicateur} />
      {champ(
        ids.confirmation,
        'Nouveau mot de passe, encore une fois',
        confirmation,
        setConfirmation,
        erreurs.confirmation,
        'new-password',
      )}
      <Button
        type="button"
        variant="ghost"
        className="h-11"
        aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
        {visible ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
      </Button>
      {erreurs.general && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {erreurs.general}
        </p>
      )}
      {!enLigne && (
        <p className="text-sm text-muted-foreground">
          Une connexion Internet est nécessaire pour changer votre mot de passe.
        </p>
      )}
      <Button type="submit" className="h-12 w-full text-base sm:w-auto" disabled={envoi || !enLigne}>
        {envoi && <Spinner aria-hidden />}
        Changer mon mot de passe
      </Button>
    </form>
  );
}
