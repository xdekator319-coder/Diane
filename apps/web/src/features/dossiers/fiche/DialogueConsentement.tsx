'use client';

import {
  ACCEPT_FICHIERS,
  assainirNomFichier,
  LIBELLES_MODE_CONSENTEMENT,
  MODES_CONSENTEMENT,
  nomComplet,
  type DossierAvecId,
  type ModeConsentement,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Timestamp } from 'firebase/firestore';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { ChampSignature } from '@/components/commun';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, versTimestamp } from '@/lib/dates';
import { mettreEnFileTeleversement } from '@/lib/hors-ligne';

import { ChampCase, ChampDateCivile, ChampTexte } from './champs';
import { enregistrerConsentement, nouvelIdConsentement } from './donnees';
import {
  formulaireConsentementSchema,
  validiteParDefaut,
  vide,
  type ValeursConsentement,
} from './formulaires';
import { resumeConsentement, type EntreeConsentement } from './logique';

const AIDE_MODE: Record<ModeConsentement, string> = {
  signature_electronique: 'La personne signe à l’écran.',
  papier_televerse:
    'Le formulaire papier signé est numérisé et joint au dossier (catégorie « Consentement »).',
  verbal_consigne: 'Consentement donné oralement, consigné par vous.',
};

/** Texte de consentement en vigueur (`config/organisme`), dans une zone défilante. */
export function TexteConsentement({ texte, version }: { texte: string; version: string }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs">Version {version}</p>
      <div
        className="bg-muted/40 max-h-60 overflow-y-auto rounded-lg border p-3 text-sm whitespace-pre-line"
        tabIndex={0}
        role="region"
        aria-label="Texte de consentement"
      >
        {texte}
      </div>
    </div>
  );
}

/**
 * Recueil d'un consentement (nouveau ou renouvellement / modification des choix de partage : le plus
 * récent fait foi). Trois modes : signature à l'écran, formulaire papier téléversé, consentement verbal.
 */
export function DialogueConsentement({
  dossier,
  uid,
  existants,
  papierPermis,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  uid: string;
  existants: readonly EntreeConsentement[];
  /** Droit de déposer le document du formulaire papier. */
  papierPermis: boolean;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Recueillir le consentement</DialogTitle>
          <DialogDescription>
            Présentez le texte à la personne (avec un interprète au besoin) et consignez ses choix de partage.
          </DialogDescription>
        </DialogHeader>
        <FormulaireConsentement
          dossier={dossier}
          uid={uid}
          existants={existants}
          papierPermis={papierPermis}
          fermer={() => surChangementOuvert(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function FormulaireConsentement({
  dossier,
  uid,
  existants,
  papierPermis,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  existants: readonly EntreeConsentement[];
  papierPermis: boolean;
  fermer: () => void;
}) {
  const { config } = useAuth();
  const { mentionsConsentement, versionConsentement } = config.organisme;
  const aujourdhui = dateCivileAujourdhui();
  const form = useForm<ValeursConsentement>({
    resolver: zodResolver(formulaireConsentementSchema),
    defaultValues: {
      textePresente: false,
      partageEquipe: config.securite.partageEquipeBase,
      partagePartenaires: false,
      mode: 'signature_electronique',
      signataire: nomComplet(dossier.identite),
      date: aujourdhui,
      valideJusquau: validiteParDefaut(),
      signatureDataUrl: null,
      fichier: null,
    },
  });
  const mode = useWatch({ control: form.control, name: 'mode' });
  const modes = MODES_CONSENTEMENT.filter((m) => m !== 'papier_televerse' || papierPermis);

  const enregistrer = (valeurs: ValeursConsentement) => {
    const v = formulaireConsentementSchema.parse(valeurs);
    // Recueil du jour : horodatage précis ; date antérieure : minuit local de ce jour-là.
    const date = v.date === aujourdhui ? Timestamp.now() : versTimestamp(v.date);
    if (!date) return;
    const valideJusquau = vide(v.valideJusquau);
    // N-09 : la pièce et le résumé sont écrits dans le même lot ; le résumé « valide » cite la pièce.
    const consentementId = nouvelIdConsentement(dossier.id);
    const resume = resumeConsentement(
      [
        ...existants,
        {
          id: consentementId,
          dateMs: date.toMillis(),
          // Créé à l'instant : postérieur à tous les recueils existants.
          creeMs: Number.MAX_SAFE_INTEGER,
          revoque: false,
          valideJusquau,
          partageEquipe: v.partageEquipe,
          partagePartenaires: v.partagePartenaires,
        },
      ],
      aujourdhui,
    );
    const { documentId } = enregistrerConsentement({
      dossier,
      uid,
      consentementId,
      consentement: {
        versionTexte: versionConsentement,
        finalites: mentionsConsentement,
        partageEquipe: v.partageEquipe,
        partagePartenaires: v.partagePartenaires,
        mode: v.mode,
        signataire: v.signataire.trim(),
        date,
        valideJusquau,
        signatureDataUrl: v.mode === 'signature_electronique' ? (v.signatureDataUrl ?? undefined) : undefined,
      },
      resume,
      avecDocument: v.mode === 'papier_televerse',
    });
    toast.success('Consentement enregistré');
    if (documentId && v.fichier) {
      const fichier = v.fichier;
      mettreEnFileTeleversement({
        dossierId: dossier.id,
        documentId,
        blob: fichier,
        nom: assainirNomFichier(fichier.name),
      }).then(
        () =>
          toast.info('Formulaire signé en cours d’envoi', { description: 'Il sera joint dès que possible.' }),
        () =>
          toast.error('Le formulaire signé n’a pas pu être mis en file d’envoi', {
            description: 'Joignez-le de nouveau depuis l’onglet Documents.',
          }),
      );
    }
    fermer();
  };

  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-5">
        <TexteConsentement texte={mentionsConsentement} version={versionConsentement} />
        <ChampCase
          control={c}
          name="textePresente"
          libelle="Le texte a été présenté à la personne, qui l’a compris (interprétariat au besoin). *"
        />
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Choix de partage</legend>
          <ChampCase
            control={c}
            name="partageEquipe"
            libelle="Partage des informations au sein de l’équipe de l’organisme"
          />
          <ChampCase
            control={c}
            name="partagePartenaires"
            libelle="Partage avec les partenaires vers lesquels la personne est orientée"
            description="Sans cet accord, aucune orientation ne peut transmettre d’informations."
          />
        </fieldset>

        <FormField
          control={c}
          name="mode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Mode de recueil *</FormLabel>
              <FormControl>
                <RadioGroup value={field.value} onValueChange={field.onChange} className="gap-2">
                  {modes.map((m) => (
                    <label
                      key={m}
                      htmlFor={`mode-${m}`}
                      className="has-data-[state=checked]:border-primary flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3"
                    >
                      <RadioGroupItem id={`mode-${m}`} value={m} className="mt-0.5" />
                      <span className="grid gap-0.5">
                        <span className="text-sm font-medium">{LIBELLES_MODE_CONSENTEMENT[m]}</span>
                        <span className="text-muted-foreground text-xs">{AIDE_MODE[m]}</span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <ChampTexte control={c} name="signataire" libelle="Signataire *" autoComplete="off" />
          <ChampDateCivile control={c} name="date" libelle="Date du recueil *" max={aujourdhui} />
          <ChampDateCivile
            control={c}
            name="valideJusquau"
            libelle="Valide jusqu’au"
            description="Vide : sans échéance."
          />
        </div>

        {mode === 'signature_electronique' && (
          <FormField
            control={c}
            name="signatureDataUrl"
            render={({ field }) => (
              <FormItem>
                <ChampSignature
                  libelle="Signature de la personne *"
                  valeur={field.value}
                  onChange={field.onChange}
                />
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {mode === 'papier_televerse' && (
          <FormField
            control={c}
            name="fichier"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Formulaire signé *</FormLabel>
                <FormControl>
                  <Input
                    type="file"
                    accept={ACCEPT_FICHIERS}
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    onChange={(e) => field.onChange(e.target.files?.[0] ?? null)}
                    className="min-h-11 md:min-h-8"
                  />
                </FormControl>
                <FormDescription>
                  PDF ou photo, 15 Mo au maximum. Hors ligne, il est conservé chiffré sur l’appareil jusqu’à
                  l’envoi.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button type="submit" className="min-h-11 md:min-h-9">
            Enregistrer le consentement
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
