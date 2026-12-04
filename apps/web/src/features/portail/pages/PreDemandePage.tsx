'use client';

import { reponsePreDemandeSchema, type ConfigOrganisme, type Domaine } from '@diane/shared';
import { ArrowLeftIcon, ArrowRightIcon, SendIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EnTetePage } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { appelApi, ErreurApi } from '@/lib/api';

import { BarreProgression } from '../composants/BarreProgression';
import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import type { Erreurs } from '../composants/preDemande/champs';
import {
  EtapeBesoins,
  EtapeConsentement,
  EtapeCoordonnees,
  EtapeFoyer,
  EtapeIdentite,
  EtapePieces,
  ResumeErreurs,
  type MiseAJour,
} from '../composants/preDemande/EtapesPreDemande';
import { Recapitulatif } from '../composants/preDemande/Recapitulatif';
import { useCourrielConfirme, VerificationCourriel } from '../composants/VerificationCourriel';
import { usePortail } from '../hooks';
import { messageErreurPortail } from '../logique/erreurs';
import { demarrerSuite, garderBrouillon, lireBrouillon, oublierBrouillon } from '../logique/memoire';
import {
  brouillonInitial,
  construireRequete,
  domainesProposes,
  etapesActives,
  progression,
  validerEtape,
  type BrouillonPreDemande,
  type IdEtape,
} from '../logique/preDemande';

/** Ma demande : assistant de pré-demande d'accompagnement (brouillon gardé en mémoire seulement). */
export default function PreDemandePage() {
  const { uid, profil, dossierId, modules, organisme } = usePortail();
  const router = useRouter();
  // Demande déjà déposée (cet écran, un autre onglet, un autre appareil) : l'état de la demande est suivi sur
  // l'accueil du portail. La garde de route laisse passer ce cas (`accessible`, lib/navigation.ts).
  useEffect(() => {
    if (dossierId) router.replace('/portail/');
  }, [dossierId, router]);
  if (!uid || !profil) return <Chargement variante="page" />;
  if (dossierId) {
    return (
      <>
        <EnTetePage titre="Ma demande" />
        <Alert role="status">
          <AlertTitle>Votre demande est déjà envoyée</AlertTitle>
          <AlertDescription>
            Vous pouvez suivre votre demande sur votre espace.{' '}
            <Link href="/portail/" className="underline underline-offset-4">
              Retourner à mon espace
            </Link>
          </AlertDescription>
        </Alert>
      </>
    );
  }
  // Même condition que l'entrée de navigation (`lib/navigation.ts`) : module d'auto-inscription actif.
  if (!modules.autoInscription.actif) {
    return (
      <>
        <EnTetePage titre="Ma demande" />
        <AccesRefuse
          description="Les demandes en ligne ne sont pas ouvertes pour le moment. Contactez l’organisme pour être accompagné."
          retour={{ href: '/portail/', libelle: 'Retour à mon espace' }}
        />
      </>
    );
  }
  return (
    <Assistant
      key={uid}
      uid={uid}
      compte={{ prenom: profil.prenom, nom: profil.nom, courriel: profil.courriel }}
      depotPieces={modules.depotPieces.actif}
      domaines={domainesProposes(modules.autoInscription.domaines)}
      organisme={organisme}
    />
  );
}

/** Chemin d'erreur renvoyé par l'API (`identite.prenom`, `coordonnees.telephones.0.numero`…) → étape. */
function etapeDuChemin(chemin: string): IdEtape {
  const racine = chemin.split('.')[0];
  if (
    racine === 'identite' ||
    racine === 'coordonnees' ||
    racine === 'foyer' ||
    racine === 'besoins' ||
    racine === 'consentement'
  ) {
    return racine;
  }
  return 'recapitulatif';
}

function Assistant({
  uid,
  compte,
  depotPieces,
  domaines,
  organisme,
}: {
  uid: string;
  compte: { prenom: string; nom: string; courriel: string };
  depotPieces: boolean;
  domaines: Domaine[];
  organisme: ConfigOrganisme;
}) {
  const router = useRouter();
  const [b, setB] = useState<BrouillonPreDemande>(
    () => lireBrouillon(uid)?.brouillon ?? brouillonInitial(compte),
  );
  const [index, setIndex] = useState(() => lireBrouillon(uid)?.indexEtape ?? 0);
  const [erreurs, setErreurs] = useState<Erreurs>({});
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<{ message: string; contacter: boolean } | null>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const premierAffichage = useRef(true);
  // N-03 : l'API n'accepte une demande qu'avec une adresse courriel confirmée.
  const courrielConfirme = useCourrielConfirme();
  const idAttenteCourriel = useId();

  const etapes = useMemo(() => etapesActives(depotPieces), [depotPieces]);
  const i = Math.min(index, etapes.length - 1);
  const etape = etapes[i]!;
  const derniere = i === etapes.length - 1;

  // Le brouillon survit à un changement de page (mémoire de session, jamais sur l'appareil).
  useEffect(() => {
    garderBrouillon(uid, { brouillon: b, indexEtape: i });
  }, [uid, b, i]);

  // À chaque étape : retour en haut et focus sur le titre (annoncé par les lecteurs d'écran).
  useEffect(() => {
    if (premierAffichage.current) {
      premierAffichage.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    titre.current?.focus();
  }, [i]);

  const maj: MiseAJour = (transformer) => setB((x) => transformer(x));

  const aller = (id: IdEtape) => {
    const cible = etapes.findIndex((e) => e.id === id);
    if (cible >= 0) {
      setErreurs({});
      setIndex(cible);
    }
  };

  const suivant = () => {
    const e = validerEtape(etape.id, b);
    setErreurs(e);
    if (Object.keys(e).length > 0) {
      titre.current?.focus();
      return;
    }
    setIndex(i + 1);
  };

  const envoyer = async () => {
    if (!courrielConfirme) return;
    setRefus(null);
    const proposes = {
      ...b,
      besoins: { ...b.besoins, domaines: b.besoins.domaines.filter((d) => domaines.includes(d)) },
    };
    const construction = construireRequete(proposes, organisme.versionConsentement);
    if (!construction.ok) {
      aller(construction.etape);
      setErreurs(construction.erreurs);
      return;
    }
    setEnvoi(true);
    try {
      const reponse = await appelApi('POST', '/portail/pre-demande', {
        corps: construction.requete,
        schema: reponsePreDemandeSchema,
      });
      // Pré-dossier et consentement sont créés et journalisés par l'API (pas de double journalisation).
      demarrerSuite(uid, reponse.dossierId, reponse.numero, depotPieces ? b.pieces : []);
      oublierBrouillon(uid);
      router.replace('/portail/');
    } catch (e) {
      setEnvoi(false);
      if (e instanceof ErreurApi && e.code === 'requete_invalide' && e.champs?.length) {
        const parChamp: Erreurs = {};
        for (const c of e.champs) parChamp[c.chemin] ??= c.message;
        const premiere = etapeDuChemin(e.champs[0]!.chemin);
        aller(premiere);
        setErreurs(parChamp);
        return;
      }
      const contacter = e instanceof ErreurApi && (e.code === 'module_inactif' || e.code === 'quota_depasse');
      setRefus({ message: messageErreurPortail(e, 'pre_demande'), contacter });
      titre.current?.focus();
    }
  };

  const proprietesEtape = { b, maj, erreurs };
  let contenu: ReactNode;
  switch (etape.id) {
    case 'identite':
      contenu = <EtapeIdentite {...proprietesEtape} />;
      break;
    case 'coordonnees':
      contenu = <EtapeCoordonnees {...proprietesEtape} />;
      break;
    case 'foyer':
      contenu = <EtapeFoyer {...proprietesEtape} />;
      break;
    case 'besoins':
      contenu = <EtapeBesoins {...proprietesEtape} domainesProposes={domaines} />;
      break;
    case 'pieces':
      contenu = <EtapePieces {...proprietesEtape} />;
      break;
    case 'consentement':
      contenu = (
        <EtapeConsentement
          {...proprietesEtape}
          mentions={organisme.mentionsConsentement}
          version={organisme.versionConsentement}
        />
      );
      break;
    case 'recapitulatif':
      contenu = <Recapitulatif b={b} aller={aller} domainesProposes={domaines} avecPieces={depotPieces} />;
      break;
  }

  return (
    <>
      <EnTetePage
        titre="Ma demande d’accompagnement"
        description="Vos réponses restent sur cet écran jusqu’à l’envoi. Si vous fermez la page, elles seront effacées."
      />
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            Étape {i + 1} sur {etapes.length}
          </p>
          <BarreProgression
            valeur={progression(i, etapes.length)}
            libelle="Avancement de votre demande"
            texteValeur={`Étape ${i + 1} sur ${etapes.length} : ${etape.titre}`}
          />
        </div>
        <div className="space-y-1">
          <h2 ref={titre} tabIndex={-1} className="text-2xl font-semibold outline-none">
            {etape.titre}
          </h2>
          <p className="text-base text-muted-foreground">{etape.description}</p>
        </div>

        <VerificationCourriel message="Vous devrez confirmer votre adresse avant d’envoyer votre demande. Vos réponses restent sur cet écran pendant ce temps." />
        <ResumeErreurs erreurs={erreurs} />
        {refus && (
          <Alert variant="destructive" role="alert">
            <AlertTitle>Votre demande n’a pas pu être envoyée</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{refus.message}</p>
              {refus.contacter && <CoordonneesOrganisme organisme={organisme} />}
            </AlertDescription>
          </Alert>
        )}

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (derniere) void envoyer();
            else suivant();
          }}
          className="space-y-6"
        >
          {contenu}
          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-between">
            {i > 0 ? (
              <Button
                type="button"
                variant="outline"
                className="h-12 text-base"
                disabled={envoi}
                onClick={() => {
                  setErreurs({});
                  setIndex(i - 1);
                }}
              >
                <ArrowLeftIcon aria-hidden />
                Précédent
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              className="h-12 text-base"
              disabled={envoi || (derniere && !courrielConfirme)}
              aria-describedby={derniere && !courrielConfirme ? idAttenteCourriel : undefined}
            >
              {derniere ? (
                <>
                  {envoi ? <Spinner aria-hidden /> : <SendIcon aria-hidden />}
                  {envoi ? 'Envoi en cours…' : 'Envoyer ma demande'}
                </>
              ) : (
                <>
                  Continuer
                  <ArrowRightIcon aria-hidden />
                </>
              )}
            </Button>
          </div>
          {derniere && !courrielConfirme && (
            <p id={idAttenteCourriel} className="text-base text-muted-foreground sm:text-right">
              L’envoi sera possible dès que votre adresse courriel sera confirmée. Ouvrez le lien reçu par
              courriel, puis revenez sur cette page. Vous pouvez redemander ce courriel ci-dessus.
            </p>
          )}
        </form>
      </div>
    </>
  );
}
