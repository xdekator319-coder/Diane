/**
 * Table des routes protégées : navigation (barre latérale, barre basse mobile) ET garde de route.
 * Une seule source : une entrée invisible dans la navigation reste protégée par le même prédicat.
 */
import {
  peutTraiterPreDossiers,
  type Capacite,
  type ConfigPortail,
  type ContextePermission,
  type Role,
} from '@diane/shared';
import {
  BarChart3Icon,
  BellIcon,
  BotIcon,
  Building2Icon,
  CalendarDaysIcon,
  ClipboardListIcon,
  FileCheck2Icon,
  FileTextIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  HandHeartIcon,
  HomeIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  MessagesSquareIcon,
  ScaleIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';

import { cheminSous, normaliserChemin } from '@/lib/auth/redirections';

/** Contexte d'évaluation des droits de navigation. */
export interface ContexteNavigation {
  role: Role;
  peut: (capacite: Capacite, contexte?: ContextePermission) => boolean;
  portail: ConfigPortail;
  /** Bénéficiaire : identifiant de son dossier (absent tant que la pré-demande n'est pas faite). */
  dossierId?: string | null;
}

export interface EntreeRoute {
  /** Chemin avec barre finale. */
  href: string;
  libelle: string;
  icone: LucideIcon;
  autorise: (ctx: ContexteNavigation) => boolean;
  /**
   * Accès direct à la route, s'il est plus large que son affichage dans la navigation (`autorise`).
   * Ex. « Ma demande » : masquée une fois la demande déposée, mais la page reste ouverte pour afficher
   * l'état de la demande et ramener la personne à l'accueil, au lieu d'un « Accès refusé ».
   */
  accessible?: (ctx: ContexteNavigation) => boolean;
  /** Section de la barre latérale ; `null` = route protégée hors navigation. */
  section: 'principal' | 'administration' | null;
  /** Ordre de priorité dans la barre basse mobile (les 4 plus petits sont affichés). */
  prioriteMobile?: number;
}

const personnelSaufBenevole = ({ role }: ContexteNavigation) => role !== 'benevole';

/** Routes du personnel (groupe `(personnel)`). */
export const ROUTES_PERSONNEL: EntreeRoute[] = [
  {
    href: '/tableau-de-bord/',
    libelle: 'Tableau de bord',
    icone: LayoutDashboardIcon,
    autorise: personnelSaufBenevole,
    section: 'principal',
    prioriteMobile: 1,
  },
  {
    href: '/missions/',
    libelle: 'Mes missions',
    icone: HandHeartIcon,
    autorise: ({ role }) => role === 'benevole',
    section: 'principal',
    prioriteMobile: 1,
  },
  {
    href: '/dossiers/',
    libelle: 'Dossiers',
    icone: FolderOpenIcon,
    autorise: ({ peut }) => peut('dossier.lireBase'),
    section: 'principal',
    prioriteMobile: 2,
  },
  {
    href: '/dossiers/nouveau/',
    libelle: 'Nouveau dossier',
    icone: FolderPlusIcon,
    autorise: ({ peut }) => peut('dossier.creer'),
    section: null,
  },
  {
    href: '/dossiers/fiche/',
    libelle: 'Fiche dossier',
    icone: FileTextIcon,
    autorise: ({ peut }) => peut('dossier.lireBase'),
    section: null,
  },
  {
    href: '/pre-dossiers/',
    libelle: 'Pré-dossiers',
    icone: InboxIcon,
    // Même prédicat que la page (`features/dossiers/pages/PreDossiersPage.tsx`).
    autorise: ({ peut }) => peutTraiterPreDossiers(peut),
    section: 'principal',
  },
  {
    href: '/agenda/',
    libelle: 'Agenda',
    icone: CalendarDaysIcon,
    autorise: ({ peut }) => peut('agenda.lire'),
    section: 'principal',
    prioriteMobile: 3,
  },
  {
    href: '/taches/',
    libelle: 'Tâches',
    icone: ListChecksIcon,
    autorise: (ctx) => ctx.role !== 'benevole' && ctx.peut('tache.lire'),
    section: 'principal',
    prioriteMobile: 4,
  },
  {
    href: '/partenaires/',
    libelle: 'Partenaires',
    icone: Building2Icon,
    autorise: ({ peut }) => peut('partenaire.lire'),
    section: 'principal',
  },
  {
    href: '/notifications/',
    libelle: 'Notifications',
    icone: BellIcon,
    autorise: () => true,
    section: 'principal',
    prioriteMobile: 5,
  },
  {
    href: '/statistiques/',
    libelle: 'Statistiques',
    icone: BarChart3Icon,
    autorise: ({ peut }) => peut('stats.perimetre') || peut('stats.global'),
    section: 'principal',
  },
  {
    href: '/profil/',
    libelle: 'Mon profil',
    icone: UserIcon,
    autorise: () => true,
    section: null,
  },
  // --- Administration -------------------------------------------------------
  {
    href: '/admin/utilisateurs/',
    libelle: 'Utilisateurs et droits',
    icone: UsersIcon,
    autorise: ({ peut }) => peut('admin.utilisateurs'),
    section: 'administration',
  },
  {
    href: '/admin/portail/',
    libelle: 'Portail bénéficiaire',
    icone: SlidersHorizontalIcon,
    autorise: ({ peut }) => peut('admin.config') || peut('admin.basculePortail'),
    section: 'administration',
  },
  {
    href: '/admin/securite/',
    libelle: 'Sécurité',
    icone: ShieldCheckIcon,
    autorise: ({ peut }) => peut('admin.config'),
    section: 'administration',
  },
  {
    href: '/admin/organisme/',
    libelle: 'Organisme',
    icone: Building2Icon,
    autorise: ({ peut }) => peut('admin.config'),
    section: 'administration',
  },
  {
    href: '/admin/ari/',
    libelle: 'Assistante Ari',
    icone: BotIcon,
    autorise: ({ peut }) => peut('admin.config'),
    section: 'administration',
  },
  {
    href: '/admin/audit/',
    libelle: 'Journal d’audit',
    icone: ScrollTextIcon,
    autorise: ({ peut }) => peut('admin.audit'),
    section: 'administration',
  },
  {
    href: '/admin/conformite/',
    libelle: 'Conformité',
    icone: ScaleIcon,
    autorise: ({ peut }) => peut('admin.effacement'),
    section: 'administration',
  },
];

const moduleActif = (ctx: ContexteNavigation, m: keyof ConfigPortail['modules']) =>
  ctx.portail.modules[m].actif;

/** Routes du portail bénéficiaire (groupe `(portail)`), selon les modules actifs de `config/portail`. */
export const ROUTES_PORTAIL: EntreeRoute[] = [
  {
    href: '/portail/',
    libelle: 'Accueil',
    icone: HomeIcon,
    autorise: () => true,
    section: 'principal',
    prioriteMobile: 1,
  },
  {
    href: '/portail/pre-demande/',
    libelle: 'Ma demande',
    icone: FileCheck2Icon,
    autorise: (ctx) => moduleActif(ctx, 'autoInscription') && !ctx.dossierId,
    // Demande déjà déposée (profil rafraîchi avec `dossierId`, y compris depuis un autre onglet ou appareil) :
    // la page renvoie vers l'accueil du portail, qui affiche l'état de la demande.
    accessible: (ctx) => moduleActif(ctx, 'autoInscription') || !!ctx.dossierId,
    section: 'principal',
    prioriteMobile: 2,
  },
  {
    href: '/portail/rendez-vous/',
    libelle: 'Rendez-vous',
    icone: CalendarDaysIcon,
    autorise: (ctx) => !!ctx.dossierId,
    section: 'principal',
    prioriteMobile: 2,
  },
  {
    href: '/portail/plan/',
    libelle: 'Mon plan',
    icone: ClipboardListIcon,
    autorise: (ctx) => !!ctx.dossierId && moduleActif(ctx, 'planPartage'),
    section: 'principal',
    prioriteMobile: 3,
  },
  {
    href: '/portail/documents/',
    libelle: 'Documents',
    icone: FileTextIcon,
    // Consultation des documents partagés : indépendante du module de dépôt (Q-27).
    autorise: (ctx) => !!ctx.dossierId,
    section: 'principal',
    prioriteMobile: 4,
  },
  {
    href: '/portail/messages/',
    libelle: 'Messages',
    icone: MessagesSquareIcon,
    autorise: (ctx) => !!ctx.dossierId && moduleActif(ctx, 'messagerie'),
    section: 'principal',
    prioriteMobile: 4,
  },
  { href: '/portail/profil/', libelle: 'Mon profil', icone: UserIcon, autorise: () => true, section: null },
  // Atteint par la cloche de l'en-tête.
  {
    href: '/portail/notifications/',
    libelle: 'Notifications',
    icone: BellIcon,
    autorise: () => true,
    section: null,
  },
];

/** Route la plus spécifique correspondant au chemin (ou `null`). */
export function routePourChemin(routes: readonly EntreeRoute[], chemin: string): EntreeRoute | null {
  const c = normaliserChemin(chemin);
  let meilleure: EntreeRoute | null = null;
  for (const r of routes) {
    if (cheminSous(c, r.href) && (!meilleure || r.href.length > meilleure.href.length)) meilleure = r;
  }
  return meilleure;
}

/**
 * Vrai si le chemin est autorisé (route inconnue → vrai : la page 404 s'affichera). Utilise `accessible`
 * quand la route le définit, sinon `autorise`.
 */
export function cheminAutorise(
  routes: readonly EntreeRoute[],
  chemin: string,
  ctx: ContexteNavigation,
): boolean {
  const r = routePourChemin(routes, chemin);
  if (!r) return true;
  return (r.accessible ?? r.autorise)(ctx);
}

/** Entrées visibles d'une section. */
export function entreesVisibles(
  routes: readonly EntreeRoute[],
  section: 'principal' | 'administration',
  ctx: ContexteNavigation,
): EntreeRoute[] {
  return routes.filter((r) => r.section === section && r.autorise(ctx));
}

/** Entrées de la barre basse mobile (4 au plus, par priorité). */
export function entreesMobile(
  routes: readonly EntreeRoute[],
  ctx: ContexteNavigation,
  max = 4,
): EntreeRoute[] {
  return routes
    .filter((r) => r.prioriteMobile !== undefined && r.section !== null && r.autorise(ctx))
    .sort((a, b) => (a.prioriteMobile ?? 99) - (b.prioriteMobile ?? 99))
    .slice(0, max);
}
