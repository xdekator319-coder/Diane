/**
 * Logique PURE de garde et de redirection (testée sans réseau).
 * Les composants `GardeRoute` et les pages publiques ne font qu'appliquer ces décisions.
 */
import { estPersonnel, type Role } from '@diane/shared';

/** États de session exposés par `useAuth()`. */
export type StatutAuth =
  | 'chargement'
  | 'deconnecte'
  | 'second_facteur_requis'
  | 'inscription_2fa_requise'
  /** Claim `role` et document `utilisateurs/{uid}` divergent : jeton en cours de rafraîchissement. */
  | 'synchronisation_droits'
  | 'pret'
  | 'compte_inactif'
  | 'profil_absent'
  /**
   * Bénéficiaire dont l'adresse du compte n'est plus celle du profil (R-02), ou n'est pas vérifiée alors que
   * le compte est lié à un dossier (T-02), ou dont le profil est illisible (`permission-denied`, T-02) :
   * l'API et les règles refusent tout. La session est fermée aussitôt (`AuthProvider`), avec le motif
   * `adresse-modifiee`.
   */
  | 'adresse_discordante';

/** Groupes de routes (docs/ARCHITECTURE.md §6). */
export type GroupeRoute = 'connexion' | 'activation2fa' | 'personnel' | 'portail' | 'public';

export const CHEMINS = {
  accueil: '/',
  connexion: '/connexion/',
  secondFacteur: '/connexion/second-facteur/',
  motDePasseOublie: '/mot-de-passe-oublie/',
  inscription: '/inscription/',
  activer2fa: '/securite/activer-2fa/',
  tableauDeBord: '/tableau-de-bord/',
  missions: '/missions/',
  portail: '/portail/',
} as const;

/** Motifs d'arrivée sur la page de connexion (`?motif=`). */
export const MOTIFS_CONNEXION = {
  inactivite: 'Vous avez été déconnecté·e après une période d’inactivité. Reconnectez-vous pour continuer.',
  'reconnexion-2fa':
    'La validation en deux étapes est activée sur votre compte. Reconnectez-vous en utilisant votre code.',
  session: 'Votre session a expiré. Veuillez vous reconnecter.',
  deconnexion: 'Vous êtes déconnecté·e.',
  'adresse-modifiee':
    'L’adresse de ce compte a changé ou n’a pas été confirmée : vous ne pouvez plus accéder à votre espace avec ce compte. Contactez l’organisme.',
} as const;
export type MotifConnexion = keyof typeof MOTIFS_CONNEXION;

/** Adresse courriel comparable (sans espaces, en minuscules), comme l'API et les règles. */
export function normaliserCourrielSession(v: string | null | undefined): string {
  return (v ?? '').replace(/\s+/g, '').toLowerCase();
}

/**
 * R-02 : un compte bénéficiaire dont l'adresse (jeton Firebase) n'est pas celle de son profil Diane n'ouvre
 * plus rien (API : 401 `jeton_invalide` ; règles : `permission-denied`, profil seul lisible). Adresse absente
 * d'un côté : discordant. Le personnel n'est pas concerné.
 */
export function courrielCompteDiscordant(
  role: Role,
  courrielCompte: string | null | undefined,
  courrielProfil: string | null | undefined,
): boolean {
  if (role !== 'beneficiaire') return false;
  const compte = normaliserCourrielSession(courrielCompte);
  return !compte || compte !== normaliserCourrielSession(courrielProfil);
}

/**
 * T-02 : session d'un bénéficiaire que l'API et les règles refusent pour une raison d'adresse, traitée comme
 * `adresse_discordante` (déconnexion, motif `adresse-modifiee`) :
 * - adresse du compte différente de celle du profil (R-02, `courrielCompteDiscordant`) ;
 * - compte lié à un dossier (`dossierId`) dont l'adresse n'est pas vérifiée. `courrielVerifie` : vrai si
 *   l'objet `User` OU le jeton le disent (le premier est à jour après `reload()`, le second après un
 *   rafraîchissement) ; on ne refuse que si aucun des deux ne l'atteste. Les comptes ouverts par l'équipe
 *   (`/api/portail/acces`) naissent vérifiés.
 * Un bénéficiaire sans dossier et non vérifié garde son parcours (rappel `VerificationCourriel`).
 */
export function sessionBeneficiaireRefusee(entree: {
  role: Role;
  courrielCompte: string | null | undefined;
  courrielProfil: string | null | undefined;
  courrielVerifie: boolean;
  dossierId: string | null | undefined;
}): boolean {
  if (entree.role !== 'beneficiaire') return false;
  if (courrielCompteDiscordant(entree.role, entree.courrielCompte, entree.courrielProfil)) return true;
  return typeof entree.dossierId === 'string' && entree.dossierId !== '' && !entree.courrielVerifie;
}

/**
 * T-02 : lecture de son propre profil `utilisateurs/{uid}` refusée par les règles (`permission-denied`).
 * La règle n'exige que d'être connecté et de lire son propre document, sauf pour un bénéficiaire dont
 * l'adresse du jeton diffère de celle du profil : ce refus vaut donc `adresse_discordante`. Par prudence, un
 * jeton du personnel garde l'ancien comportement (`profil_absent`) : aucun cas connu, mais la déconnexion
 * « adresse modifiée » n'aurait pas de sens pour lui.
 */
export function statutProfilRefuse(roleJeton: Role | null): StatutAuth {
  return roleJeton !== null && estPersonnel(roleJeton) ? 'profil_absent' : 'adresse_discordante';
}

/** Normalise un chemin : sans paramètres, avec barre finale (sauf la racine). */
export function normaliserChemin(chemin: string): string {
  const sansRequete = chemin.split(/[?#]/)[0] || '/';
  if (sansRequete === '/') return '/';
  return sansRequete.endsWith('/') ? sansRequete : `${sansRequete}/`;
}

/** Vrai si `chemin` est égal à `prefixe` ou en est un sous-chemin (`/admin/` ⊃ `/admin/audit/`). */
export function cheminSous(chemin: string, prefixe: string): boolean {
  const c = normaliserChemin(chemin);
  const p = normaliserChemin(prefixe);
  return p === '/' ? c === '/' : c === p || c.startsWith(p);
}

/** Groupe de route d'un chemin. */
export function groupeDeChemin(chemin: string): GroupeRoute {
  const c = normaliserChemin(chemin);
  if (c === '/' || cheminSous(c, CHEMINS.inscription)) return 'public';
  if (cheminSous(c, CHEMINS.connexion) || cheminSous(c, CHEMINS.motDePasseOublie)) return 'connexion';
  if (cheminSous(c, CHEMINS.activer2fa)) return 'activation2fa';
  if (cheminSous(c, CHEMINS.portail)) return 'portail';
  return 'personnel';
}

/** Page d'accueil d'un rôle après connexion. */
export function destinationParDefaut(role: Role): string {
  if (role === 'beneficiaire') return CHEMINS.portail;
  if (role === 'benevole') return CHEMINS.missions;
  return CHEMINS.tableauDeBord;
}

/**
 * Valide un paramètre `?retour=` (protection contre les redirections ouvertes) :
 * chemin interne absolu uniquement (`/…`, jamais `//…` ni `/\…`), hors pages de connexion.
 * La page 2FA (libre-service) est un retour admis.
 */
export function cheminRetourSur(retour: string | null | undefined): string | null {
  if (!retour) return null;
  let r: string;
  try {
    r = decodeURIComponent(retour);
  } catch {
    return null;
  }
  if (!r.startsWith('/') || r.startsWith('//') || r.startsWith('/\\')) return null;
  if (/[\u0000-\u001f]/.test(r)) return null;
  const groupe = groupeDeChemin(r);
  if (groupe === 'connexion') return null;
  return r;
}

/** Destination après connexion : `retour` s'il est sûr ET cohérent avec le rôle, sinon l'accueil du rôle. */
export function destinationApresConnexion(role: Role, retour?: string | null): string {
  const sur = cheminRetourSur(retour);
  if (sur) {
    const groupe = groupeDeChemin(sur);
    if (groupe === 'personnel' && estPersonnel(role)) return sur;
    if (groupe === 'portail' && role === 'beneficiaire') return sur;
    if (groupe === 'activation2fa') return CHEMINS.activer2fa;
  }
  return destinationParDefaut(role);
}

/** Lien vers la connexion qui ramène ensuite à `chemin`. */
export function lienConnexion(chemin?: string, motif?: MotifConnexion): string {
  const params = new URLSearchParams();
  const sur = cheminRetourSur(chemin);
  if (sur && sur !== '/') params.set('retour', sur);
  if (motif) params.set('motif', motif);
  const qs = params.toString();
  return qs ? `${CHEMINS.connexion}?${qs}` : CHEMINS.connexion;
}

export type DecisionGarde =
  | { type: 'autoriser' }
  | { type: 'attendre'; motif: 'chargement' | 'synchronisation_droits' }
  | { type: 'rediriger'; vers: string }
  | { type: 'bloquer'; motif: 'compte_inactif' | 'profil_absent' };

export interface EntreeGarde {
  statut: StatutAuth;
  /** Rôle du profil (connu seulement si le profil est chargé). */
  role: Role | null;
  groupe: GroupeRoute;
  /** Chemin courant complet (avec requête) pour le retour après connexion. */
  chemin: string;
}

/** Décide de l'affichage d'un groupe de routes selon l'état de session. */
export function decisionGarde({ statut, role, groupe, chemin }: EntreeGarde): DecisionGarde {
  if (groupe === 'public') return { type: 'autoriser' };

  if (groupe === 'connexion') {
    if (statut === 'pret' && role) {
      const retour = new URLSearchParams(chemin.split('?')[1] ?? '').get('retour');
      return { type: 'rediriger', vers: destinationApresConnexion(role, retour) };
    }
    if (statut === 'inscription_2fa_requise') return { type: 'rediriger', vers: CHEMINS.activer2fa };
    return { type: 'autoriser' };
  }

  if (groupe === 'activation2fa') {
    switch (statut) {
      case 'inscription_2fa_requise':
        return { type: 'autoriser' };
      case 'chargement':
      case 'synchronisation_droits':
        return { type: 'attendre', motif: statut };
      case 'adresse_discordante':
        return { type: 'attendre', motif: 'chargement' };
      case 'deconnecte':
        return { type: 'rediriger', vers: lienConnexion(CHEMINS.activer2fa) };
      case 'second_facteur_requis':
        return { type: 'rediriger', vers: CHEMINS.secondFacteur };
      case 'pret':
        // Libre-service : une personne connectée peut activer (facultatif) ou remplacer son facteur.
        return role ? { type: 'autoriser' } : { type: 'attendre', motif: 'chargement' };
      default:
        return { type: 'bloquer', motif: statut };
    }
  }

  // Groupes protégés : personnel, portail.
  switch (statut) {
    case 'chargement':
    case 'synchronisation_droits':
      return { type: 'attendre', motif: statut };
    // Déconnexion en cours (AuthProvider) : rien n'est affiché ni lu d'ici là.
    case 'adresse_discordante':
      return { type: 'attendre', motif: 'chargement' };
    case 'deconnecte':
      return { type: 'rediriger', vers: lienConnexion(chemin) };
    case 'second_facteur_requis':
      return { type: 'rediriger', vers: CHEMINS.secondFacteur };
    case 'inscription_2fa_requise':
      return { type: 'rediriger', vers: CHEMINS.activer2fa };
    case 'compte_inactif':
    case 'profil_absent':
      return { type: 'bloquer', motif: statut };
    case 'pret':
      break;
  }
  if (!role) return { type: 'attendre', motif: 'chargement' };
  if (groupe === 'personnel' && !estPersonnel(role)) return { type: 'rediriger', vers: CHEMINS.portail };
  if (groupe === 'portail' && role !== 'beneficiaire')
    return { type: 'rediriger', vers: destinationParDefaut(role) };
  return { type: 'autoriser' };
}

/**
 * Mode de la page `/securite/activer-2fa/` :
 * - `inscription_obligatoire` : personnel sans facteur alors que l'organisme l'exige (session incomplète) ;
 * - `activation` : personne connectée sans facteur (personne accompagnée, ou personnel quand
 *   `mfaObligatoire` est désactivé) qui choisit de protéger son compte ;
 * - `remplacement` : personne connectée qui a déjà un facteur et veut en changer (nouveau téléphone).
 * `null` : la page ne s'affiche pas (la garde redirige ou attend).
 */
export type ModeActivation2fa = 'inscription_obligatoire' | 'activation' | 'remplacement';

export function modeActivation2fa(statut: StatutAuth, aUnFacteur: boolean): ModeActivation2fa | null {
  if (statut === 'inscription_2fa_requise') return 'inscription_obligatoire';
  if (statut === 'pret') return aUnFacteur ? 'remplacement' : 'activation';
  return null;
}

/** Page « profil » du rôle (retour après l'activation ou le remplacement en libre-service). */
export function cheminProfil(role: Role): string {
  return role === 'beneficiaire' ? '/portail/profil/' : '/profil/';
}

/** Décision de la page racine `/`. */
export function decisionRacine(statut: StatutAuth, role: Role | null): DecisionGarde {
  switch (statut) {
    case 'pret':
      return role
        ? { type: 'rediriger', vers: destinationParDefaut(role) }
        : { type: 'attendre', motif: 'chargement' };
    case 'deconnecte':
      return { type: 'rediriger', vers: CHEMINS.connexion };
    case 'second_facteur_requis':
      return { type: 'rediriger', vers: CHEMINS.secondFacteur };
    case 'inscription_2fa_requise':
      return { type: 'rediriger', vers: CHEMINS.activer2fa };
    case 'compte_inactif':
    case 'profil_absent':
      return { type: 'bloquer', motif: statut };
    case 'adresse_discordante':
      return { type: 'attendre', motif: 'chargement' };
    default:
      return { type: 'attendre', motif: statut };
  }
}

/**
 * Le verrouillage pour inactivité doit-il fermer la session maintenant ? (voir `VerrouillageInactivite`)
 * En ligne comme HORS LIGNE (S-14) : un appareil perdu ou volé hors réseau ne doit pas rester ouvert.
 * La reconnexion exige le réseau ; les écritures en file sont conservées (voir `planVerrouillage`).
 */
export function doitVerrouiller(entree: {
  derniereActivite: number;
  maintenant: number;
  delaiMinutes: number;
}): boolean {
  if (!(entree.delaiMinutes > 0)) return false;
  return entree.maintenant - entree.derniereActivite >= entree.delaiMinutes * 60_000;
}

/**
 * Que purger au verrouillage pour inactivité ? Le cache Firestore (dossiers, notes consultés) est en clair :
 * il est purgé dès que cela ne détruit aucune saisie. S'il reste des écritures non synchronisées (appareil
 * hors ligne), le purger les perdrait : il est alors CONSERVÉ jusqu'à la prochaine connexion de la même
 * personne (limite documentée — protection par le chiffrement du disque et le verrouillage de l'appareil).
 * La file de téléversement est chiffrée : elle n'est purgée que si elle est vide de fichiers à envoyer.
 */
export function planVerrouillage(entree: { ecrituresEnAttente: boolean; fileNonVide: boolean }): {
  purgerCache: boolean;
  purgerFile: boolean;
} {
  return { purgerCache: !entree.ecrituresEnAttente, purgerFile: !entree.fileNonVide };
}
