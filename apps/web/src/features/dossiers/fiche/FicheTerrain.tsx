'use client';

import { calculerAge, LIBELLES_TYPE_TELEPHONE, nomComplet, type DossierAvecId } from '@diane/shared';
import { useMemo, useState } from 'react';

import { BadgeUrgence, nomMembre, useMembresEquipe } from '@/components/commun';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { BadgeConsentement, EtatListe, Info, LienTelephone, ListeInfos } from './composants';
import { alertesDossier } from './logique';

/**
 * Fiche synthétique de terrain (consultable hors ligne si le dossier est pré-chargé) : appel direct
 * des numéros, contacts d'urgence, adresse, besoin d'interprétariat et alertes.
 */
export function FicheTerrain({
  dossier,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  return (
    <Sheet open={ouvert} onOpenChange={surChangementOuvert}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Fiche de terrain</SheetTitle>
          <SheetDescription>
            {nomComplet(dossier.identite)} · {dossier.numero}
          </SheetDescription>
        </SheetHeader>
        {ouvert && <ContenuFicheTerrain dossier={dossier} />}
      </SheetContent>
    </Sheet>
  );
}

function ContenuFicheTerrain({ dossier }: { dossier: DossierAvecId }) {
  const { config } = useAuth();
  const { parUid } = useMembresEquipe({ actif: true });
  const [maintenant] = useState(() => Date.now());
  const requete = useMemo(() => refs.contacts(dossier.id), [dossier.id]);
  const contacts = useCollection(requete);
  const urgence = useMemo(
    () =>
      [...contacts.donnees].sort(
        (a, b) =>
          Number(b.role === 'urgence') - Number(a.role === 'urgence') || a.nom.localeCompare(b.nom, 'fr-CA'),
      ),
    [contacts.donnees],
  );
  const { identite: i, coordonnees: c } = dossier;
  const age = calculerAge(i.dateNaissance);
  const referent = dossier.referentId ? parUid.get(dossier.referentId) : undefined;
  const alertes = alertesDossier({
    statut: dossier.statut,
    urgenceGlobale: dossier.urgenceGlobale,
    consentement: dossier.consentement,
    dernierContactLe: dossier.dernierContactLe,
    ouvertLe: dossier.ouvertLe,
    creeLe: dossier.creeLe,
    conservationJusquau: dossier.conservationJusquau,
    maintenant,
    aujourdhui: dateCivileAujourdhui(),
    inactiviteJours: config.securite.inactiviteAlerteJours,
    alerteExpirationJours: config.securite.alerteExpirationJours,
  });

  return (
    <div className="space-y-5 px-4 pb-6 text-sm">
      {alertes.length > 0 && (
        <section aria-labelledby="terrain-alertes" className="space-y-1">
          <h3 id="terrain-alertes" className="font-semibold">
            Alertes
          </h3>
          <ul className="list-disc space-y-1 pl-5">
            {alertes.map((a) => (
              <li
                key={a.cle}
                className={a.niveau === 'critique' ? 'text-destructive font-medium' : undefined}
              >
                {a.titre}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="terrain-personne" className="space-y-2">
        <h3 id="terrain-personne" className="font-semibold">
          Personne
        </h3>
        <ListeInfos className="sm:grid-cols-1">
          <Info libelle="Âge">{age !== null ? `${age} ans` : undefined}</Info>
          <Info libelle="Langues">{i.langues.join(', ')}</Info>
          <Info libelle="Interprétariat">
            {i.interpretariat ? (
              <strong>Requis{i.langueInterpretariat ? ` — ${i.langueInterpretariat}` : ''}</strong>
            ) : (
              'Non requis'
            )}
          </Info>
          <Info libelle="Urgence globale">
            <BadgeUrgence urgence={dossier.urgenceGlobale} />
          </Info>
          <Info libelle="Consentement">
            <BadgeConsentement resume={dossier.consentement} />
          </Info>
          <Info libelle="Référent·e">{referent ? nomMembre(referent) : undefined}</Info>
        </ListeInfos>
      </section>

      <section aria-labelledby="terrain-joindre" className="space-y-2">
        <h3 id="terrain-joindre" className="font-semibold">
          Joindre la personne
        </h3>
        {c.telephones.length === 0 ? (
          <p className="text-muted-foreground">Aucun numéro.</p>
        ) : (
          <ul>
            {c.telephones.map((t) => (
              <li key={`${t.numero}-${t.type}`} className="flex flex-wrap items-center gap-x-2">
                <LienTelephone numero={t.numero} libelle={i.prenom} />
                <span className="text-muted-foreground text-xs">{LIBELLES_TYPE_TELEPHONE[t.type]}</span>
              </li>
            ))}
          </ul>
        )}
        <ListeInfos className="sm:grid-cols-1">
          <Info libelle="Adresse">
            {c.sansDomicileFixe
              ? `Sans domicile fixe${c.adresseDomiciliation ? ` — domiciliation : ${c.adresseDomiciliation}` : ''}`
              : c.adresse
                ? `${c.adresse.ligne1}${c.adresse.ligne2 ? `, ${c.adresse.ligne2}` : ''}, ${c.adresse.ville} ${c.adresse.codePostal}`
                : undefined}
          </Info>
        </ListeInfos>
      </section>

      <section aria-labelledby="terrain-contacts" className="space-y-2">
        <h3 id="terrain-contacts" className="font-semibold">
          Contacts d’urgence et proches
        </h3>
        <EtatListe etat={{ ...contacts, donnees: urgence }} vide="Aucun contact enregistré.">
          <ul className="divide-y">
            {urgence.map((p) => {
              const nom = `${p.prenom ?? ''} ${p.nom}`.trim();
              return (
                <li key={p.id} className="py-2">
                  <p className="font-medium">
                    {nom} <span className="text-muted-foreground font-normal">({p.lien})</span>
                    {p.role === 'urgence' && <span className="text-destructive ml-1 text-xs">· urgence</span>}
                  </p>
                  {p.telephone ? (
                    <LienTelephone numero={p.telephone} libelle={nom} />
                  ) : (
                    <p className="text-muted-foreground">Aucun numéro.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </EtatListe>
      </section>
    </div>
  );
}
