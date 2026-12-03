'use client';

import { CheckCircle2Icon, FileIcon, RotateCcwIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { libelleCategoriePortail, tailleLisible } from '../logique/documents';
import {
  changerEtapeSuite,
  envoyerPiecesSuite,
  ignorerPiece,
  reessayerPiece,
  terminerSuite,
  type EnvoiPiece,
  type SuitePreDemande as Suite,
} from '../logique/memoire';
import { ReservationCreneaux } from './ReservationCreneaux';

const LIBELLES_ENVOI: Record<EnvoiPiece['statut'], string> = {
  attente: 'En attente',
  envoi: 'Envoi en cours…',
  envoyee: 'Envoyé',
  echec: 'Pas encore envoyé',
  ignoree: 'À envoyer plus tard',
};

/**
 * Suite d'une pré-demande acceptée, affichée sur l'accueil : envoi des pièces choisies, proposition
 * d'un premier rendez-vous (si la prise de rendez-vous est ouverte), puis confirmation.
 */
export function SuitePreDemande({
  uid,
  suite,
  priseRdvActive,
}: {
  uid: string;
  suite: Suite;
  priseRdvActive: boolean;
}) {
  useEffect(() => {
    if (suite.etape === 'pieces') void envoyerPiecesSuite(uid);
  }, [uid, suite.etape]);

  const enCours = suite.envois.some((e) => e.statut === 'attente' || e.statut === 'envoi');
  const echecs = suite.envois.filter((e) => e.statut === 'echec').length;
  const etape = suite.etape === 'rendez_vous' && !priseRdvActive ? 'terminee' : suite.etape;

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <CheckCircle2Icon className="size-6 text-green-700 dark:text-green-400" aria-hidden />
          Votre demande est bien envoyée
        </CardTitle>
        <CardDescription className="text-base">
          Numéro de votre demande : <strong className="text-foreground">{suite.numero}</strong>. Notez-le : il
          vous sera utile si vous nous appelez.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {etape === 'pieces' && (
          <section aria-labelledby="titre-envoi-pieces" className="space-y-3">
            <h2 id="titre-envoi-pieces" className="text-lg font-semibold">
              Envoi de vos documents
            </h2>
            <ul className="space-y-2" aria-live="polite">
              {suite.envois.map((e) => (
                <li key={e.piece.cle} className="rounded-lg border p-3">
                  <div className="flex items-start gap-3">
                    <FileIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium break-words">{e.piece.nom}</p>
                      <p className="text-sm text-muted-foreground">
                        {libelleCategoriePortail(e.piece.categorie)} · {tailleLisible(e.piece.fichier.size)}
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-medium">
                        {e.statut === 'envoi' && <Spinner aria-hidden />}
                        {e.statut === 'envoyee' && (
                          <CheckCircle2Icon
                            className="size-4 text-green-700 dark:text-green-400"
                            aria-hidden
                          />
                        )}
                        {LIBELLES_ENVOI[e.statut]}
                      </p>
                      {e.message && (
                        <p className="mt-1 text-sm text-destructive" role="alert">
                          {e.message}
                        </p>
                      )}
                    </div>
                  </div>
                  {e.statut === 'echec' && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Button type="button" className="h-11" onClick={() => reessayerPiece(uid, e.piece.cle)}>
                        <RotateCcwIcon aria-hidden />
                        Réessayer
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() => ignorerPiece(uid, e.piece.cle)}
                      >
                        L’envoyer plus tard
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {suite.envois.some((e) => e.statut === 'ignoree') && (
              <p className="text-sm text-muted-foreground">
                Vous pourrez envoyer les autres documents à tout moment depuis « Mes documents ».
              </p>
            )}
            <Button
              type="button"
              className="h-12 w-full text-base sm:w-auto"
              disabled={enCours || echecs > 0}
              onClick={() => changerEtapeSuite(uid, 'rendez_vous')}
            >
              {enCours ? 'Envoi en cours…' : 'Continuer'}
            </Button>
          </section>
        )}

        {etape === 'rendez_vous' && (
          <section aria-labelledby="titre-premier-rdv" className="space-y-3">
            <h2 id="titre-premier-rdv" className="text-lg font-semibold">
              Voulez-vous choisir un premier rendez-vous ?
            </h2>
            <p className="text-base">
              Vous pouvez choisir dès maintenant un moment pour rencontrer notre équipe. Ce n’est pas
              obligatoire : nous vous contacterons de toute façon.
            </p>
            <ReservationCreneaux
              referentId={null}
              categories={['accueil', 'evaluation']}
              rappelCourrielAilleurs
              onReserve={() => changerEtapeSuite(uid, 'terminee', true)}
            />
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full text-base sm:w-auto"
              onClick={() => changerEtapeSuite(uid, 'terminee')}
            >
              Pas maintenant
            </Button>
          </section>
        )}

        {etape === 'terminee' && (
          <section aria-labelledby="titre-suite-terminee" className="space-y-3">
            <h2 id="titre-suite-terminee" className="text-lg font-semibold">
              Et maintenant ?
            </h2>
            <ul className="list-disc space-y-1 pl-5 text-base">
              <li>Notre équipe va lire votre demande et vous contactera.</li>
              {suite.rendezVousReserve && <li>Votre rendez-vous apparaît dans « Rendez-vous ».</li>}
              <li>Vous pouvez revenir ici à tout moment pour suivre votre demande.</li>
            </ul>
            {suite.rendezVousReserve && (
              <Button asChild variant="outline" className="h-12 w-full text-base sm:w-auto">
                <Link href="/portail/rendez-vous/">Voir mon rendez-vous</Link>
              </Button>
            )}
            <Button
              type="button"
              className="h-12 w-full text-base sm:ml-2 sm:w-auto"
              onClick={() => terminerSuite(uid)}
            >
              J’ai compris
            </Button>
          </section>
        )}

        {echecs > 0 && etape === 'pieces' && (
          <Alert>
            <AlertTitle>Votre demande est bien enregistrée</AlertTitle>
            <AlertDescription>
              Seul l’envoi de certains documents n’a pas fonctionné. Réessayez, ou envoyez-les plus tard.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
