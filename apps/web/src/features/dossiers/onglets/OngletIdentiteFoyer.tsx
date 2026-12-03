'use client';

import {
  calculerAge,
  LIBELLES_GENRE,
  LIBELLES_LIEN_FOYER,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_ROLE_CONTACT,
  LIBELLES_SITUATION_MATRIMONIALE,
  LIBELLES_TYPE_TELEPHONE,
  type AvecId,
  type ContactDossier,
  type DossierAvecId,
  type MembreFoyer,
} from '@diane/shared';
import { MailIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { useConfirmation } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formaterDate } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import {
  BandeauFige,
  EtatListe,
  IndicateurAttente,
  Info,
  LienTelephone,
  ListeInfos,
  Section,
} from '../fiche/composants';
import { DialogueContact, DialogueFoyer } from '../fiche/DialoguesSousDocuments';
import { DialogueIdentite } from '../fiche/DialogueIdentite';
import { supprimerSousDocument } from '../fiche/donnees';
import { useDroitsFiche, type DroitsFiche } from '../fiche/droits';
import { SectionEquipe } from '../fiche/SectionEquipe';

/** Onglet « Identité et foyer » : état civil, coordonnées, foyer, contacts, équipe. */
export function OngletIdentiteFoyer({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const editable = droits.modifierBase && !droits.fige && !!droits.uid;
  const [identiteOuverte, setIdentiteOuverte] = useState(false);

  return (
    <div className="space-y-4">
      {droits.fige && droits.modifierBase && <BandeauFige />}
      <SectionIdentite dossier={dossier} editable={editable} ouvrir={() => setIdentiteOuverte(true)} />
      <SectionFoyer dossier={dossier} droits={droits} editable={editable} />
      <SectionContacts dossier={dossier} droits={droits} editable={editable} />
      <SectionEquipe dossier={dossier} droits={droits} />
      {editable && droits.uid && (
        <DialogueIdentite
          dossier={dossier}
          uid={droits.uid}
          ouvert={identiteOuverte}
          surChangementOuvert={setIdentiteOuverte}
        />
      )}
    </div>
  );
}

function SectionIdentite({
  dossier,
  editable,
  ouvrir,
}: {
  dossier: DossierAvecId;
  editable: boolean;
  ouvrir: () => void;
}) {
  const { identite: i, coordonnees: c } = dossier;
  const age = calculerAge(i.dateNaissance);
  const adresse = c.adresse
    ? [
        c.adresse.ligne1,
        c.adresse.ligne2,
        `${c.adresse.ville} (${c.adresse.province}) ${c.adresse.codePostal}`,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  return (
    <Section
      id="identite"
      titre="Identité et coordonnées"
      actions={
        editable && (
          <Button variant="outline" className="min-h-11 md:min-h-8" onClick={ouvrir}>
            <PencilIcon aria-hidden />
            Modifier
          </Button>
        )
      }
    >
      <ListeInfos>
        <Info libelle="Prénom et nom">
          {i.prenom} {i.nom}
        </Info>
        <Info libelle="Nom d’usage">{i.nomUsage}</Info>
        <Info libelle="Date de naissance">
          {i.dateNaissance
            ? `${formaterDate(i.dateNaissance)}${age !== null ? ` (${age} ans)` : ''}`
            : undefined}
        </Info>
        <Info libelle="Lieu de naissance">{i.lieuNaissance}</Info>
        <Info libelle="Genre">{i.genre ? LIBELLES_GENRE[i.genre] : undefined}</Info>
        <Info libelle="Situation matrimoniale">
          {dossier.situationMatrimoniale
            ? LIBELLES_SITUATION_MATRIMONIALE[dossier.situationMatrimoniale]
            : undefined}
        </Info>
        <Info libelle="Langues parlées">{i.langues.join(', ')}</Info>
        <Info libelle="Interprétariat">
          {i.interpretariat
            ? `Requis${i.langueInterpretariat ? ` (${i.langueInterpretariat})` : ''}`
            : 'Non requis'}
        </Info>
        <Info libelle="Téléphones" large>
          {c.telephones.length > 0 && (
            <ul className="flex flex-col">
              {c.telephones.map((t) => (
                <li key={`${t.numero}-${t.type}`} className="flex flex-wrap items-center gap-x-2">
                  <LienTelephone numero={t.numero} />
                  <span className="text-muted-foreground text-xs">
                    {LIBELLES_TYPE_TELEPHONE[t.type]}
                    {t.principal ? ' · principal' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Info>
        <Info libelle="Courriel">
          {c.courriel && (
            <a
              href={`mailto:${c.courriel}`}
              className="text-primary inline-flex min-h-11 items-center gap-2 md:min-h-8"
            >
              <MailIcon aria-hidden className="size-4" />
              {c.courriel}
            </a>
          )}
        </Info>
        <Info libelle="Moyen de contact préféré">
          {c.preferenceContact ? LIBELLES_PREFERENCE_CONTACT[c.preferenceContact] : undefined}
        </Info>
        <Info libelle="Adresse" large>
          {c.sansDomicileFixe ? 'Sans domicile fixe' : adresse}
        </Info>
        {c.sansDomicileFixe && (
          <Info libelle="Adresse de domiciliation" large>
            {c.adresseDomiciliation}
          </Info>
        )}
      </ListeInfos>
    </Section>
  );
}

function BoutonsLigne({
  libelle,
  modifier,
  supprimer,
}: {
  libelle: string;
  modifier: () => void;
  supprimer: () => void;
}) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-8"
        onClick={modifier}
        aria-label={`Modifier ${libelle}`}
      >
        <PencilIcon aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-8"
        onClick={supprimer}
        aria-label={`Supprimer ${libelle}`}
      >
        <Trash2Icon aria-hidden />
      </Button>
    </div>
  );
}

function SectionFoyer({
  dossier,
  droits,
  editable,
}: {
  dossier: DossierAvecId;
  droits: DroitsFiche;
  editable: boolean;
}) {
  const confirmer = useConfirmation();
  const requete = useMemo(() => refs.foyer(dossier.id), [dossier.id]);
  const etat = useCollection(requete);
  const [edition, setEdition] = useState<{ element: AvecId<MembreFoyer> | null } | null>(null);
  const membres = useMemo(
    () => [...etat.donnees].sort((a, b) => (a.dateNaissance ?? '').localeCompare(b.dateNaissance ?? '')),
    [etat.donnees],
  );

  const supprimer = async (m: AvecId<MembreFoyer>) => {
    const ok = await confirmer({
      titre: 'Retirer ce membre du foyer ?',
      description: `${m.prenom} ${m.nom ?? ''}`.trim() + ' sera retiré·e de la composition du foyer.',
      libelleConfirmer: 'Retirer',
      destructif: true,
    });
    if (!ok) return;
    supprimerSousDocument({
      ref: refs.membreFoyer(dossier.id, m.id),
      dossierId: dossier.id,
      typeCible: 'foyer',
      messageErreur: 'Le membre du foyer n’a pas pu être retiré.',
    });
    toast.success('Membre du foyer retiré');
  };

  return (
    <Section
      id="foyer"
      titre="Composition du foyer"
      description={<IndicateurAttente actif={etat.ecrituresEnAttente} />}
      actions={
        editable && (
          <Button
            variant="outline"
            className="min-h-11 md:min-h-8"
            onClick={() => setEdition({ element: null })}
          >
            <PlusIcon aria-hidden />
            Ajouter
          </Button>
        )
      }
    >
      <EtatListe etat={etat} vide="Aucune autre personne déclarée dans le foyer.">
        <ul className="divide-y">
          {membres.map((m) => {
            const age = calculerAge(m.dateNaissance);
            const nom = `${m.prenom} ${m.nom ?? ''}`.trim();
            return (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{nom}</p>
                  <p className="text-muted-foreground">
                    {LIBELLES_LIEN_FOYER[m.lien]}
                    {age !== null && ` · ${age} ans`}
                    {m.aCharge && ' · à charge'}
                  </p>
                  {m.notes && <p className="mt-1 break-words whitespace-pre-line">{m.notes}</p>}
                </div>
                {editable && (
                  <BoutonsLigne
                    libelle={nom}
                    modifier={() => setEdition({ element: m })}
                    supprimer={() => void supprimer(m)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </EtatListe>
      {droits.uid && edition && (
        <DialogueFoyer
          dossierId={dossier.id}
          uid={droits.uid}
          element={edition.element}
          ouvert
          surChangementOuvert={(o) => !o && setEdition(null)}
        />
      )}
    </Section>
  );
}

function SectionContacts({
  dossier,
  droits,
  editable,
}: {
  dossier: DossierAvecId;
  droits: DroitsFiche;
  editable: boolean;
}) {
  const confirmer = useConfirmation();
  const requete = useMemo(() => refs.contacts(dossier.id), [dossier.id]);
  const etat = useCollection(requete);
  const [edition, setEdition] = useState<{ element: AvecId<ContactDossier> | null } | null>(null);
  const contacts = useMemo(
    () =>
      [...etat.donnees].sort(
        (a, b) =>
          Number(b.role === 'urgence') - Number(a.role === 'urgence') || a.nom.localeCompare(b.nom, 'fr-CA'),
      ),
    [etat.donnees],
  );

  const supprimer = async (contact: AvecId<ContactDossier>) => {
    const ok = await confirmer({
      titre: 'Supprimer ce contact ?',
      description: 'Le contact sera retiré du dossier.',
      libelleConfirmer: 'Supprimer',
      destructif: true,
    });
    if (!ok) return;
    supprimerSousDocument({
      ref: refs.contact(dossier.id, contact.id),
      dossierId: dossier.id,
      typeCible: 'contact',
      messageErreur: 'Le contact n’a pas pu être supprimé.',
    });
    toast.success('Contact supprimé');
  };

  return (
    <Section
      id="contacts"
      titre="Contacts et personnes ressources"
      description={<IndicateurAttente actif={etat.ecrituresEnAttente} />}
      actions={
        editable && (
          <Button
            variant="outline"
            className="min-h-11 md:min-h-8"
            onClick={() => setEdition({ element: null })}
          >
            <PlusIcon aria-hidden />
            Ajouter
          </Button>
        )
      }
    >
      <EtatListe etat={etat} vide="Aucun contact. Ajoutez au moins une personne à prévenir en cas d’urgence.">
        <ul className="divide-y">
          {contacts.map((contact) => {
            const nom = `${contact.prenom ?? ''} ${contact.nom}`.trim();
            return (
              <li key={contact.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {nom}
                    <Badge variant={contact.role === 'urgence' ? 'destructive' : 'secondary'}>
                      {LIBELLES_ROLE_CONTACT[contact.role]}
                    </Badge>
                  </p>
                  <p className="text-muted-foreground">{contact.lien}</p>
                  <div className="flex flex-wrap gap-x-4">
                    {contact.telephone && <LienTelephone numero={contact.telephone} libelle={nom} />}
                    {contact.courriel && (
                      <a
                        href={`mailto:${contact.courriel}`}
                        className="text-primary inline-flex min-h-11 items-center gap-2 md:min-h-8"
                      >
                        <MailIcon aria-hidden className="size-4" />
                        {contact.courriel}
                      </a>
                    )}
                  </div>
                  {contact.notes && <p className="mt-1 break-words whitespace-pre-line">{contact.notes}</p>}
                </div>
                {editable && (
                  <BoutonsLigne
                    libelle={nom}
                    modifier={() => setEdition({ element: contact })}
                    supprimer={() => void supprimer(contact)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </EtatListe>
      {droits.uid && edition && (
        <DialogueContact
          dossierId={dossier.id}
          uid={droits.uid}
          element={edition.element}
          ouvert
          surChangementOuvert={(o) => !o && setEdition(null)}
        />
      )}
    </Section>
  );
}
