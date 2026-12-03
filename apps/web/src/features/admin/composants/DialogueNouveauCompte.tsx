'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  adresseCourrielSchema,
  LIBELLES_ROLE,
  numeroTelephoneSchema,
  PERMISSIONS_AUCUNES,
  ROLES_PERSONNEL,
  texteRequisSchema,
} from '@diane/shared';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { useConfirmation } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';

import { creerCompte, messageErreur } from '../donnees';
import { ouvreNotesConfidentielles, validerMatrice } from '../logique/permissions';
import { EditeurPermissions, type MatricePermissions } from './EditeurPermissions';

const schema = z.object({
  prenom: texteRequisSchema,
  nom: texteRequisSchema,
  courriel: adresseCourrielSchema,
  telephone: z.union([z.literal(''), numeroTelephoneSchema]),
  role: z.enum(ROLES_PERSONNEL, { error: 'Choisissez un rôle.' }),
  envoyerInvitation: z.boolean(),
});
type Saisie = z.input<typeof schema>;
type Valeurs = z.output<typeof schema>;

const VALEURS_INITIALES: Saisie = {
  prenom: '',
  nom: '',
  courriel: '',
  telephone: '',
  role: 'intervenant',
  envoyerInvitation: true,
};

const MATRICE_INITIALE: MatricePermissions = { permissions: { ...PERMISSIONS_AUCUNES }, poles: [] };

/** Description du rôle choisi (aide à la décision). */
const AIDE_ROLE: Record<(typeof ROLES_PERSONNEL)[number], string> = {
  superadmin:
    'Accès complet, y compris l’administration système (comptes, permissions, configuration, journal d’audit).',
  admin: 'Droits configurables avec la matrice de permissions ci-dessous.',
  intervenant:
    'Dossiers de son équipe en lecture et écriture ; fiches de base des autres selon le partage d’équipe.',
  accueil: 'Données administratives, coordonnées et agendas ; aucune note ni évaluation.',
  benevole: 'Uniquement ses missions et les informations pratiques nécessaires ; aucun dossier.',
};

/**
 * Création d'un compte du personnel (POST /api/admin/utilisateurs). L'API crée le compte, pose les claims
 * et envoie le courriel de définition du mot de passe ; à défaut, le lien est remis via `surLien`.
 */
export function DialogueNouveauCompte({
  ouvert,
  onOuvertChange,
  surLien,
}: {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  surLien: (lien: string) => void;
}) {
  const confirmer = useConfirmation();
  const [matrice, setMatrice] = useState<MatricePermissions>(MATRICE_INITIALE);
  const [envoi, setEnvoi] = useState(false);
  const form = useForm<Saisie, unknown, Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: VALEURS_INITIALES,
  });
  const role = useWatch({ control: form.control, name: 'role' });
  const estAdmin = role === 'admin';
  const matriceValide = !estAdmin || validerMatrice(matrice.permissions, matrice.poles).valide;

  const fermer = (o: boolean) => {
    if (!o) {
      form.reset(VALEURS_INITIALES);
      setMatrice(MATRICE_INITIALE);
    }
    onOuvertChange(o);
  };

  const soumettre = form.handleSubmit(async (v) => {
    if (!matriceValide) return;
    if (v.role === 'superadmin') {
      const ok = await confirmer({
        titre: 'Créer un super administrateur ?',
        description:
          'Ce compte aura un accès complet à toutes les données, à la gestion des comptes et des permissions, à la configuration et au journal d’audit.',
        libelleConfirmer: 'Créer le super administrateur',
        destructif: true,
      });
      if (!ok) return;
    }
    if (estAdmin && ouvreNotesConfidentielles(matrice.permissions)) {
      const ok = await confirmer({
        titre: 'Accorder l’accès aux notes confidentielles ?',
        description:
          'Ce profil pourra lire toutes les notes psychosociales confidentielles, même hors de leur cercle. Confirmez l’habilitation explicite.',
        libelleConfirmer: 'Accorder l’accès',
        destructif: true,
      });
      if (!ok) return;
    }
    setEnvoi(true);
    try {
      const reponse = await creerCompte({
        courriel: v.courriel,
        prenom: v.prenom,
        nom: v.nom,
        role: v.role,
        envoyerInvitation: v.envoyerInvitation,
        ...(v.telephone ? { telephone: v.telephone } : {}),
        ...(estAdmin ? { permissions: matrice.permissions, poles: matrice.poles } : {}),
      });
      toast.success(
        reponse.courrielEnvoye
          ? 'Compte créé. Le courriel de définition du mot de passe a été envoyé.'
          : 'Compte créé.',
      );
      fermer(false);
      if (!reponse.courrielEnvoye && reponse.lienMotDePasse) surLien(reponse.lienMotDePasse);
      else if (!reponse.courrielEnvoye)
        toast.info('Aucun courriel envoyé : générez un lien depuis la fiche du compte au moment voulu.');
    } catch (e) {
      toast.error(messageErreur(e, 'Le compte n’a pas pu être créé.'));
    } finally {
      setEnvoi(false);
    }
  });

  return (
    <Dialog open={ouvert} onOpenChange={fermer}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Nouveau compte du personnel</DialogTitle>
          <DialogDescription>
            La personne recevra un lien pour définir son mot de passe, puis activera la validation en deux
            étapes à sa première connexion.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="prenom"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Prénom</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" className="h-11 md:h-9" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="nom"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nom</FormLabel>
                    <FormControl>
                      <Input autoComplete="off" className="h-11 md:h-9" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="courriel"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Adresse courriel</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        inputMode="email"
                        autoComplete="off"
                        className="h-11 md:h-9"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="telephone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Téléphone (facultatif)</FormLabel>
                    <FormControl>
                      <Input
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        className="h-11 md:h-9"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Rôle</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="h-11 w-full md:h-9 sm:w-80">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {ROLES_PERSONNEL.map((r) => (
                          <SelectItem key={r} value={r}>
                            {LIBELLES_ROLE[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>{AIDE_ROLE[field.value]}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {estAdmin && (
              <section aria-label="Matrice de permissions" className="flex flex-col gap-2">
                <h3 className="font-medium">Matrice de permissions</h3>
                <EditeurPermissions valeur={matrice} onChange={setMatrice} desactive={envoi} />
              </section>
            )}

            <FormField
              control={form.control}
              name="envoyerInvitation"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start gap-3">
                  <FormControl>
                    <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                  </FormControl>
                  <div className="flex flex-col gap-1">
                    <FormLabel className="font-normal">
                      Envoyer le courriel de définition du mot de passe
                    </FormLabel>
                    <FormDescription>
                      Sinon, le lien vous sera remis pour être transmis en main propre.
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />

            {!matriceValide && (
              <Alert variant="destructive">
                <AlertDescription>
                  Corrigez la matrice de permissions avant de créer le compte.
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11 md:h-9"
                onClick={() => fermer(false)}
                disabled={envoi}
              >
                Annuler
              </Button>
              <Button type="submit" className="h-11 md:h-9" disabled={envoi || !matriceValide}>
                {envoi && <Spinner aria-hidden />}
                {envoi ? 'Création…' : 'Créer le compte'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
