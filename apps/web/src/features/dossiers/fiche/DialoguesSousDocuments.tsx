'use client';

/** Création / modification des contacts, membres du foyer et entrées d'historique. */
import {
  LIBELLES_LIEN_FOYER,
  LIBELLES_ROLE_CONTACT,
  LIBELLES_STATUT_HISTORIQUE,
  LIBELLES_TYPE_HISTORIQUE,
  type AvecId,
  type ContactDossier,
  type Historique,
  type MembreFoyer,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Form } from '@/components/ui/form';
import { dateCivileAujourdhui } from '@/lib/dates';
import { refs } from '@/lib/firestore';

import { ChampCase, ChampDateCivile, ChampSelection, ChampTexte, ChampZoneTexte } from './champs';
import { enregistrerSousDocument } from './donnees';
import {
  CHAMPS_FACULTATIFS_CONTACT,
  CHAMPS_FACULTATIFS_FOYER,
  CHAMPS_FACULTATIFS_HISTORIQUE,
  donneesContact,
  donneesFoyer,
  donneesHistorique,
  formulaireContactSchema,
  formulaireFoyerSchema,
  formulaireHistoriqueSchema,
  valeursContact,
  valeursFoyer,
  valeursHistorique,
  type ValeursContact,
  type ValeursFoyer,
  type ValeursHistorique,
} from './formulaires';

interface PropsDialogue<T> {
  dossierId: string;
  uid: string;
  /** Élément modifié ; `null` pour une création. */
  element: AvecId<T> | null;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}

function Cadre({
  titre,
  description,
  ouvert,
  surChangementOuvert,
  children,
}: {
  titre: string;
  description?: string;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{titre}</DialogTitle>
          <DialogDescription>
            {description ?? 'Les champs marqués d’un astérisque sont obligatoires.'}
          </DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Pied({ fermer }: { fermer: () => void }) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
        Annuler
      </Button>
      <Button type="submit" className="min-h-11 md:min-h-9">
        Enregistrer
      </Button>
    </DialogFooter>
  );
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export function DialogueContact(props: PropsDialogue<ContactDossier>) {
  return (
    <Cadre
      titre={props.element ? 'Modifier le contact' : 'Nouveau contact'}
      ouvert={props.ouvert}
      surChangementOuvert={props.surChangementOuvert}
    >
      <FormulaireContact {...props} fermer={() => props.surChangementOuvert(false)} />
    </Cadre>
  );
}

function FormulaireContact({
  dossierId,
  uid,
  element,
  fermer,
}: PropsDialogue<ContactDossier> & { fermer: () => void }) {
  const form = useForm<ValeursContact>({
    resolver: zodResolver(formulaireContactSchema),
    defaultValues: valeursContact(element ?? undefined),
  });
  const enregistrer = (v: ValeursContact) => {
    enregistrerSousDocument<ContactDossier>({
      collection: refs.contacts(dossierId),
      document: (id) => refs.contact(dossierId, id),
      id: element?.id,
      donnees: donneesContact(formulaireContactSchema.parse(v)),
      facultatifs: CHAMPS_FACULTATIFS_CONTACT,
      uid,
      dossierId,
      typeCible: 'contact',
      messageErreur: 'Le contact n’a pas pu être enregistré.',
    });
    toast.success(element ? 'Contact modifié' : 'Contact ajouté');
    fermer();
  };
  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="grid gap-4 sm:grid-cols-2">
        <ChampTexte control={c} name="prenom" libelle="Prénom" autoComplete="off" />
        <ChampTexte control={c} name="nom" libelle="Nom *" autoComplete="off" />
        <ChampTexte
          control={c}
          name="lien"
          libelle="Lien avec la personne *"
          placeholder="Ex. : sœur, voisin"
        />
        <ChampSelection control={c} name="role" libelle="Rôle *" options={LIBELLES_ROLE_CONTACT} />
        <ChampTexte
          control={c}
          name="telephone"
          libelle="Téléphone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
        />
        <ChampTexte
          control={c}
          name="courriel"
          libelle="Courriel"
          type="email"
          inputMode="email"
          autoComplete="off"
        />
        <ChampZoneTexte control={c} name="notes" libelle="Notes" maxLength={2000} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Pied fermer={fermer} />
        </div>
      </form>
    </Form>
  );
}

// ---------------------------------------------------------------------------
// Foyer
// ---------------------------------------------------------------------------

export function DialogueFoyer(props: PropsDialogue<MembreFoyer>) {
  return (
    <Cadre
      titre={props.element ? 'Modifier le membre du foyer' : 'Nouveau membre du foyer'}
      ouvert={props.ouvert}
      surChangementOuvert={props.surChangementOuvert}
    >
      <FormulaireFoyer {...props} fermer={() => props.surChangementOuvert(false)} />
    </Cadre>
  );
}

function FormulaireFoyer({
  dossierId,
  uid,
  element,
  fermer,
}: PropsDialogue<MembreFoyer> & { fermer: () => void }) {
  const form = useForm<ValeursFoyer>({
    resolver: zodResolver(formulaireFoyerSchema),
    defaultValues: valeursFoyer(element ?? undefined),
  });
  const enregistrer = (v: ValeursFoyer) => {
    enregistrerSousDocument<MembreFoyer>({
      collection: refs.foyer(dossierId),
      document: (id) => refs.membreFoyer(dossierId, id),
      id: element?.id,
      donnees: donneesFoyer(formulaireFoyerSchema.parse(v)),
      facultatifs: CHAMPS_FACULTATIFS_FOYER,
      uid,
      dossierId,
      typeCible: 'foyer',
      messageErreur: 'Le membre du foyer n’a pas pu être enregistré.',
    });
    toast.success(element ? 'Membre du foyer modifié' : 'Membre du foyer ajouté');
    fermer();
  };
  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="grid gap-4 sm:grid-cols-2">
        <ChampTexte control={c} name="prenom" libelle="Prénom *" autoComplete="off" />
        <ChampTexte control={c} name="nom" libelle="Nom" autoComplete="off" />
        <ChampSelection control={c} name="lien" libelle="Lien *" options={LIBELLES_LIEN_FOYER} />
        <ChampDateCivile
          control={c}
          name="dateNaissance"
          libelle="Date de naissance"
          max={dateCivileAujourdhui()}
        />
        <ChampCase control={c} name="aCharge" libelle="Personne à charge" className="sm:col-span-2" />
        <ChampZoneTexte control={c} name="notes" libelle="Notes" maxLength={2000} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Pied fermer={fermer} />
        </div>
      </form>
    </Form>
  );
}

// ---------------------------------------------------------------------------
// Historique et démarches
// ---------------------------------------------------------------------------

export function DialogueHistorique(props: PropsDialogue<Historique>) {
  return (
    <Cadre
      titre={props.element ? 'Modifier l’entrée' : 'Nouvel accompagnement ou démarche'}
      ouvert={props.ouvert}
      surChangementOuvert={props.surChangementOuvert}
    >
      <FormulaireHistorique {...props} fermer={() => props.surChangementOuvert(false)} />
    </Cadre>
  );
}

function FormulaireHistorique({
  dossierId,
  uid,
  element,
  fermer,
}: PropsDialogue<Historique> & { fermer: () => void }) {
  const form = useForm<ValeursHistorique>({
    resolver: zodResolver(formulaireHistoriqueSchema),
    defaultValues: valeursHistorique(element ?? undefined),
  });
  const enregistrer = (v: ValeursHistorique) => {
    enregistrerSousDocument<Historique>({
      collection: refs.historique(dossierId),
      document: (id) => refs.entreeHistorique(dossierId, id),
      id: element?.id,
      donnees: donneesHistorique(formulaireHistoriqueSchema.parse(v)),
      facultatifs: CHAMPS_FACULTATIFS_HISTORIQUE,
      uid,
      dossierId,
      typeCible: 'historique',
      messageErreur: 'L’entrée d’historique n’a pas pu être enregistrée.',
    });
    toast.success(element ? 'Entrée modifiée' : 'Entrée ajoutée');
    fermer();
  };
  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="grid gap-4 sm:grid-cols-2">
        <ChampSelection control={c} name="type" libelle="Type *" options={LIBELLES_TYPE_HISTORIQUE} />
        <ChampSelection control={c} name="statut" libelle="Statut *" options={LIBELLES_STATUT_HISTORIQUE} />
        <ChampTexte control={c} name="organisme" libelle="Organisme *" autoComplete="off" />
        <ChampTexte control={c} name="referentExterne" libelle="Référent·e externe" autoComplete="off" />
        <ChampTexte
          control={c}
          name="nature"
          libelle="Nature *"
          placeholder="Ex. : demande de logement social"
          className="sm:col-span-2"
        />
        <ChampDateCivile control={c} name="dateDebut" libelle="Date de début" />
        <ChampDateCivile control={c} name="dateFin" libelle="Date de fin" />
        <ChampZoneTexte control={c} name="notes" libelle="Notes" maxLength={2000} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Pied fermer={fermer} />
        </div>
      </form>
    </Form>
  );
}
