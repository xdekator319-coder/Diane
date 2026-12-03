'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth/AuthProvider';
import { codeErreur, messageErreurAuth } from '@/lib/auth/erreurs';
import { GardeRoute } from '@/lib/auth/GardeRoute';
import { CHEMINS } from '@/lib/auth/redirections';
import {
  abandonnerSecondFacteur,
  deconnecter,
  useSecondFacteurEnAttente,
  verifierSecondFacteur,
} from '@/lib/auth/session';

import { CadreAuthentification } from '../composants/CadreAuthentification';
import { ChampCodeTotp } from '../composants/ChampCodeTotp';

const ERREURS_SESSION_PERDUE = new Set([
  'auth/invalid-multi-factor-session',
  'auth/missing-multi-factor-session',
  'auth/multi-factor-info-not-found',
]);

function SecondFacteur() {
  const router = useRouter();
  const { statut, utilisateurFirebase } = useAuth();
  const enAttente = useSecondFacteurEnAttente();
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  // Session ouverte mais non validée par le second facteur (jeton antérieur à l'activation du 2FA) :
  // seule une nouvelle connexion avec le code permet d'obtenir un jeton valide.
  if (!enAttente && utilisateurFirebase && statut === 'second_facteur_requis') {
    return (
      <CadreAuthentification
        titre="Reconnexion nécessaire"
        description="La validation en deux étapes est active sur votre compte, mais votre session actuelle n’a pas été ouverte avec votre code."
      >
        <p className="text-sm">Reconnectez-vous : votre code vous sera demandé après le mot de passe.</p>
        <Button className="h-11" onClick={() => void deconnecter({ motif: 'reconnexion-2fa' })}>
          Se reconnecter
        </Button>
      </CadreAuthentification>
    );
  }

  // Aucune connexion en attente (page rechargée, lien direct, délai dépassé) : le résolveur est perdu.
  if (!enAttente && !envoi) {
    return (
      <CadreAuthentification
        titre="Validation en deux étapes"
        description="Aucune connexion n’attend de code."
      >
        <p className="text-sm">
          La demande de code a expiré ou la page a été rechargée. Recommencez la connexion avec votre courriel
          et votre mot de passe.
        </p>
        <Button asChild className="h-11">
          <Link href={CHEMINS.connexion}>Retour à la connexion</Link>
        </Button>
      </CadreAuthentification>
    );
  }

  const valider = async (valeur: string) => {
    if (envoi) return;
    if (!/^\d{6}$/.test(valeur)) {
      setErreur('Saisissez les 6 chiffres du code.');
      return;
    }
    setErreur(null);
    setEnvoi(true);
    try {
      await verifierSecondFacteur(valeur);
      // Succès : la garde du groupe « connexion » redirige dès que la session est prête.
    } catch (e) {
      setEnvoi(false);
      setCode('');
      if (ERREURS_SESSION_PERDUE.has(codeErreur(e))) {
        abandonnerSecondFacteur();
        router.replace(`${CHEMINS.connexion}?motif=session`);
        return;
      }
      setErreur(messageErreurAuth(e));
    }
  };

  const soumettre = (e: FormEvent) => {
    e.preventDefault();
    void valider(code);
  };

  return (
    <CadreAuthentification
      titre="Validation en deux étapes"
      description="Saisissez le code à 6 chiffres affiché dans votre application d’authentification."
      pied={
        <Button
          variant="ghost"
          className="h-11"
          onClick={() => {
            abandonnerSecondFacteur();
            router.replace(CHEMINS.connexion);
          }}
        >
          Annuler et revenir à la connexion
        </Button>
      }
    >
      {erreur && (
        <Alert variant="destructive" role="alert">
          <AlertDescription id="erreur-code">{erreur}</AlertDescription>
        </Alert>
      )}
      <form onSubmit={soumettre} className="flex flex-col items-stretch gap-4" noValidate>
        <Label htmlFor="code-totp" className="self-center">
          Code de vérification
        </Label>
        <ChampCodeTotp
          id="code-totp"
          valeur={code}
          surChangement={setCode}
          surComplet={(v) => void valider(v)}
          invalide={erreur !== null}
          descriptionId={erreur ? 'erreur-code' : undefined}
          desactive={envoi}
        />
        <Button type="submit" className="h-11" disabled={envoi}>
          {envoi && <Spinner aria-hidden />}
          {envoi ? 'Vérification…' : 'Valider'}
        </Button>
      </form>
      <p className="text-muted-foreground text-xs">
        Vous n’avez plus accès à votre application d’authentification ? Communiquez avec l’administration de
        votre organisme pour réinitialiser votre validation en deux étapes.
      </p>
    </CadreAuthentification>
  );
}

/** `/connexion/second-facteur/` — étape TOTP de la connexion (résolveur conservé en mémoire). */
export default function SecondFacteurPage() {
  return (
    <GardeRoute groupe="connexion">
      <SecondFacteur />
    </GardeRoute>
  );
}
