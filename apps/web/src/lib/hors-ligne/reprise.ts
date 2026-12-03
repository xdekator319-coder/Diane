/**
 * Reprise périodique de la file de téléversement (recul exponentiel plafonné).
 *
 * Tant qu'il reste des éléments en échec transitoire ET que l'appareil est en ligne, une nouvelle
 * tentative est planifiée : 60 s, puis 2 min, 4 min, 8 min… plafonné à 15 min. Le recul repart de
 * zéro après un succès (au moins un fichier envoyé) ou quand plus rien n'est en échec. Aucune minuterie
 * n'est armée hors-ligne ou quand rien n'est en échec.
 *
 * Logique pure (minuterie et état injectés) : testable sans navigateur.
 */

export const DELAI_REPRISE_BASE_MS = 60_000;
export const DELAI_REPRISE_PLAFOND_MS = 15 * 60_000;

/** Délai avant la reprise de rang `niveau` (0 = première) : base × 2^niveau, plafonné. */
export function calculerDelaiReprise(
  niveau: number,
  base = DELAI_REPRISE_BASE_MS,
  plafond = DELAI_REPRISE_PLAFOND_MS,
): number {
  // 2^n dépasse vite le plafond : on borne l'exposant pour éviter Infinity.
  const n = Number.isNaN(niveau) || niveau <= 0 ? 0 : Math.min(Math.floor(niveau), 30);
  return Math.min(base * 2 ** n, plafond);
}

export interface MinuterieReprise {
  armer: (rappel: () => void, delai: number) => unknown;
  annuler: (jeton: unknown) => void;
}

const minuterieNavigateur: MinuterieReprise = {
  armer: (rappel, delai) => setTimeout(rappel, delai),
  annuler: (jeton) => clearTimeout(jeton as ReturnType<typeof setTimeout>),
};

export interface OptionsPlanificateur {
  /** Lance une reprise (vidage de la file). */
  declencher: () => void;
  /** L'appareil est-il en ligne ? */
  estEnLigne: () => boolean;
  /** Reste-t-il des éléments en échec transitoire ? */
  aDesEchecsTransitoires: () => boolean;
  minuterie?: MinuterieReprise;
  base?: number;
  plafond?: number;
}

export interface PlanificateurReprise {
  /** Réévalue la situation : arme, conserve ou annule la minuterie. */
  evaluer: () => void;
  /** Au moins un envoi a réussi : le recul repart de zéro. */
  signalerSucces: () => void;
  /** Annule toute minuterie (arrêt). */
  arreter: () => void;
  /** Pour les tests et le diagnostic. */
  etat: () => { planifie: boolean; niveau: number; delai: number | null };
}

export function creerPlanificateurReprise(options: OptionsPlanificateur): PlanificateurReprise {
  const minuterie = options.minuterie ?? minuterieNavigateur;
  let niveau = 0;
  let jeton: unknown = null;
  let delaiPlanifie: number | null = null;

  const annuler = () => {
    if (jeton !== null) minuterie.annuler(jeton);
    jeton = null;
    delaiPlanifie = null;
  };

  const evaluer = () => {
    if (!options.estEnLigne() || !options.aDesEchecsTransitoires()) {
      annuler();
      if (!options.aDesEchecsTransitoires()) niveau = 0;
      return;
    }
    if (jeton !== null) return; // déjà planifiée : on ne repousse pas l'échéance
    const delai = calculerDelaiReprise(niveau, options.base, options.plafond);
    delaiPlanifie = delai;
    jeton = minuterie.armer(() => {
      jeton = null;
      delaiPlanifie = null;
      niveau += 1;
      options.declencher();
    }, delai);
  };

  return {
    evaluer,
    signalerSucces: () => {
      if (niveau === 0) return;
      niveau = 0;
      // Une échéance lointaine (recul élevé) est ramenée au délai de base.
      annuler();
      evaluer();
    },
    arreter: annuler,
    etat: () => ({ planifie: jeton !== null, niveau, delai: delaiPlanifie }),
  };
}
