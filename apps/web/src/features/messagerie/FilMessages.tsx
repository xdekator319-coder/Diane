'use client';

import type { Dossier } from '@diane/shared';
import { arrayUnion } from 'firebase/firestore';
import { CheckCheckIcon, CheckIcon, MessagesSquareIcon, SendIcon, WifiOffIcon } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';

import { Chargement, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { nomCompletProfil, useAuth } from '@/lib/auth';
import { formaterDate, formaterHeure, versDate } from '@/lib/dates';
import { modifierDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';
import { useEtatReseau } from '@/lib/hors-ligne';
import { cn } from '@/lib/utils';

import { TAILLE_FIL, useMessages } from './hooks';
import { recevoirBrouillons } from './logique/brouillons';
import { envoyerMessage } from './logique/envoi';
import {
  etatLecture,
  idsAMarquerLus,
  LONGUEUR_MAX_MESSAGE,
  regrouperParJour,
  type MessageMinimal,
} from './logique/fil';

export interface FilMessagesProps {
  dossier: Pick<Dossier, 'numero' | 'equipeIds' | 'beneficiaireUid'> & { id: string };
  /** Côté de l'interface : la personne accompagnée (portail) ou l'équipe (fiche dossier). */
  cote: 'beneficiaire' | 'personnel';
  /** Module « messagerie » du portail ouvert (notifications de la personne). */
  messagerieActive: boolean;
  /** Affiche la zone de saisie. */
  peutEcrire: boolean;
  /**
   * Point d'extension (ex. Ari) : contenu placé à côté du bouton « Envoyer ». Pour proposer un
   * brouillon, utilisez `injecterBrouillonMessage(dossierId, texte)`.
   */
  actionsSupplementaires?: ReactNode;
  /** Contenu affiché juste au-dessus de la zone de saisie (ex. rappel « en cas d'urgence »). */
  avantSaisie?: ReactNode;
  className?: string;
}

/** Point d'extension (ex. Ari) : saisie en cours, lisible par un composant de `actionsSupplementaires`. */
export interface ContexteSaisieMessage {
  dossierId: string;
  cote: FilMessagesProps['cote'];
  /** Brouillon actuel du champ de saisie. */
  texte: string;
  /** Remplace le brouillon (jamais envoyé automatiquement : la personne relit puis envoie). */
  remplacerTexte: (texte: string) => void;
}

const ContexteSaisie = createContext<ContexteSaisieMessage | null>(null);

/** Saisie du fil, depuis un composant rendu dans `actionsSupplementaires` ; `null` ailleurs. */
export function useSaisieMessage(): ContexteSaisieMessage | null {
  return useContext(ContexteSaisie);
}

function abonnerVisibilite(rappel: () => void) {
  document.addEventListener('visibilitychange', rappel);
  return () => document.removeEventListener('visibilitychange', rappel);
}

/** La page est-elle affichée (onglet au premier plan) ? Un message n'est « lu » que s'il est visible. */
function usePageVisible(): boolean {
  return useSyncExternalStore(
    abonnerVisibilite,
    () => document.visibilityState === 'visible',
    () => false,
  );
}

function nomAuteur(m: MessageMinimal, cote: FilMessagesProps['cote']): string {
  if (cote === 'beneficiaire') return m.auteurNom.trim() || 'Votre équipe';
  return m.auteurRole === 'beneficiaire'
    ? `${m.auteurNom.trim() || 'La personne'} (personne accompagnée)`
    : m.auteurNom.trim() || 'Membre de l’équipe';
}

/** Fil de messages d'un dossier, partagé entre le portail et la fiche dossier. */
export function FilMessages({
  dossier,
  cote,
  messagerieActive,
  peutEcrire,
  actionsSupplementaires,
  avantSaisie,
  className,
}: FilMessagesProps) {
  const { utilisateurFirebase, profil } = useAuth();
  const uid = utilisateurFirebase?.uid ?? null;
  const { enLigne } = useEtatReseau();
  const visible = usePageVisible();
  const messages = useMessages(dossier.id);
  const jours = useMemo(() => regrouperParJour(messages.donnees), [messages.donnees]);

  // --- Accusés de lecture ------------------------------------------------------------------
  const aMarquer = useMemo(() => (uid ? idsAMarquerLus(messages.donnees, uid) : []), [messages.donnees, uid]);
  const nouveaux = useMemo(() => new Set(aMarquer), [aMarquer]);
  const demandes = useRef(new Set<string>());
  useEffect(() => {
    if (!visible || !uid) return;
    const ids = aMarquer.filter((id) => !demandes.current.has(id)).slice(0, 400);
    if (ids.length === 0) return;
    const lot = nouveauLot();
    for (const id of ids) {
      demandes.current.add(id);
      modifierDocument(refs.message(dossier.id, id), { luPar: arrayUnion(uid) }, { lot });
    }
    validerLot(lot, { messageErreur: false }).catch(() => {
      for (const id of ids) demandes.current.delete(id);
    });
  }, [aMarquer, visible, uid, dossier.id]);

  // --- Défilement vers le dernier message ------------------------------------------------------
  const zone = useRef<HTMLDivElement>(null);
  const nombre = messages.donnees.length;
  useEffect(() => {
    const el = zone.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [nombre]);

  // --- Saisie ----------------------------------------------------------------------------------
  const idChamp = useId();
  const idAide = useId();
  const [texte, setTexte] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const champ = useRef<HTMLTextAreaElement>(null);

  useEffect(
    () =>
      recevoirBrouillons(dossier.id, (brouillon) => {
        setTexte((actuel) =>
          (actuel.trim() ? `${actuel}\n\n${brouillon}` : brouillon).slice(0, LONGUEUR_MAX_MESSAGE),
        );
        champ.current?.focus();
      }),
    [dossier.id],
  );

  const saisie = useMemo<ContexteSaisieMessage>(
    () => ({
      dossierId: dossier.id,
      cote,
      texte,
      remplacerTexte: (t) => {
        setTexte(t.slice(0, LONGUEUR_MAX_MESSAGE));
        setErreur(null);
        champ.current?.focus();
      },
    }),
    [dossier.id, cote, texte],
  );

  const envoyer = (e?: FormEvent) => {
    e?.preventDefault();
    const contenu = texte.trim();
    if (!contenu) {
      setErreur('Écrivez votre message avant de l’envoyer.');
      champ.current?.focus();
      return;
    }
    if (!uid || !profil) return;
    setErreur(null);
    setTexte('');
    const nom = nomCompletProfil(profil);
    envoyerMessage({ dossier, auteur: { uid, cote, nom }, contenu, messagerieActive }).catch(() => {
      // Le message est rendu à la personne pour qu'elle puisse réessayer.
      setTexte((actuel) => actuel || contenu);
    });
    champ.current?.focus();
  };

  // --- Rendu -----------------------------------------------------------------------------------
  let contenuFil: ReactNode;
  if (messages.chargement) {
    contenuFil = <Chargement variante="lignes" lignes={4} libelle="Chargement des messages…" />;
  } else if (messages.erreur) {
    contenuFil = (
      <Alert variant="destructive">
        <AlertTitle>Les messages n’ont pas pu être affichés</AlertTitle>
        <AlertDescription>
          {messages.accesRefuse
            ? 'Vous n’avez pas accès à ces messages pour le moment.'
            : 'Vérifiez votre connexion, puis rechargez la page.'}
        </AlertDescription>
      </Alert>
    );
  } else if (nombre === 0) {
    contenuFil = (
      <EtatVide
        icone={MessagesSquareIcon}
        titre="Aucun message pour l’instant"
        description={
          cote !== 'beneficiaire'
            ? 'Les échanges avec la personne apparaîtront ici.'
            : peutEcrire
              ? 'Écrivez votre premier message ci-dessous : votre équipe vous répondra dès que possible.'
              : 'Les messages de votre équipe apparaîtront ici.'
        }
      />
    );
  } else {
    contenuFil = (
      <div
        ref={zone}
        role="log"
        aria-live="polite"
        aria-label="Messages"
        tabIndex={0}
        className="max-h-[60vh] space-y-6 overflow-y-auto rounded-lg border bg-muted/30 p-3 focus-visible:outline-2 focus-visible:outline-ring sm:p-4"
      >
        {nombre >= TAILLE_FIL && (
          <p className="text-center text-xs text-muted-foreground">
            Seuls les {TAILLE_FIL} messages les plus récents sont affichés.
          </p>
        )}
        {jours.map((j) => (
          <section key={j.jour} aria-label={formaterDate(j.jour)}>
            <p className="mb-3 text-center text-xs font-medium text-muted-foreground">
              {formaterDate(j.jour)}
            </p>
            <ol className="space-y-3">
              {j.messages.map((m) => {
                const moi = m.auteurId === uid;
                const lecture = moi
                  ? etatLecture(
                      m,
                      cote === 'beneficiaire' ? { cote } : { cote, beneficiaireUid: dossier.beneficiaireUid },
                    )
                  : null;
                const date = versDate(m.creeLe);
                return (
                  <li key={m.id} className={cn('flex', moi ? 'justify-end' : 'justify-start')}>
                    <article
                      className={cn(
                        'max-w-[85%] rounded-2xl px-4 py-2.5 shadow-xs',
                        moi ? 'bg-primary text-primary-foreground' : 'border bg-background',
                      )}
                    >
                      <header
                        className={cn(
                          'mb-1 flex flex-wrap items-center gap-x-2 text-xs',
                          moi ? 'opacity-90' : 'text-muted-foreground',
                        )}
                      >
                        <span className="font-medium">{moi ? 'Vous' : nomAuteur(m, cote)}</span>
                        {date && <time dateTime={date.toISOString()}>{formaterHeure(date)}</time>}
                        {nouveaux.has(m.id) && <Badge variant="secondary">Nouveau</Badge>}
                      </header>
                      <p className="whitespace-pre-wrap break-words text-base">{m.contenu}</p>
                      {lecture && (
                        <p className="mt-1 flex items-center justify-end gap-1 text-xs opacity-90">
                          {lecture === 'non_lu' ? (
                            <>
                              <CheckIcon className="size-3.5" aria-hidden />
                              Envoyé
                            </>
                          ) : (
                            <>
                              <CheckCheckIcon className="size-3.5" aria-hidden />
                              {lecture === 'lu'
                                ? cote === 'beneficiaire'
                                  ? 'Lu par votre équipe'
                                  : 'Lu par la personne'
                                : 'Lu par l’équipe'}
                            </>
                          )}
                        </p>
                      )}
                    </article>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', className)}>
      {contenuFil}
      {peutEcrire && (
        <form onSubmit={envoyer} className="space-y-3" noValidate>
          {avantSaisie}
          <div className="space-y-1.5">
            <Label htmlFor={idChamp} className="text-base">
              {cote === 'beneficiaire' ? 'Votre message' : 'Message à la personne'}
            </Label>
            <Textarea
              id={idChamp}
              ref={champ}
              value={texte}
              rows={4}
              maxLength={LONGUEUR_MAX_MESSAGE}
              aria-invalid={erreur ? true : undefined}
              aria-describedby={idAide}
              className="min-h-28 text-base"
              onChange={(e) => {
                setTexte(e.target.value);
                if (erreur) setErreur(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) envoyer();
              }}
            />
            <div id={idAide} className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
              {erreur ? (
                <span className="font-medium text-destructive" role="alert">
                  {erreur}
                </span>
              ) : (
                <span>
                  {texte.length} / {LONGUEUR_MAX_MESSAGE} caractères
                </span>
              )}
              {!enLigne && (
                <span className="flex items-center gap-1">
                  <WifiOffIcon className="size-4" aria-hidden />
                  Hors connexion : le message partira dès le retour d’Internet.
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ContexteSaisie.Provider value={saisie}>{actionsSupplementaires}</ContexteSaisie.Provider>
            <Button type="submit" className="h-12 min-w-36 px-5 text-base">
              <SendIcon aria-hidden />
              Envoyer
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
