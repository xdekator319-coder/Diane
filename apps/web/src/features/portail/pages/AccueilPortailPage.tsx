'use client';

import {
  CalendarDaysIcon,
  ClipboardListIcon,
  FileTextIcon,
  HourglassIcon,
  MessagesSquareIcon,
  SendIcon,
  UserRoundIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';

import { Chargement, EnTetePage } from '@/components/commun';
import { useMessagesNonLus } from '@/features/messagerie';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { dateCivileAujourdhui, formaterDate, formaterHeure, versDate } from '@/lib/dates';

import { CarteAccueil } from '../composants/CarteAccueil';
import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import { RessourcesUrgence } from '../composants/RessourcesUrgence';
import { SuitePreDemande } from '../composants/SuitePreDemande';
import { VerificationCourriel } from '../composants/VerificationCourriel';
import { useDocumentsPortail, usePlanPartage, usePortail, useReferent, useRendezVousPortail } from '../hooks';
import { classerPieces } from '../logique/documents';
import { lireBrouillon, useSuitePreDemande } from '../logique/memoire';
import { echeanceDepassee, resumerPlan } from '../logique/plan';
import { decrireLieu, prochainRendezVous } from '../logique/rendezVous';

function pluriel(n: number, singulier: string, plurielTexte: string): string {
  return `${n} ${n > 1 ? plurielTexte : singulier}`;
}

/** Mon espace : salutation, résumé de chaque module ouvert et ressources d'urgence. */
export default function AccueilPortailPage() {
  const { uid, profil, dossierId, dossier, modules, organisme } = usePortail();
  const suite = useSuitePreDemande(uid);
  const prenom = profil?.prenom && profil.prenom !== '—' ? profil.prenom : '';

  return (
    <>
      <EnTetePage
        titre={prenom ? `Bonjour ${prenom}` : 'Bonjour'}
        description="Retrouvez ici vos rendez-vous, vos démarches et vos échanges avec notre équipe."
      />
      <div className="space-y-6">
        <VerificationCourriel />
        {uid && suite && <SuitePreDemande uid={uid} suite={suite} priseRdvActive={modules.priseRdv.actif} />}

        {!dossierId ? (
          <SansDossier uid={uid} autoInscription={modules.autoInscription.actif} organisme={organisme} />
        ) : dossier.chargement ? (
          <Chargement libelle="Chargement de votre espace…" />
        ) : dossier.erreur || !dossier.donnees ? (
          <Alert variant="destructive">
            <AlertTitle>Votre espace n’a pas pu être affiché</AlertTitle>
            <AlertDescription>Vérifiez votre connexion, puis rechargez la page.</AlertDescription>
          </Alert>
        ) : (
          <TableauDeBord
            uid={uid}
            dossierId={dossierId}
            statut={dossier.donnees.statut}
            numero={dossier.donnees.numero}
            referentId={dossier.donnees.referentId}
            modules={modules}
            masquerStatut={!!suite}
          />
        )}

        <RessourcesUrgence intro="Si vous êtes en danger ou en détresse, n’attendez pas : appelez." />
      </div>
    </>
  );
}

function SansDossier({
  uid,
  autoInscription,
  organisme,
}: {
  uid: string | null;
  autoInscription: boolean;
  organisme: ReturnType<typeof usePortail>['organisme'];
}) {
  const brouillon = uid ? lireBrouillon(uid) : undefined;
  if (autoInscription) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            <h2>Demander un accompagnement</h2>
          </CardTitle>
          <CardDescription className="text-base">
            Répondez à quelques questions simples (environ 10 minutes). Notre équipe lira votre demande et
            vous recontactera.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="h-12 w-full text-base sm:w-auto">
            <Link href="/portail/pre-demande/">
              <SendIcon aria-hidden />
              {brouillon ? 'Reprendre ma demande' : 'Commencer ma demande'}
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">
          <h2>Pour demander un accompagnement</h2>
        </CardTitle>
        <CardDescription className="text-base">
          Les demandes en ligne ne sont pas ouvertes pour le moment. Contactez-nous : nous vous aiderons.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CoordonneesOrganisme organisme={organisme} />
      </CardContent>
    </Card>
  );
}

function TableauDeBord({
  uid,
  dossierId,
  statut,
  numero,
  referentId,
  modules,
  masquerStatut,
}: {
  uid: string | null;
  dossierId: string;
  statut: string;
  numero: string;
  referentId: string | null;
  modules: ReturnType<typeof usePortail>['modules'];
  masquerStatut: boolean;
}) {
  const [maintenant] = useState(() => Date.now());
  const [aujourdhui] = useState(() => dateCivileAujourdhui());
  const referent = useReferent(referentId);
  const rdv = useRendezVousPortail(uid);
  const plan = usePlanPartage(dossierId, modules.planPartage.actif);
  // Lecture des pièces partagées indépendante du module de dépôt (Q-27) : lire ≠ déposer.
  const documents = useDocumentsPortail(dossierId);
  const nonLus = useMessagesNonLus(modules.messagerie.actif ? dossierId : null, uid);

  const prochain = useMemo(() => prochainRendezVous(rdv.donnees, maintenant), [rdv.donnees, maintenant]);
  const aFaire = useMemo(
    () => resumerPlan(plan.objectifs.donnees, plan.etapes.donnees).aFaire,
    [plan.objectifs.donnees, plan.etapes.donnees],
  );
  const pieces = useMemo(() => classerPieces(documents.donnees), [documents.donnees]);
  const aFournir = pieces.aFournir.length + pieces.inacheves.length;
  const aRefaire = pieces.envoyees.filter((p) => p.statut === 'refuse').length;
  const nomReferent = referent.donnees ? `${referent.donnees.prenom} ${referent.donnees.nom}`.trim() : null;

  return (
    <div className="space-y-6">
      {!masquerStatut && statut === 'pre_dossier' && (
        <Alert role="status">
          <HourglassIcon aria-hidden />
          <AlertTitle>Votre demande est en cours d’examen</AlertTitle>
          <AlertDescription>
            Demande n° {numero}. Notre équipe va la lire et vous contactera. Vous n’avez rien d’autre à faire
            pour le moment. Quand votre demande sera traitée, ce compte sera fermé ; si votre équipe vous
            ouvre l’accès en ligne, vous recevrez par courriel un lien pour créer votre mot de passe.
          </AlertDescription>
        </Alert>
      )}
      {(statut === 'clos' || statut === 'archive') && (
        <Alert role="status">
          <AlertTitle>Votre accompagnement est terminé</AlertTitle>
          <AlertDescription>Si vous avez de nouveau besoin d’aide, contactez-nous.</AlertDescription>
        </Alert>
      )}

      {nomReferent && (
        <p className="flex items-center gap-2 text-base">
          <UserRoundIcon className="size-5 text-primary" aria-hidden />
          <span>
            Votre intervenant·e : <strong>{nomReferent}</strong>
          </span>
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <CarteAccueil
          icone={CalendarDaysIcon}
          titre="Prochain rendez-vous"
          lien="/portail/rendez-vous/"
          libelleLien={modules.priseRdv.actif ? 'Voir ou prendre un rendez-vous' : 'Voir mes rendez-vous'}
        >
          {rdv.chargement ? (
            <Chargement variante="lignes" lignes={1} />
          ) : rdv.erreur ? (
            <ErreurLecture>Vos rendez-vous n’ont pas pu être affichés.</ErreurLecture>
          ) : prochain ? (
            <p>
              <strong className="first-letter:uppercase">{formaterDate(versDate(prochain.debut))}</strong>
              <br />à {formaterHeure(versDate(prochain.debut))} · {decrireLieu(prochain.lieu)}
            </p>
          ) : (
            <p className="text-muted-foreground">Aucun rendez-vous prévu.</p>
          )}
        </CarteAccueil>

        {modules.planPartage.actif && (
          <CarteAccueil
            icone={ClipboardListIcon}
            titre="Ce que vous avez à faire"
            lien="/portail/plan/"
            libelleLien="Voir mon plan"
          >
            {plan.etapes.chargement || plan.objectifs.chargement ? (
              <Chargement variante="lignes" lignes={1} />
            ) : plan.etapes.erreur || plan.objectifs.erreur ? (
              <ErreurLecture>Votre plan n’a pas pu être affiché.</ErreurLecture>
            ) : aFaire.length === 0 ? (
              <p className="text-muted-foreground">Rien à faire de votre côté pour le moment.</p>
            ) : (
              <ul className="space-y-1">
                {aFaire.slice(0, 3).map((e) => (
                  <li key={e.id}>
                    {e.titre}
                    {e.echeance && (
                      <span
                        className={
                          echeanceDepassee(e.echeance, aujourdhui)
                            ? 'text-destructive'
                            : 'text-muted-foreground'
                        }
                      >
                        {' '}
                        — avant le {formaterDate(e.echeance)}
                      </span>
                    )}
                  </li>
                ))}
                {aFaire.length > 3 && (
                  <li className="text-muted-foreground">Et {aFaire.length - 3} autre(s)…</li>
                )}
              </ul>
            )}
          </CarteAccueil>
        )}

        <CarteAccueil
          icone={FileTextIcon}
          titre="Documents demandés"
          lien="/portail/documents/"
          libelleLien="Mes documents"
        >
          {documents.chargement ? (
            <Chargement variante="lignes" lignes={1} />
          ) : documents.erreur ? (
            <ErreurLecture>Vos documents n’ont pas pu être affichés.</ErreurLecture>
          ) : aFournir + aRefaire === 0 ? (
            <p className="text-muted-foreground">Aucun document à fournir pour le moment.</p>
          ) : (
            <p>
              {aFournir > 0 && (
                <strong>{pluriel(aFournir, 'document à fournir', 'documents à fournir')}</strong>
              )}
              {aFournir > 0 && aRefaire > 0 && <br />}
              {aRefaire > 0 && (
                <strong>{pluriel(aRefaire, 'document à refaire', 'documents à refaire')}</strong>
              )}
            </p>
          )}
        </CarteAccueil>

        {modules.messagerie.actif && (
          <CarteAccueil
            icone={MessagesSquareIcon}
            titre="Messages"
            lien="/portail/messages/"
            libelleLien="Ouvrir mes messages"
          >
            {nonLus > 0 ? (
              <p>
                <strong>{pluriel(nonLus, 'nouveau message', 'nouveaux messages')}</strong> de votre équipe.
              </p>
            ) : (
              <p className="text-muted-foreground">Aucun nouveau message.</p>
            )}
          </CarteAccueil>
        )}
      </div>
    </div>
  );
}

/** Échec de lecture : jamais présenté comme une liste vide (Q-32). */
function ErreurLecture({ children }: { children: ReactNode }) {
  return (
    <p className="text-destructive" role="status">
      {children} Vérifiez votre connexion, puis rechargez la page.
    </p>
  );
}
