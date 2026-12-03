'use client';

import {
  calculerAge,
  DOMAINES_EVALUATION,
  LIBELLES_DOMAINE,
  LIBELLES_DOMAINE_EVALUATION,
  type DossierAvecId,
} from '@diane/shared';
import { limit, query } from 'firebase/firestore';
import {
  AlertOctagonIcon,
  AlertTriangleIcon,
  CalendarIcon,
  CheckCircle2Icon,
  CircleIcon,
  InfoIcon,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { BadgeUrgence, Chargement, lienFicheDossier, nomMembre, useMembresEquipe } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate, formaterDateHeure } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';
import { cn } from '@/lib/utils';

import { BadgeConsentement, Info, ListeInfos, Section } from '../fiche/composants';
import { useDroitsFiche } from '../fiche/droits';
import { useEvolutions, type ElementEvolution } from '../fiche/evolutions';
import { alertesDossier, parcoursOuverture, type NiveauAlerte } from '../fiche/logique';

const STYLE_ALERTE: Record<NiveauAlerte, { icone: LucideIcon; classe: string; libelle: string }> = {
  critique: {
    icone: AlertOctagonIcon,
    classe: 'border-destructive/50 text-destructive',
    libelle: 'Critique',
  },
  avertissement: {
    icone: AlertTriangleIcon,
    classe: 'border-amber-500/50 text-amber-800 dark:text-amber-300',
    libelle: 'Avertissement',
  },
  info: { icone: InfoIcon, classe: 'text-foreground', libelle: 'Information' },
};

/** Onglet « Synthèse » : alertes, parcours d'ouverture, résumé et dernières évolutions. */
export function OngletSynthese({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const { config } = useAuth();
  const { parUid } = useMembresEquipe({ actif: true });
  const [maintenant] = useState(() => Date.now());
  const aujourdhui = dateCivileAujourdhui();

  const qFoyer = useMemo(() => refs.foyer(dossier.id), [dossier.id]);
  const qContacts = useMemo(() => refs.contacts(dossier.id), [dossier.id]);
  const qObjectifs = useMemo(
    () => (droits.lirePlan ? query(refs.objectifs(dossier.id), limit(1)) : null),
    [droits.lirePlan, dossier.id],
  );
  const foyer = useCollection(qFoyer);
  const contacts = useCollection(qContacts);
  const objectifs = useCollection(qObjectifs);
  const evolutions = useEvolutions(dossier, droits);

  const alertes = alertesDossier({
    statut: dossier.statut,
    urgenceGlobale: dossier.urgenceGlobale,
    consentement: dossier.consentement,
    dernierContactLe: dossier.dernierContactLe,
    ouvertLe: dossier.ouvertLe,
    creeLe: dossier.creeLe,
    conservationJusquau: dossier.conservationJusquau,
    maintenant,
    aujourdhui,
    inactiviteJours: config.securite.inactiviteAlerteJours,
    alerteExpirationJours: config.securite.alerteExpirationJours,
  });

  const etapes = parcoursOuverture({
    identite: dossier.identite,
    coordonnees: dossier.coordonnees,
    situationMatrimoniale: dossier.situationMatrimoniale,
    urgenceGlobale: dossier.urgenceGlobale,
    consentement: dossier.consentement,
    aujourdhui,
    nbMembresFoyer: foyer.donnees.length,
    nbContactsUrgence: contacts.donnees.filter((c) => c.role === 'urgence').length,
    nbObjectifs: droits.lirePlan && !objectifs.accesRefuse ? objectifs.donnees.length : null,
  });
  const faites = etapes.filter((e) => e.fait).length;
  const parcoursCharge = !foyer.chargement && !contacts.chargement && !objectifs.chargement;
  // Q-32 : un échec de lecture ne doit pas faire croire à des étapes « à faire ».
  const erreurParcours =
    foyer.erreur ?? contacts.erreur ?? (objectifs.accesRefuse ? null : objectifs.erreur) ?? null;
  const referent = dossier.referentId ? parUid.get(dossier.referentId) : undefined;
  const age = calculerAge(dossier.identite.dateNaissance);
  // Q-30 : le détail par domaine relève de l'évaluation, réservée aux profils « sensibles » ; l'accueil
  // et l'admin « fiche administrative » ne voient que l'urgence globale (masquage d'interface seul).
  const urgencesEvaluees = droits.lireSensible ? DOMAINES_EVALUATION.filter((d) => dossier.urgences[d]) : [];

  return (
    <div className="space-y-4">
      {alertes.length > 0 && (
        <section aria-labelledby="alertes-titre" className="space-y-2">
          <h2 id="alertes-titre" className="sr-only">
            Alertes
          </h2>
          <ul className="grid gap-2 md:grid-cols-2">
            {alertes.map((a) => {
              const { icone: Icone, classe, libelle } = STYLE_ALERTE[a.niveau];
              return (
                <li
                  key={a.cle}
                  className={cn('bg-card flex items-start gap-3 rounded-lg border p-3 text-sm', classe)}
                >
                  <Icone aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="sr-only">{libelle} : </span>
                      {a.titre}
                    </p>
                    {a.description && <p className="text-muted-foreground">{a.description}</p>}
                    {a.onglet && (
                      <Link
                        href={lienFicheDossier(dossier.id, a.onglet)}
                        className="text-primary inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-8"
                      >
                        Voir<span className="sr-only"> : {a.titre}</span>
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="resume" titre="Résumé">
          <ListeInfos>
            <Info libelle="Âge">{age !== null ? `${age} ans` : undefined}</Info>
            <Info libelle="Langues">{dossier.identite.langues.join(', ')}</Info>
            <Info libelle="Interprétariat">
              {dossier.identite.interpretariat
                ? `Requis${dossier.identite.langueInterpretariat ? ` (${dossier.identite.langueInterpretariat})` : ''}`
                : 'Non requis'}
            </Info>
            <Info libelle="Référent·e">
              {referent ? nomMembre(referent) : dossier.referentId ? 'Membre inactif' : undefined}
            </Info>
            <Info libelle="Pôles">{dossier.domaines.map((d) => LIBELLES_DOMAINE[d]).join(', ')}</Info>
            <Info libelle="Consentement">
              <BadgeConsentement resume={dossier.consentement} />
            </Info>
            <Info libelle="Ouvert le">{dossier.ouvertLe ? formaterDate(dossier.ouvertLe) : undefined}</Info>
            <Info libelle="Dernier contact">
              {dossier.dernierContactLe ? formaterDate(dossier.dernierContactLe) : undefined}
            </Info>
            <Info libelle="Urgence globale" large>
              <BadgeUrgence urgence={dossier.urgenceGlobale} />
            </Info>
            {urgencesEvaluees.length > 0 && (
              <Info libelle="Urgences par domaine" large>
                <ul className="flex flex-col gap-1">
                  {urgencesEvaluees.map((d) => (
                    <li key={d} className="flex flex-wrap items-center gap-2">
                      <span>{LIBELLES_DOMAINE_EVALUATION[d]}</span>
                      <BadgeUrgence urgence={dossier.urgences[d]} />
                    </li>
                  ))}
                </ul>
              </Info>
            )}
          </ListeInfos>
        </Section>

        <Section
          id="parcours"
          titre="Parcours d’ouverture"
          description={
            parcoursCharge && !erreurParcours ? `${faites} étape(s) sur ${etapes.length}` : undefined
          }
        >
          {!parcoursCharge ? (
            <Chargement variante="lignes" lignes={4} />
          ) : erreurParcours ? (
            <Alert variant="destructive">
              <AlertDescription>
                Le parcours n’a pas pu être vérifié : {erreurParcours.message}
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-3">
              <Progress
                value={(faites / etapes.length) * 100}
                aria-label="Avancement du parcours d’ouverture"
              />
              <ol className="space-y-2">
                {etapes.map((e) => (
                  <li key={e.cle} className="flex items-start gap-2 text-sm">
                    {e.fait ? (
                      <CheckCircle2Icon
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-500"
                      />
                    ) : (
                      <CircleIcon aria-hidden className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <Link
                        href={lienFicheDossier(dossier.id, e.onglet)}
                        className={cn('underline-offset-4 hover:underline', !e.fait && 'font-medium')}
                      >
                        {e.libelle}
                        <span className="sr-only">{e.fait ? ' (fait)' : ' (à faire)'}</span>
                      </Link>
                      {e.detail && <p className="text-muted-foreground">{e.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="evolutions" titre="Dernières évolutions">
          {evolutions.erreur && (
            <Alert variant="destructive" className="mb-3">
              <AlertDescription>
                Une partie de l’activité n’a pas pu être chargée : {evolutions.erreur.message}
              </AlertDescription>
            </Alert>
          )}
          {evolutions.chargement ? (
            <Chargement variante="lignes" lignes={3} />
          ) : evolutions.recents.length === 0 ? (
            !evolutions.erreur && (
              <p className="text-muted-foreground text-sm">Aucune activité récente visible.</p>
            )
          ) : (
            <ListeEvolutions dossierId={dossier.id} elements={evolutions.recents} />
          )}
        </Section>
        {droits.lireAgenda && (
          <Section id="a-venir" titre="Rendez-vous à venir">
            {evolutions.chargementAVenir ? (
              <Chargement variante="lignes" lignes={2} />
            ) : evolutions.erreurAVenir ? (
              <Alert variant="destructive">
                <AlertDescription>{evolutions.erreurAVenir.message}</AlertDescription>
              </Alert>
            ) : evolutions.aVenir.length === 0 ? (
              <p className="text-muted-foreground text-sm">Aucun rendez-vous à venir.</p>
            ) : (
              <ListeEvolutions dossierId={dossier.id} elements={evolutions.aVenir} icone={CalendarIcon} />
            )}
          </Section>
        )}
      </div>
    </div>
  );
}

function ListeEvolutions({
  dossierId,
  elements,
  icone: Icone,
}: {
  dossierId: string;
  elements: readonly ElementEvolution[];
  icone?: LucideIcon;
}) {
  return (
    <ul className="divide-y">
      {elements.map((e) => (
        <li key={e.cle} className="flex items-start gap-2 py-2 text-sm">
          {Icone && <Icone aria-hidden className="text-muted-foreground mt-0.5 size-4 shrink-0" />}
          <div className="min-w-0">
            <Link
              href={lienFicheDossier(dossierId, e.onglet)}
              className="font-medium underline-offset-4 hover:underline"
            >
              {e.titre}
            </Link>
            <p className="text-muted-foreground text-xs">
              {e.dateMs ? formaterDateHeure(e.dateMs) : 'En attente de synchronisation'}
            </p>
            {e.detail && <p className="break-words">{e.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
