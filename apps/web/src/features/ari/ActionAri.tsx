'use client';

/**
 * `ActionAri` — action contextuelle réutilisable (humain dans la boucle) pour les autres modules.
 *
 * À brancher dans les emplacements `actionsSupplementaires` (notes, plan, orientations, messagerie…).
 * Le bouton n'apparaît que si Ari est disponible pour l'utilisateur et propose `fonction` à son audience.
 * Au clic : dialogue → aperçu repliable de ce qui sera envoyé → « Envoyer à Ari » → réponse en flux →
 * « Insérer » (appelle `surResultat` avec le texte dé-pseudonymisé ; c'est le module appelant qui l'insère
 * dans SON formulaire, l'utilisateur enregistre lui-même) / « Copier » / « Rejeter ». Ari n'écrit jamais rien.
 *
 * ```tsx
 * import { ActionAri } from '@/features/ari';
 *
 * <ActionAri
 *   fonction="structurer_note"
 *   libelle="Structurer avec Ari"
 *   dossierId={dossier.id}
 *   desactive={!brouillon.trim()}
 *   construireContexte={() => ({
 *     // Demande envoyée (pseudonymisée automatiquement si `personnes` est fourni).
 *     demande: `Structure cette note de suivi :\n${brouillon}`,
 *     personnes: [{ parties: [dossier.identite.prenom, dossier.identite.nom] }],
 *   })}
 *   surResultat={(texte) => form.setValue('contenu', texte, { shouldDirty: true })}
 * />
 * ```
 *
 * Règles pour `construireContexte` : n'y mettre que des données déjà lisibles par l'utilisateur, jamais de note
 * confidentielle ; fournir les noms à masquer dans `personnes` (ils deviennent « [Personne A] »…) ou un
 * `pseudonymiseur` déjà préparé (ex. `construireContexteDossier`). Les courriels, téléphones, NAS, adresses…
 * sont filtrés automatiquement ici, puis revérifiés par le serveur.
 */
import { Pseudonymiseur, type FonctionAri } from '@diane/shared';
import { CheckIcon, ClipboardCopyIcon, SparklesIcon, SquareIcon, XIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

import { AnnonceAri, MentionAri, RenduMarkdown, RessourcesUrgence } from './composants';
import { useAri, useConversationAri } from './useAri';

export interface ContexteActionAri {
  /** Demande adressée à Ari (message de l'utilisateur). */
  demande: string;
  /** Données jointes (traitées comme non fiables par le serveur). Réservé au personnel autorisé. */
  contexte?: string;
  /** Noms à pseudonymiser dans la demande et le contexte. */
  personnes?: { parties: (string | null | undefined)[]; libelle?: string }[];
  /** Pseudonymiseur déjà préparé (prioritaire sur `personnes`). */
  pseudonymiseur?: Pseudonymiseur;
}

export interface ActionAriProps {
  fonction: FonctionAri;
  /** Libellé du bouton (ex. « Rédiger avec Ari »). */
  libelle: string;
  /** Assemble ce qui sera envoyé (appelé à l'ouverture du dialogue). */
  construireContexte: () => ContexteActionAri | Promise<ContexteActionAri>;
  /** Reçoit le texte retenu par l'utilisateur (« Insérer »), dé-pseudonymisé. Absent : pas de bouton « Insérer ». */
  surResultat?: (texte: string) => void;
  /**
   * Contenu affiché sous la proposition une fois la réponse complète (texte dé-pseudonymisé), ex. choix
   * d'objectifs à proposer au plan. `fermer` ferme le dialogue.
   */
  rendreResultat?: (texte: string, fermer: () => void) => ReactNode;
  desactive?: boolean;
  /** Dossier concerné (journalisé dans l'audit, jamais envoyé au modèle). */
  dossierId?: string;
  /** Libellé du bouton d'insertion (défaut « Insérer »). */
  libelleInserer?: string;
  variante?: 'outline' | 'ghost' | 'secondary' | 'default';
  className?: string;
}

interface Prepare {
  demande: string;
  contexte?: string;
  p: Pseudonymiseur;
}

export function ActionAri(props: ActionAriProps) {
  const ari = useAri();
  const disponible = ari.disponible && !!ari.statut?.fonctions.includes(props.fonction);
  if (!disponible) return null;
  return <ActionAriDisponible {...props} />;
}

function ActionAriDisponible({
  fonction,
  libelle,
  construireContexte,
  surResultat,
  rendreResultat,
  desactive,
  dossierId,
  libelleInserer = 'Insérer',
  variante = 'outline',
  className,
}: ActionAriProps) {
  const ari = useAri();
  const [ouvert, setOuvert] = useState(false);
  const [prepare, setPrepare] = useState<Prepare | null>(null);
  const [erreurPreparation, setErreurPreparation] = useState<string | null>(null);
  const [resultat, setResultat] = useState<string | null>(null);
  const conv = useConversationAri({
    audience: ari.audience,
    contexte: prepare?.contexte,
    dossierId,
    depseudonymiser: (t) => prepare?.p.depseudonymiser(t) ?? t,
    surFin: (q) => q !== undefined && ari.majQuota(q),
  });
  const reponse = conv.messages.find((m) => m.role === 'assistant');

  const ouvrir = async () => {
    conv.reinitialiser();
    setResultat(null);
    setPrepare(null);
    setErreurPreparation(null);
    setOuvert(true);
    try {
      const c = await construireContexte();
      const p = c.pseudonymiseur ?? new Pseudonymiseur();
      if (!c.pseudonymiseur) for (const x of c.personnes ?? []) p.ajouterPersonne(x.parties, x.libelle);
      setPrepare({
        demande: p.pseudonymiser(c.demande),
        contexte: c.contexte ? p.pseudonymiser(c.contexte) : undefined,
        p,
      });
    } catch {
      setErreurPreparation('Les informations à transmettre n’ont pas pu être préparées.');
    }
  };

  const fermer = () => {
    conv.arreter();
    setOuvert(false);
  };

  const envoyer = async () => {
    if (!prepare) return;
    // La demande est déjà pseudonymisée : on l'envoie telle quelle.
    const texte = await conv.envoyer(prepare.demande, fonction);
    if (texte) setResultat(texte);
  };

  const copier = async () => {
    const t = resultat ?? reponse?.affichage ?? '';
    try {
      await navigator.clipboard.writeText(t);
      toast.success('Texte copié.');
    } catch {
      toast.error('La copie a échoué.');
    }
  };

  const texteFinal = resultat ?? (!conv.enCours ? (reponse?.affichage ?? null) : null);

  return (
    <>
      <Button
        type="button"
        variant={variante}
        className={className}
        disabled={desactive}
        onClick={() => void ouvrir()}
      >
        <SparklesIcon aria-hidden /> {libelle}
      </Button>
      <Dialog open={ouvert} onOpenChange={(o) => (o ? setOuvert(true) : fermer())}>
        <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SparklesIcon aria-hidden className="size-4" /> {libelle}
            </DialogTitle>
            <DialogDescription>
              Ari rédige une proposition ; rien n’est enregistré tant que vous ne l’insérez pas puis
              l’enregistrez.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            {erreurPreparation && (
              <Alert variant="destructive">
                <AlertDescription>{erreurPreparation}</AlertDescription>
              </Alert>
            )}
            {!prepare && !erreurPreparation && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Spinner aria-hidden /> Préparation…
              </p>
            )}
            {prepare && <ApercuEnvoi demande={prepare.demande} contexte={prepare.contexte} p={prepare.p} />}
            {conv.detresse && <RessourcesUrgence audience={ari.audience} />}
            {reponse && (
              <section
                aria-label="Proposition d’Ari"
                aria-busy={conv.enCours || undefined}
                className="rounded-lg border p-3"
              >
                {reponse.affichage ? (
                  <RenduMarkdown texte={reponse.affichage} />
                ) : (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Spinner aria-hidden /> Ari rédige…
                  </p>
                )}
              </section>
            )}
            {texteFinal && rendreResultat?.(texteFinal, fermer)}
            {conv.erreur && (
              <Alert variant="destructive">
                <AlertDescription>{conv.erreur}</AlertDescription>
              </Alert>
            )}
            <MentionAri />
            <AnnonceAri enCours={conv.enCours} erreur={conv.erreur} />
          </div>

          <DialogFooter className="gap-2">
            {conv.enCours ? (
              <Button type="button" variant="outline" className="h-11 md:h-9" onClick={conv.arreter}>
                <SquareIcon aria-hidden /> Arrêter
              </Button>
            ) : texteFinal ? (
              <>
                <Button type="button" variant="ghost" className="h-11 md:h-9" onClick={fermer}>
                  <XIcon aria-hidden /> {surResultat ? 'Rejeter' : 'Fermer'}
                </Button>
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => void copier()}>
                  <ClipboardCopyIcon aria-hidden /> Copier
                </Button>
                {surResultat && (
                  <Button
                    type="button"
                    className="h-11 md:h-9"
                    onClick={() => {
                      surResultat(texteFinal);
                      setOuvert(false);
                      toast.success('Proposition insérée : relisez-la avant d’enregistrer.');
                    }}
                  >
                    <CheckIcon aria-hidden /> {libelleInserer}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button type="button" variant="ghost" className="h-11 md:h-9" onClick={fermer}>
                  Annuler
                </Button>
                <Button
                  type="button"
                  className="h-11 md:h-9"
                  disabled={!prepare}
                  onClick={() => void envoyer()}
                >
                  <SparklesIcon aria-hidden /> Envoyer à Ari
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Aperçu repliable de ce qui part vers le serveur (pseudonymisé) et des jetons utilisés. */
export function ApercuEnvoi({
  demande,
  contexte,
  p,
}: {
  demande?: string;
  contexte?: string;
  p: Pseudonymiseur;
}) {
  const taille = (demande?.length ?? 0) + (contexte?.length ?? 0);
  return (
    <Collapsible className="rounded-lg border bg-muted/30 text-xs">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-h-9 w-full justify-start whitespace-normal"
        >
          Voir ce qui sera envoyé à Ari ({taille.toLocaleString('fr-CA')} caractères, noms remplacés par des
          jetons)
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 px-3 pb-3">
        {p.table.length > 0 && (
          <p className="text-muted-foreground">
            Jetons (correspondance conservée sur cet appareil uniquement) :{' '}
            {p.table.map((e) => `${e.jeton} = ${e.original}`).join(' ; ')}
          </p>
        )}
        {demande && (
          <pre className="max-h-40 overflow-auto rounded bg-background p-2 whitespace-pre-wrap">
            {demande}
          </pre>
        )}
        {contexte && (
          <pre className="max-h-64 overflow-auto rounded bg-background p-2 whitespace-pre-wrap">
            {contexte}
          </pre>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
