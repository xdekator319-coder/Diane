'use client';

import { jetonRequete, nomComplet, type AvecId, type Dossier } from '@diane/shared';
import { limit, query, where } from 'firebase/firestore';
import { FolderSearchIcon, SearchIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { BadgeStatutDossier, BadgeUrgence } from '@/components/commun/Badges';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useCollection } from '@/lib/firestore/hooks';
import { refs } from '@/lib/firestore/refs';

/** Lien vers la fiche d'un dossier (barre finale obligatoire en export statique). */
export function lienFicheDossier(id: string, onglet?: string): string {
  const params = new URLSearchParams({ id });
  if (onglet) params.set('onglet', onglet);
  return `/dossiers/fiche/?${params.toString()}`;
}

function useAntiRebond<T>(valeur: T, delaiMs: number): T {
  const [v, setV] = useState(valeur);
  useEffect(() => {
    const t = setTimeout(() => setV(valeur), delaiMs);
    return () => clearTimeout(t);
  }, [valeur, delaiMs]);
  return v;
}

/**
 * Recherche de dossiers par jeton (`recherche array-contains`) : nom, prénom, numéro, téléphone,
 * date de naissance. Respecte les règles : un intervenant sans partage d'équipe ne peut interroger
 * que les dossiers de son équipe (filtrage local du jeton dans ce cas).
 */
export function useRechercheDossiers(saisie: string, actif = true) {
  const { acteur, config, peut } = useAuth();
  // Sans lecture des dossiers (bénévole, admin dossiers = 0…), les règles refuseraient la requête : aucune.
  const autorise = peut('dossier.lireBase');
  const brut = jetonRequete(useAntiRebond(saisie, 250));
  // Les préfixes d'une lettre ne sont pas indexés (LONGUEUR_MIN_PREFIXE).
  const jeton = brut && brut.length >= 2 ? brut : null;
  const restreintEquipe = acteur?.role === 'intervenant' && !config.securite.partageEquipeBase;
  const uid = acteur?.uid ?? null;

  const requete = useMemo(() => {
    if (!actif || !jeton || !uid || !autorise) return null;
    if (restreintEquipe) return query(refs.dossiers(), where('equipeIds', 'array-contains', uid), limit(300));
    return query(refs.dossiers(), where('recherche', 'array-contains', jeton), limit(15));
  }, [actif, jeton, uid, restreintEquipe, autorise]);

  const { donnees, chargement, erreur } = useCollection(requete);
  const resultats = useMemo<AvecId<Dossier>[]>(
    () =>
      restreintEquipe && jeton ? donnees.filter((d) => d.recherche.includes(jeton)).slice(0, 15) : donnees,
    [donnees, restreintEquipe, jeton],
  );
  return { resultats, chargement: chargement && requete !== null, erreur, jeton };
}

export interface RechercheDossierProps {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  /** Action à la sélection (défaut : ouvrir la fiche). */
  surSelection?: (dossier: AvecId<Dossier>) => void;
}

/** Palette de recherche de dossier (dialogue). Voir `BoutonRechercheDossier` pour le raccourci Ctrl/Cmd+K. */
export function RechercheDossier({ ouvert, onOuvertChange, surSelection }: RechercheDossierProps) {
  const router = useRouter();
  const [saisie, setSaisie] = useState('');
  const { resultats, chargement, erreur, jeton } = useRechercheDossiers(saisie, ouvert);

  const choisir = (d: AvecId<Dossier>) => {
    onOuvertChange(false);
    setSaisie('');
    if (surSelection) surSelection(d);
    else router.push(lienFicheDossier(d.id));
  };

  return (
    <CommandDialog
      open={ouvert}
      onOpenChange={onOuvertChange}
      title="Rechercher un dossier"
      description="Nom, prénom, numéro de dossier, téléphone ou date de naissance (AAAA-MM-JJ)."
      showCloseButton
    >
      {/* `CommandDialog` ne fournit pas le contexte cmdk : sans `<Command>`, l'ouverture plante l'onglet.
          Filtrage déjà fait par la requête Firestore : pas de filtre local de cmdk (valeurs = identifiants). */}
      <Command shouldFilter={false}>
        <CommandInput
          value={saisie}
          onValueChange={setSaisie}
          placeholder="Nom, numéro, téléphone, date de naissance…"
          aria-label="Rechercher un dossier"
        />
        <CommandList>
          {jeton === null ? (
            <p className="text-muted-foreground px-3 py-6 text-center text-sm">
              Saisissez au moins deux caractères : nom, prénom, numéro (D-…), téléphone ou date de naissance.
            </p>
          ) : (
            <CommandEmpty>
              {chargement
                ? 'Recherche…'
                : erreur
                  ? erreur.message
                  : 'Aucun dossier ne correspond à votre recherche.'}
            </CommandEmpty>
          )}
          {resultats.length > 0 && (
            <CommandGroup heading="Dossiers">
              {resultats.map((d) => (
                <CommandItem key={d.id} value={d.id} onSelect={() => choisir(d)} className="min-h-11">
                  <FolderSearchIcon aria-hidden />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{nomComplet(d.identite)}</span>
                    <span className="text-muted-foreground text-xs">
                      {d.numero}
                      {d.identite.dateNaissance ? ` · né·e le ${d.identite.dateNaissance}` : ''}
                    </span>
                  </div>
                  <BadgeUrgence urgence={d.urgenceGlobale} />
                  <BadgeStatutDossier statut={d.statut} />
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

/** Bouton de la barre supérieure ouvrant la palette ; raccourci global Ctrl+K / Cmd+K. */
export function BoutonRechercheDossier({ className }: { className?: string }) {
  const [ouvert, setOuvert] = useState(false);

  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOuvert((o) => !o);
      }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, []);

  return (
    <>
      <Button
        variant="outline"
        className={className ?? 'text-muted-foreground min-h-11 justify-start gap-2 md:min-h-9 md:w-64'}
        onClick={() => setOuvert(true)}
        aria-keyshortcuts="Control+K Meta+K"
        aria-label="Rechercher un dossier (Ctrl+K)"
      >
        <SearchIcon aria-hidden />
        <span className="hidden md:inline">Rechercher un dossier…</span>
        <kbd className="bg-muted ml-auto hidden rounded px-1.5 font-mono text-xs md:inline">Ctrl K</kbd>
      </Button>
      <RechercheDossier ouvert={ouvert} onOuvertChange={setOuvert} />
    </>
  );
}
