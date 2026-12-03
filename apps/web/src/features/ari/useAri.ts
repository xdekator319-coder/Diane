'use client';

/**
 * Hooks d'Ari.
 *
 * - `useAri()` : statut (`/api/ari/statut`, partagé entre composants, relu quand la configuration change)
 *   et `envoyer()` (conversation en flux).
 * - `useConversationAri()` : état d'une conversation **en mémoire seulement** (rien dans localStorage,
 *   IndexedDB ni Firestore), arrêt, nouvelle conversation, détresse, dé-pseudonymisation locale.
 */
import { type AudienceAri, type FonctionAri, type MessageAri, type ReponseStatutAri } from '@diane/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ErreurApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';

import { converserAri, lireStatutAri } from './client';
import { preparerHistorique } from './flux';
import { cleStatutAri } from './statut';

// ---------------------------------------------------------------------------
// Statut (cache partagé par utilisateur et version de configuration)
// ---------------------------------------------------------------------------

const cacheStatut = new Map<string, Promise<ReponseStatutAri>>();

function statutPour(cle: string): Promise<ReponseStatutAri> {
  let p = cacheStatut.get(cle);
  if (!p) {
    p = lireStatutAri();
    cacheStatut.set(cle, p);
    p.catch(() => cacheStatut.delete(cle));
  }
  return p;
}

export interface EtatAri {
  statut: ReponseStatutAri | null;
  chargement: boolean;
  erreur: string | null;
  /** Ari utilisable par cet utilisateur (statut serveur). */
  disponible: boolean;
  audience: AudienceAri | null;
  /** Relit le statut (quota restant…). */
  rafraichir: () => void;
  /** Met à jour localement le quota restant (événement `fin`). */
  majQuota: (restant: number) => void;
}

export function useAri(): EtatAri {
  const { acteur, config, peut } = useAuth();
  const [etat, setEtat] = useState<{
    cle: string;
    statut: ReponseStatutAri | null;
    erreur: string | null;
  } | null>(null);
  const [version, setVersion] = useState(0);
  // La clé change si l'utilisateur ou la configuration d'Ari/portail changent (temps réel).
  const cle = cleStatutAri(
    acteur,
    { ...config.ari, portailAri: config.portail.modules.ari?.actif },
    peut('ari.utiliser'),
    version,
  );

  // Session terminée : le cache est vidé (une reconnexion relit le statut et le quota).
  useEffect(() => {
    if (!acteur) cacheStatut.clear();
  }, [acteur]);

  useEffect(() => {
    if (!cle) return;
    let actif = true;
    statutPour(cle).then(
      (statut) => actif && setEtat({ cle, statut, erreur: null }),
      (e: unknown) =>
        actif &&
        setEtat({
          cle,
          statut: null,
          erreur: e instanceof ErreurApi ? e.message : 'Statut d’Ari indisponible.',
        }),
    );
    return () => {
      actif = false;
    };
  }, [cle]);

  const courant = etat && etat.cle === cle ? etat : null;
  const rafraichir = useCallback(() => {
    cacheStatut.clear();
    setVersion((v) => v + 1);
  }, []);
  const majQuota = useCallback((restant: number) => {
    setEtat((e) => (e?.statut ? { ...e, statut: { ...e.statut, quotaRestant: restant } } : e));
  }, []);

  return {
    statut: courant?.statut ?? null,
    chargement: !!cle && !courant,
    erreur: courant?.erreur ?? null,
    disponible: !!courant?.statut?.disponible,
    audience: courant?.statut?.audience ?? null,
    rafraichir,
    majQuota,
  };
}

// ---------------------------------------------------------------------------
// Conversation
// ---------------------------------------------------------------------------

export interface MessageAffiche extends MessageAri {
  id: string;
  /** Texte affiché (dé-pseudonymisé localement) ; `contenu` reste la version envoyée/reçue. */
  affichage: string;
  /** Réponse interrompue (arrêt, erreur). */
  interrompu?: boolean;
}

export interface OptionsConversation {
  audience: AudienceAri | null;
  /** Contexte pseudonymisé (données non fiables) joint à chaque envoi. */
  contexte?: string;
  dossierId?: string;
  /** Pseudonymisation des messages de l'utilisateur avant envoi (contexte de dossier). */
  pseudonymiser?: (texte: string) => string;
  /** Dé-pseudonymisation locale pour l'affichage. */
  depseudonymiser?: (texte: string) => string;
  /** Appelé à la fin d'une réponse (quota restant). */
  surFin?: (quotaRestant: number | undefined) => void;
}

export type SurchargeEnvoi = Partial<
  Pick<OptionsConversation, 'contexte' | 'dossierId' | 'pseudonymiser' | 'depseudonymiser'>
>;

export interface Conversation {
  messages: MessageAffiche[];
  enCours: boolean;
  erreur: string | null;
  /** Détresse signalée par le serveur pendant cette conversation. */
  detresse: boolean;
  /** Envoie un message ; `surcharge` remplace ponctuellement des options (ex. contexte figé au premier envoi). */
  envoyer: (texte: string, fonction: FonctionAri, surcharge?: SurchargeEnvoi) => Promise<string | null>;
  arreter: () => void;
  reinitialiser: () => void;
}

let compteurId = 0;
const nouvelId = () => `m${++compteurId}`;

const langueNavigateur = (): string | undefined =>
  typeof navigator !== 'undefined' && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(navigator.language)
    ? navigator.language
    : undefined;

export function useConversationAri(o: OptionsConversation): Conversation {
  const [messages, setMessages] = useState<MessageAffiche[]>([]);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [detresse, setDetresse] = useState(false);
  const controleur = useRef<AbortController | null>(null);
  const options = useRef(o);
  useEffect(() => {
    options.current = o;
  });
  const messagesRef = useRef<MessageAffiche[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Arrêt du flux si le composant est démonté.
  useEffect(() => () => controleur.current?.abort(), []);

  const arreter = useCallback(() => controleur.current?.abort(), []);

  const reinitialiser = useCallback(() => {
    controleur.current?.abort();
    setMessages([]);
    setErreur(null);
    setDetresse(false);
  }, []);

  const envoyer = useCallback(
    async (texte: string, fonction: FonctionAri, surcharge?: SurchargeEnvoi): Promise<string | null> => {
      const { audience, contexte, dossierId, pseudonymiser, depseudonymiser, surFin } = {
        ...options.current,
        ...surcharge,
      };
      const brut = texte.trim();
      if (!brut || !audience || controleur.current) return null;
      const envoye = pseudonymiser ? pseudonymiser(brut) : brut;
      const utilisateur: MessageAffiche = { id: nouvelId(), role: 'user', contenu: envoye, affichage: brut };
      const reponse: MessageAffiche = { id: nouvelId(), role: 'assistant', contenu: '', affichage: '' };
      const historique = preparerHistorique([...messagesRef.current, utilisateur]);
      setMessages((m) => [...m, utilisateur, reponse]);
      setErreur(null);
      setEnCours(true);
      const ctrl = new AbortController();
      controleur.current = ctrl;
      let accumule = '';
      const maj = (patch: Partial<MessageAffiche>) =>
        setMessages((m) => m.map((x) => (x.id === reponse.id ? { ...x, ...patch } : x)));
      try {
        await converserAri(
          {
            audience,
            fonction,
            messages: historique,
            ...(contexte ? { contexte } : {}),
            ...(dossierId ? { dossierId } : {}),
            ...(langueNavigateur() ? { langue: langueNavigateur() } : {}),
          },
          (e) => {
            if (e.type === 'texte') {
              accumule += e.contenu;
              maj({ contenu: accumule, affichage: depseudonymiser ? depseudonymiser(accumule) : accumule });
            } else if (e.type === 'detresse') {
              setDetresse(true);
            } else if (e.type === 'erreur') {
              setErreur(e.message);
              maj({ interrompu: true });
            } else if (e.type === 'fin') {
              surFin?.(e.quotaRestant);
            }
          },
          ctrl.signal,
        );
        return depseudonymiser ? depseudonymiser(accumule) : accumule;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          maj({ interrompu: true });
          return depseudonymiser ? depseudonymiser(accumule) : accumule;
        }
        setErreur(e instanceof ErreurApi ? e.message : 'Ari n’a pas pu répondre. Réessayez.');
        // Réponse vide : on la retire (le message de l'utilisateur reste, pour pouvoir le renvoyer).
        setMessages((m) => m.filter((x) => x.id !== reponse.id || x.contenu));
        return null;
      } finally {
        if (controleur.current === ctrl) controleur.current = null;
        setEnCours(false);
      }
    },
    [],
  );

  return { messages, enCours, erreur, detresse, envoyer, arreter, reinitialiser };
}
