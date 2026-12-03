'use client';

/**
 * Bouton « Télécharger mes données » (S-29) : lit, au moment du clic, ce que les règles permettent à
 * la personne de consulter (mêmes filtres que les écrans du portail), puis enregistre un fichier JSON
 * localement (aucun envoi réseau, aucune donnée dans l'URL).
 */
import type { AvecId, Dossier } from '@diane/shared';
import { getDocs, limit, orderBy, query, where, type Query } from 'firebase/firestore';
import { DownloadIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import { refs } from '@/lib/firestore';

import { construireExportPersonnel, nomFichierExport, type RubriqueExport } from '../logique/exportPersonnel';

async function lire(q: Query | null): Promise<RubriqueExport> {
  if (!q) return { etat: 'sans_objet' };
  try {
    const snap = await getDocs(q);
    return { etat: 'lu', elements: snap.docs.map((d) => d.data()) };
  } catch {
    return { etat: 'erreur' };
  }
}

async function lirePlan(dossierId: string): Promise<RubriqueExport> {
  const [objectifs, etapes] = await Promise.all([
    lire(query(refs.objectifs(dossierId), where('partageBeneficiaire', '==', true), orderBy('ordre', 'asc'))),
    lire(query(refs.etapes(dossierId), where('partageBeneficiaire', '==', true), orderBy('ordre', 'asc'))),
  ]);
  if (objectifs.etat !== 'lu' || etapes.etat !== 'lu') return { etat: 'erreur' };
  return { etat: 'lu', elements: [{ objectifs: objectifs.elements, etapes: etapes.elements }] };
}

export function TelechargementDonnees({ dossier }: { dossier: AvecId<Dossier> | null }) {
  const { utilisateurFirebase, profil, config } = useAuth();
  const [enCours, setEnCours] = useState(false);
  const uid = utilisateurFirebase?.uid ?? null;
  const modules = config.portail.modules;

  const telecharger = async () => {
    if (!uid || !profil) return;
    setEnCours(true);
    try {
      const id = dossier?.id ?? null;
      const [rendezVous, planPartage, documents, messages, consentements] = await Promise.all([
        lire(
          query(
            refs.rendezVous(),
            where('beneficiaireUid', '==', uid),
            where('visiblePortail', '==', true),
            orderBy('debut', 'asc'),
            limit(500),
          ),
        ),
        id && modules.planPartage.actif
          ? lirePlan(id)
          : Promise.resolve<RubriqueExport>({ etat: 'sans_objet' }),
        lire(
          id
            ? query(
                refs.documents(id),
                where('visiblePortail', '==', true),
                orderBy('creeLe', 'desc'),
                limit(500),
              )
            : null,
        ),
        lire(
          id && modules.messagerie.actif
            ? query(refs.messages(id), orderBy('creeLe', 'asc'), limit(2000))
            : null,
        ),
        lire(id ? query(refs.consentements(id), orderBy('date', 'desc'), limit(50)) : null),
      ]);
      const genereLe = new Date();
      const contenu = construireExportPersonnel({
        genereLe,
        organisme: config.organisme.nom,
        compte: { prenom: profil.prenom, nom: profil.nom, courriel: profil.courriel },
        dossier,
        rubriques: { rendezVous, planPartage, documents, messages, consentements },
      });
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(contenu, null, 2)], { type: 'application/json;charset=utf-8' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = nomFichierExport(genereLe);
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (id) {
        // S-29 : export de SES propres données (droit d'accès), autorisé au bénéficiaire par les règles.
        journaliser({
          action: 'export',
          cible: { type: 'droits', dossierId: id },
          details: 'Copie des données téléchargée depuis le portail',
        });
      }
      const partiel = [rendezVous, planPartage, documents, messages, consentements].some(
        (r) => r.etat === 'erreur',
      );
      if (partiel) {
        toast.warning('Fichier téléchargé, mais incomplet.', {
          description: 'Certaines rubriques n’ont pas pu être lues : elles sont signalées dans le fichier.',
        });
      } else {
        toast.success('Vos données sont téléchargées.');
      }
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="space-y-2">
      <p>
        Téléchargez tout de suite une copie de ce que vous voyez sur le portail (fichier lisible, format
        JSON). Les fichiers de vos documents ne sont pas inclus : ouvrez-les depuis « Documents ».
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full text-base sm:w-auto"
        disabled={enCours || !uid}
        onClick={() => void telecharger()}
      >
        {enCours ? <Spinner aria-hidden /> : <DownloadIcon aria-hidden />}
        Télécharger mes données
      </Button>
    </div>
  );
}
