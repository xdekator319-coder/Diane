'use client';

import { LIBELLES_PROVINCE, type AvecId, type Consentement, type Dossier } from '@diane/shared';
import {
  FileSearchIcon,
  KeyRoundIcon,
  LogOutIcon,
  PencilLineIcon,
  ScaleIcon,
  ShieldCheckIcon,
  ShieldIcon,
  UndoIcon,
  UserRoundIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Chargement, EnTetePage } from '@/components/commun';
import { useDeconnexionSecurisee } from '@/components/coquille/MenuUtilisateur';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { envoyerMessage } from '@/features/messagerie';
import { journaliser } from '@/lib/audit';
import { aUnFacteurTotp, CHEMINS, useAuth } from '@/lib/auth';
import { formaterDate, versDate } from '@/lib/dates';
import { estEnLigne } from '@/lib/hors-ligne';

import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import { FormulaireMotDePassePortail } from '../composants/FormulaireMotDePassePortail';
import { TelechargementDonnees } from '../composants/TelechargementDonnees';
import { useConsentements, usePortail } from '../hooks';

function Section({
  icone: Icone,
  titre,
  description,
  children,
}: {
  icone: typeof UserRoundIcon;
  titre: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <Icone className="size-5 text-primary" aria-hidden />
          <h2>{titre}</h2>
        </CardTitle>
        {description && <CardDescription className="text-base">{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4 text-base">{children}</CardContent>
    </Card>
  );
}

function Info({ libelle, valeur }: { libelle: string; valeur: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{libelle}</dt>
      <dd className="font-medium break-words">
        {valeur || <span className="font-normal text-muted-foreground">Non indiqué</span>}
      </dd>
    </div>
  );
}

/** Mon profil : informations, mot de passe, sécurité, droits sur mes données et déconnexion. */
export default function ProfilPortailPage() {
  const { profil, dossierId, dossier, modules, organisme, autoInscrit } = usePortail();
  const seDeconnecter = useDeconnexionSecurisee();
  if (!profil) return <Chargement variante="page" />;

  const d = dossier.donnees;
  const telephone = d?.coordonnees.telephones.find((t) => t.principal) ?? d?.coordonnees.telephones[0];
  const adresse = d?.coordonnees.adresse;
  // Les demandes partent par un message : impossible pour un compte auto-inscrit (règles), qui passe par les
  // coordonnées de l'organisme. Aucune demande ne repose donc sur la seule entrée de journal.
  const peutEcrire = !!d && modules.messagerie.actif && !autoInscrit;

  return (
    <>
      <EnTetePage
        titre="Mon profil"
        description="Vos informations, la sécurité de votre compte et vos droits."
      />
      <div className="space-y-6">
        <Section
          icone={UserRoundIcon}
          titre="Mes informations"
          description={
            peutEcrire
              ? 'Pour corriger une information, utilisez « Corriger une information » plus bas.'
              : 'Pour corriger une information, contactez-nous (coordonnées plus bas).'
          }
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            <Info libelle="Prénom" valeur={d?.identite.prenom ?? profil.prenom} />
            <Info libelle="Nom" valeur={d?.identite.nom ?? profil.nom} />
            <Info libelle="Courriel de connexion" valeur={profil.courriel} />
            {d && (
              <>
                <Info libelle="Numéro de dossier" valeur={d.numero} />
                <Info
                  libelle="Date de naissance"
                  valeur={d.identite.dateNaissance ? formaterDate(d.identite.dateNaissance) : null}
                />
                <Info libelle="Téléphone" valeur={telephone?.numero} />
                <Info
                  libelle="Adresse"
                  valeur={
                    d.coordonnees.sansDomicileFixe
                      ? 'Pas d’adresse fixe'
                      : adresse
                        ? `${adresse.ligne1}${adresse.ligne2 ? `, ${adresse.ligne2}` : ''}, ${adresse.ville} (${
                            LIBELLES_PROVINCE[adresse.province as keyof typeof LIBELLES_PROVINCE] ??
                            adresse.province
                          }) ${adresse.codePostal}`
                        : null
                  }
                />
              </>
            )}
          </dl>
          {dossierId && dossier.chargement && <Chargement variante="lignes" lignes={2} />}
        </Section>

        <Section icone={KeyRoundIcon} titre="Mot de passe">
          <FormulaireMotDePassePortail />
        </Section>

        <SectionSecurite />

        <Section
          icone={ScaleIcon}
          titre="Mes droits sur mes informations"
          description="Vos informations vous appartiennent. Vous pouvez à tout moment demander à les consulter, à les corriger ou retirer votre accord."
        >
          {dossierId && (
            <ConsentementActuel dossierId={dossierId} aRecueillir={d?.consentement?.statut === 'absent'} />
          )}
          <TelechargementDonnees dossier={d ?? null} />
          {peutEcrire && d ? (
            <DemandesDroits dossier={d} />
          ) : (
            <div className="space-y-3">
              <p>Pour exercer ces droits, contactez-nous :</p>
              <CoordonneesOrganisme organisme={organisme} />
            </div>
          )}
        </Section>

        <Section icone={LogOutIcon} titre="Se déconnecter">
          <p>Sur un appareil partagé, pensez à vous déconnecter après chaque visite.</p>
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full text-base sm:w-auto"
            onClick={() => void seDeconnecter()}
          >
            <LogOutIcon aria-hidden />
            Me déconnecter
          </Button>
        </Section>
      </div>
    </>
  );
}

function SectionSecurite() {
  const { utilisateurFirebase } = useAuth();
  const active = utilisateurFirebase ? aUnFacteurTotp(utilisateurFirebase) : false;
  return (
    <Section icone={ShieldIcon} titre="Validation en deux étapes">
      <div className="flex flex-wrap items-center gap-2">
        {active ? (
          <Badge variant="secondary">
            <ShieldCheckIcon aria-hidden /> Activée
          </Badge>
        ) : (
          <Badge variant="outline">Non activée</Badge>
        )}
      </div>
      <p>
        {active
          ? 'À chaque connexion, un code de votre application d’authentification vous est demandé. Nouveau téléphone ? Vous pouvez changer d’application vous-même. Si vous avez perdu votre téléphone, prévenez votre équipe : le super administrateur de l’organisme peut réinitialiser cette protection.'
          : 'Cette protection facultative demande, en plus du mot de passe, un code affiché sur votre téléphone. Vous pouvez l’activer vous-même, en quelques minutes.'}
      </p>
      <div>
        <Button asChild variant="outline" className="h-11">
          <Link href={CHEMINS.activer2fa}>
            {active ? 'Changer d’application d’authentification' : 'Activer la validation en deux étapes'}
          </Link>
        </Button>
      </div>
    </Section>
  );
}

/**
 * `aRecueillir` : le résumé du dossier dit « absent » (par exemple après la validation d'une demande déposée
 * en ligne : l'accord saisi alors n'est pas retenu, l'équipe le recueille avec la personne). La pièce signée
 * en ligne reste au dossier comme trace, mais elle n'est pas présentée comme l'accord en vigueur.
 */
function ConsentementActuel({ dossierId, aRecueillir }: { dossierId: string; aRecueillir: boolean }) {
  const consentements = useConsentements(dossierId);
  if (consentements.chargement)
    return <Chargement variante="lignes" lignes={2} libelle="Chargement de votre accord…" />;
  if (consentements.erreur) return null;
  if (aRecueillir) {
    return (
      <Alert role="status">
        <AlertTitle>Votre accord</AlertTitle>
        <AlertDescription>
          Aucun accord n’est en vigueur pour le moment. Votre équipe le recueillera avec vous.
        </AlertDescription>
      </Alert>
    );
  }
  const actuel: AvecId<Consentement> | undefined = consentements.donnees.find((c) => !c.revocation);
  const dernierRetire = consentements.donnees.find((c) => c.revocation);
  if (!actuel) {
    return (
      <Alert role="status">
        <AlertTitle>Votre accord</AlertTitle>
        <AlertDescription>
          {dernierRetire?.revocation
            ? `Vous avez retiré votre accord le ${formaterDate(versDate(dernierRetire.revocation.date))}.`
            : 'Aucun accord n’est enregistré pour le moment.'}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <h3 className="font-semibold">Votre accord actuel</h3>
      <ul className="list-disc space-y-1 pl-5">
        <li>Donné le {formaterDate(versDate(actuel.date))}.</li>
        <li>
          {actuel.partageEquipe
            ? 'Les membres de l’équipe qui vous accompagnent peuvent consulter votre dossier.'
            : 'Seule votre intervenant·e peut consulter votre dossier.'}
        </li>
        <li>
          {actuel.partagePartenaires
            ? 'Vos informations utiles peuvent être transmises aux organismes partenaires vers qui l’on vous oriente.'
            : 'Vos informations ne sont pas transmises aux organismes partenaires sans votre nouvel accord.'}
        </li>
        {actuel.valideJusquau && <li>Valable jusqu’au {formaterDate(actuel.valideJusquau)}.</li>}
      </ul>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">
          Relire le texte que vous avez accepté
        </summary>
        <p className="mt-2 text-sm whitespace-pre-wrap">{actuel.finalites}</p>
      </details>
    </div>
  );
}

type TypeDemande = 'acces' | 'rectification' | 'retrait';

const DEMANDES: Record<
  TypeDemande,
  {
    bouton: string;
    icone: typeof UserRoundIcon;
    titre: string;
    explication: string;
    champ?: { libelle: string; requis: boolean };
    confirmer: string;
    prefixe: string;
    audit: { type: string; details: string };
  }
> = {
  acces: {
    bouton: 'Recevoir une copie de mes informations',
    icone: FileSearchIcon,
    titre: 'Demander une copie de vos informations',
    explication:
      'Votre équipe vous transmettra les informations que l’organisme garde à votre sujet. Elle vous répondra dans vos messages.',
    champ: { libelle: 'Précisions (facultatif)', requis: false },
    confirmer: 'Envoyer ma demande',
    prefixe:
      'Demande d’accès à mes informations : je souhaite recevoir une copie des informations que l’organisme détient à mon sujet.',
    audit: { type: 'droits', details: 'Demande d’accès aux informations envoyée depuis le portail' },
  },
  rectification: {
    bouton: 'Corriger une information',
    icone: PencilLineIcon,
    titre: 'Demander une correction',
    explication: 'Indiquez ce qui est inexact et la bonne information. Votre équipe fera la correction.',
    champ: { libelle: 'Quelle information faut-il corriger, et quelle est la bonne ?', requis: true },
    confirmer: 'Envoyer ma demande',
    prefixe: 'Demande de correction de mes informations :',
    audit: { type: 'droits', details: 'Demande de rectification envoyée depuis le portail' },
  },
  retrait: {
    bouton: 'Retirer mon accord',
    icone: UndoIcon,
    titre: 'Retirer votre accord ?',
    explication:
      'Votre équipe enregistrera le retrait et vous expliquera ce que cela change pour votre accompagnement (certaines aides demandent de partager des informations). Vous pourrez redonner votre accord plus tard.',
    champ: { libelle: 'Pourquoi ? (facultatif)', requis: false },
    confirmer: 'Oui, retirer mon accord',
    prefixe:
      'Demande de retrait de mon consentement : je retire mon accord au traitement et au partage de mes informations.',
    audit: { type: 'consentement', details: 'Demande de retrait du consentement envoyée depuis le portail' },
  },
};

function DemandesDroits({ dossier }: { dossier: AvecId<Dossier> }) {
  const { utilisateurFirebase, profil, config } = useAuth();
  const [ouverte, setOuverte] = useState<TypeDemande | null>(null);
  const [texte, setTexte] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const idChamp = useId();
  const demande = ouverte ? DEMANDES[ouverte] : null;

  const fermer = () => {
    if (envoi) return;
    setOuverte(null);
    setTexte('');
    setErreur(null);
  };

  const envoyer = async () => {
    if (!ouverte || !demande || !utilisateurFirebase || !profil) return;
    const precisions = texte.trim();
    if (demande.champ?.requis && !precisions) {
      setErreur('Décrivez la correction à faire.');
      return;
    }
    if (!estEnLigne()) {
      setErreur('Vous n’êtes pas connecté à Internet. Vérifiez votre connexion, puis réessayez.');
      return;
    }
    setEnvoi(true);
    const contenu = `${demande.prefixe}${precisions ? `\n\n${ouverte === 'retrait' ? 'Motif : ' : ''}${precisions}` : ''}`;
    try {
      await envoyerMessage({
        dossier,
        auteur: {
          uid: utilisateurFirebase.uid,
          cote: 'beneficiaire',
          nom: `${profil.prenom} ${profil.nom}`.trim(),
        },
        contenu: contenu.slice(0, 5000),
        messagerieActive: config.portail.modules.messagerie.actif,
      });
      journaliser({
        action: 'modification',
        cible: { type: demande.audit.type, dossierId: dossier.id },
        details: demande.audit.details,
      });
      toast.success('Votre demande est envoyée.', {
        description: 'Votre équipe vous répondra dans vos messages.',
      });
      setEnvoi(false);
      setOuverte(null);
      setTexte('');
    } catch {
      setEnvoi(false);
      setErreur('Votre demande n’a pas pu être envoyée. Vérifiez votre connexion, puis réessayez.');
    }
  };

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(DEMANDES) as TypeDemande[]).map((t) => {
          const { bouton, icone: Icone } = DEMANDES[t];
          return (
            <Button
              key={t}
              type="button"
              variant="outline"
              className="h-auto min-h-12 justify-start px-3 py-2 text-left text-base whitespace-normal"
              onClick={() => setOuverte(t)}
            >
              <Icone aria-hidden />
              {bouton}
            </Button>
          );
        })}
      </div>
      <Dialog open={!!ouverte} onOpenChange={(o) => !o && fermer()}>
        <DialogContent>
          {demande && (
            <>
              <DialogHeader>
                <DialogTitle>{demande.titre}</DialogTitle>
                <DialogDescription className="text-base">{demande.explication}</DialogDescription>
              </DialogHeader>
              {demande.champ && (
                <div className="space-y-1.5">
                  <Label htmlFor={idChamp} className="text-base">
                    {demande.champ.libelle}
                  </Label>
                  <Textarea
                    id={idChamp}
                    value={texte}
                    rows={4}
                    maxLength={3000}
                    className="text-base"
                    aria-invalid={erreur ? true : undefined}
                    onChange={(e) => {
                      setTexte(e.target.value);
                      setErreur(null);
                    }}
                  />
                </div>
              )}
              {erreur && (
                <p className="text-sm font-medium text-destructive" role="alert">
                  {erreur}
                </p>
              )}
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 text-base"
                  onClick={fermer}
                  disabled={envoi}
                >
                  Annuler
                </Button>
                <Button
                  type="button"
                  variant={ouverte === 'retrait' ? 'destructive' : 'default'}
                  className="h-12 text-base"
                  onClick={() => void envoyer()}
                  disabled={envoi}
                >
                  {envoi && <Spinner aria-hidden />}
                  {demande.confirmer}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
