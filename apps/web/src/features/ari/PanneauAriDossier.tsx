'use client';

/**
 * Onglet « Ari » de la fiche dossier (personnel).
 *
 * 1. Les données sont lues avec les hooks temps réel, **seulement si `peut()` l'autorise** (fiche, foyer,
 *    évaluations, plan, orientations, notes d'équipe — jamais les notes confidentielles).
 * 2. `construireContexteDossier` assemble et pseudonymise le contexte sur l'appareil ; l'utilisateur voit
 *    exactement ce qui sera envoyé (aperçu repliable) avant d'envoyer.
 * 3. La réponse est dé-pseudonymisée localement pour l'affichage ; rien n'est enregistré (copie manuelle).
 */
import { LIBELLES_FONCTION_ARI, type DossierAvecId, type FonctionAri } from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { ClipboardCopyIcon, MessageSquarePlusIcon, SparklesIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Chargement, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';
import { versDate } from '@/lib/dates';
import { refs, useCollection, useDocument } from '@/lib/firestore';

import { ApercuEnvoi } from './ActionAri';
import { AnnonceAri, FilConversation, MentionAri, RessourcesUrgence, SaisieAri } from './composants';
import { construireContexteDossier, type ContexteDossierAri, type DonneesContexteDossier } from './contexte';
import { useAri, useConversationAri } from './useAri';

/** Actions proposées dans la fiche, avec la demande envoyée (les jetons sont déjà neutres). */
const ACTIONS_DOSSIER: readonly { fonction: FonctionAri; libelle: string; demande: string }[] = [
  {
    fonction: 'synthese_dossier',
    libelle: 'Résumer le dossier',
    demande: 'Rédige une synthèse structurée de ce dossier pour l’équipe.',
  },
  {
    fonction: 'preparer_entretien',
    libelle: 'Préparer la prochaine rencontre',
    demande:
      'Aide-moi à préparer ma prochaine rencontre avec [Personne A] : points à aborder, questions ouvertes, documents à vérifier.',
  },
  {
    fonction: 'suggerer_plan',
    libelle: 'Proposer des objectifs SMART',
    demande:
      'À partir de l’évaluation et du plan actuels, propose des objectifs SMART et leurs étapes, à co-construire avec [Personne A].',
  },
  {
    fonction: 'fiche_liaison',
    libelle: 'Brouillon de fiche de liaison',
    demande:
      'Rédige un brouillon de fiche de liaison pour une orientation vers un partenaire (destinataire : [à compléter]).',
  },
  {
    fonction: 'partenaires_pertinents',
    libelle: 'Partenaires pertinents',
    demande:
      'Parmi les partenaires de l’annuaire fournis, lesquels seraient pertinents pour les besoins de [Personne A], et pourquoi ?',
  },
];

interface Session {
  fonction: FonctionAri;
  libelle: string;
  demande: string;
  ctx: ContexteDossierAri;
}

export function PanneauAriDossier({ dossier }: { dossier: DossierAvecId }) {
  const ari = useAri();

  if (ari.chargement) return <Chargement variante="bloc" libelle="Vérification de la disponibilité d’Ari…" />;
  if (!ari.disponible || !ari.statut) {
    return (
      <EtatVide
        icone={SparklesIcon}
        titre="Ari n’est pas disponible"
        description={ari.erreur ?? 'L’assistante n’est pas activée pour votre profil.'}
      />
    );
  }
  if (!ari.statut.contexteDossier) {
    return (
      <EtatVide
        icone={SparklesIcon}
        titre="Contexte de dossier désactivé"
        description="L’administration n’autorise pas l’envoi d’un contexte de dossier à Ari. Vous pouvez utiliser la bulle Ari pour une aide générale, sans données du dossier."
      />
    );
  }
  return <PanneauDisponible dossier={dossier} />;
}

function PanneauDisponible({ dossier }: { dossier: DossierAvecId }) {
  const ari = useAri();
  const { acteur, peut } = useAuth();
  const id = dossier.id;
  const fonctions = ari.statut?.fonctions ?? [];
  const actions = ACTIONS_DOSSIER.filter((a) => fonctions.includes(a.fonction));
  const [choix, setChoix] = useState<FonctionAri | null>(null);
  const [session, setSession] = useState<Session | null>(null);

  // --- Droits fins (l'UI n'est pas une frontière de sécurité : les règles revérifient) ---------------
  const droits = useMemo(
    () => ({
      base: peut('dossier.lireBase', { dossier }),
      sensible: peut('dossier.lireSensible', { dossier }),
      plan: peut('plan.lire', { dossier }),
      orientations: peut('orientation.lire', { dossier }),
      notes: peut('note.lire', { dossier, note: { confidentialite: 'equipe', cercle: [], auteurId: '' } }),
      partenaires: peut('partenaire.lire'),
    }),
    [peut, dossier],
  );

  // --- Lectures (abonnements suspendus si non autorisés) ----------------------------------------------
  const qFoyer = useMemo(
    () => (acteur && droits.base ? query(refs.foyer(id)) : null),
    [acteur, droits.base, id],
  );
  const qContacts = useMemo(
    () => (acteur && droits.base ? query(refs.contacts(id)) : null),
    [acteur, droits.base, id],
  );
  const qEvaluations = useMemo(
    () => (acteur && droits.sensible ? query(refs.evaluations(id), orderBy('date', 'desc'), limit(1)) : null),
    [acteur, droits.sensible, id],
  );
  const qObjectifs = useMemo(
    () => (acteur && droits.plan ? query(refs.objectifs(id)) : null),
    [acteur, droits.plan, id],
  );
  const qEtapes = useMemo(
    () => (acteur && droits.plan ? query(refs.etapes(id)) : null),
    [acteur, droits.plan, id],
  );
  const qOrientations = useMemo(
    () => (acteur && droits.orientations ? query(refs.orientations(id)) : null),
    [acteur, droits.orientations, id],
  );
  // Notes d'équipe uniquement (filtre exigé par les règles) ; les confidentielles ne sont jamais lues ici.
  const qNotes = useMemo(
    () =>
      acteur && droits.notes
        ? query(refs.notes(id), where('confidentialite', '==', 'equipe'), orderBy('date', 'desc'), limit(8))
        : null,
    [acteur, droits.notes, id],
  );
  const qPartenaires = useMemo(
    () =>
      acteur && droits.partenaires && choix === 'partenaires_pertinents'
        ? query(refs.partenaires(), where('actif', '==', true), limit(60))
        : null,
    [acteur, droits.partenaires, choix],
  );

  const foyer = useCollection(qFoyer);
  const contacts = useCollection(qContacts);
  const evaluations = useCollection(qEvaluations);
  const objectifs = useCollection(qObjectifs);
  const etapes = useCollection(qEtapes);
  const orientations = useCollection(qOrientations);
  const notes = useCollection(qNotes);
  const partenaires = useCollection(qPartenaires);
  const referent = useDocument(dossier.referentId ? refs.membreEquipe(dossier.referentId) : null);

  const chargement = [foyer, contacts, evaluations, objectifs, etapes, orientations, notes, partenaires].some(
    (e) => e.chargement,
  );

  const donnees = useMemo<DonneesContexteDossier>(
    () => ({
      dossier,
      foyer: foyer.donnees ?? [],
      contacts: contacts.donnees ?? [],
      personnel: referent.donnees ? [{ nom: referent.donnees.nom, prenom: referent.donnees.prenom }] : [],
      evaluations: (evaluations.donnees ?? []).map((e) => ({ ...e, date: versDate(e.date) })),
      objectifs: objectifs.donnees ?? [],
      etapes: etapes.donnees ?? [],
      orientations: (orientations.donnees ?? []).map((o) => ({ ...o, dateEnvoi: versDate(o.dateEnvoi) })),
      notes: (notes.donnees ?? []).map((n) => ({ ...n, date: versDate(n.date) })),
      partenaires: choix === 'partenaires_pertinents' ? (partenaires.donnees ?? []) : [],
    }),
    [
      dossier,
      foyer.donnees,
      contacts.donnees,
      referent.donnees,
      evaluations.donnees,
      objectifs.donnees,
      etapes.donnees,
      orientations.donnees,
      notes.donnees,
      partenaires.donnees,
      choix,
    ],
  );

  const action = actions.find((a) => a.fonction === choix) ?? null;
  // Contexte recalculé tant que la conversation n'a pas commencé ; figé ensuite (session).
  // (mémoïsé automatiquement par le React Compiler)
  const apercu = action && !session ? construireContexteDossier(donnees) : null;
  const ctx = session?.ctx ?? apercu;

  const conv = useConversationAri({
    audience: ari.audience,
    contexte: session?.ctx.contexte,
    dossierId: id,
    pseudonymiser: (t) => ctx?.pseudonymiseur.pseudonymiser(t) ?? t,
    depseudonymiser: (t) => ctx?.pseudonymiseur.depseudonymiser(t) ?? t,
    surFin: (q) => q !== undefined && ari.majQuota(q),
  });

  const demarrer = () => {
    if (!action || !apercu) return;
    setSession({ fonction: action.fonction, libelle: action.libelle, demande: action.demande, ctx: apercu });
    // Le contexte est figé pour toute la conversation (les relances réutilisent la même table de jetons).
    void conv.envoyer(action.demande, action.fonction, {
      contexte: apercu.contexte,
      pseudonymiser: (t) => apercu.pseudonymiseur.pseudonymiser(t),
      depseudonymiser: (t) => apercu.pseudonymiseur.depseudonymiser(t),
    });
  };

  const nouvelle = () => {
    conv.reinitialiser();
    setSession(null);
    setChoix(null);
  };

  const derniere = [...conv.messages].reverse().find((m) => m.role === 'assistant' && m.affichage);
  const copier = async () => {
    if (!derniere) return;
    try {
      await navigator.clipboard.writeText(derniere.affichage);
      toast.success('Réponse copiée.');
    } catch {
      toast.error('La copie a échoué.');
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="flex items-center gap-2">
            <SparklesIcon aria-hidden className="size-4" /> Ari pour ce dossier
          </CardTitle>
          <CardDescription>
            Les noms sont remplacés par des jetons et les coordonnées retirées avant l’envoi ; les notes
            confidentielles ne sont jamais transmises. Ari propose, vous validez.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!session ? (
            <>
              <div role="group" aria-label="Actions Ari" className="flex flex-wrap gap-2">
                {actions.map((a) => (
                  <Button
                    key={a.fonction}
                    type="button"
                    variant={choix === a.fonction ? 'default' : 'outline'}
                    className="h-11 md:h-9"
                    aria-pressed={choix === a.fonction}
                    onClick={() => setChoix(a.fonction)}
                  >
                    {a.libelle}
                  </Button>
                ))}
              </div>
              {action && (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">{LIBELLES_FONCTION_ARI[action.fonction]}</p>
                  {chargement ? (
                    <Chargement variante="lignes" lignes={3} libelle="Préparation du contexte…" />
                  ) : apercu ? (
                    <>
                      <ApercuEnvoi
                        demande={action.demande}
                        contexte={apercu.contexte}
                        p={apercu.pseudonymiseur}
                      />
                      {apercu.tronque && (
                        <p className="text-xs text-muted-foreground">
                          Le contexte a été raccourci pour respecter la limite.
                        </p>
                      )}
                      <Button
                        type="button"
                        className="h-11 md:h-9"
                        onClick={demarrer}
                        disabled={ari.statut?.quotaRestant === 0}
                      >
                        <SparklesIcon aria-hidden /> Envoyer à Ari
                      </Button>
                    </>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{session.libelle}</p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    onClick={() => void copier()}
                    disabled={!derniere || conv.enCours}
                  >
                    <ClipboardCopyIcon aria-hidden /> Copier la réponse
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={nouvelle}>
                    <MessageSquarePlusIcon aria-hidden /> Nouvelle demande
                  </Button>
                </div>
              </div>
              <ApercuEnvoi contexte={session.ctx.contexte} p={session.ctx.pseudonymiseur} />
              {conv.detresse && <RessourcesUrgence audience={ari.audience} />}
              <FilConversation messages={conv.messages} enCours={conv.enCours} />
              {conv.erreur && (
                <Alert variant="destructive">
                  <AlertTitle>Ari n’a pas pu répondre</AlertTitle>
                  <AlertDescription>{conv.erreur}</AlertDescription>
                </Alert>
              )}
              <SaisieAri
                enCours={conv.enCours}
                surEnvoyer={(t) => void conv.envoyer(t, session.fonction)}
                surArreter={conv.arreter}
                placeholder="Poser une question de suivi…"
                desactive={ari.statut?.quotaRestant === 0}
              />
            </div>
          )}
          <MentionAri />
          <AnnonceAri enCours={conv.enCours} erreur={conv.erreur} />
        </CardContent>
      </Card>
    </div>
  );
}
