'use client';

import type { MultiFactorResolver, TotpSecret, User } from 'firebase/auth';
import { CheckIcon, CopyIcon, MailIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { completerSecondFacteur, messageErreurMotDePasse, reauthentifier } from '@/features/profil';
import { useAuth } from '@/lib/auth/AuthProvider';
import { codeErreur, messageErreurAuth } from '@/lib/auth/erreurs';
import { GardeRoute } from '@/lib/auth/GardeRoute';
import {
  cheminProfil,
  destinationParDefaut,
  modeActivation2fa,
  type ModeActivation2fa,
} from '@/lib/auth/redirections';
import {
  aUnFacteurTotp,
  deconnecter,
  envoyerVerificationCourriel,
  facteursTotp,
  finaliserInscriptionTotp,
  preparerInscriptionTotp,
  retirerFacteurs,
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
              if (!utilisateur.emailVerified)
                toast.info('Adresse pas encore vérifiée. Ouvrez le lien reçu par courriel.');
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

/**
 * Inscription du facteur : secret, code QR, premier code. `surInscrit(valide)` reçoit `true` si la
 * session courante est désormais attestée par le second facteur.
 */
function Activation({
  utilisateur,
  surInscrit,
}: {
  utilisateur: User;
  surInscrit: (valide: boolean) => Promise<void>;
}) {
  const { config } = useAuth();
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
            Pour des raisons de sécurité, cette étape exige une connexion récente. Reconnectez-vous puis
            recommencez.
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
      await surInscrit(valide);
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
          Installez une application d’authentification (par exemple Google Authenticator, Microsoft
          Authenticator, Aegis ou 2FAS) sur votre téléphone.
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

/** Message « facteur perdu » : seul le super administrateur peut réinitialiser la validation en deux étapes. */
function FacteurPerdu({ beneficiaire }: { beneficiaire: boolean }) {
  return (
    <p className="text-muted-foreground text-sm">
      {beneficiaire
        ? 'Vous n’avez plus accès à votre application d’authentification (téléphone perdu ou changé) ? Prévenez votre équipe : le super administrateur de l’organisme peut réinitialiser cette protection. Vous pourrez ensuite l’activer de nouveau ici.'
        : 'Vous n’avez plus accès à votre application d’authentification ? Demandez au super administrateur de réinitialiser votre validation en deux étapes (Administration → Utilisateurs). Vous la configurerez de nouveau à la connexion suivante ou depuis cette page.'}
    </p>
  );
}

/** Vérification d'identité récente : mot de passe, puis code actuel si un facteur est inscrit. */
function Reauthentification({
  utilisateur,
  remplacement,
  beneficiaire,
  surConfirme,
}: {
  utilisateur: User;
  remplacement: boolean;
  beneficiaire: boolean;
  surConfirme: () => void;
}) {
  const idMotDePasse = useId();
  const [motDePasse, setMotDePasse] = useState('');
  const [resolveur, setResolveur] = useState<MultiFactorResolver | null>(null);
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const verifierMotDePasse = async (e: FormEvent) => {
    e.preventDefault();
    if (enCours) return;
    if (!motDePasse) {
      setErreur('Saisissez votre mot de passe.');
      return;
    }
    setErreur(null);
    setEnCours(true);
    try {
      const r = await reauthentifier(utilisateur, motDePasse);
      setMotDePasse('');
      if (r.etape === 'second_facteur') setResolveur(r.resolveur);
      else surConfirme();
    } catch (err) {
      setErreur(messageErreurMotDePasse(err));
    } finally {
      setEnCours(false);
    }
  };

  const verifierCode = async (valeur: string) => {
    if (!resolveur || enCours) return;
    if (!/^\d{6}$/.test(valeur)) {
      setErreur('Saisissez les 6 chiffres du code.');
      return;
    }
    setErreur(null);
    setEnCours(true);
    try {
      await completerSecondFacteur(resolveur, valeur);
      surConfirme();
    } catch (err) {
      setCode('');
      setErreur(messageErreurAuth(err));
      setEnCours(false);
    }
  };

  return (
    <>
      <p className="text-sm">
        {remplacement
          ? 'Pour remplacer votre application d’authentification, confirmez d’abord votre identité avec votre mot de passe et le code de votre application actuelle.'
          : 'Pour activer la validation en deux étapes, confirmez d’abord votre identité avec votre mot de passe.'}
      </p>
      {erreur && (
        <Alert variant="destructive" role="alert">
          <AlertDescription id="erreur-reauthentification">{erreur}</AlertDescription>
        </Alert>
      )}
      {resolveur ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verifierCode(code);
          }}
          className="flex flex-col items-stretch gap-4"
          noValidate
        >
          <Label htmlFor="code-actuel" className="self-center">
            Code de votre application actuelle
          </Label>
          <ChampCodeTotp
            id="code-actuel"
            valeur={code}
            surChangement={setCode}
            surComplet={(v) => void verifierCode(v)}
            invalide={erreur !== null}
            descriptionId={erreur ? 'erreur-reauthentification' : undefined}
            desactive={enCours}
          />
          <Button type="submit" className="h-11" disabled={enCours}>
            {enCours && <Spinner aria-hidden />}
            Confirmer
          </Button>
        </form>
      ) : (
        <form onSubmit={(e) => void verifierMotDePasse(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idMotDePasse}>Mot de passe</Label>
            <Input
              id={idMotDePasse}
              type="password"
              autoComplete="current-password"
              className="h-11"
              value={motDePasse}
              onChange={(e) => setMotDePasse(e.target.value)}
              aria-invalid={erreur !== null}
              aria-describedby={erreur ? 'erreur-reauthentification' : undefined}
            />
          </div>
          <Button type="submit" className="h-11" disabled={enCours}>
            {enCours && <Spinner aria-hidden />}
            Continuer
          </Button>
        </form>
      )}
      {remplacement && <FacteurPerdu beneficiaire={beneficiaire} />}
    </>
  );
}

const TEXTES: Record<ModeActivation2fa, { titre: string; description: string }> = {
  inscription_obligatoire: {
    titre: 'Activer la validation en deux étapes',
    description:
      'Votre organisme exige un code à usage unique en plus du mot de passe pour protéger les dossiers.',
  },
  activation: {
    titre: 'Activer la validation en deux étapes',
    description:
      'Protection facultative : en plus du mot de passe, un code affiché sur votre téléphone vous sera demandé à chaque connexion.',
  },
  remplacement: {
    titre: 'Changer d’application d’authentification',
    description:
      'Nouveau téléphone ? Enregistrez une nouvelle application : l’ancienne cessera de fonctionner.',
  },
};

function PageActivation() {
  const { utilisateurFirebase, statut, profil, rafraichir } = useAuth();
  const router = useRouter();
  const role = profil?.role ?? null;
  const aFacteur = utilisateurFirebase ? aUnFacteurTotp(utilisateurFirebase) : false;
  // Mode figé à l'arrivée : l'inscription change `aFacteur` (et le statut) avant la sortie de la page.
  const modeCourant = modeActivation2fa(statut, aFacteur);
  const [mode, setMode] = useState<ModeActivation2fa | null>(modeCourant);
  if (mode === null && modeCourant !== null) setMode(modeCourant);
  const [identiteConfirmee, setIdentiteConfirmee] = useState(false);
  const [sortie, setSortie] = useState<string | null>(null);
  // Identifiants des facteurs à retirer après un remplacement (capturés AVANT l'inscription du nouveau).
  const anciensFacteurs = useRef<string[]>([]);

  // Sortie après une inscription réussie, une fois la session de nouveau « prête ».
  useEffect(() => {
    if (sortie && statut === 'pret') router.replace(sortie);
  }, [sortie, statut, router]);

  if (!mode || !utilisateurFirebase) return <Spinner className="mx-auto size-6" />;
  const textes = TEXTES[mode];
  const libreService = mode !== 'inscription_obligatoire';
  const beneficiaire = role === 'beneficiaire';

  const surInscrit = async (valide: boolean) => {
    if (mode === 'inscription_obligatoire') {
      if (!valide) {
        // Le jeton n'atteste pas le second facteur : une reconnexion avec le code est nécessaire.
        toast.info('Validation en deux étapes activée. Reconnectez-vous avec votre code.');
        await deconnecter({ motif: 'reconnexion-2fa' });
        return;
      }
      toast.success('Validation en deux étapes activée.');
      await rafraichir();
      setSortie(role ? destinationParDefaut(role) : '/');
      return;
    }
    if (mode === 'remplacement') {
      try {
        await retirerFacteurs(utilisateurFirebase, anciensFacteurs.current);
      } catch (e) {
        if (codeErreur(e) !== 'auth/user-token-expired') {
          toast.warning(
            'La nouvelle application est enregistrée, mais l’ancienne n’a pas pu être retirée. Demandez au super administrateur de vérifier votre compte.',
          );
        }
      }
      // Session refaite avec le NOUVEAU code : aucune session ne reste attestée par l'ancien facteur.
      toast.success('Nouvelle application enregistrée. Reconnectez-vous avec le code qu’elle affiche.');
      await deconnecter({ motif: 'reconnexion-2fa' });
      return;
    }
    toast.success('Validation en deux étapes activée. Elle vous sera demandée à la prochaine connexion.');
    await rafraichir();
    setSortie(role ? cheminProfil(role) : '/');
  };

  let contenu;
  if (sortie) {
    contenu = <Spinner className="mx-auto size-6" />;
  } else if (!utilisateurFirebase.emailVerified) {
    contenu = <VerificationCourriel utilisateur={utilisateurFirebase} />;
  } else if (libreService && !identiteConfirmee) {
    contenu = (
      <Reauthentification
        utilisateur={utilisateurFirebase}
        remplacement={mode === 'remplacement'}
        beneficiaire={beneficiaire}
        surConfirme={() => {
          anciensFacteurs.current = facteursTotp(utilisateurFirebase);
          setIdentiteConfirmee(true);
        }}
      />
    );
  } else {
    contenu = <Activation utilisateur={utilisateurFirebase} surInscrit={surInscrit} />;
  }

  return (
    <CadreAuthentification
      titre={textes.titre}
      description={textes.description}
      pied={
        libreService && role ? (
          <Button asChild variant="ghost" className="h-11">
            <Link href={cheminProfil(role)}>Retour à mon profil</Link>
          </Button>
        ) : (
          <Button variant="ghost" className="h-11" onClick={() => void deconnecter()}>
            Se déconnecter
          </Button>
        )
      }
    >
      {contenu}
    </CadreAuthentification>
  );
}

/**
 * `/securite/activer-2fa/` — inscription obligatoire du TOTP pour le personnel (session incomplète),
 * et libre-service pour toute personne connectée : activation facultative ou remplacement du facteur
 * après ré-authentification récente.
 */
export default function Activer2faPage() {
  return (
    <GardeRoute groupe="activation2fa">
      <PageActivation />
    </GardeRoute>
  );
}
