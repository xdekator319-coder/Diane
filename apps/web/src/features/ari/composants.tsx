'use client';

/**
 * Composants internes d'Ari : rendu Markdown assaini, ressources d'urgence, mention d'avertissement,
 * fil de conversation et zone de saisie (partagés par la bulle, le panneau de dossier et `ActionAri`).
 */
import { MENTION_ARI, RESSOURCES_URGENCE, type AudienceAri } from '@diane/shared';
import { PhoneIcon, SendIcon, SparklesIcon, SquareIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

import type { MessageAffiche } from './useAri';

/** Markdown assaini : aucun HTML brut, aucune image, liens externes ouverts sans référent. */
export function RenduMarkdown({ texte, className }: { texte: string; className?: string }) {
  return (
    <div
      className={cn(
        'space-y-2 break-words [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-full [&_td]:border [&_td]:px-1 [&_th]:border [&_th]:px-1 [&_ul]:list-disc [&_ul]:pl-5',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          // S-34 : jamais de lien cliquable (une réponse peut être influencée par un contenu piégé du dossier).
          // Le texte reste lisible ; l'adresse est affichée en clair, à vérifier avant de la recopier.
          a: ({ href, children }) => {
            const texte = typeof children === 'string' ? children : null;
            const adresse = href && href !== texte && href !== `mailto:${texte}` ? href : null;
            return (
              <span data-lien-desactive="">
                {children}
                {adresse && (
                  <span className="text-muted-foreground break-all"> [adresse non vérifiée : {adresse}]</span>
                )}
              </span>
            );
          },
        }}
      >
        {texte}
      </ReactMarkdown>
    </div>
  );
}

/** Ressources d'urgence canadiennes (affichées dès qu'une détresse est détectée par le serveur). */
export function RessourcesUrgence({ audience }: { audience: AudienceAri | null }) {
  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlertIcon aria-hidden />
      <AlertTitle>
        {audience === 'beneficiaires'
          ? 'Vous n’êtes pas seul·e : de l’aide est disponible maintenant'
          : 'Situation de crise possible : ressources à transmettre'}
      </AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {RESSOURCES_URGENCE.map((r) => (
            <li key={r.numero}>
              <a className="inline-flex items-center gap-1 font-semibold underline" href={`tel:${r.numero}`}>
                <PhoneIcon aria-hidden className="size-3.5" />
                {r.numero}
              </a>{' '}
              — {r.libelle}
            </li>
          ))}
        </ul>
        <p className="mt-2">
          {audience === 'beneficiaires'
            ? 'Vous pouvez aussi contacter votre intervenant·e.'
            : 'Informez l’intervenant·e référent·e et suivez la procédure de l’organisme.'}
        </p>
      </AlertDescription>
    </Alert>
  );
}

/** Mention permanente. */
export function MentionAri({ className }: { className?: string }) {
  return (
    <p className={cn('text-xs text-muted-foreground', className)}>
      <SparklesIcon aria-hidden className="mr-1 inline size-3" />
      {MENTION_ARI} Ari ne lit ni n’enregistre rien dans les dossiers : vous restez responsable de ce que vous
      utilisez.
    </p>
  );
}

/** Fil des messages (le dernier message en cours de rédaction est marqué `aria-busy`). */
export function FilConversation({ messages, enCours }: { messages: MessageAffiche[]; enCours: boolean }) {
  const fin = useRef<HTMLDivElement>(null);
  const dernier = messages[messages.length - 1];
  useEffect(() => {
    fin.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, dernier?.affichage.length]);
  return (
    <ol className="space-y-3" aria-label="Conversation avec Ari">
      {messages.map((m, i) => {
        const redaction = enCours && i === messages.length - 1 && m.role === 'assistant';
        return (
          <li
            key={m.id}
            className={cn(
              'rounded-lg px-3 py-2',
              m.role === 'user' ? 'ml-6 bg-primary/10 whitespace-pre-wrap' : 'mr-2 bg-muted/60',
            )}
            aria-busy={redaction || undefined}
          >
            <span className="sr-only">{m.role === 'user' ? 'Vous :' : 'Ari :'}</span>
            {m.role === 'user' ? (
              m.affichage
            ) : m.affichage ? (
              <RenduMarkdown texte={m.affichage} />
            ) : redaction ? (
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Spinner aria-hidden /> Ari rédige…
              </span>
            ) : null}
            {m.interrompu && (
              <p className="mt-1 text-xs text-muted-foreground italic">Réponse interrompue.</p>
            )}
          </li>
        );
      })}
      <div ref={fin} />
    </ol>
  );
}

/** Annonce pour les lecteurs d'écran (fin de réponse, erreurs) — sans relire tout le flux. */
export function AnnonceAri({ enCours, erreur }: { enCours: boolean; erreur: string | null }) {
  // Ajustement d'état pendant le rendu (pas d'effet) : on retient qu'une réponse a déjà été demandée.
  const [demarre, setDemarre] = useState(false);
  if (enCours && !demarre) setDemarre(true);
  const annonce = enCours
    ? 'Ari rédige une réponse…'
    : demarre
      ? erreur
        ? `Erreur : ${erreur}`
        : 'Ari a terminé sa réponse.'
      : '';
  return (
    <p className="sr-only" aria-live="polite" role="status">
      {annonce}
    </p>
  );
}

/** Zone de saisie : Entrée envoie, Maj+Entrée ajoute une ligne ; bouton « Arrêter » pendant le flux. */
export function SaisieAri({
  enCours,
  surEnvoyer,
  surArreter,
  valeurInitiale,
  placeholder = 'Écrivez votre message…',
  desactive,
  autoFocus,
}: {
  enCours: boolean;
  surEnvoyer: (texte: string) => void;
  surArreter: () => void;
  valeurInitiale?: { texte: string; n: number };
  placeholder?: string;
  desactive?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [texte, setTexte] = useState(valeurInitiale?.texte ?? '');
  const [prerempliPrecedent, setPrerempliPrecedent] = useState(valeurInitiale);
  if (valeurInitiale !== prerempliPrecedent) {
    setPrerempliPrecedent(valeurInitiale);
    if (valeurInitiale) setTexte(valeurInitiale.texte);
  }
  const zone = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (valeurInitiale) zone.current?.focus();
  }, [valeurInitiale]);

  const envoyer = () => {
    const t = texte.trim();
    if (!t || enCours || desactive) return;
    surEnvoyer(t);
    setTexte('');
  };
  const touche = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      envoyer();
    }
  };
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        envoyer();
      }}
    >
      <label htmlFor={id} className="sr-only">
        Message pour Ari
      </label>
      <Textarea
        id={id}
        ref={zone}
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        onKeyDown={touche}
        placeholder={placeholder}
        rows={2}
        maxLength={8000}
        className="max-h-40 min-h-11 flex-1 resize-none"
        disabled={desactive}
        autoFocus={autoFocus}
        aria-describedby={`${id}-aide`}
      />
      <span id={`${id}-aide`} className="sr-only">
        Entrée pour envoyer, Maj+Entrée pour aller à la ligne.
      </span>
      {enCours ? (
        <Button type="button" variant="outline" className="h-11" onClick={surArreter}>
          <SquareIcon aria-hidden /> Arrêter
        </Button>
      ) : (
        <Button type="submit" className="h-11" disabled={!texte.trim() || desactive}>
          <SendIcon aria-hidden /> <span className="sr-only sm:not-sr-only">Envoyer</span>
        </Button>
      )}
    </form>
  );
}
