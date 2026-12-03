'use client';

import { MicIcon, MicOffIcon } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Types minimaux de la Web Speech API (absents de lib.dom).
interface ResultatReconnaissance {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface EvenementReconnaissance extends Event {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [i: number]: ResultatReconnaissance };
}
interface ErreurReconnaissance extends Event {
  readonly error: string;
}
interface Reconnaissance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: EvenementReconnaissance) => void) | null;
  onerror: ((e: ErreurReconnaissance) => void) | null;
  onend: (() => void) | null;
}
type ConstructeurReconnaissance = new () => Reconnaissance;

function constructeur(): ConstructeurReconnaissance | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: ConstructeurReconnaissance;
    webkitSpeechRecognition?: ConstructeurReconnaissance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const MESSAGES_ERREUR: Record<string, string> = {
  'not-allowed': 'L’accès au microphone a été refusé.',
  'service-not-allowed': 'La dictée n’est pas autorisée sur cet appareil.',
  'no-speech': 'Aucune parole détectée.',
  network: 'La dictée nécessite une connexion Internet sur ce navigateur.',
  'audio-capture': 'Aucun microphone disponible.',
};

export interface ZoneDicteeProps {
  /** Reçoit chaque segment de texte FINAL reconnu (à ajouter au champ). */
  surTexte: (texte: string) => void;
  /** Langue BCP 47 (défaut `fr-CA`). */
  langue?: string;
  /** Libellé accessible (défaut : « Dicter »). */
  libelle?: string;
  className?: string;
}

/**
 * Bouton de dictée vocale (Web Speech API). MASQUÉ si le navigateur ne la prend pas en charge.
 * ⚠ Sur Chrome, l'audio est transcrit par un service en ligne de Google : ne pas dicter de données
 * identifiantes si la politique de l'organisme l'interdit ; inopérant hors-ligne.
 * ```tsx
 * <ZoneDictee surTexte={(t) => form.setValue('contenu', `${form.getValues('contenu')} ${t}`.trim())} />
 * ```
 */
export function ZoneDictee({ surTexte, langue = 'fr-CA', libelle = 'Dicter', className }: ZoneDicteeProps) {
  const prisEnCharge = useSyncExternalStore(
    () => () => undefined,
    () => constructeur() !== null,
    () => false,
  );
  const [ecoute, setEcoute] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const reconnaissance = useRef<Reconnaissance | null>(null);
  const rappel = useRef(surTexte);
  useEffect(() => {
    rappel.current = surTexte;
  }, [surTexte]);

  useEffect(() => () => reconnaissance.current?.abort(), []);

  if (!prisEnCharge) return null;

  const basculer = () => {
    if (ecoute) {
      reconnaissance.current?.stop();
      return;
    }
    const C = constructeur();
    if (!C) return;
    const r = new C();
    r.lang = langue;
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res?.isFinal) {
          const texte = res[0].transcript.trim();
          if (texte) rappel.current(texte);
        }
      }
    };
    r.onerror = (e) => setErreur(MESSAGES_ERREUR[e.error] ?? 'La dictée a été interrompue.');
    r.onend = () => setEcoute(false);
    reconnaissance.current = r;
    setErreur(null);
    try {
      r.start();
      setEcoute(true);
    } catch {
      setErreur('La dictée n’a pas pu démarrer.');
    }
  };

  return (
    <div className={cn('inline-flex flex-col gap-1', className)}>
      <Button
        type="button"
        variant={ecoute ? 'destructive' : 'outline'}
        size="sm"
        className="min-h-11 md:min-h-8"
        aria-pressed={ecoute}
        onClick={basculer}
      >
        {ecoute ? <MicOffIcon aria-hidden /> : <MicIcon aria-hidden />}
        {ecoute ? 'Arrêter la dictée' : libelle}
      </Button>
      <span className="sr-only" aria-live="polite">
        {ecoute ? 'Dictée en cours. Parlez maintenant.' : ''}
      </span>
      {erreur && (
        <span role="alert" className="text-destructive text-xs">
          {erreur}
        </span>
      )}
    </div>
  );
}
