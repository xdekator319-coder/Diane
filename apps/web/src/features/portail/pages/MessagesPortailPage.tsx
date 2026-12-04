'use client';

import type { ConfigOrganisme } from '@diane/shared';
import { SirenIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EnTetePage } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ActionAriMessagePortail } from '@/features/ari/branchements/ActionAriMessage';
import { FilMessages } from '@/features/messagerie';

import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import { RessourcesUrgence } from '../composants/RessourcesUrgence';
import { usePortail } from '../hooks';

/** Rappel affiché au-dessus de la zone de saisie : la messagerie n'est pas un service d'urgence. */
function RappelUrgence() {
  return (
    <details className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-base font-medium">
        <SirenIcon className="size-5 shrink-0 text-destructive" aria-hidden />
        En cas d’urgence, n’attendez pas de réponse ici : appelez.
      </summary>
      <RessourcesUrgence titre="Numéros d’urgence et d’aide" className="mt-3 border-0 bg-transparent p-0" />
    </details>
  );
}

/** Texte affiché à la place de la zone de saisie pour un compte auto-inscrit (pré-dossier). */
export const TEXTE_MESSAGERIE_EN_ATTENTE =
  'La messagerie s’ouvrira lorsque votre demande aura été acceptée. D’ici là, joignez l’organisme aux coordonnées ci-dessous.';

/**
 * Compte auto-inscrit : il lit les messages éventuels de l'équipe mais ne peut pas écrire (règles). Pas de
 * zone de saisie, donc aucune tentative d'écriture : les coordonnées de l'organisme à la place.
 */
export function MessagerieEnAttente({
  organisme,
}: {
  organisme: Pick<ConfigOrganisme, 'nom' | 'telephone' | 'courriel' | 'adresse'>;
}) {
  const idTitre = useId();
  return (
    <section aria-labelledby={idTitre} className="space-y-3 rounded-lg border p-4">
      <h2 id={idTitre} className="text-lg font-semibold">
        Écrire à l’équipe
      </h2>
      <p className="text-base">{TEXTE_MESSAGERIE_EN_ATTENTE}</p>
      <CoordonneesOrganisme organisme={organisme} />
      <RappelUrgence />
    </section>
  );
}

/** Messages : fil d'échange avec l'équipe (aide à la formulation par Ari, si elle est proposée au portail). */
export default function MessagesPortailPage() {
  return <EspaceMessages actionsSupplementaires={<ActionAriMessagePortail />} />;
}

/**
 * Contenu de la page « Messages ». `actionsSupplementaires` est le point d'extension placé à côté
 * du bouton « Envoyer » (ex. Ari) ; pour proposer un brouillon : `injecterBrouillonMessage`.
 */
export function EspaceMessages({ actionsSupplementaires }: { actionsSupplementaires?: ReactNode }) {
  const { dossierId, dossier, modules, peut, autoInscrit, organisme } = usePortail();

  if (!dossierId || !modules.messagerie.actif) {
    return <AccesRefuse retour={{ href: '/portail/', libelle: 'Retour à mon espace' }} />;
  }

  return (
    <>
      <EnTetePage
        titre="Messages"
        description={
          autoInscrit
            ? 'Les messages de l’équipe au sujet de votre demande.'
            : 'Écrivez à votre équipe. Elle vous répondra dès que possible, en général sous quelques jours ouvrables.'
        }
      />
      {dossier.chargement ? (
        <Chargement libelle="Chargement de vos messages…" />
      ) : !dossier.donnees ? (
        <Alert variant="destructive">
          <AlertTitle>Vos messages n’ont pas pu être affichés</AlertTitle>
          <AlertDescription>Vérifiez votre connexion, puis rechargez la page.</AlertDescription>
        </Alert>
      ) : autoInscrit ? (
        <div className="space-y-4">
          <FilMessages
            dossier={dossier.donnees}
            cote="beneficiaire"
            messagerieActive={modules.messagerie.actif}
            peutEcrire={false}
          />
          <MessagerieEnAttente organisme={organisme} />
        </div>
      ) : (
        <FilMessages
          dossier={dossier.donnees}
          cote="beneficiaire"
          messagerieActive={modules.messagerie.actif}
          peutEcrire={
            dossier.donnees.statut !== 'clos' &&
            dossier.donnees.statut !== 'archive' &&
            dossier.donnees.statut !== 'refuse' &&
            peut('message.ecrire', { dossier: dossier.donnees })
          }
          avantSaisie={<RappelUrgence />}
          actionsSupplementaires={actionsSupplementaires}
        />
      )}
    </>
  );
}
