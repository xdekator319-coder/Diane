'use client';

/**
 * Bulle de conversation Ari, montée dans les coquilles personnel et portail.
 *
 * - Visible seulement si `/api/ari/statut` indique Ari disponible pour l'audience de l'utilisateur.
 * - Bureau : panneau latéral ; mobile : plein écran. Échap ferme, le focus est piégé dans le panneau
 *   et rendu au bouton à la fermeture (Radix).
 * - Conversation en mémoire seulement (perdue à la fermeture de l'onglet) ; aucun contexte de dossier n'est
 *   envoyé depuis la bulle (voir `PanneauAriDossier` pour cela).
 */
import { LIBELLES_FONCTION_ARI, type FonctionAri } from '@diane/shared';
import { MessageSquarePlusIcon, SparklesIcon } from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

import { AnnonceAri, FilConversation, MentionAri, RessourcesUrgence, SaisieAri } from './composants';
import { SUGGESTIONS_ARI } from './suggestions';
import { useAri, useConversationAri, type Conversation, type EtatAri } from './useAri';

export function BulleAri() {
  const ari = useAri();
  const [ouvert, setOuvert] = useState(false);
  // La conversation survit à la fermeture du panneau (mémoire seulement, jamais persistée).
  const conv = useConversationAri({
    audience: ari.audience,
    surFin: (q) => q !== undefined && ari.majQuota(q),
  });

  if (!ari.disponible || !ari.statut || !ari.audience) return null;

  return (
    <>
      <Button
        type="button"
        onClick={() => setOuvert(true)}
        className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 h-12 rounded-full px-4 shadow-lg md:bottom-6"
        aria-haspopup="dialog"
        aria-expanded={ouvert}
      >
        <SparklesIcon aria-hidden className="size-5" />
        <span>Ari</span>
      </Button>
      <Sheet open={ouvert} onOpenChange={setOuvert}>
        <SheetContent
          side="right"
          className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        >
          <PanneauBulle ari={ari} conv={conv} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function PanneauBulle({ ari, conv }: { ari: EtatAri; conv: Conversation }) {
  const audience = ari.audience;
  const fonctions = ari.statut?.fonctions ?? [];
  const [fonction, setFonction] = useState<FonctionAri>(
    fonctions.includes('question_libre') ? 'question_libre' : (fonctions[0] ?? 'question_libre'),
  );
  const [prerempli, setPrerempli] = useState<{ texte: string; n: number } | undefined>();
  const suggestions = audience ? SUGGESTIONS_ARI[audience].filter((s) => fonctions.includes(s.fonction)) : [];
  const quota = ari.statut?.quotaRestant;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="border-b px-4 py-3 pr-12">
        <SheetTitle className="flex items-center gap-2">
          <SparklesIcon aria-hidden className="size-4" /> Ari, votre assistante
        </SheetTitle>
        <SheetDescription>
          Ari propose, vous décidez. Ne partagez pas de renseignements personnels (numéros, adresses…).
        </SheetDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select value={fonction} onValueChange={(v) => setFonction(v as FonctionAri)}>
            <SelectTrigger className="h-9 min-w-0 flex-1" aria-label="Type d’aide demandée">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {fonctions.map((f) => (
                <SelectItem key={f} value={f}>
                  {LIBELLES_FONCTION_ARI[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={conv.reinitialiser}
            disabled={conv.messages.length === 0 && !conv.enCours}
          >
            <MessageSquarePlusIcon aria-hidden /> Nouvelle conversation
          </Button>
        </div>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {conv.detresse && <RessourcesUrgence audience={audience} />}
        {conv.messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">Bonjour ! Comment puis-je vous aider ? Quelques idées :</p>
            <ul className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <li key={s.libelle}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-auto min-h-9 text-left whitespace-normal"
                    onClick={() => {
                      setFonction(s.fonction);
                      setPrerempli({ texte: s.texte, n: Date.now() });
                    }}
                  >
                    {s.libelle}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <FilConversation messages={conv.messages} enCours={conv.enCours} />
        )}
        {conv.erreur && (
          <Alert variant="destructive">
            <AlertDescription>{conv.erreur}</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="space-y-2 border-t px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <SaisieAri
          enCours={conv.enCours}
          surEnvoyer={(t) => void conv.envoyer(t, fonction)}
          surArreter={conv.arreter}
          valeurInitiale={prerempli}
          desactive={quota === 0}
          autoFocus
        />
        <MentionAri />
        {quota !== undefined && (
          <p className="text-xs text-muted-foreground">
            {quota === 0
              ? 'Quota du jour atteint : réessayez demain.'
              : `Demandes restantes aujourd’hui : ${quota}`}
          </p>
        )}
        <AnnonceAri enCours={conv.enCours} erreur={conv.erreur} />
      </div>
    </div>
  );
}
