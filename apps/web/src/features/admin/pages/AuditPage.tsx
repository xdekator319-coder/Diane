'use client';

import {
  ACTIONS_AUDIT,
  LIBELLES_ACTION_AUDIT,
  LIBELLES_ROLE,
  type ActionAudit,
  type AvecId,
  type EntreeAudit,
} from '@diane/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { DownloadIcon, FilterIcon, ScrollTextIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import {
  AccesRefuse,
  ChampDate,
  EnTetePage,
  EtatVide,
  nomMembre,
  SelecteurMembreEquipe,
  TableauDonnees,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { journaliser } from '@/lib/audit';
import { Garde } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDateHeure } from '@/lib/dates';
import { traduireErreurFirestore } from '@/lib/firestore';

import { DetailEntreeAudit } from '../composants/DetailEntreeAudit';
import { chargerPageAudit, trouverDossierParNumero, type PageAudit } from '../donnees';
import {
  analyserSaisieDossier,
  bornesPeriode,
  construireRequeteAudit,
  csvJournalAudit,
  LIBELLES_SOURCE_AUDIT,
  MAX_ENTREES_EXPORT_AUDIT,
  periodeParDefaut,
  resumeFiltresAudit,
  TAILLE_LOT_EXPORT_AUDIT,
  TAILLE_PAGE_AUDIT,
  type CritereAudit,
  type FiltresAudit,
  type RequeteAudit,
} from '../logique/audit';
import { telechargerCsv } from '../logique/csv';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Journal d’audit' }];

type TypeCritere = CritereAudit['type'];

interface Consultation {
  filtres: FiltresAudit;
  requete: RequeteAudit;
}

type Resultat =
  | { pour: RequeteAudit; statut: 'ok'; page: PageAudit }
  | { pour: RequeteAudit; statut: 'erreur'; message: string; accesRefuse: boolean };

/** Noms des membres de l'équipe (actifs et inactifs), pour les entrées sans `acteurNom`. */
function useNomsActeurs(): Map<string, string> {
  const actifs = useMembresEquipe({ actif: true });
  const inactifs = useMembresEquipe({ actif: false });
  return useMemo(() => {
    const noms = new Map<string, string>();
    for (const [uid, m] of [...inactifs.parUid, ...actifs.parUid]) noms.set(uid, nomMembre(m));
    return noms;
  }, [actifs.parUid, inactifs.parUid]);
}

function JournalAudit() {
  const base = useId();
  const confirmer = useConfirmation();
  const noms = useNomsActeurs();

  // --- Saisie des filtres ---------------------------------------------------
  const defaut = useMemo(() => periodeParDefaut(), []);
  const [debut, setDebut] = useState<string | undefined>(defaut.debut);
  const [fin, setFin] = useState<string | undefined>(defaut.fin);
  const [typeCritere, setTypeCritere] = useState<TypeCritere>('aucun');
  const [acteurUid, setActeurUid] = useState<string | null>(null);
  const [action, setAction] = useState<ActionAudit>('connexion');
  const [saisieDossier, setSaisieDossier] = useState('');
  const [erreurFiltres, setErreurFiltres] = useState<string | null>(null);
  const [resolution, setResolution] = useState(false);

  // --- Consultation (requête appliquée) et résultats ----------------------------
  const [consultation, setConsultation] = useState<Consultation>(() => {
    const filtres: FiltresAudit = { critere: { type: 'aucun' }, ...defaut };
    return { filtres, requete: construireRequeteAudit(filtres) };
  });
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [suite, setSuite] = useState(false);
  const [exportEnCours, setExportEnCours] = useState(false);
  const [detail, setDetail] = useState<AvecId<EntreeAudit> | null>(null);

  useEffect(() => {
    let annule = false;
    const requete = consultation.requete;
    chargerPageAudit(requete, null, TAILLE_PAGE_AUDIT)
      .then((page) => {
        if (!annule) setResultat({ pour: requete, statut: 'ok', page });
      })
      .catch((e: unknown) => {
        if (annule) return;
        const erreur = traduireErreurFirestore(e);
        setResultat({
          pour: requete,
          statut: 'erreur',
          message: erreur.message,
          accesRefuse: erreur.code === 'acces_refuse',
        });
      });
    return () => {
      annule = true;
    };
  }, [consultation]);

  const courant = resultat?.pour === consultation.requete ? resultat : null;
  const chargement = courant === null;
  const page = courant?.statut === 'ok' ? courant.page : null;

  const appliquer = async (e: FormEvent) => {
    e.preventDefault();
    setErreurFiltres(null);
    const periode = bornesPeriode(debut, fin);
    if (periode.erreur) {
      setErreurFiltres(periode.erreur);
      return;
    }
    let critere: CritereAudit = { type: 'aucun' };
    if (typeCritere === 'acteur') {
      if (!acteurUid) {
        setErreurFiltres('Choisissez la personne dont vous voulez consulter les actions.');
        return;
      }
      critere = { type: 'acteur', uid: acteurUid };
    } else if (typeCritere === 'action') {
      critere = { type: 'action', action };
    } else if (typeCritere === 'dossier') {
      const saisie = analyserSaisieDossier(saisieDossier);
      if (!saisie) {
        setErreurFiltres('Saisissez un numéro de dossier (D-AAMMJJ-XXXX) ou son identifiant.');
        return;
      }
      if (saisie.type === 'identifiant') {
        critere = { type: 'dossier', dossierId: saisie.dossierId, numero: saisie.dossierId };
      } else {
        setResolution(true);
        try {
          const id = await trouverDossierParNumero(saisie.numero);
          if (!id) {
            setErreurFiltres(
              `Aucun dossier ne porte le numéro ${saisie.numero}. Pour un dossier effacé, saisissez son identifiant.`,
            );
            return;
          }
          critere = { type: 'dossier', dossierId: id, numero: saisie.numero };
        } catch (err) {
          setErreurFiltres(traduireErreurFirestore(err).message);
          return;
        } finally {
          setResolution(false);
        }
      }
    }
    const filtres: FiltresAudit = { critere, debut, fin };
    setConsultation({ filtres, requete: construireRequeteAudit(filtres) });
  };

  const chargerSuite = async () => {
    if (!page || page.fin) return;
    const requete = consultation.requete;
    setSuite(true);
    try {
      const suivante = await chargerPageAudit(requete, page.curseur, TAILLE_PAGE_AUDIT);
      setResultat((r) =>
        r?.pour === requete && r.statut === 'ok'
          ? {
              ...r,
              page: {
                entrees: [...r.page.entrees, ...suivante.entrees],
                curseur: suivante.curseur,
                fin: suivante.fin,
              },
            }
          : r,
      );
    } catch (err) {
      toast.error(traduireErreurFirestore(err).message);
    } finally {
      setSuite(false);
    }
  };

  const exporter = async () => {
    const resume = resumeFiltresAudit(consultation.filtres);
    const ok = await confirmer({
      titre: 'Exporter le journal en CSV ?',
      description: `Filtres : ${resume}. Au plus ${MAX_ENTREES_EXPORT_AUDIT.toLocaleString('fr-CA')} entrées. Le fichier contient des identifiants de personnes et de dossiers : conservez-le en lieu sûr. L’export est lui-même inscrit au journal.`,
      libelleConfirmer: 'Exporter',
    });
    if (!ok) return;
    setExportEnCours(true);
    try {
      const requete = consultation.requete;
      const entrees: AvecId<EntreeAudit>[] = [];
      let curseur: PageAudit['curseur'] = null;
      let termine = false;
      while (!termine && entrees.length < MAX_ENTREES_EXPORT_AUDIT) {
        const lot = await chargerPageAudit(
          requete,
          curseur,
          Math.min(TAILLE_LOT_EXPORT_AUDIT, MAX_ENTREES_EXPORT_AUDIT - entrees.length),
        );
        entrees.push(...lot.entrees);
        curseur = lot.curseur;
        termine = lot.fin;
      }
      telechargerCsv(csvJournalAudit(entrees, noms), `journal-audit-${dateCivileAujourdhui()}.csv`);
      const critere = consultation.filtres.critere;
      journaliser({
        action: 'export',
        cible: { type: 'audit', ...(critere.type === 'dossier' ? { dossierId: critere.dossierId } : {}) },
        details: `Export CSV du journal d’audit : ${entrees.length} entrée(s) ; ${resume}${termine ? '' : ' ; limité au maximum autorisé'}`,
      });
      if (termine) toast.success(`${entrees.length} entrée(s) exportée(s).`);
      else
        toast.warning(
          `Export limité aux ${entrees.length.toLocaleString('fr-CA')} entrées les plus récentes : réduisez la période pour obtenir la suite.`,
        );
    } catch (err) {
      toast.error(traduireErreurFirestore(err).message);
    } finally {
      setExportEnCours(false);
    }
  };

  const nomActeur = (e: EntreeAudit) => e.acteurNom ?? noms.get(e.acteurId) ?? null;

  const colonnes: ColumnDef<AvecId<EntreeAudit>, unknown>[] = [
    {
      id: 'date',
      header: 'Date',
      accessorFn: (e) => e.date.seconds,
      cell: ({ row }) => <span className="whitespace-nowrap">{formaterDateHeure(row.original.date)}</span>,
    },
    {
      id: 'acteur',
      header: 'Acteur',
      accessorFn: (e) => nomActeur(e) ?? e.acteurId,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span>{nomActeur(row.original) ?? 'Inconnu'}</span>
          <span className="text-muted-foreground text-xs">
            {LIBELLES_ROLE[row.original.acteurRole] ?? row.original.acteurRole}
          </span>
        </span>
      ),
    },
    {
      id: 'action',
      header: 'Action',
      accessorFn: (e) => LIBELLES_ACTION_AUDIT[e.action] ?? e.action,
    },
    {
      id: 'cible',
      header: 'Cible',
      accessorFn: (e) => `${e.cible.type}${e.cible.id ? ` · ${e.cible.id}` : ''}`,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span>{row.original.cible.type}</span>
          {row.original.cible.id && (
            <span className="text-muted-foreground max-w-48 truncate font-mono text-xs">
              {row.original.cible.id}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'source',
      header: 'Source',
      accessorFn: (e) => LIBELLES_SOURCE_AUDIT[e.source] ?? e.source,
      cell: ({ row }) => (
        <Badge variant={row.original.source === 'serveur' ? 'default' : 'outline'}>
          {row.original.source === 'serveur' ? 'Serveur' : 'Navigateur'}
        </Badge>
      ),
    },
  ];

  if (courant?.statut === 'erreur' && courant.accesRefuse) return <AccesRefuse />;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent>
          <form onSubmit={(e) => void appliquer(e)} noValidate className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${base}-debut`}>Du</Label>
                <ChampDate
                  id={`${base}-debut`}
                  value={debut}
                  onChange={setDebut}
                  max={fin}
                  className="h-11 md:h-9"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${base}-fin`}>Au (inclus)</Label>
                <ChampDate
                  id={`${base}-fin`}
                  value={fin}
                  onChange={setFin}
                  min={debut}
                  className="h-11 md:h-9"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${base}-critere`}>Filtrer par</Label>
                <Select value={typeCritere} onValueChange={(v) => setTypeCritere(v as TypeCritere)}>
                  <SelectTrigger id={`${base}-critere`} className="h-11 w-full md:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aucun">Aucun autre critère</SelectItem>
                    <SelectItem value="acteur">Personne (acteur)</SelectItem>
                    <SelectItem value="action">Type d’action</SelectItem>
                    <SelectItem value="dossier">Dossier</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                {typeCritere === 'acteur' && (
                  <>
                    <Label htmlFor={`${base}-acteur`}>Personne</Label>
                    <SelecteurMembreEquipe
                      id={`${base}-acteur`}
                      libelle="Personne"
                      valeur={acteurUid}
                      onChange={setActeurUid}
                    />
                  </>
                )}
                {typeCritere === 'action' && (
                  <>
                    <Label htmlFor={`${base}-action`}>Action</Label>
                    <Select value={action} onValueChange={(v) => setAction(v as ActionAudit)}>
                      <SelectTrigger id={`${base}-action`} className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ACTIONS_AUDIT.map((a) => (
                          <SelectItem key={a} value={a}>
                            {LIBELLES_ACTION_AUDIT[a]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
                {typeCritere === 'dossier' && (
                  <>
                    <Label htmlFor={`${base}-dossier`}>Numéro ou identifiant du dossier</Label>
                    <Input
                      id={`${base}-dossier`}
                      value={saisieDossier}
                      onChange={(e) => setSaisieDossier(e.target.value)}
                      placeholder="D-AAMMJJ-XXXX"
                      autoComplete="off"
                      className="h-11 md:h-9"
                    />
                  </>
                )}
              </div>
            </div>
            <p className="text-muted-foreground text-sm">
              Un seul critère à la fois en plus de la période (requêtes indexées). Les entrées sont triées de
              la plus récente à la plus ancienne.
            </p>
            {erreurFiltres && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{erreurFiltres}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="h-11 md:h-9" disabled={resolution}>
                {resolution ? <Spinner aria-hidden /> : <FilterIcon aria-hidden />}
                Appliquer les filtres
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 md:h-9"
                onClick={() => void exporter()}
                disabled={exportEnCours || chargement || (page?.entrees.length ?? 0) === 0}
              >
                {exportEnCours ? <Spinner aria-hidden /> : <DownloadIcon aria-hidden />}
                {exportEnCours ? 'Export en cours…' : 'Exporter en CSV'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {courant?.statut === 'erreur' && (
        <Alert variant="destructive">
          <AlertDescription>{courant.message}</AlertDescription>
        </Alert>
      )}

      <p className="text-muted-foreground text-sm" role="status">
        {chargement
          ? 'Chargement du journal…'
          : page
            ? `${page.entrees.length} entrée${page.entrees.length > 1 ? 's' : ''} affichée${page.entrees.length > 1 ? 's' : ''} — ${resumeFiltresAudit(consultation.filtres)}`
            : ''}
      </p>

      <TableauDonnees
        libelle="Entrées du journal d’audit"
        colonnes={colonnes}
        donnees={page?.entrees ?? []}
        chargement={chargement}
        taillePage={0}
        surActivationLigne={setDetail}
        vide={
          <EtatVide
            icone={ScrollTextIcon}
            titre="Aucune entrée"
            description="Aucune entrée du journal ne correspond à ces filtres."
          />
        }
      />

      {page && !page.fin && (
        <Button
          type="button"
          variant="outline"
          className="h-11 self-center md:h-9"
          onClick={() => void chargerSuite()}
          disabled={suite}
        >
          {suite && <Spinner aria-hidden />}
          Charger les entrées suivantes
        </Button>
      )}

      <DetailEntreeAudit
        entree={detail}
        nomActeur={detail ? nomActeur(detail) : null}
        onFermer={() => setDetail(null)}
      />
    </div>
  );
}

/** `/admin/audit/` — journal d'audit global, inaltérable (super administrateur). */
export default function AuditPage() {
  return (
    <>
      <EnTetePage
        titre="Journal d’audit"
        description="Traçabilité inaltérable des accès, consultations, créations, modifications, exports, changements de droits et de configuration."
        filAriane={FIL}
      />
      <Garde
        capacite="admin.audit"
        repli={<AccesRefuse description="Le journal d’audit global est réservé au super administrateur." />}
      >
        <JournalAudit />
      </Garde>
    </>
  );
}
