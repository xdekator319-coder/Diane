'use client';

import { LIBELLES_CATEGORIE_PARTENAIRE, LIBELLES_DOMAINE, type PartenaireSaisie } from '@diane/shared';
import { ExternalLinkIcon, MailIcon, PhoneIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { lienCourriel, lienTelephone } from '../logique';

/** Boutons d'appel et de courriel directs (cibles tactiles ≥ 44 px). */
export function BoutonsContact({
  telephone,
  courriel,
  nom,
}: {
  telephone?: string;
  courriel?: string;
  nom: string;
}) {
  const tel = telephone ? lienTelephone(telephone) : null;
  if (!tel && !courriel) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {tel && telephone && (
        <Button asChild variant="outline" className="h-11 md:h-8">
          <a href={tel} aria-label={`Appeler ${nom} au ${telephone}`}>
            <PhoneIcon aria-hidden /> {telephone}
          </a>
        </Button>
      )}
      {courriel && (
        <Button asChild variant="outline" className="h-11 max-w-full md:h-8">
          <a href={lienCourriel(courriel)} aria-label={`Écrire à ${nom} (${courriel})`}>
            <MailIcon aria-hidden /> <span className="truncate">{courriel}</span>
          </a>
        </Button>
      )}
    </div>
  );
}

function Rubrique({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-muted-foreground text-sm font-medium">{titre}</h3>
      <div className="text-base break-words whitespace-pre-wrap">{children}</div>
    </section>
  );
}

/** Fiche détaillée d'un partenaire : admissibilité, horaires, territoire, contacts multiples. */
export function FichePartenaire({ partenaire: p }: { partenaire: PartenaireSaisie }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-1.5">
        {!p.actif && <Badge variant="destructive">Désactivé</Badge>}
        {p.categories.map((c) => (
          <Badge key={c} variant="secondary">
            {LIBELLES_CATEGORIE_PARTENAIRE[c]}
          </Badge>
        ))}
        {p.domaines.map((d) => (
          <Badge key={d} variant="outline">
            {LIBELLES_DOMAINE[d]}
          </Badge>
        ))}
      </div>
      <BoutonsContact telephone={p.telephone} courriel={p.courriel} nom={p.nom} />
      {p.siteWeb && (
        <a
          href={p.siteWeb}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
        >
          <ExternalLinkIcon aria-hidden className="size-4" />
          Site web<span className="sr-only"> (s’ouvre dans un nouvel onglet)</span>
        </a>
      )}
      {p.description && <Rubrique titre="Services offerts">{p.description}</Rubrique>}
      {p.criteresAdmissibilite && (
        <Rubrique titre="Critères d’admissibilité">{p.criteresAdmissibilite}</Rubrique>
      )}
      {p.horaires && <Rubrique titre="Horaires">{p.horaires}</Rubrique>}
      {p.territoire && <Rubrique titre="Territoire desservi">{p.territoire}</Rubrique>}
      {p.adresse && <Rubrique titre="Adresse">{p.adresse}</Rubrique>}
      {p.contacts.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-muted-foreground text-sm font-medium">Personnes-ressources</h3>
          <ul className="flex flex-col gap-3">
            {p.contacts.map((c, i) => (
              <li key={`${c.nom}-${i}`} className="flex flex-col gap-1.5 rounded-lg border p-3">
                <span className="font-medium">
                  {c.nom}
                  {c.fonction && <span className="text-muted-foreground font-normal"> — {c.fonction}</span>}
                </span>
                <BoutonsContact telephone={c.telephone} courriel={c.courriel} nom={c.nom} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
