'use client';

import { type AvecId, type Salle } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { DoorOpenIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { AccesRefuse, Chargement, EtatVide } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';

import { enregistrerSalle, useDroitsAgenda, useSalles } from '../donnees';

const schema = z.object({
  nom: z.string().trim().min(1, 'Indiquez le nom de la salle.').max(200, '200 caractères au maximum.'),
  capacite: z
    .string()
    .trim()
    .regex(/^\d{0,5}$/, 'Indiquez un nombre entier.')
    .refine((v) => v === '' || Number(v) <= 10000, 'Capacité trop élevée.'),
  emplacement: z.string().trim().max(200, '200 caractères au maximum.'),
  actif: z.boolean(),
});
type Valeurs = z.infer<typeof schema>;

/** Gestion des salles de l'organisme (lecture : personnel sauf bénévole ; écriture : superadmin, admin, accueil). */
export function GestionSalles() {
  const droits = useDroitsAgenda();
  const { donnees: salles, chargement, erreur, accesRefuse } = useSalles(droits.lireRessources);
  const [edition, setEdition] = useState<AvecId<Salle> | 'nouvelle' | null>(null);

  if (!droits.lireRessources || accesRefuse)
    return <AccesRefuse retour={null} description="Vous n’avez pas accès aux salles." />;
  if (chargement) return <Chargement variante="lignes" libelle="Chargement des salles…" />;

  return (
    <section aria-labelledby="titre-salles" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="titre-salles" className="text-lg font-semibold">
            Salles
          </h2>
          <p className="text-muted-foreground text-sm">
            Les salles actives sont proposées dans les rendez-vous ; les réservations en conflit sont
            signalées.
          </p>
        </div>
        {droits.gererSalles && (
          <Button className="h-11 md:h-9" onClick={() => setEdition('nouvelle')}>
            <PlusIcon aria-hidden />
            Nouvelle salle
          </Button>
        )}
      </div>

      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur.message}
        </p>
      )}

      {salles.length === 0 ? (
        <EtatVide
          icone={DoorOpenIcon}
          titre="Aucune salle"
          description="Ajoutez les salles de l’organisme pour les réserver."
        />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {salles.map((s) => (
            <li key={s.id} className="bg-card flex items-start gap-3 rounded-lg border p-3">
              <DoorOpenIcon aria-hidden className="text-muted-foreground mt-0.5 size-5 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="font-medium break-words">{s.nom}</p>
                <p className="text-muted-foreground text-sm">
                  {[
                    s.capacite !== undefined ? `${s.capacite} place${s.capacite > 1 ? 's' : ''}` : null,
                    s.emplacement,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Aucune précision'}
                </p>
                <Badge variant={s.actif ? 'secondary' : 'outline'}>{s.actif ? 'Active' : 'Inactive'}</Badge>
              </div>
              {droits.gererSalles && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11 md:size-8"
                  onClick={() => setEdition(s)}
                  aria-label={`Modifier la salle « ${s.nom} »`}
                >
                  <PencilIcon aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={edition !== null} onOpenChange={(o) => !o && setEdition(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{edition === 'nouvelle' ? 'Nouvelle salle' : 'Modifier la salle'}</DialogTitle>
            <DialogDescription>
              Une salle n’est jamais supprimée : désactivez-la pour ne plus la proposer.
            </DialogDescription>
          </DialogHeader>
          {edition !== null && (
            <FormulaireSalle
              salle={edition === 'nouvelle' ? null : edition}
              onFermer={() => setEdition(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FormulaireSalle({ salle, onFermer }: { salle: AvecId<Salle> | null; onFermer: () => void }) {
  const { acteur } = useAuth();
  const form = useForm<Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: {
      nom: salle?.nom ?? '',
      capacite: salle?.capacite !== undefined ? String(salle.capacite) : '',
      emplacement: salle?.emplacement ?? '',
      actif: salle?.actif ?? true,
    },
  });

  const soumettre = form.handleSubmit((v) => {
    if (!acteur) return;
    enregistrerSalle(acteur.uid, salle?.id ?? null, {
      nom: v.nom,
      actif: v.actif,
      ...(v.capacite !== '' ? { capacite: Number(v.capacite) } : {}),
      ...(v.emplacement ? { emplacement: v.emplacement } : {}),
    });
    toast.success(salle ? 'Salle modifiée' : 'Salle ajoutée');
    onFermer();
  });

  return (
    <Form {...form}>
      <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-4">
        <FormField
          control={form.control}
          name="nom"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nom</FormLabel>
              <FormControl>
                <Input className="h-11 md:h-9" maxLength={200} autoComplete="off" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="capacite"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Capacité (places)</FormLabel>
                <FormControl>
                  <Input inputMode="numeric" className="h-11 md:h-9" autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="emplacement"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Emplacement</FormLabel>
                <FormControl>
                  <Input className="h-11 md:h-9" maxLength={200} autoComplete="off" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="actif"
          render={({ field }) => (
            <FormItem className="flex min-h-11 items-center gap-2">
              <FormControl>
                <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
              </FormControl>
              <FormLabel className="font-normal">Salle active (proposée dans les rendez-vous)</FormLabel>
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onFermer}>
            Annuler
          </Button>
          <Button type="submit" className="h-11 md:h-9">
            Enregistrer
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
