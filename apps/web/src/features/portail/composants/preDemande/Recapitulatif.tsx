'use client';

import {
  LIBELLES_GENRE,
  LIBELLES_LIEN_FOYER,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_SITUATION_MATRIMONIALE,
  type Domaine,
} from '@diane/shared';
import { PencilIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { formaterDate } from '@/lib/dates';

import { libelleCategoriePortail } from '../../logique/documents';
import {
  CHOIX_PRESSION,
  DESCRIPTIONS_DOMAINE,
  TITRES_ZONE,
  zonesPourDomaines,
  type BrouillonPreDemande,
  type IdEtape,
} from '../../logique/preDemande';

function Bloc({
  titre,
  etape,
  aller,
  children,
}: {
  titre: string;
  etape: IdEtape;
  aller: (e: IdEtape) => void;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2 rounded-lg border p-3" aria-label={titre}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{titre}</h3>
        <Button type="button" variant="outline" className="h-11" onClick={() => aller(etape)}>
          <PencilIcon aria-hidden />
          Modifier<span className="sr-only"> : {titre}</span>
        </Button>
      </div>
      <dl className="grid gap-2 text-base">{children}</dl>
    </section>
  );
}

function Ligne({ libelle, valeur }: { libelle: string; valeur: ReactNode }) {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{libelle}</dt>
      <dd className="break-words">{valeur}</dd>
    </div>
  );
}

/** Relecture de la demande avant envoi, avec un bouton « Modifier » par section. */
export function Recapitulatif({
  b,
  aller,
  domainesProposes,
  avecPieces,
}: {
  b: BrouillonPreDemande;
  aller: (e: IdEtape) => void;
  domainesProposes: readonly Domaine[];
  avecPieces: boolean;
}) {
  const i = b.identite;
  const c = b.coordonnees;
  const domaines = b.besoins.domaines.filter((d) => domainesProposes.includes(d));
  const adresse = c.sansDomicileFixe
    ? `Pas d’adresse fixe${c.adresseDomiciliation.trim() ? ` — courrier : ${c.adresseDomiciliation.trim()}` : ''}`
    : [c.adresse.ligne1, c.adresse.ligne2, c.adresse.ville, c.adresse.codePostal]
        .filter((x) => x.trim())
        .join(', ');
  const langues = [
    ...i.langues,
    ...i.autreLangue
      .split(/[,;]/)
      .map((l) => l.trim())
      .filter(Boolean),
  ].join(', ');

  return (
    <div className="space-y-4">
      <Bloc titre="Vous" etape="identite" aller={aller}>
        <Ligne libelle="Nom" valeur={`${i.prenom} ${i.nom}`.trim()} />
        <Ligne libelle="Autre nom" valeur={i.nomUsage.trim()} />
        <Ligne libelle="Date de naissance" valeur={i.dateNaissance ? formaterDate(i.dateNaissance) : ''} />
        <Ligne libelle="Vous êtes" valeur={i.genre ? LIBELLES_GENRE[i.genre] : ''} />
        <Ligne libelle="Langues" valeur={langues} />
        <Ligne
          libelle="Interprète"
          valeur={
            i.interpretariat
              ? `Oui${i.langueInterpretariat.trim() ? ` (${i.langueInterpretariat.trim()})` : ''}`
              : ''
          }
        />
      </Bloc>
      <Bloc titre="Vous joindre" etape="coordonnees" aller={aller}>
        <Ligne libelle="Téléphone" valeur={c.telephone.trim()} />
        <Ligne libelle="Courriel" valeur={c.courriel.trim()} />
        <Ligne
          libelle="Préférence"
          valeur={c.preferenceContact ? LIBELLES_PREFERENCE_CONTACT[c.preferenceContact] : ''}
        />
        <Ligne libelle="Adresse" valeur={adresse} />
      </Bloc>
      <Bloc titre="Votre foyer" etape="foyer" aller={aller}>
        <Ligne
          libelle="Situation"
          valeur={
            b.foyer.situationMatrimoniale
              ? LIBELLES_SITUATION_MATRIMONIALE[b.foyer.situationMatrimoniale]
              : ''
          }
        />
        <Ligne
          libelle="Personnes avec vous"
          valeur={
            b.foyer.membres.length === 0
              ? 'Aucune'
              : b.foyer.membres
                  .map(
                    (m) =>
                      `${m.prenom.trim()}${m.lien ? ` (${LIBELLES_LIEN_FOYER[m.lien].toLowerCase()})` : ''}`,
                  )
                  .join(', ')
          }
        />
      </Bloc>
      <Bloc titre="Vos besoins" etape="besoins" aller={aller}>
        <Ligne
          libelle="Aide demandée"
          valeur={domaines.map((d) => DESCRIPTIONS_DOMAINE[d].titre).join(', ')}
        />
        {zonesPourDomaines(domaines).map((z) => {
          const s = b.besoins.parZone[z];
          if (!s) return null;
          const niveau = CHOIX_PRESSION.find((x) => x.valeur === s.niveau)?.libelle;
          const texte = [...s.besoins, s.precisions.trim(), niveau ?? ''].filter(Boolean).join(' · ');
          return <Ligne key={z} libelle={TITRES_ZONE[z]} valeur={texte} />;
        })}
        <Ligne libelle="Message" valeur={b.besoins.message.trim()} />
      </Bloc>
      {avecPieces && (
        <Bloc titre="Vos documents" etape="pieces" aller={aller}>
          <Ligne
            libelle="Documents joints"
            valeur={
              b.pieces.length === 0
                ? 'Aucun pour le moment'
                : b.pieces.map((p) => `${p.nom} (${libelleCategoriePortail(p.categorie)})`).join(', ')
            }
          />
        </Bloc>
      )}
      <Bloc titre="Votre accord" etape="consentement" aller={aller}>
        <Ligne libelle="Accord" valeur={b.consentement.lu ? 'Donné' : 'Pas encore donné'} />
        <Ligne libelle="Partage avec l’équipe" valeur={b.consentement.partageEquipe ? 'Oui' : 'Non'} />
        <Ligne
          libelle="Partage avec les partenaires"
          valeur={b.consentement.partagePartenaires ? 'Oui' : 'Non'}
        />
        <Ligne libelle="Nom" valeur={b.consentement.signataire.trim()} />
        <Ligne libelle="Signature" valeur={b.consentement.signature ? 'Ajoutée' : ''} />
      </Bloc>
    </div>
  );
}
