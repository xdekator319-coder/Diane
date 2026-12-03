# Guide des modules — coquille web Diane

Pour les équipes qui construisent `src/features/<module>/`. Contrat : `docs/ARCHITECTURE.md` (§3 droits, §4 données, §6 web, §7 hors-ligne).

## 1. Où mettre quoi

- Remplacez le **squelette** existant (`features/<module>/pages/XxxPage.tsx`, `features/<module>/OngletXxx.tsx`) : gardez le **nom de fichier, l'export par défaut (pages) ou nommé (onglets) et la signature**. Les fichiers de route `src/app/**/page.tsx` ne se touchent pas.
- Onglet de fiche : `export function OngletNotes({ dossier }: { dossier: DossierAvecId })`. La fiche (`features/dossiers/pages/FicheDossierPage.tsx`) filtre déjà l'onglet par `peut()` ; vérifiez les droits **fins** à l'intérieur.
- Un module n'importe d'un autre module **que son `index.ts`**. Ajoutez-y vos exports publics.
- Pas de `<main>` ni de coquille dans une page : la coquille les fournit. Commencez par `<EnTetePage titre=… />` (le seul `h1`).

## 2. Lire des données

```tsx
'use client';
import { orderBy, query, where } from 'firebase/firestore';
import { useMemo } from 'react';
import { refs, useCollection, useDocument } from '@/lib/firestore';
import { useAuth } from '@/lib/auth';

const { acteur } = useAuth();
const dossier = useDocument(refs.dossier(dossierId));              // { donnees, existe, chargement, erreur, accesRefuse, depuisCache, ecrituresEnAttente }
const requete = useMemo(
  () => acteur && query(refs.notes(dossierId), where('confidentialite', '==', 'equipe'), orderBy('creeLe', 'desc')),
  [acteur, dossierId],
);
const { donnees: notes, chargement, erreur } = useCollection(requete); // null = pas d'abonnement
```

- `refs.*` est typé (`AvecId<T>` en lecture : chaque objet a son `id`). Liste : `src/lib/firestore/refs.ts`.
- Les hooks acceptent `null` (abonnement suspendu) et comparent les requêtes (`queryEqual`) : `useMemo` reste conseillé.
- `erreur.code` : `acces_refuse | introuvable | indisponible | index_manquant | quota | inconnue`, `erreur.message` est affichable.

## 3. Écrire (jamais d'`await` bloquant)

```ts
import { champsCreation, champsModification, creerDocument, modifierDocument, nouveauLot, validerLot } from '@/lib/firestore';
import { journaliser } from '@/lib/audit';

const lot = nouveauLot();
const { id } = creerDocument(refs.notes(dossierId), { ...saisie, ...champsCreation(acteur.uid) }, { lot });
modifierDocument(refs.dossier(dossierId), { dernierContactLe: serverTimestamp(), ...champsModification(acteur.uid) }, { lot });
journaliser({ action: 'creation', cible: { type: 'note', id, dossierId } }, lot);  // même lot = atomique
validerLot(lot, { messageErreur: 'La note n’a pas pu être enregistrée.' });
toast.success('Note enregistrée');   // tout de suite : hors-ligne, l'écriture est mise en file
```

- Hors-ligne, la promesse d'écriture ne se résout **qu'au retour du réseau** : n'attendez pas `confirmation` pour fermer un formulaire. Un refus du serveur affiche un toast automatiquement.
- `journaliser(entree, lot?)` : l'acteur est fourni par la session. Champs exacts du contrat (§4 `audit`).
- Appels serveur : `appelApi('POST', '/ari/…', { corps, schema })` (`@/lib/api`) lève `ErreurApi` (`.code`, `.message` en français, `.transitoire`). Fichiers : `televerserFichier`, `telechargerFichier`, ou `mettreEnFileTeleversement` (`@/lib/hors-ligne`) pour le terrain hors-ligne.

## 4. Droits

```tsx
const { peut } = useAuth();
peut('note.ecrire', { dossier })                    // contexte = exactitude pour CET objet
<Garde capacite="dossier.piloter" contexte={{ dossier, pilotage: 'cloture' }}><Button>Clôturer</Button></Garde>
<Garde role={['admin', 'superadmin']} repli={<AccesRefuse />}>…</Garde>
```

`peut()` injecte la configuration courante (`config/securite`, `portail`, `ari`). L'UI n'est pas une frontière de sécurité : les règles revérifient.

## 5. Composants communs (`@/components/commun`)

| Composant | Props essentielles |
| --- | --- |
| `EnTetePage` | `titre`, `description?`, `actions?`, `filAriane?: {libelle, href?}[]`, `children?` (badges) |
| `EtatVide` | `titre`, `description?`, `icone?` (lucide), `action?` |
| `Chargement` | `variante?: 'page' \| 'bloc' \| 'lignes'`, `libelle?`, `lignes?` |
| `AccesRefuse` | `titre?`, `description?`, `retour?: {href, libelle} \| null` |
| `BadgeUrgence` / `BadgeStatutDossier` / `BadgeRole` | `urgence` / `statut` / `role` |
| `useConfirmation()` | `await confirmer({ titre, description?, libelleConfirmer?, destructif? })` → `boolean` |
| `DateRelative` | `valeur` (horodatage ou `AAAA-MM-JJ`) — « il y a 3 jours » + date complète en infobulle |
| `ChampDate` | `value?: string`, `onChange(v: string \| undefined)`, `min?`, `max?` (dates civiles) |
| `TableauDonnees<T>` | `colonnes`, `donnees`, `libelle`, `chargement?`, `filtre?`, `taillePage?`, `surActivationLigne?`, `rendreCarte?`, `barreOutils?` — cartes sur mobile |
| `SelecteurMembreEquipe` | `libelle`, `roles?`, `valeur`/`onChange` ; `multiple` pour un tableau d'uid |
| `RechercheDossier` / `lienFicheDossier(id, onglet?)` | palette Ctrl/Cmd+K (déjà dans la barre supérieure) |
| `ZoneDictee` | `surTexte(texte)` — masqué si non pris en charge |
| `ChampSignature` | `libelle`, `valeur`, `onChange(dataUrl \| null)` (PNG ≤ 150 Ko) |

Dates : `@/lib/dates` (`formaterDate`, `formaterDateHeure`, `formaterHeure`, `formaterRelatif`, `versDate`, `versTimestamp`, `dateCivileAujourdhui`, `calculerAge`).

## 6. Formulaires

react-hook-form + `zodResolver` + schémas de `@diane/shared` + `@/components/ui/form` :

```tsx
const form = useForm<z.input<typeof noteSaisieSchema>>({ resolver: zodResolver(noteSaisieSchema), defaultValues });
<Form {...form}>
  <form onSubmit={form.handleSubmit(enregistrer)} noValidate>
    <FormField control={form.control} name="contenu" render={({ field }) => (
      <FormItem><FormLabel>Contenu</FormLabel><FormControl><Textarea {...field} /></FormControl><FormMessage /></FormItem>
    )} />
  </form>
</Form>
```

Libellé visible pour chaque champ, `FormMessage` pour l'erreur (liée par `aria-describedby`), boutons ≥ 44 px sur mobile (`h-11`), textes **en français** (« courriel », pas « email »).

## 7. Nommage

Français partout (fichiers, composants, fonctions, textes) : `PascalCase` pour composants/pages (`ListeNotes.tsx`), `camelCase` pour fonctions/hooks (`useNotesDossier`). Liens **avec barre finale** (`/dossiers/fiche/?id=…`).

## 8. Pièges

- **`useSearchParams` ⇒ `<Suspense>`** (export statique) : enveloppez le composant qui le lit (voir `FicheDossierPage`).
- **Barre finale** obligatoire dans les liens et `router.push` (`trailingSlash: true`). Pas de routes dynamiques `[id]` : passez par `?id=`.
- **Les requêtes doivent porter les filtres des règles** (ex. notes confidentielles : `where('cercle', 'array-contains', uid)` ; rendez-vous du bénéficiaire : `where('beneficiaireUid', '==', uid)`) — sinon la requête entière est refusée, même si chaque document serait lisible.
- **Horodatages estimés** : un `serverTimestamp()` encore local apparaît comme une date estimée (jamais `null`) ; ne triez pas strictement sur un document `ecrituresEnAttente`.
- **N'`await`ez pas les écritures** hors-ligne (voir §3) ; aucun `getDoc` bloquant pour afficher une page : utilisez les hooks (cache).
- Aucun code Firebase au niveau module (pré-rendu serveur) : uniquement dans des composants `'use client'`, effets ou gestionnaires.
- Pas de nouvelle dépendance npm sans accord.
