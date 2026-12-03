'use client';

import type { TotpSecret, User } from 'firebase/auth';
import { CheckIcon, CopyIcon, MailIcon } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth/AuthProvider';
import { codeErreur, messageErreurAuth } from '@/lib/auth/erreurs';
import { GardeRoute } from '@/lib/auth/GardeRoute';
import {
  deconnecter,
  envoyerVerificationCourriel,
  finaliserInscriptionTotp,
  preparerInscriptionTotp,
} from '@/lib/auth/session';

import { CadreAuthentification } from '../composants/CadreAuthentification';
import { ChampCodeTotp } from '../composants/ChampCodeTotp';

type Preparation =
  | { etat: 'chargement' }
  | { etat: 'pret'; secret: TotpSecret; qr: string }
  | { etat: 'courriel_non_verifie' }
  | { etat: 'connexion_recente' }
  | { etat: 'erreur'; message: string };

/** Clé secrète lisible : groupes de 4 caractères. */
function grouper(cle: string): string {
  return cle.replace(/(.{4})/g, '$1 ').trim();
}

function VerificationCourriel({ utilisateur }: { utilisateur: User }) {
  const { rafraichir } = useAuth();
  const [envoi, setEnvoi] = useState<'non' | 'envoi' | 'envoye'>('non');
  const [verification, setVerification] = useState(false);
  return (
    <>
      <Alert>
        <MailIcon aria-hidden />
        <AlertTitle>Adresse courriel à vérifier</AlertTitle>
        <AlertDescription>
          Avant d’activer la validation en deux étapes, confirmez votre adresse {utilisateur.email ?? ''} en
          cliquant sur le lien reçu par courriel.
        </AlertDescription>
      </Alert>
      <Button
        variant="outline"
        className="h-11"
        disabled={envoi === 'envoi'}
        onClick={() => {
          setEnvoi('envoi');
          envoyerVerificationCourriel(utilisateur)
            .then(() => setEnvoi('envoye'))
            .catch((e: unknown) => {
              setEnvoi('non');
              toast.error(messageErreurAuth(e));
            });
        }}
      >
        {envoi === 'envoye' ? 'Courriel envoyé — renvoyer' : 'Envoyer le courriel de vérification'}
      </Button>
      <p role="status" className="sr-only">
        {envoi === 'envoye' ? 'Courriel de vérification envoyé.' : ''}
      </p>
      <Button
        className="h-11"
        disabled={verification}
        onClick={() => {
          setVerification(true);
          utilisateur
            .reload()
            .then(() => rafraichir())
            .then(() => {
              if (!utilisateur.emailVerified) toast.info('Adresse pas encore vérifiée. Ouvrez le lien reçu par courriel.');
            })
            .catch((e: unknown) => toast.error(messageErreurAuth(e)))
            .finally(() => setVerification(false));
        }}
      >
        {verification && <Spinner aria-hidden />}
        J’ai vérifié mon adresse
      </Button>
    </>
  );
}

function Activation({ utilisateur }: { utilisateur: User }) {
  const { config, rafraichir } = useAuth();
  const [preparation, setPreparation] = useState<Preparation>({ etat: 'chargement' });
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [copie, setCopie] = useState(false);
  // Garde contre la double exécution (StrictMode) : un seul secret généré par affichage.
  const demande = useRef(false);
  const emetteur = config.organisme.nom ? `Diane (${config.organisme.nom})` : 'Diane';

  useEffect(() => {
    if (demande.current) return;
    demande.current = true;
    preparerInscriptionTotp(utilisateur, emetteur)
      .then(async ({ secret, urlOtpauth }) => {
        const qr = await QRCode.toDataURL(urlOtpauth, { margin: 1, width: 232, errorCorrectionLevel: 'M' });
        setPreparation({ etat: 'pret', secret, qr });
      })
      .catch((e: unknown) => {
        const c = codeErreur(e);
        if (c === 'auth/unverified-email') setPreparation({ etat: 'courriel_non_verifie' });
        else if (c === 'auth/requires-recent-login') setPreparation({ etat: 'connexion_recente' });
        else setPreparation({ etat: 'erreur', message: messageErreurAuth(e) });
      });
  }, [utilisateur, emetteur]);

  if (preparation.etat === 'chargement') return <Spinner className="mx-auto size-6" />;
  if (preparation.etat === 'courriel_non_verifie') return <VerificationCourriel utilisateur={utilisateur} />;
  if (preparation.etat === 'connexion_recente') {
    return (
      <>
        <Alert>
          <AlertDescription>
            Pour des raisons de sécurité, l’activation exige une connexion récente. Reconnectez-vous puis
            recommencez : vous serez ramené·e à cette étape.
          </AlertDescription>
        </Alert>
        <Button className="h-11" onClick={() => void deconnecter({ motif: 'session' })}>
          Se reconnecter
        </Button>
      </>
    );
  }
  if (preparation.etat === 'erreur') {
    return (
      <>
        <Alert variant="destructive" role="alert">
          <AlertDescription>{preparation.message}</AlertDescription>
        </Alert>
        <Button className="h-11" onClick={() => window.location.reload()}>
          Réessayer
        </Button>
      </>
    );
  }

  const { secret, qr } = preparation;

  const copier = () => {
    navigator.clipboard
      .writeText(secret.secretKey)
      .then(() => {
        setCopie(true);
        setTimeout(() => setCopie(false), 2500);
      })
      .catch(() => toast.error('Copie impossible : sélectionnez la clé et copiez-la manuellement.'));
  };

  const valider = async (valeur: string) => {
    if (envoi) return;
    if (!/^\d{6}$/.test(valeur)) {
      setErreur('Saisissez les 6 chiffres du code.');
      return;
    }
    setErreur(null);
    setEnvoi(true);
    try {
      const valide = await finaliserInscriptionTotp(utilisateur, secret, valeur);
      if (!valide) {
        // Le jeton n'atteste pas le second facteur : une reconnexion avec le code est nécessaire.
        toast.info('Validation en deux étapes activée. Reconnectez-vous avec votre code.');
        await deconnecter({ motif: 'reconnexion-2fa' });
        return;
      }
      toast.success('Validation en deux étapes activée.');
      await rafraichir(); // la garde redirige vers l'accueil du rôle
    } catch (e) {
      setEnvoi(false);
      setCode('');
      if (codeErreur(e) === 'auth/requires-recent-login') {
        setPreparation({ etat: 'connexion_recente' });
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
    <>
      <ol className="flex list-decimal flex-col gap-4 pl-5 text-sm">
        <li>
          Installez une application d’authentification (par exemple Google Authenticator, Microsoft Authenticator,
          Aegis ou 2FAS) sur votre téléphone.
        </li>
        <li className="flex flex-col gap-3">
          <span>Scannez ce code QR avec l’application :</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- image générée localement (data URL) */}
          <img
            src={qr}
            width={232}
            height={232}
            alt="Code QR à scanner avec votre application d’authentification"
            className="self-center rounded-md border bg-white p-2"
          />
          <span>Ou saisissez cette clé manuellement :</span>
          <div className="flex items-center gap-2">
            <code
              className="bg-muted flex-1 rounded-md px-3 py-2 font-mono text-sm break-all select-all"
              aria-label="Clé secrète"
            >
              {grouper(secret.secretKey)}
            </code>
            <Button type="button" variant="outline" size="icon" className="size-11" onClick={copier}>
              {copie ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
              <span className="sr-only">{copie ? 'Clé copiée' : 'Copier la clé'}</span>
            </Button>
          </div>
        </li>
        <li>Saisissez le code à 6 chiffres affiché par l’application.</li>
      </ol>
      {erreur && (
        <Alert variant="destructive" role="alert">
          <AlertDescription id="erreur-code-activation">{erreur}</AlertDescription>
        </Alert>
      )}
      <form onSubmit={soumettre} className="flex flex-col items-stretch gap-4" noValidate>
        <Label htmlFor="code-activation" className="self-center">
          Code de vérification
        </Label>
        <ChampCodeTotp
          id="code-activation"
          valeur={code}
          surChangement={setCode}
          surComplet={(v) => void valider(v)}
          invalide={erreur !== null}
          descriptionId={erreur ? 'erreur-code-activation' : undefined}
          desactive={envoi}
        />
        <Button type="submit" className="h-11" disabled={envoi}>
          {envoi && <Spinner aria-hidden />}
          {envoi ? 'Activation…' : 'Activer'}
        </Button>
      </form>
    </>
  );
}

function PageActivation() {
  const { utilisateurFirebase } = useAuth();
  return (
    <CadreAuthentification
      titre="Activer la validation en deux étapes"
      description="Votre organisme exige un code à usage unique en plus du mot de passe pour protéger les dossiers."
      pied={
        <Button variant="ghost" className="h-11" onClick={() => void deconnecter()}>
          Se déconnecter
        </Button>
      }
    >
      {utilisateurFirebase &&
        (utilisateurFirebase.emailVerified ? (
          <Activation utilisateur={utilisateurFirebase} />
        ) : (
          <VerificationCourriel utilisateur={utilisateurFirebase} />
        ))}
    </CadreAuthentification>
  );
}

/** `/securite/activer-2fa/` — inscription obligatoire du TOTP pour le personnel. */
export default function Activer2faPage() {
  return (
    <GardeRoute groupe="activation2fa">
      <PageActivation />
    </GardeRoute>
  );
}
