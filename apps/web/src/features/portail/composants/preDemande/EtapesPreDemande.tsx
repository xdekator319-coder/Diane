'use client';

import {
  GENRES,
  LIBELLES_GENRE,
  LIBELLES_LIEN_FOYER,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_PROVINCE,
  LIBELLES_SITUATION_MATRIMONIALE,
  LIBELLES_TYPE_TELEPHONE,
  LIENS_FOYER,
  PREFERENCES_CONTACT,
  PROVINCES,
  SITUATIONS_MATRIMONIALES,
  TYPES_TELEPHONE,
  type CategorieDocument,
  type Domaine,
  type DomaineEvaluation,
} from '@diane/shared';
import { FileIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';

import { ChampSignature } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { dateCivileAujourdhui } from '@/lib/dates';

import { CATEGORIES_PORTAIL, libelleCategoriePortail, tailleLisible } from '../../logique/documents';
import {
  BESOINS_SUGGERES,
  CHOIX_PRESSION,
  DESCRIPTIONS_DOMAINE,
  LANGUES_PROPOSEES,
  TITRES_ZONE,
  zonesPourDomaines,
  type BesoinBrouillon,
  type BrouillonPreDemande,
  type MembreBrouillon,
} from '../../logique/preDemande';
import { RessourcesUrgence } from '../RessourcesUrgence';
import { SelecteurFichier } from '../SelecteurFichier';
import { CaseACocher, ChampListe, ChampTexte, ChoixMultiples, ChoixUnique, type Erreurs } from './champs';

export type MiseAJour = (transformer: (b: BrouillonPreDemande) => BrouillonPreDemande) => void;

export interface PropsEtape {
  b: BrouillonPreDemande;
  maj: MiseAJour;
  erreurs: Erreurs;
}

const options = <V extends string>(valeurs: readonly V[], libelles: Record<V, string>) =>
  valeurs.map((valeur) => ({ valeur, libelle: libelles[valeur] }));

const MAX_MEMBRES = 20;
const MAX_PIECES = 10;

function cle(): string {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// 1. Identité
// ---------------------------------------------------------------------------

export function EtapeIdentite({ b, maj, erreurs }: PropsEtape) {
  const i = b.identite;
  const set = (modif: Partial<BrouillonPreDemande['identite']>) =>
    maj((x) => ({ ...x, identite: { ...x.identite, ...modif } }));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte
          libelle="Prénom"
          valeur={i.prenom}
          onChange={(v) => set({ prenom: v })}
          erreur={erreurs['identite.prenom']}
          autoComplete="given-name"
          maxLength={200}
        />
        <ChampTexte
          libelle="Nom de famille"
          valeur={i.nom}
          onChange={(v) => set({ nom: v })}
          erreur={erreurs['identite.nom']}
          autoComplete="family-name"
          maxLength={200}
        />
      </div>
      <ChampTexte
        libelle="Autre nom utilisé"
        facultatif
        aide="Par exemple, votre nom à la naissance ou le nom sous lequel on vous connaît."
        valeur={i.nomUsage}
        onChange={(v) => set({ nomUsage: v })}
        erreur={erreurs['identite.nomUsage']}
        maxLength={200}
      />
      <ChampTexte
        libelle="Date de naissance"
        type="date"
        max={dateCivileAujourdhui()}
        min="1900-01-01"
        valeur={i.dateNaissance}
        onChange={(v) => set({ dateNaissance: v })}
        erreur={erreurs['identite.dateNaissance']}
        autoComplete="bday"
      />
      <ChoixUnique
        legende="Vous êtes"
        facultatif
        colonnes={3}
        valeur={i.genre}
        onChange={(v) => set({ genre: v })}
        options={options(GENRES, LIBELLES_GENRE)}
      />
      <ChoixMultiples
        legende="Quelles langues parlez-vous ?"
        valeurs={i.langues}
        onChange={(v) => set({ langues: v })}
        options={LANGUES_PROPOSEES.map((l) => ({ valeur: l as string, libelle: l }))}
        erreur={erreurs['identite.langues']}
      />
      <ChampTexte
        libelle="Autre langue"
        facultatif
        aide="Séparez par des virgules s’il y en a plusieurs."
        valeur={i.autreLangue}
        onChange={(v) => set({ autreLangue: v })}
        maxLength={200}
      />
      <CaseACocher
        libelle="J’aimerais avoir un ou une interprète"
        coche={i.interpretariat}
        onChange={(v) => set({ interpretariat: v })}
      />
      {i.interpretariat && (
        <ChampTexte
          libelle="Dans quelle langue ?"
          facultatif
          valeur={i.langueInterpretariat}
          onChange={(v) => set({ langueInterpretariat: v })}
          erreur={erreurs['identite.langueInterpretariat']}
          maxLength={200}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Coordonnées
// ---------------------------------------------------------------------------

export function EtapeCoordonnees({ b, maj, erreurs }: PropsEtape) {
  const c = b.coordonnees;
  const set = (modif: Partial<BrouillonPreDemande['coordonnees']>) =>
    maj((x) => ({ ...x, coordonnees: { ...x.coordonnees, ...modif } }));
  const setAdresse = (modif: Partial<BrouillonPreDemande['coordonnees']['adresse']>) =>
    maj((x) => ({
      ...x,
      coordonnees: { ...x.coordonnees, adresse: { ...x.coordonnees.adresse, ...modif } },
    }));
  return (
    <div className="space-y-5">
      <p className="text-base text-muted-foreground">Indiquez au moins un téléphone ou un courriel.</p>
      <ChampTexte
        libelle="Numéro de téléphone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        facultatif
        aide="Exemple : 514 555-0123"
        valeur={c.telephone}
        onChange={(v) => set({ telephone: v })}
        erreur={erreurs['coordonnees.telephone']}
        maxLength={30}
      />
      {c.telephone.trim() && (
        <ChoixUnique
          legende="C’est un numéro de"
          colonnes={2}
          valeur={c.typeTelephone}
          onChange={(v) => set({ typeTelephone: v })}
          options={options(TYPES_TELEPHONE, LIBELLES_TYPE_TELEPHONE)}
        />
      )}
      <ChampTexte
        libelle="Adresse courriel"
        type="email"
        inputMode="email"
        autoComplete="email"
        facultatif
        valeur={c.courriel}
        onChange={(v) => set({ courriel: v })}
        erreur={erreurs['coordonnees.courriel']}
        maxLength={254}
      />
      <ChoixUnique
        legende="Comment préférez-vous que l’on vous contacte ?"
        facultatif
        colonnes={3}
        valeur={c.preferenceContact}
        onChange={(v) => set({ preferenceContact: v })}
        options={options(PREFERENCES_CONTACT, LIBELLES_PREFERENCE_CONTACT)}
      />
      <fieldset className="space-y-4">
        <legend className="text-base font-medium">Votre adresse</legend>
        <CaseACocher
          libelle="Je n’ai pas d’adresse fixe en ce moment"
          coche={c.sansDomicileFixe}
          onChange={(v) => set({ sansDomicileFixe: v })}
        />
        {c.sansDomicileFixe ? (
          <ChampTexte
            libelle="Où peut-on vous écrire ?"
            facultatif
            aide="Par exemple, l’adresse d’un refuge, d’un organisme ou d’un proche."
            valeur={c.adresseDomiciliation}
            onChange={(v) => set({ adresseDomiciliation: v })}
            erreur={erreurs['coordonnees.adresseDomiciliation']}
            maxLength={2000}
          />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Facultatif : vous pouvez laisser ces champs vides.
            </p>
            <ChampTexte
              libelle="Numéro et rue"
              valeur={c.adresse.ligne1}
              onChange={(v) => setAdresse({ ligne1: v })}
              erreur={erreurs['coordonnees.adresse.ligne1']}
              autoComplete="address-line1"
              maxLength={200}
            />
            <ChampTexte
              libelle="Appartement"
              facultatif
              valeur={c.adresse.ligne2}
              onChange={(v) => setAdresse({ ligne2: v })}
              erreur={erreurs['coordonnees.adresse.ligne2']}
              autoComplete="address-line2"
              maxLength={200}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <ChampTexte
                libelle="Ville"
                valeur={c.adresse.ville}
                onChange={(v) => setAdresse({ ville: v })}
                erreur={erreurs['coordonnees.adresse.ville']}
                autoComplete="address-level2"
                maxLength={200}
              />
              <ChampTexte
                libelle="Code postal"
                valeur={c.adresse.codePostal}
                onChange={(v) => setAdresse({ codePostal: v.toUpperCase() })}
                erreur={erreurs['coordonnees.adresse.codePostal']}
                autoComplete="postal-code"
                maxLength={7}
              />
            </div>
            <ChampListe
              libelle="Province"
              valeur={c.adresse.province as (typeof PROVINCES)[number] | ''}
              onChange={(v) => setAdresse({ province: v })}
              options={options(PROVINCES, LIBELLES_PROVINCE)}
              erreur={erreurs['coordonnees.adresse.province']}
            />
          </div>
        )}
      </fieldset>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Foyer
// ---------------------------------------------------------------------------

export function EtapeFoyer({ b, maj, erreurs }: PropsEtape) {
  const f = b.foyer;
  const setMembre = (cleMembre: string, modif: Partial<MembreBrouillon>) =>
    maj((x) => ({
      ...x,
      foyer: {
        ...x.foyer,
        membres: x.foyer.membres.map((m) => (m.cle === cleMembre ? { ...m, ...modif } : m)),
      },
    }));
  const ajouter = () =>
    maj((x) => ({
      ...x,
      foyer: {
        ...x.foyer,
        membres: [
          ...x.foyer.membres,
          { cle: cle(), prenom: '', nom: '', lien: '', dateNaissance: '', aCharge: false },
        ],
      },
    }));
  const retirer = (cleMembre: string) =>
    maj((x) => ({
      ...x,
      foyer: { ...x.foyer, membres: x.foyer.membres.filter((m) => m.cle !== cleMembre) },
    }));

  return (
    <div className="space-y-5">
      <ChampListe
        libelle="Votre situation"
        facultatif
        valeur={f.situationMatrimoniale}
        onChange={(v) => maj((x) => ({ ...x, foyer: { ...x.foyer, situationMatrimoniale: v } }))}
        options={options(SITUATIONS_MATRIMONIALES, LIBELLES_SITUATION_MATRIMONIALE)}
      />
      <section aria-labelledby="titre-membres" className="space-y-3">
        <h3 id="titre-membres" className="text-base font-medium">
          Les personnes qui vivent avec vous
        </h3>
        <p className="text-sm text-muted-foreground">Si vous vivez seul·e, passez simplement à la suite.</p>
        {f.membres.map((m, index) => (
          <fieldset key={m.cle} className="space-y-4 rounded-lg border p-3">
            <legend className="px-1 text-base font-medium">Personne {index + 1}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <ChampTexte
                libelle="Prénom"
                valeur={m.prenom}
                onChange={(v) => setMembre(m.cle, { prenom: v })}
                erreur={erreurs[`foyer.membres.${index}.prenom`]}
                maxLength={200}
              />
              <ChampTexte
                libelle="Nom"
                facultatif
                valeur={m.nom}
                onChange={(v) => setMembre(m.cle, { nom: v })}
                erreur={erreurs[`foyer.membres.${index}.nom`]}
                maxLength={200}
              />
            </div>
            <ChampListe
              libelle="Qui est cette personne pour vous ?"
              valeur={m.lien}
              onChange={(v) => setMembre(m.cle, { lien: v })}
              options={options(LIENS_FOYER, LIBELLES_LIEN_FOYER)}
              erreur={erreurs[`foyer.membres.${index}.lien`]}
            />
            <ChampTexte
              libelle="Date de naissance"
              facultatif
              type="date"
              max={dateCivileAujourdhui()}
              valeur={m.dateNaissance}
              onChange={(v) => setMembre(m.cle, { dateNaissance: v })}
              erreur={erreurs[`foyer.membres.${index}.dateNaissance`]}
            />
            <CaseACocher
              libelle="Cette personne est à ma charge"
              coche={m.aCharge}
              onChange={(v) => setMembre(m.cle, { aCharge: v })}
            />
            <Button
              type="button"
              variant="ghost"
              className="h-11 text-destructive"
              onClick={() => retirer(m.cle)}
            >
              <Trash2Icon aria-hidden />
              Retirer la personne {index + 1}
            </Button>
          </fieldset>
        ))}
        {f.membres.length < MAX_MEMBRES && (
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full text-base sm:w-auto"
            onClick={ajouter}
          >
            <PlusIcon aria-hidden />
            Ajouter une personne
          </Button>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Besoins
// ---------------------------------------------------------------------------

export function EtapeBesoins({
  b,
  maj,
  erreurs,
  domainesProposes,
}: PropsEtape & { domainesProposes: readonly Domaine[] }) {
  const zones = zonesPourDomaines(b.besoins.domaines.filter((d) => domainesProposes.includes(d)));
  const setZone = (z: DomaineEvaluation, modif: Partial<BesoinBrouillon>) =>
    maj((x) => {
      const actuel = x.besoins.parZone[z] ?? { besoins: [], precisions: '', niveau: '' };
      return {
        ...x,
        besoins: { ...x.besoins, parZone: { ...x.besoins.parZone, [z]: { ...actuel, ...modif } } },
      };
    });
  const tresPresse = zones.some((z) => b.besoins.parZone[z]?.niveau === 'eleve');

  return (
    <div className="space-y-6">
      <ChoixMultiples
        legende="Pour quoi aimeriez-vous de l’aide ?"
        aide="Vous pouvez en choisir plusieurs."
        colonnes={1}
        valeurs={b.besoins.domaines.filter((d) => domainesProposes.includes(d))}
        onChange={(v) => maj((x) => ({ ...x, besoins: { ...x.besoins, domaines: v } }))}
        options={domainesProposes.map((d) => ({
          valeur: d,
          libelle: DESCRIPTIONS_DOMAINE[d].titre,
          description: DESCRIPTIONS_DOMAINE[d].description,
        }))}
        erreur={erreurs['besoins.domaines']}
      />
      {zones.map((z) => {
        const saisie = b.besoins.parZone[z] ?? { besoins: [], precisions: '', niveau: '' };
        return (
          <section key={z} aria-labelledby={`zone-${z}`} className="space-y-4 rounded-lg border p-3">
            <h3 id={`zone-${z}`} className="text-lg font-semibold">
              {TITRES_ZONE[z]}
            </h3>
            <ChoixMultiples
              legende="Ce qui vous concerne"
              colonnes={1}
              valeurs={saisie.besoins}
              onChange={(v) => setZone(z, { besoins: v })}
              options={BESOINS_SUGGERES[z].map((s) => ({ valeur: s, libelle: s }))}
            />
            <ChampTexte
              libelle="Vous pouvez préciser"
              facultatif
              multiligne
              maxLength={2000}
              valeur={saisie.precisions}
              onChange={(v) => setZone(z, { precisions: v })}
              erreur={erreurs[`besoins.parZone.${z}.precisions`]}
            />
            <ChoixUnique
              legende="Est-ce pressé ?"
              facultatif
              colonnes={3}
              valeur={saisie.niveau}
              onChange={(v) => setZone(z, { niveau: v })}
              options={CHOIX_PRESSION}
            />
          </section>
        );
      })}
      {tresPresse && (
        <RessourcesUrgence
          titre="Si c’est une urgence"
          intro="Votre demande sera lue dès que possible, mais pas immédiatement. En cas de danger, appelez tout de suite."
        />
      )}
      <ChampTexte
        libelle="Autre chose à nous dire ?"
        facultatif
        multiligne
        maxLength={5000}
        valeur={b.besoins.message}
        onChange={(v) => maj((x) => ({ ...x, besoins: { ...x.besoins, message: v } }))}
        erreur={erreurs['besoins.message']}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Documents (facultatif)
// ---------------------------------------------------------------------------

export function EtapePieces({ b, maj }: PropsEtape) {
  const [categorie, setCategorie] = useState<CategorieDocument | ''>('');
  const [nom, setNom] = useState('');
  const retirer = (clePiece: string) =>
    maj((x) => ({ ...x, pieces: x.pieces.filter((p) => p.cle !== clePiece) }));
  const ajouter = (fichier: File) => {
    if (!categorie) return;
    maj((x) => ({
      ...x,
      pieces: [
        ...x.pieces,
        { cle: cle(), categorie, nom: nom.trim() || libelleCategoriePortail(categorie), fichier },
      ],
    }));
    setCategorie('');
    setNom('');
  };

  return (
    <div className="space-y-5">
      <p className="text-base">
        Si vous les avez sous la main, vous pouvez joindre quelques documents (pièce d’identité, preuve de
        revenus…). Ce n’est pas obligatoire : vous pourrez aussi les envoyer plus tard.
      </p>
      {b.pieces.length > 0 && (
        <ul className="space-y-2" aria-label="Documents ajoutés">
          {b.pieces.map((p) => (
            <li key={p.cle} className="flex items-start gap-3 rounded-lg border p-3">
              <FileIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{p.nom}</p>
                <p className="text-sm text-muted-foreground">
                  {libelleCategoriePortail(p.categorie)} · {tailleLisible(p.fichier.size)}
                </p>
              </div>
              <Button type="button" variant="ghost" className="h-11" onClick={() => retirer(p.cle)}>
                <Trash2Icon aria-hidden />
                <span className="sr-only sm:not-sr-only">Retirer</span>
                <span className="sr-only"> {p.nom}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {b.pieces.length < MAX_PIECES ? (
        <fieldset className="space-y-4 rounded-lg border p-3">
          <legend className="px-1 text-base font-medium">Ajouter un document</legend>
          <ChampListe
            libelle="Type de document"
            valeur={categorie}
            onChange={setCategorie}
            options={CATEGORIES_PORTAIL.map((c) => ({ valeur: c.valeur, libelle: c.libelle }))}
          />
          <ChampTexte libelle="Nom du document" facultatif valeur={nom} onChange={setNom} maxLength={200} />
          {!categorie && (
            <p className="text-sm text-muted-foreground">Choisissez d’abord le type de document.</p>
          )}
          <SelecteurFichier onFichier={ajouter} desactive={!categorie} />
        </fieldset>
      ) : (
        <p className="text-sm text-muted-foreground">
          Vous avez ajouté {MAX_PIECES} documents. Vous pourrez en envoyer d’autres plus tard.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. Consentement
// ---------------------------------------------------------------------------

export function EtapeConsentement({
  b,
  maj,
  erreurs,
  mentions,
  version,
}: PropsEtape & { mentions: string; version: string }) {
  const c = b.consentement;
  const set = (modif: Partial<BrouillonPreDemande['consentement']>) =>
    maj((x) => ({ ...x, consentement: { ...x.consentement, ...modif } }));
  return (
    <div className="space-y-5">
      <p className="text-base">
        Pour vous aider, notre équipe doit garder certaines informations sur vous. Voici comment elles sont
        utilisées et protégées. Prenez le temps de lire.
      </p>
      <section
        aria-label="Texte de l’accord"
        tabIndex={0}
        className="max-h-72 overflow-y-auto rounded-lg border bg-muted/30 p-3 text-base whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-ring"
      >
        {mentions}
        <p className="mt-3 text-xs text-muted-foreground">Version {version}</p>
      </section>
      <CaseACocher
        libelle="J’ai lu ce texte et je donne mon accord"
        coche={c.lu}
        onChange={(v) => set({ lu: v })}
        erreur={erreurs['consentement.lu']}
      />
      <fieldset className="space-y-3">
        <legend className="text-base font-medium">Vos choix de partage</legend>
        <CaseACocher
          libelle="Les membres de l’équipe qui m’accompagnent peuvent consulter mon dossier"
          description="Sinon, seule la personne qui suit votre dossier le consultera."
          coche={c.partageEquipe}
          onChange={(v) => set({ partageEquipe: v })}
        />
        <CaseACocher
          libelle="Mes informations utiles peuvent être transmises aux organismes partenaires vers qui l’on m’oriente"
          description="Vous pourrez changer d’avis à tout moment."
          coche={c.partagePartenaires}
          onChange={(v) => set({ partagePartenaires: v })}
        />
      </fieldset>
      <ChampTexte
        libelle="Votre nom complet"
        aide="Écrire votre nom vaut signature."
        valeur={c.signataire}
        onChange={(v) => set({ signataire: v })}
        erreur={erreurs['consentement.signataire']}
        autoComplete="name"
        maxLength={200}
      />
      <ChampSignature
        libelle="Votre signature (facultatif)"
        aide="Signez avec le doigt si vous le souhaitez. Si ce n’est pas possible, votre nom écrit ci-dessus suffit."
        valeur={c.signature}
        onChange={(v) => set({ signature: v })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Erreurs : résumé en tête d'étape
// ---------------------------------------------------------------------------

export function ResumeErreurs({ erreurs }: { erreurs: Erreurs }) {
  const messages = [...new Set(Object.values(erreurs))];
  if (messages.length === 0) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>Quelques réponses sont à vérifier</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-5">
          {messages.slice(0, 6).map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
