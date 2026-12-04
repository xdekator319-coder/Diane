'use client';

import { reponseExportDossierSchema, type DossierAvecId } from '@diane/shared';
import {
  CloudDownloadIcon,
  CloudOffIcon,
  DownloadIcon,
  EllipsisVerticalIcon,
  IdCardIcon,
  UserMinusIcon,
  UserPlusIcon,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { useConfirmation } from '@/components/commun';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { appelApi, enregistrerSurAppareil, ErreurApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { prechargerDossier, retirerDossierHorsLigne, useDossiersHorsLigne } from '@/lib/hors-ligne';

import { bilanRetraitAccesPortail, messageErreurRetraitAcces, retirerAccesPortail } from './accesPortail';
import { DialogueAccesPortail } from './DialogueAccesPortail';
import type { DroitsFiche } from './droits';
import { FicheTerrain } from './FicheTerrain';

/**
 * Actions de l'en-tête de la fiche : fiche de terrain, disponibilité hors ligne, accès au portail (création,
 * retrait), export (droit d'accès ; l'API journalise l'export).
 */
export function ActionsDossier({ dossier, droits }: { dossier: DossierAvecId; droits: DroitsFiche }) {
  const { acteur, config } = useAuth();
  const confirmer = useConfirmation();
  const horsLigne = useDossiersHorsLigne(acteur?.uid ?? null);
  const disponible = horsLigne.some((d) => d.id === dossier.id);
  const [terrain, setTerrain] = useState(false);
  const [portail, setPortail] = useState(false);
  const [occupe, setOccupe] = useState(false);

  // Accès au portail : rédacteurs de la fiche, dossier pas encore lié à un compte bénéficiaire.
  const peutPortail = droits.modifierBase && !droits.fige && dossier.beneficiaireUid === null;
  // Retrait (R-08) : mêmes droits, dossier lié à un compte.
  const peutRetirerPortail =
    droits.modifierBase && !droits.fige && typeof dossier.beneficiaireUid === 'string';
  // Export : superadmin ou membre de l'équipe du dossier (contrôle refait par l'API).
  const peutExporter = !!acteur && (acteur.role === 'superadmin' || dossier.equipeIds.includes(acteur.uid));

  const basculerHorsLigne = async () => {
    if (!acteur) return;
    if (disponible) {
      retirerDossierHorsLigne(acteur.uid, dossier.id);
      toast.success('Le dossier n’est plus marqué disponible hors ligne');
      return;
    }
    setOccupe(true);
    try {
      const r = await prechargerDossier(dossier.id, acteur, config);
      if (r.ok && r.echecs.length === 0) {
        toast.success('Dossier disponible hors ligne', {
          description: `${r.documents} élément(s) mis en cache.`,
        });
      } else if (r.ok) {
        toast.warning('Dossier partiellement disponible hors ligne', {
          description: 'Certaines sections n’ont pas pu être chargées.',
        });
      } else {
        toast.error('Le dossier n’a pas pu être préparé pour le hors-ligne.');
      }
    } catch {
      toast.error('Le dossier n’a pas pu être préparé pour le hors-ligne.');
    } finally {
      setOccupe(false);
    }
  };

  const retirerPortail = async () => {
    const ok = await confirmer({
      titre: 'Retirer l’accès au portail ?',
      description: `Le compte du portail lié à ce dossier sera supprimé : la personne ne pourra plus se connecter. Le dossier, ses pièces et ses messages sont conservés. Pour rouvrir le portail, utilisez ensuite « Créer l’accès au portail » : un compte neuf sera créé à l’adresse courriel de la fiche.${
        dossier.canal === 'portail'
          ? ' Ce dossier vient d’une pré-demande en ligne : cette adresse devra d’abord être confirmée avec la personne elle-même.'
          : ''
      }`,
      libelleConfirmer: 'Supprimer le compte',
      destructif: true,
    });
    if (!ok) return;
    setOccupe(true);
    try {
      const r = await retirerAccesPortail(dossier.id);
      // T-03 : le compte rendu mentionne les pièces masquées et le consentement neutralisé ; il reste affiché
      // plus longtemps quand une suite est à donner.
      toast.success(bilanRetraitAccesPortail(r), {
        duration: r.consentementNeutralise || r.piecesMasquees > 0 ? 15_000 : undefined,
      });
    } catch (e) {
      toast.error('L’accès au portail n’a pas été retiré', { description: messageErreurRetraitAcces(e) });
    } finally {
      setOccupe(false);
    }
  };

  const exporter = async () => {
    const ok = await confirmer({
      titre: 'Exporter le dossier ?',
      description:
        'Un fichier JSON contenant toutes les données du dossier que vos droits permettent de lire sera enregistré sur cet appareil. Conservez-le de manière sécurisée. L’export est journalisé.',
      libelleConfirmer: 'Exporter',
    });
    if (!ok) return;
    setOccupe(true);
    try {
      const donnees = await appelApi('GET', `/admin/dossiers/${encodeURIComponent(dossier.id)}/export`, {
        schema: reponseExportDossierSchema,
      });
      const blob = new Blob([JSON.stringify(donnees, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const nom = `dossier-${dossier.numero}.json`;
      const fichier = { blob, url, nom, liberer: () => URL.revokeObjectURL(url) };
      enregistrerSurAppareil(fichier);
      setTimeout(fichier.liberer, 1000);
      toast.success('Export enregistré', { description: nom });
    } catch (e) {
      toast.error('L’export a échoué', { description: e instanceof ErreurApi ? e.message : undefined });
    } finally {
      setOccupe(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => setTerrain(true)}>
          <IdCardIcon aria-hidden />
          Fiche de terrain
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="min-h-11 md:min-h-8"
              disabled={occupe}
              aria-label="Autres actions sur le dossier"
            >
              <EllipsisVerticalIcon aria-hidden />
              <span className="sm:hidden">Actions</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem className="min-h-11 md:min-h-8" onSelect={() => void basculerHorsLigne()}>
              {disponible ? <CloudOffIcon aria-hidden /> : <CloudDownloadIcon aria-hidden />}
              {disponible ? 'Retirer du hors-ligne' : 'Rendre disponible hors ligne'}
            </DropdownMenuItem>
            {(peutPortail || peutRetirerPortail || peutExporter) && <DropdownMenuSeparator />}
            {peutPortail && (
              <DropdownMenuItem className="min-h-11 md:min-h-8" onSelect={() => setPortail(true)}>
                <UserPlusIcon aria-hidden />
                Créer l’accès au portail
              </DropdownMenuItem>
            )}
            {peutRetirerPortail && (
              <DropdownMenuItem
                className="min-h-11 md:min-h-8"
                variant="destructive"
                onSelect={() => void retirerPortail()}
              >
                <UserMinusIcon aria-hidden />
                Retirer l’accès au portail
              </DropdownMenuItem>
            )}
            {peutExporter && (
              <DropdownMenuItem className="min-h-11 md:min-h-8" onSelect={() => void exporter()}>
                <DownloadIcon aria-hidden />
                Exporter le dossier (JSON)
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <FicheTerrain dossier={dossier} ouvert={terrain} surChangementOuvert={setTerrain} />
      {/* Reste monté après la création (le dossier devient lié) pour afficher le résultat. */}
      {portail && <DialogueAccesPortail dossier={dossier} ouvert surChangementOuvert={setPortail} />}
    </>
  );
}
