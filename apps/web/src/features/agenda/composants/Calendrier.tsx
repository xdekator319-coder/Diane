'use client';

import {
  CATEGORIES_RDV,
  LIBELLES_CATEGORIE_RDV,
  LIBELLES_STATUT_RDV,
  STATUTS_RDV,
  type CategorieRendezVous,
  type StatutRendezVous,
} from '@diane/shared';
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon, DownloadIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Chargement, EtatVide, nomMembre, useMembresEquipe } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/lib/auth';

import {
  LIMITE_PERIODE,
  useDroitsAgenda,
  useFuseau,
  useRendezVousPeriode,
  useSalles,
  type RendezVousAvecId,
} from '../donnees';
import {
  bornesPeriode,
  deplacerReference,
  joursPeriode,
  LIBELLES_VUE,
  periodeVue,
  titrePeriode,
  VUES_AGENDA,
  type VueAgenda,
} from '../logique/calendrier';
import { ajouterJours, dateCivileDansFuseau } from '../logique/fuseau';
import { DetailRendezVous } from './DetailRendezVous';
import { DialogueExport } from './DialogueExport';
import { DialogueRendezVous } from './DialogueRendezVous';
import { useMaintenant } from './useMaintenant';
import { VueGrille } from './VueGrille';
import { VueListe } from './VueListe';
import { VueMois } from './VueMois';

const ROLES_AGENDA = ['superadmin', 'admin', 'intervenant', 'accueil'] as const;
const ID_TITRE = 'titre-periode-agenda';

type Edition = { rendezVous: RendezVousAvecId } | { date?: string; heure?: string } | null;

/** Agenda intégré : vues jour, semaine, mois et liste ; filtres ; création, fiche, pointage, export. */
export function Calendrier() {
  const { acteur } = useAuth();
  const droits = useDroitsAgenda();
  const fuseau = useFuseau();
  const maintenant = useMaintenant();
  const aujourdhui = dateCivileDansFuseau(maintenant, fuseau);
  const { membres } = useMembresEquipe({ roles: ROLES_AGENDA });
  const salles = useSalles(droits.lireRessources);

  const [vue, setVue] = useState<VueAgenda>('semaine');
  const [referenceChoisie, setReference] = useState<string | null>(null);
  const reference = referenceChoisie ?? aujourdhui;
  const [intervenant, setIntervenant] = useState<string>(
    acteur?.role === 'intervenant' ? acteur.uid : 'tous',
  );
  const [salle, setSalle] = useState<string>('toutes');
  const [categorie, setCategorie] = useState<CategorieRendezVous | 'toutes'>('toutes');
  const [statut, setStatut] = useState<StatutRendezVous | 'tous'>('tous');

  const [edition, setEdition] = useState<Edition>(null);
  const [detail, setDetail] = useState<RendezVousAvecId | null>(null);
  const [exportOuvert, setExportOuvert] = useState(false);

  const periode = periodeVue(vue, reference);
  const bornes = bornesPeriode(periode, fuseau);
  const { donnees, chargement, erreur } = useRendezVousPeriode({
    ...bornes,
    intervenantId: intervenant === 'tous' ? null : intervenant,
    actif: droits.lire,
  });
  const filtres = useMemo(
    () =>
      donnees.filter(
        (r) =>
          (salle === 'toutes' || (r.lieu.type === 'salle' && r.lieu.salleId === salle)) &&
          (categorie === 'toutes' || r.categorie === categorie) &&
          (statut === 'tous' || r.statut === statut),
      ),
    [donnees, salle, categorie, statut],
  );

  const choisirJour = (date: string) => {
    setReference(date);
    setVue('jour');
  };
  const nouveau = (date?: string, heure?: string) => setEdition({ date, heure });

  const filtresActifs =
    intervenant !== 'tous' || salle !== 'toutes' || categorie !== 'toutes' || statut !== 'tous';

  return (
    <div className="flex flex-col gap-4">
      {/* Barre de navigation */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-11 md:size-9"
            onClick={() => setReference(deplacerReference(vue, reference, -1))}
            aria-label="Période précédente"
          >
            <ChevronLeftIcon aria-hidden />
          </Button>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => setReference(null)}>
            Aujourd’hui
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-11 md:size-9"
            onClick={() => setReference(deplacerReference(vue, reference, 1))}
            aria-label="Période suivante"
          >
            <ChevronRightIcon aria-hidden />
          </Button>
          <h2 id={ID_TITRE} className="text-lg font-semibold first-letter:uppercase" aria-live="polite">
            {titrePeriode(vue, reference)}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            value={vue}
            onValueChange={(v) => v && setVue(v as VueAgenda)}
            aria-label="Affichage"
          >
            {VUES_AGENDA.map((v) => (
              <ToggleGroupItem key={v} value={v} className="h-11 px-3 md:h-9">
                {LIBELLES_VUE[v]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => setExportOuvert(true)}>
            <DownloadIcon aria-hidden />
            Exporter
          </Button>
          {droits.ecrire && (
            <Button className="h-11 md:h-9" onClick={() => nouveau(vue === 'jour' ? reference : undefined)}>
              <PlusIcon aria-hidden />
              Nouveau rendez-vous
            </Button>
          )}
        </div>
      </div>

      {/* Filtres */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-intervenant">Intervenant·e</Label>
          <Select value={intervenant} onValueChange={setIntervenant}>
            <SelectTrigger id="filtre-intervenant" className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les rendez-vous</SelectItem>
              {acteur && <SelectItem value={acteur.uid}>Mes rendez-vous</SelectItem>}
              {membres
                .filter((m) => m.id !== acteur?.uid)
                .map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {nomMembre(m)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-salle">Salle</Label>
          <Select value={salle} onValueChange={setSalle}>
            <SelectTrigger id="filtre-salle" className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="toutes">Toutes les salles et lieux</SelectItem>
              {salles.donnees.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.nom}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-categorie">Catégorie</Label>
          <Select value={categorie} onValueChange={(v) => setCategorie(v as CategorieRendezVous | 'toutes')}>
            <SelectTrigger id="filtre-categorie" className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="toutes">Toutes les catégories</SelectItem>
              {CATEGORIES_RDV.map((c) => (
                <SelectItem key={c} value={c}>
                  {LIBELLES_CATEGORIE_RDV[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-statut">Statut</Label>
          <Select value={statut} onValueChange={(v) => setStatut(v as StatutRendezVous | 'tous')}>
            <SelectTrigger id="filtre-statut" className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les statuts</SelectItem>
              {STATUTS_RDV.map((s) => (
                <SelectItem key={s} value={s}>
                  {LIBELLES_STATUT_RDV[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-muted-foreground text-sm" aria-live="polite">
        {chargement
          ? 'Chargement des rendez-vous…'
          : `${filtres.length} rendez-vous${filtresActifs ? ' (filtrés)' : ''} sur la période.`}
        {donnees.length >= LIMITE_PERIODE &&
          ` Seuls les ${LIMITE_PERIODE} premiers sont chargés : resserrez la période ou les filtres.`}
      </p>

      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur.message}
        </p>
      )}

      {chargement ? (
        <Chargement variante="bloc" libelle="Chargement de l’agenda…" />
      ) : vue === 'liste' ? (
        filtres.length === 0 ? (
          <EtatVide
            icone={CalendarDaysIcon}
            titre="Aucun rendez-vous sur cette période"
            description={filtresActifs ? 'Modifiez les filtres pour élargir la recherche.' : undefined}
          />
        ) : (
          <VueListe
            rendezVous={filtres}
            fuseau={fuseau}
            aujourdhui={aujourdhui}
            onOuvrir={setDetail}
            titreNiveau="h3"
          />
        )
      ) : vue === 'mois' ? (
        <VueMois
          reference={reference}
          rendezVous={filtres}
          fuseau={fuseau}
          aujourdhui={aujourdhui}
          onNaviguer={setReference}
          onChoisirJour={choisirJour}
          onOuvrir={setDetail}
          idTitre={ID_TITRE}
        />
      ) : (
        <VueGrille
          jours={joursPeriode(periode)}
          rendezVous={filtres}
          fuseau={fuseau}
          maintenant={maintenant}
          onOuvrir={setDetail}
          onCreer={droits.ecrire ? nouveau : undefined}
          onChoisirJour={choisirJour}
        />
      )}

      <DetailRendezVous
        rendezVous={detail}
        onFermer={() => setDetail(null)}
        onModifier={(r) => setEdition({ rendezVous: r })}
      />
      {droits.ecrire && (
        <DialogueRendezVous
          ouvert={edition !== null}
          onOuvertChange={(o) => !o && setEdition(null)}
          rendezVous={edition && 'rendezVous' in edition ? edition.rendezVous : null}
          dateInitiale={edition && !('rendezVous' in edition) ? edition.date : undefined}
          heureInitiale={edition && !('rendezVous' in edition) ? edition.heure : undefined}
        />
      )}
      <DialogueExport
        ouvert={exportOuvert}
        onOuvertChange={setExportOuvert}
        du={periode.debut}
        au={ajouterJours(periode.finExclue, -1)}
      />
    </div>
  );
}
