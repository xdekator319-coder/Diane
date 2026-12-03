'use client';

import {
  LIBELLES_STATUT_RDV,
  LIBELLES_TYPE_LIEU_RDV,
  LIBELLES_TYPE_NOTIFICATION,
  nomComplet,
} from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { BellIcon, CalendarIcon, FolderOpenIcon, ListTodoIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { BadgeUrgence, DateRelative, lienFicheDossier } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { lienListeDossiers } from '@/features/dossiers';
import { estLienInterne } from '@/features/notifications';
import {
  dateCivileAujourdhui,
  formaterDate,
  formaterDateHeure,
  formaterHeure,
  FORMATS_DATE,
} from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { Bloc, EtatBloc, Indicateur } from './Bloc';
import {
  bornesJour,
  dossiersSansContact,
  dossiersUrgents,
  estEnRetard,
  joursSansContact,
  trierTaches,
} from './calculs';

/** Plafond de lecture de « mes dossiers actifs » (au-delà, les indicateurs portent la mention « + »). */
const LIMITE_MES_DOSSIERS = 200;
const ELEMENTS_AFFICHES = 5;
const CLASSE_LIEN = 'font-medium underline-offset-4 hover:underline';

/** Mes dossiers actifs, urgences élevées ou critiques, dossiers sans contact (intervenant). */
export function BlocMesDossiers({
  uid,
  seuilInactiviteJours,
}: {
  uid: string;
  seuilInactiviteJours: number;
}) {
  const [maintenant] = useState(() => new Date());
  const requete = useMemo(
    () =>
      query(
        refs.dossiers(),
        where('equipeIds', 'array-contains', uid),
        where('statut', '==', 'actif'),
        orderBy('modifieLe', 'desc'),
        limit(LIMITE_MES_DOSSIERS),
      ),
    [uid],
  );
  const { donnees, chargement, erreur } = useCollection(requete);
  const urgents = useMemo(() => dossiersUrgents(donnees), [donnees]);
  const inactifs = useMemo(
    () => dossiersSansContact(donnees, seuilInactiviteJours, maintenant),
    [donnees, seuilInactiviteJours, maintenant],
  );
  const plafond = donnees.length >= LIMITE_MES_DOSSIERS ? '+' : '';

  return (
    <Bloc
      titre="Mes dossiers"
      icone={FolderOpenIcon}
      lien={{ href: lienListeDossiers({ statut: 'actif', mesDossiers: true }), libelle: 'Tous mes dossiers' }}
      className="lg:col-span-2"
    >
      <EtatBloc
        chargement={chargement}
        erreur={erreur}
        vide={donnees.length === 0}
        messageVide="Aucun dossier actif ne vous est confié."
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Indicateur
            valeur={`${donnees.length}${plafond}`}
            libelle="dossiers actifs"
            href={lienListeDossiers({ statut: 'actif', mesDossiers: true })}
          />
          <Indicateur valeur={`${urgents.length}${plafond}`} libelle="urgences élevées ou critiques" />
          <Indicateur
            valeur={`${inactifs.length}${plafond}`}
            libelle={`sans contact depuis ${seuilInactiviteJours} jours ou plus`}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section aria-label="Urgences élevées ou critiques" className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">Urgences élevées ou critiques</h3>
            {urgents.length === 0 ? (
              <p className="text-muted-foreground text-sm">Aucune urgence élevée ou critique.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {urgents.slice(0, ELEMENTS_AFFICHES).map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <Link href={lienFicheDossier(d.id)} className={CLASSE_LIEN}>
                      {nomComplet(d.identite)}{' '}
                      <span className="text-muted-foreground font-mono">{d.numero}</span>
                    </Link>
                    <BadgeUrgence urgence={d.urgenceGlobale} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Dossiers sans contact récent" className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">
              Sans contact depuis {seuilInactiviteJours} jours ou plus
            </h3>
            {inactifs.length === 0 ? (
              <p className="text-muted-foreground text-sm">Tous vos dossiers ont eu un contact récent.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {inactifs.slice(0, ELEMENTS_AFFICHES).map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <Link href={lienFicheDossier(d.id)} className={CLASSE_LIEN}>
                      {nomComplet(d.identite)}{' '}
                      <span className="text-muted-foreground font-mono">{d.numero}</span>
                    </Link>
                    <span className="text-muted-foreground">{joursSansContact(d, maintenant)} jours</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </EtatBloc>
    </Bloc>
  );
}

/** Prochains rendez-vous (`mes`) ou rendez-vous du jour de tout l'organisme (`jour`, accueil). */
export function BlocRendezVous({ uid, mode }: { uid: string; mode: 'mes' | 'jour' }) {
  const [maintenant] = useState(() => new Date());
  const requete = useMemo(() => {
    const { debut, fin } = bornesJour(maintenant);
    return mode === 'mes'
      ? query(
          refs.rendezVous(),
          where('intervenantIds', 'array-contains', uid),
          where('debut', '>=', debut),
          orderBy('debut'),
          limit(ELEMENTS_AFFICHES * 2),
        )
      : query(
          refs.rendezVous(),
          where('debut', '>=', debut),
          where('debut', '<', fin),
          orderBy('debut'),
          limit(50),
        );
  }, [uid, mode, maintenant]);
  const { donnees, chargement, erreur } = useCollection(requete);
  const affiches = useMemo(() => {
    const utiles = donnees.filter((r) => r.statut !== 'annule');
    return mode === 'mes' ? utiles.slice(0, ELEMENTS_AFFICHES) : utiles;
  }, [donnees, mode]);

  return (
    <Bloc
      titre={mode === 'mes' ? 'Mes prochains rendez-vous' : 'Rendez-vous du jour'}
      icone={CalendarIcon}
      lien={{ href: '/agenda/', libelle: 'Agenda' }}
    >
      <EtatBloc
        chargement={chargement}
        erreur={erreur}
        vide={affiches.length === 0}
        messageVide={mode === 'mes' ? 'Aucun rendez-vous à venir.' : 'Aucun rendez-vous aujourd’hui.'}
      >
        <ul className="flex flex-col gap-3">
          {affiches.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 text-sm">
              <span className="font-medium">
                <time dateTime={formaterDate(r.debut, "yyyy-MM-dd'T'HH:mm")}>
                  {mode === 'jour' ? formaterHeure(r.debut) : formaterDateHeure(r.debut)}
                </time>{' '}
                · {r.titre}
              </span>
              <span className="text-muted-foreground">
                {[r.beneficiaireNom, LIBELLES_TYPE_LIEU_RDV[r.lieu.type], LIBELLES_STATUT_RDV[r.statut]]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {r.dossierId && (
                <Link href={lienFicheDossier(r.dossierId)} className={`${CLASSE_LIEN} self-start`}>
                  Ouvrir le dossier{r.dossierNumero ? ` ${r.dossierNumero}` : ''}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </EtatBloc>
    </Bloc>
  );
}

/** Mes tâches à faire, échéances les plus proches d'abord. */
export function BlocTaches({ uid }: { uid: string }) {
  const [aujourdhui] = useState(() => dateCivileAujourdhui());
  const requete = useMemo(
    () =>
      query(
        refs.taches(),
        where('assigneIds', 'array-contains', uid),
        where('statut', '==', 'a_faire'),
        limit(50),
      ),
    [uid],
  );
  const { donnees, chargement, erreur } = useCollection(requete);
  const triees = useMemo(() => trierTaches(donnees), [donnees]);

  return (
    <Bloc
      titre="Mes tâches à faire"
      icone={ListTodoIcon}
      lien={{ href: '/taches/', libelle: 'Toutes mes tâches' }}
    >
      <EtatBloc
        chargement={chargement}
        erreur={erreur}
        vide={triees.length === 0}
        messageVide="Aucune tâche à faire."
      >
        <ul className="flex flex-col gap-2">
          {triees.slice(0, ELEMENTS_AFFICHES).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium">{t.titre}</span>
              {t.echeance && (
                <span className="flex items-center gap-2">
                  <span className="text-muted-foreground">
                    Échéance : {formaterDate(t.echeance, FORMATS_DATE.court)}
                  </span>
                  {estEnRetard(t.echeance, aujourdhui) && <Badge variant="destructive">En retard</Badge>}
                </span>
              )}
            </li>
          ))}
        </ul>
        {triees.length > ELEMENTS_AFFICHES && (
          <p className="text-muted-foreground text-xs">
            {triees.length - ELEMENTS_AFFICHES} autre{triees.length - ELEMENTS_AFFICHES > 1 ? 's' : ''} tâche
            {triees.length - ELEMENTS_AFFICHES > 1 ? 's' : ''} à faire.
          </p>
        )}
      </EtatBloc>
    </Bloc>
  );
}

/** Dernières notifications reçues (lecture seule : le marquage se fait dans le centre de notifications). */
export function BlocNotifications({ uid }: { uid: string }) {
  const requete = useMemo(
    () =>
      query(
        refs.notifications(),
        where('destinataireId', '==', uid),
        orderBy('creeLe', 'desc'),
        limit(ELEMENTS_AFFICHES),
      ),
    [uid],
  );
  const { donnees, chargement, erreur } = useCollection(requete);

  return (
    <Bloc
      titre="Dernières notifications"
      icone={BellIcon}
      lien={{ href: '/notifications/', libelle: 'Toutes les notifications' }}
    >
      <EtatBloc
        chargement={chargement}
        erreur={erreur}
        vide={donnees.length === 0}
        messageVide="Aucune notification."
      >
        <ul className="flex flex-col gap-3">
          {donnees.map((n) => (
            <li key={n.id} className="flex flex-col gap-0.5 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                {estLienInterne(n.lien) ? (
                  <Link href={n.lien} className={CLASSE_LIEN}>
                    {n.titre}
                  </Link>
                ) : (
                  <span className="font-medium">{n.titre}</span>
                )}
                {!n.lu && <Badge variant="secondary">Non lue</Badge>}
              </span>
              <span className="text-muted-foreground text-xs">
                {LIBELLES_TYPE_NOTIFICATION[n.type]} · <DateRelative valeur={n.creeLe} />
              </span>
            </li>
          ))}
        </ul>
      </EtatBloc>
    </Bloc>
  );
}
