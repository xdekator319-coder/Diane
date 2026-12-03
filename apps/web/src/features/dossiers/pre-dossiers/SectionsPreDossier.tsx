'use client';

import {
  calculerAge,
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_DOMAINE,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_GENRE,
  LIBELLES_LIEN_FOYER,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_PROVINCE,
  LIBELLES_SITUATION_MATRIMONIALE,
  LIBELLES_STATUT_DOCUMENT,
  LIBELLES_TYPE_TELEPHONE,
  LIBELLES_URGENCE,
  type AvecId,
  type Dossier,
  type DomaineEvaluation,
  type Province,
} from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { ExternalLinkIcon, GitMergeIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';

import { Chargement, lienFicheDossier } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';
import { formaterDate } from '@/lib/dates';
import { refs, useCollection, useDocument } from '@/lib/firestore';
import { lienTelephone } from '@/lib/telephone';

import { IndicateurConsentement } from '../liste/IndicateurConsentement';
import { contextePreDossier } from './regles';

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3 className="text-base font-semibold">{titre}</h3>
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">{children}</CardContent>
    </Card>
  );
}

function Ligne({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{libelle}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

const LISTE_DEFINITIONS = 'grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]';

/** Identité et état civil. */
export function SectionIdentite({ dossier }: { dossier: AvecId<Dossier> }) {
  const i = dossier.identite;
  const age = calculerAge(i.dateNaissance);
  return (
    <Bloc titre="Identité">
      <dl className={LISTE_DEFINITIONS}>
        <Ligne libelle="Nom">{i.nom}</Ligne>
        <Ligne libelle="Prénom">{i.prenom}</Ligne>
        {i.nomUsage && <Ligne libelle="Nom d’usage">{i.nomUsage}</Ligne>}
        <Ligne libelle="Date de naissance">
          {i.dateNaissance
            ? `${formaterDate(i.dateNaissance)}${age !== null ? ` (${age} ans)` : ''}`
            : 'Non renseignée'}
        </Ligne>
        {i.lieuNaissance && <Ligne libelle="Lieu de naissance">{i.lieuNaissance}</Ligne>}
        {i.genre && <Ligne libelle="Genre">{LIBELLES_GENRE[i.genre]}</Ligne>}
        <Ligne libelle="Langues">{i.langues.length > 0 ? i.langues.join(', ') : 'Non renseignées'}</Ligne>
        {i.interpretariat && (
          <Ligne libelle="Interprétariat">
            Requis{i.langueInterpretariat ? ` (${i.langueInterpretariat})` : ''}
          </Ligne>
        )}
        {dossier.situationMatrimoniale && (
          <Ligne libelle="Situation matrimoniale">
            {LIBELLES_SITUATION_MATRIMONIALE[dossier.situationMatrimoniale]}
          </Ligne>
        )}
        <Ligne libelle="Consentement">
          <IndicateurConsentement consentement={dossier.consentement} />
          {dossier.consentement?.statut === 'valide' && (
            <span className="text-muted-foreground">
              {' '}
              — partage équipe : {dossier.consentement.partageEquipe ? 'oui' : 'non'}, partenaires :{' '}
              {dossier.consentement.partagePartenaires ? 'oui' : 'non'}
            </span>
          )}
        </Ligne>
      </dl>
    </Bloc>
  );
}

/** Coordonnées et localisation. */
export function SectionCoordonnees({ dossier }: { dossier: AvecId<Dossier> }) {
  const c = dossier.coordonnees;
  return (
    <Bloc titre="Coordonnées">
      <dl className={LISTE_DEFINITIONS}>
        <Ligne libelle="Téléphones">
          {c.telephones.length > 0 ? (
            <ul>
              {c.telephones.map((t) => (
                <li key={`${t.numero}-${t.type}`}>
                  {lienTelephone(t.numero) ? (
                    <a
                      href={lienTelephone(t.numero) ?? undefined}
                      className="underline-offset-4 hover:underline"
                    >
                      {t.numero}
                    </a>
                  ) : (
                    t.numero
                  )}{' '}
                  <span className="text-muted-foreground">
                    ({LIBELLES_TYPE_TELEPHONE[t.type]}
                    {t.principal ? ', principal' : ''})
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            'Aucun'
          )}
        </Ligne>
        <Ligne libelle="Courriel">{c.courriel ?? 'Non renseigné'}</Ligne>
        <Ligne libelle="Adresse">
          {c.sansDomicileFixe
            ? 'Sans domicile fixe'
            : c.adresse
              ? `${c.adresse.ligne1}${c.adresse.ligne2 ? `, ${c.adresse.ligne2}` : ''}, ${c.adresse.ville} (${
                  LIBELLES_PROVINCE[c.adresse.province as Province] ?? c.adresse.province
                }) ${c.adresse.codePostal}`
              : 'Non renseignée'}
        </Ligne>
        {c.adresseDomiciliation && <Ligne libelle="Domiciliation">{c.adresseDomiciliation}</Ligne>}
        {c.preferenceContact && (
          <Ligne libelle="Préférence de contact">{LIBELLES_PREFERENCE_CONTACT[c.preferenceContact]}</Ligne>
        )}
      </dl>
    </Bloc>
  );
}

/** Composition du foyer (sous-collection `foyer`, lisible par le personnel « base »). */
export function SectionFoyer({ dossierId }: { dossierId: string }) {
  const requete = useMemo(() => query(refs.foyer(dossierId), limit(30)), [dossierId]);
  const { donnees, chargement, erreur } = useCollection(requete);
  return (
    <Bloc titre="Foyer">
      {chargement ? (
        <Chargement libelle="Chargement du foyer…" />
      ) : erreur ? (
        <p className="text-destructive">{erreur.message}</p>
      ) : donnees.length === 0 ? (
        <p className="text-muted-foreground">Aucune autre personne déclarée.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {donnees.map((m) => (
            <li key={m.id}>
              {[m.prenom, m.nom].filter(Boolean).join(' ')}{' '}
              <span className="text-muted-foreground">
                — {LIBELLES_LIEN_FOYER[m.lien]}
                {m.dateNaissance ? `, né·e le ${formaterDate(m.dateNaissance)}` : ''}
                {m.aCharge ? ', à charge' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

/** Besoins exprimés : évaluation initiale déposée par le portail, si le rôle peut lire les évaluations. */
export function SectionBesoins({ dossier }: { dossier: AvecId<Dossier> }) {
  const { peut } = useAuth();
  const lisible = peut('dossier.lireSensible', contextePreDossier(dossier));
  const requete = useMemo(
    () => (lisible ? query(refs.evaluations(dossier.id), where('type', '==', 'initiale'), limit(3)) : null),
    [lisible, dossier.id],
  );
  const { donnees, chargement, erreur } = useCollection(requete);

  return (
    <Bloc titre="Besoins exprimés">
      <p className="mb-2">
        <span className="text-muted-foreground">Domaines demandés : </span>
        {dossier.domaines.length > 0 ? dossier.domaines.map((d) => LIBELLES_DOMAINE[d]).join(', ') : 'aucun'}
      </p>
      {!lisible ? (
        <p className="text-muted-foreground">
          Le détail des besoins est réservé aux profils habilités à consulter les évaluations.
        </p>
      ) : chargement ? (
        <Chargement libelle="Chargement des besoins exprimés…" />
      ) : erreur ? (
        <p className="text-destructive">{erreur.message}</p>
      ) : donnees.length === 0 ? (
        <p className="text-muted-foreground">Aucun besoin détaillé.</p>
      ) : (
        donnees.map((ev) => (
          <div key={ev.id} className="flex flex-col gap-3">
            {ev.synthese && <p className="whitespace-pre-line">{ev.synthese}</p>}
            <ul className="flex flex-col gap-2">
              {(
                Object.entries(ev.domaines) as [DomaineEvaluation, (typeof ev.domaines)[DomaineEvaluation]][]
              ).map(([dom, d]) => (
                <li key={dom} className="rounded-md border p-2">
                  <p className="font-medium">
                    {LIBELLES_DOMAINE_EVALUATION[dom]}{' '}
                    <span className="text-muted-foreground font-normal">
                      (auto-évaluation : {LIBELLES_URGENCE[d.niveau].toLowerCase()})
                    </span>
                  </p>
                  {d.besoins.length > 0 && (
                    <ul className="ml-5 list-disc">
                      {d.besoins.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  )}
                  {d.commentaire && (
                    <p className="text-muted-foreground mt-1 whitespace-pre-line">{d.commentaire}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </Bloc>
  );
}

/** Pièces déposées (requête filtrée sur `administratif` si le rôle ne lit pas les pièces sensibles). */
export function SectionPieces({ dossier }: { dossier: AvecId<Dossier> }) {
  const { peut } = useAuth();
  const ctx = contextePreDossier(dossier);
  const toutes = peut('document.lire', { ...ctx, document: { sensibilite: 'sensible' } });
  const requete = useMemo(
    () =>
      toutes
        ? query(refs.documents(dossier.id), orderBy('creeLe', 'desc'), limit(30))
        : query(
            refs.documents(dossier.id),
            where('sensibilite', '==', 'administratif'),
            orderBy('creeLe', 'desc'),
            limit(30),
          ),
    [toutes, dossier.id],
  );
  const { donnees, chargement, erreur } = useCollection(requete);

  return (
    <Bloc titre="Pièces">
      {!toutes && (
        <p className="text-muted-foreground mb-2">Seules les pièces administratives vous sont visibles.</p>
      )}
      {chargement ? (
        <Chargement libelle="Chargement des pièces…" />
      ) : erreur ? (
        <p className="text-destructive">{erreur.message}</p>
      ) : donnees.length === 0 ? (
        <p className="text-muted-foreground">Aucune pièce.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {donnees.map((p) => (
            <li key={p.id}>
              {p.nom}{' '}
              <span className="text-muted-foreground">
                — {LIBELLES_CATEGORIE_DOCUMENT[p.categorie]},{' '}
                {LIBELLES_STATUT_DOCUMENT[p.statut].toLowerCase()}
                {p.fichier ? '' : ', sans fichier'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

/**
 * Doublons potentiels détectés par l'API à la pré-demande (`dossiers/{id}/interne/controle`, lisible par les
 * rédacteurs de la fiche), avec « Fusionner » pour chacun.
 */
export function SectionDoublons({
  dossier,
  onFusionner,
  fusionPossible,
}: {
  dossier: AvecId<Dossier>;
  onFusionner: (cible: { id: string; numero: string }) => void;
  fusionPossible: boolean;
}) {
  const { peut } = useAuth();
  const lisible = peut('dossier.modifierBase', contextePreDossier(dossier));
  const ref = useMemo(() => (lisible ? refs.controleDoublons(dossier.id) : null), [lisible, dossier.id]);
  const { donnees, chargement, erreur, existe } = useDocument(ref);
  const doublons = donnees?.doublonsPotentiels ?? [];

  return (
    <Bloc titre="Doublons potentiels">
      {!lisible ? (
        <p className="text-muted-foreground">Le contrôle des doublons n’est pas accessible à votre profil.</p>
      ) : chargement ? (
        <Chargement libelle="Chargement du contrôle des doublons…" />
      ) : erreur ? (
        <p className="text-destructive">{erreur.message}</p>
      ) : !existe ? (
        <p className="text-muted-foreground">Aucun contrôle enregistré pour cette demande.</p>
      ) : doublons.length === 0 ? (
        <p>Aucun dossier existant ne ressemble à cette demande.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <Alert>
            <AlertDescription>
              {doublons.length === 1
                ? 'Un dossier existant ressemble'
                : `${doublons.length} dossiers existants ressemblent`}{' '}
              à cette demande. Vérifiez avant de valider : en cas de doublon, fusionnez la demande avec le
              dossier existant.
            </AlertDescription>
          </Alert>
          <ul className="flex flex-col gap-2">
            {[...doublons]
              .sort((a, b) => b.score - a.score)
              .map((d) => (
                <li key={d.dossierId} className="flex flex-col gap-2 rounded-md border p-3">
                  <p>
                    <span className="font-mono font-medium">{d.numero}</span>{' '}
                    <span className="text-muted-foreground">— ressemblance {d.score} %</span>
                  </p>
                  <p className="text-muted-foreground">{d.motifs.join(' ; ')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" className="min-h-11 md:min-h-8">
                      <Link href={lienFicheDossier(d.dossierId)}>
                        <ExternalLinkIcon aria-hidden data-icon="inline-start" />
                        Ouvrir le dossier {d.numero}
                      </Link>
                    </Button>
                    {fusionPossible && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 md:min-h-8"
                        onClick={() => onFusionner({ id: d.dossierId, numero: d.numero })}
                      >
                        <GitMergeIcon aria-hidden data-icon="inline-start" />
                        Fusionner avec {d.numero}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Bloc>
  );
}
