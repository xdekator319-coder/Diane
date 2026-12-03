'use client';

import { LIBELLES_MODULE_PORTAIL, MODULES_PORTAIL, nomComplet } from '@diane/shared';
import { getCountFromServer, limit, orderBy, query, where } from 'firebase/firestore';
import {
  BarChart3Icon,
  CalendarIcon,
  InboxIcon,
  SearchIcon,
  SettingsIcon,
  UserPlusIcon,
  UsersIcon,
  ZapIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { DateRelative, nomMembre, RechercheDossier, useMembresEquipe } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { lienListeDossiers } from '@/features/dossiers';
import { useAuth } from '@/lib/auth';
import { refs, traduireErreurFirestore, useCollection, type ErreurDonnees } from '@/lib/firestore';
import { useEtatReseau } from '@/lib/hors-ligne';

import { Bloc, EtatBloc, Indicateur } from './Bloc';

const CLASSE_BOUTON = 'min-h-11 justify-start md:min-h-9';
const LIMITE_PRE_DOSSIERS = 50;

/** Pré-dossiers en attente de validation (5 plus récents). */
export function BlocPreDossiers() {
  const requete = useMemo(
    () =>
      query(
        refs.dossiers(),
        where('statut', '==', 'pre_dossier'),
        orderBy('modifieLe', 'desc'),
        limit(LIMITE_PRE_DOSSIERS),
      ),
    [],
  );
  const { donnees, chargement, erreur } = useCollection(requete);
  const total = `${donnees.length}${donnees.length >= LIMITE_PRE_DOSSIERS ? '+' : ''}`;

  return (
    <Bloc
      titre="Pré-dossiers à valider"
      icone={InboxIcon}
      lien={{ href: '/pre-dossiers/', libelle: 'Traiter' }}
    >
      <EtatBloc
        chargement={chargement}
        erreur={erreur}
        vide={donnees.length === 0}
        messageVide="Aucune demande en attente."
      >
        <Indicateur valeur={total} libelle="demandes en attente" href="/pre-dossiers/" />
        <ul className="flex flex-col gap-2">
          {donnees.slice(0, 5).map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium">{nomComplet(d.identite)}</span>
              <span className="text-muted-foreground text-xs">
                reçu <DateRelative valeur={d.creeLe} />
              </span>
            </li>
          ))}
        </ul>
      </EtatBloc>
    </Bloc>
  );
}

/** Raccourcis de l'accueil : saisie rapide, recherche, agenda. */
export function BlocAccesRapide() {
  const [recherche, setRecherche] = useState(false);
  return (
    <Bloc titre="Accès rapide" icone={ZapIcon}>
      <div className="flex flex-col gap-2">
        <Button asChild className={CLASSE_BOUTON}>
          <Link href="/dossiers/nouveau/?mode=rapide">
            <UserPlusIcon aria-hidden data-icon="inline-start" />
            Saisie rapide d’un dossier
          </Link>
        </Button>
        <Button type="button" variant="outline" className={CLASSE_BOUTON} onClick={() => setRecherche(true)}>
          <SearchIcon aria-hidden data-icon="inline-start" />
          Rechercher un dossier
        </Button>
        <Button asChild variant="outline" className={CLASSE_BOUTON}>
          <Link href="/agenda/">
            <CalendarIcon aria-hidden data-icon="inline-start" />
            Ouvrir l’agenda
          </Link>
        </Button>
      </div>
      <RechercheDossier ouvert={recherche} onOuvertChange={setRecherche} />
    </Bloc>
  );
}

interface ComptesPilotage {
  actifs: number;
  enAttente: number;
  eleves: number;
  critiques: number;
  /** Dossiers actifs par personne référente (intervenants actifs). */
  charge: { uid: string; dossiers: number }[];
}

/** Comptes agrégés côté serveur (aucun document lu) ; formes de requête couvertes par les index existants. */
async function compterPilotage(intervenants: readonly string[]): Promise<ComptesPilotage> {
  const compter = async (...filtres: Parameters<typeof where>[]) =>
    (await getCountFromServer(query(refs.dossiers(), ...filtres.map((f) => where(...f))))).data().count;
  const [actifs, enAttente, eleves, critiques, ...charges] = await Promise.all([
    compter(['statut', '==', 'actif']),
    compter(['statut', '==', 'en_attente']),
    compter(['statut', '==', 'actif'], ['urgenceGlobale', '==', 'eleve']),
    compter(['statut', '==', 'actif'], ['urgenceGlobale', '==', 'critique']),
    ...intervenants.map((uid) => compter(['referentId', '==', uid], ['statut', '==', 'actif'])),
  ]);
  return {
    actifs,
    enAttente,
    eleves,
    critiques,
    charge: intervenants
      .map((uid, i) => ({ uid, dossiers: charges[i] ?? 0 }))
      .sort((a, b) => b.dossiers - a.dossiers),
  };
}

/** File active et répartition de la charge par intervenant (coordination). */
export function BlocPilotage() {
  const { enLigne } = useEtatReseau();
  const {
    membres,
    parUid,
    chargement: chargementMembres,
    erreur: erreurMembres,
  } = useMembresEquipe({
    roles: ['intervenant'],
  });
  const uids = useMemo(() => membres.map((m) => m.id), [membres]);
  const [etat, setEtat] = useState<{
    pour: readonly string[];
    comptes: ComptesPilotage | null;
    erreur: ErreurDonnees | null;
  } | null>(null);

  useEffect(() => {
    if (!enLigne || chargementMembres) return;
    let annule = false;
    compterPilotage(uids).then(
      (comptes) => {
        if (!annule) setEtat({ pour: uids, comptes, erreur: null });
      },
      (e: unknown) => {
        if (!annule) setEtat({ pour: uids, comptes: null, erreur: traduireErreurFirestore(e) });
      },
    );
    return () => {
      annule = true;
    };
  }, [enLigne, chargementMembres, uids]);

  const chargement = chargementMembres || !etat || etat.pour !== uids;
  const comptes = etat?.comptes ?? null;

  return (
    <Bloc
      titre="File active"
      icone={UsersIcon}
      lien={{ href: lienListeDossiers({ statut: 'actif' }), libelle: 'Liste des dossiers' }}
      className="lg:col-span-2"
    >
      {!enLigne && !comptes ? (
        <p className="text-muted-foreground text-sm">
          Les indicateurs de pilotage sont calculés en ligne seulement.
        </p>
      ) : (
        <EtatBloc
          chargement={chargement && !comptes}
          erreur={erreurMembres ?? etat?.erreur ?? null}
          vide={false}
          messageVide=""
        >
          {comptes && (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <Indicateur
                  valeur={comptes.actifs}
                  libelle="dossiers actifs"
                  href={lienListeDossiers({ statut: 'actif' })}
                />
                <Indicateur
                  valeur={comptes.enAttente}
                  libelle="dossiers en attente"
                  href={lienListeDossiers({ statut: 'en_attente' })}
                />
                <Indicateur
                  valeur={comptes.critiques}
                  libelle="urgences critiques"
                  href={lienListeDossiers({ statut: 'actif', urgence: 'critique' })}
                />
                <Indicateur
                  valeur={comptes.eleves}
                  libelle="urgences élevées"
                  href={lienListeDossiers({ statut: 'actif', urgence: 'eleve' })}
                />
              </div>
              <section aria-label="Répartition de la charge" className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Dossiers actifs par personne référente</h3>
                {comptes.charge.length === 0 ? (
                  <p className="text-muted-foreground text-sm">Aucun intervenant actif.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {comptes.charge.map((c) => {
                      const membre = parUid.get(c.uid);
                      return (
                        <li key={c.uid} className="flex items-center justify-between gap-2 text-sm">
                          <span>{membre ? nomMembre(membre) : 'Membre inconnu'}</span>
                          <span className="font-medium tabular-nums">
                            {c.dossiers} dossier{c.dossiers > 1 ? 's' : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </>
          )}
        </EtatBloc>
      )}
    </Bloc>
  );
}

/** Raccourci vers les statistiques. */
export function BlocStatistiques() {
  return (
    <Bloc titre="Statistiques" icone={BarChart3Icon}>
      <p className="text-muted-foreground text-sm">
        Indicateurs d’activité, délais de prise en charge, orientations et rendez-vous.
      </p>
      <Button asChild variant="outline" className={CLASSE_BOUTON}>
        <Link href="/statistiques/">Consulter les statistiques</Link>
      </Button>
    </Bloc>
  );
}

/** État de la configuration (superadmin) : modules du portail et double authentification. */
export function BlocConfiguration() {
  const { config, claims } = useAuth();
  const modules = config.portail.modules;
  return (
    <Bloc titre="Configuration" icone={SettingsIcon} lien={{ href: '/admin/portail/', libelle: 'Portail' }}>
      <section aria-label="Modules du portail" className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Modules du portail</h3>
        <ul className="flex flex-col gap-1.5">
          {MODULES_PORTAIL.map((m) => (
            <li key={m} className="flex items-center justify-between gap-2 text-sm">
              <span>{LIBELLES_MODULE_PORTAIL[m]}</span>
              <Badge variant={modules[m].actif ? 'default' : 'outline'}>
                {modules[m].actif ? 'Actif' : 'Inactif'}
              </Badge>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Double authentification" className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Double authentification</h3>
        <p className="text-sm">
          {config.securite.mfaObligatoire
            ? 'Obligatoire pour tout le personnel.'
            : 'Facultative : elle n’est pas exigée du personnel.'}{' '}
          {claims?.secondFacteur
            ? 'Votre session est validée par un second facteur.'
            : 'Votre session n’utilise pas de second facteur.'}
        </p>
        <Button asChild variant="outline" className={CLASSE_BOUTON}>
          <Link href="/admin/securite/">Paramètres de sécurité</Link>
        </Button>
      </section>
    </Bloc>
  );
}
