'use client';

import { LIBELLES_ROLE } from '@diane/shared';
import {
  CloudOffIcon,
  KeyRoundIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useMemo, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  BadgeRole,
  Chargement,
  DateRelative,
  EnTetePage,
  InstallerPwa,
  lienFicheDossier,
  useConfirmation,
} from '@/components/commun';
import { useDeconnexionSecurisee } from '@/components/coquille/MenuUtilisateur';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { aUnFacteurTotp, CHEMINS, useAuth } from '@/lib/auth';
import { formaterDateHeure } from '@/lib/dates';
import { retirerDossierHorsLigne, useDossiersHorsLigne, useFileTeleversement } from '@/lib/hors-ligne';

import { FormulaireMotDePasse } from '../composants/FormulaireMotDePasse';
import { libellesPoles, niveauxPermissions, resumeCapacites } from '../logique';

/** Mon profil : identité, droits, sécurité du compte et données de cet appareil. */
export default function ProfilPage() {
  const { profil, acteur } = useAuth();
  if (!profil || !acteur) return <Chargement variante="page" />;

  return (
    <>
      <EnTetePage
        titre="Mon profil"
        description="Vos informations, vos droits et la sécurité de votre compte."
      />
      <div className="flex flex-col gap-6">
        <SectionIdentite />
        <SectionPermissions />
        <SectionSecurite />
        <SectionAppareil />
      </div>
    </>
  );
}

function Titre({ children }: { children: ReactNode }) {
  return (
    <CardTitle>
      <h2 className="flex items-center gap-2 text-base font-semibold">{children}</h2>
    </CardTitle>
  );
}

function SectionIdentite() {
  const { profil, acteur } = useAuth();
  if (!profil || !acteur) return null;
  const poles = libellesPoles(acteur);
  return (
    <Card>
      <CardHeader>
        <Titre>Identité et rôle</Titre>
        <CardDescription>Ces informations sont gérées par l’administration de l’organisme.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-sm">Nom</dt>
            <dd className="font-medium">
              {profil.prenom} {profil.nom}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">Courriel</dt>
            <dd className="break-all">{profil.courriel}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">Rôle</dt>
            <dd>
              <BadgeRole role={profil.role} />
            </dd>
          </div>
          {poles.length > 0 ? (
            <div>
              <dt className="text-muted-foreground text-sm">Pôles</dt>
              <dd>{poles.join(', ')}</dd>
            </div>
          ) : null}
          {profil.derniereConnexion ? (
            <div>
              <dt className="text-muted-foreground text-sm">Dernière connexion</dt>
              <dd>{formaterDateHeure(profil.derniereConnexion)}</dd>
            </div>
          ) : null}
        </dl>
      </CardContent>
    </Card>
  );
}

function SectionPermissions() {
  const { acteur, peut } = useAuth();
  const groupes = useMemo(() => resumeCapacites((c) => peut(c)), [peut]);
  const niveaux = useMemo(() => (acteur ? niveauxPermissions(acteur) : []), [acteur]);
  if (!acteur) return null;
  return (
    <Card>
      <CardHeader>
        <Titre>Mes permissions</Titre>
        <CardDescription>
          Ce que votre profil ({LIBELLES_ROLE[acteur.role]}) vous permet de faire.
          {acteur.role === 'intervenant'
            ? ' Les droits sur le contenu des dossiers s’appliquent aux dossiers de votre équipe.'
            : ''}
          {acteur.role === 'benevole'
            ? ' Les bénévoles n’ont accès à aucun dossier : uniquement à leurs missions.'
            : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {niveaux.length > 0 ? (
          <div>
            <h3 className="mb-2 text-sm font-semibold">Niveaux accordés par le super administrateur</h3>
            <dl className="grid gap-2 sm:grid-cols-2">
              {niveaux.map((n) => (
                <div key={n.domaine} className="rounded-lg border p-3">
                  <dt className="text-muted-foreground text-sm">{n.domaine}</dt>
                  <dd className="text-sm font-medium">{n.niveau}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          {groupes.map((g) => (
            <div key={g.titre}>
              <h3 className="mb-1 text-sm font-semibold">{g.titre}</h3>
              <ul className="text-muted-foreground list-disc pl-5 text-sm">
                {g.accordees.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function SectionSecurite() {
  const { utilisateurFirebase, claims, mfaRequise } = useAuth();
  const inscrite = utilisateurFirebase ? aUnFacteurTotp(utilisateurFirebase) : false;
  const verifiee = claims?.secondFacteur === 'totp';
  return (
    <Card>
      <CardHeader>
        <Titre>
          <KeyRoundIcon aria-hidden className="size-5" /> Sécurité du compte
        </Titre>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Validation en deux étapes</h3>
          <div className="flex flex-wrap items-center gap-2">
            {inscrite ? (
              <Badge variant="secondary">
                <ShieldCheckIcon aria-hidden /> Activée
              </Badge>
            ) : (
              <Badge variant="destructive">
                <ShieldAlertIcon aria-hidden /> Non activée
              </Badge>
            )}
            {inscrite ? (
              <span className="text-muted-foreground text-sm">
                {verifiee
                  ? 'Cette session a été validée par votre code.'
                  : 'Cette session n’a pas été validée par un code.'}
              </span>
            ) : null}
          </div>
          <p className="text-muted-foreground text-sm">
            {inscrite
              ? 'Nouveau téléphone ? Remplacez votre application d’authentification après avoir confirmé votre identité (mot de passe et code actuel). Application perdue : demandez au super administrateur de réinitialiser votre validation en deux étapes (Administration → Utilisateurs).'
              : mfaRequise
                ? 'La validation en deux étapes est obligatoire pour votre compte : elle vous sera demandée à la prochaine connexion.'
                : 'La validation en deux étapes n’est pas exigée actuellement par l’organisme, mais vous pouvez l’activer pour mieux protéger votre compte.'}
          </p>
          {inscrite || !mfaRequise ? (
            <div>
              <Button asChild variant="outline" className="h-11 md:h-9">
                <Link href={CHEMINS.activer2fa}>
                  {inscrite
                    ? 'Changer d’application d’authentification'
                    : 'Activer la validation en deux étapes'}
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Changer mon mot de passe</h3>
          <p className="text-muted-foreground text-sm">
            Votre identité sera vérifiée de nouveau (mot de passe actuel
            {inscrite ? ' et code de validation' : ''}).
          </p>
          <FormulaireMotDePasse />
        </div>
      </CardContent>
    </Card>
  );
}

function SectionAppareil() {
  const { acteur } = useAuth();
  const { theme, setTheme } = useTheme();
  const confirmer = useConfirmation();
  const seDeconnecter = useDeconnexionSecurisee();
  const dossiers = useDossiersHorsLigne(acteur?.uid ?? null);
  const { elements, enCours, relancer, retirer } = useFileTeleversement();

  const viderDonnees = async () => {
    const ok = await confirmer({
      titre: 'Vider les données de cet appareil ?',
      description:
        'Le cache des dossiers consultés, la liste des dossiers disponibles hors-ligne et la file de téléversement seront effacés de cet appareil, puis vous serez déconnecté·e (la purge complète exige la fermeture de la session). Rien n’est supprimé sur le serveur.',
      libelleConfirmer: 'Vider et se déconnecter',
      destructif: true,
    });
    if (ok) await seDeconnecter();
  };

  return (
    <Card>
      <CardHeader>
        <Titre>Cet appareil</Titre>
        <CardDescription>
          Les données hors-ligne ne sont protégées que par le chiffrement et le verrouillage de l’appareil :
          activez-les.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <CloudOffIcon aria-hidden className="size-4" /> Dossiers disponibles hors-ligne
          </h3>
          {dossiers.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Aucun dossier n’est enregistré pour un usage hors-ligne.
            </p>
          ) : (
            <ul className="flex flex-col divide-y rounded-lg border">
              {dossiers.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="flex flex-col">
                    <Link
                      href={lienFicheDossier(d.id)}
                      className="font-mono text-sm underline-offset-4 hover:underline"
                    >
                      {d.numero}
                    </Link>
                    <span className="text-muted-foreground text-xs">
                      Préchargé <DateRelative valeur={d.prechargeLe} />
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    className="h-11 md:h-9"
                    onClick={() => {
                      if (!acteur) return;
                      retirerDossierHorsLigne(acteur.uid, d.id);
                      toast.success(`Dossier ${d.numero} retiré de la liste hors-ligne.`);
                    }}
                  >
                    <XIcon aria-hidden /> Retirer
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <UploadIcon aria-hidden className="size-4" /> Téléversements en attente
          </h3>
          {elements.length === 0 ? (
            <p className="text-muted-foreground text-sm">Aucun fichier en attente d’envoi.</p>
          ) : (
            <>
              <ul className="flex flex-col divide-y rounded-lg border" aria-busy={enCours}>
                {elements.map((e) => (
                  <li
                    key={e.id}
                    className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm">{e.nom}</span>
                      <span className="text-muted-foreground text-xs">
                        {Math.ceil(e.taille / 1024)} Ko · ajouté <DateRelative valeur={e.ajouteLe} />
                      </span>
                      {e.erreur ? <span className="text-destructive text-xs">{e.erreur}</span> : null}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="h-11 md:h-9" onClick={() => void relancer(e.id)}>
                        <RefreshCwIcon aria-hidden /> Réessayer
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-11 md:h-9"
                        onClick={async () => {
                          const ok = await confirmer({
                            titre: 'Abandonner ce téléversement ?',
                            description: 'Le fichier ne sera pas envoyé et sera effacé de cet appareil.',
                            libelleConfirmer: 'Abandonner',
                            destructif: true,
                          });
                          if (ok) await retirer(e.id);
                        }}
                      >
                        <XIcon aria-hidden /> Abandonner
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground text-xs" aria-live="polite">
                {enCours
                  ? 'Envoi en cours…'
                  : 'Les fichiers sont envoyés automatiquement au retour du réseau.'}
              </p>
            </>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold" id="titre-theme">
            Thème
          </h3>
          <ToggleGroup
            type="single"
            variant="outline"
            value={theme ?? 'system'}
            onValueChange={(v) => (v ? setTheme(v) : undefined)}
            aria-labelledby="titre-theme"
            className="w-fit"
          >
            <ToggleGroupItem value="light" className="h-11 px-3 md:h-9">
              <SunIcon aria-hidden /> Clair
            </ToggleGroupItem>
            <ToggleGroupItem value="dark" className="h-11 px-3 md:h-9">
              <MoonIcon aria-hidden /> Sombre
            </ToggleGroupItem>
            <ToggleGroupItem value="system" className="h-11 px-3 md:h-9">
              <MonitorIcon aria-hidden /> Selon l’appareil
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Application</h3>
          <p className="text-muted-foreground text-sm">
            Installez Diane sur l’écran d’accueil pour un accès rapide et l’usage hors-ligne. Sur iPhone ou
            iPad : bouton Partager, puis « Sur l’écran d’accueil ».
          </p>
          <InstallerPwa className="h-11 w-fit md:h-9" />
        </div>

        <Alert>
          <AlertTitle>Données locales</AlertTitle>
          <AlertDescription>
            La déconnexion efface déjà le cache des dossiers de cet appareil. Utilisez « Vider les données »
            avant de prêter, de faire réparer ou de céder l’appareil.
          </AlertDescription>
        </Alert>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="destructive" className="h-11 md:h-9" onClick={() => void viderDonnees()}>
            <Trash2Icon aria-hidden /> Vider les données locales
          </Button>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => void seDeconnecter()}>
            <LogOutIcon aria-hidden /> Se déconnecter
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
