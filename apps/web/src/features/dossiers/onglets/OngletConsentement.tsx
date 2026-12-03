'use client';

import {
  LIBELLES_MODE_CONSENTEMENT,
  type AvecId,
  type Consentement,
  type DossierAvecId,
} from '@diane/shared';
import { FileTextIcon, ShieldPlusIcon, ShieldXIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { lienFicheDossier, nomMembre, useMembresEquipe } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate, formaterDateHeure } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import {
  BadgeConsentement,
  BandeauFige,
  EtatListe,
  IndicateurAttente,
  Info,
  ListeInfos,
  Section,
} from '../fiche/composants';
import { DialogueConsentement, TexteConsentement } from '../fiche/DialogueConsentement';
import { revoquerConsentement } from '../fiche/donnees';
import { useDroitsFiche } from '../fiche/droits';
import {
  consentementCourant,
  ms,
  resumeConsentement,
  statutConsentementEffectif,
  type EntreeConsentement,
} from '../fiche/logique';

type EntreeAvecDoc = EntreeConsentement & { doc: AvecId<Consentement> };

function entree(c: AvecId<Consentement>): EntreeAvecDoc {
  return {
    id: c.id,
    dateMs: ms(c.date),
    // Création en attente de l'horodatage serveur : la plus récente.
    creeMs: ms(c.creeLe) || Number.MAX_SAFE_INTEGER,
    revoque: !!c.revocation,
    valideJusquau: c.valideJusquau ?? null,
    partageEquipe: c.partageEquipe,
    partagePartenaires: c.partagePartenaires,
    doc: c,
  };
}

const oui = (v: boolean) => (v ? 'Oui' : 'Non');

/** Onglet « Consentement » : texte en vigueur, état, recueil (3 modes), historique horodaté, retrait. */
export function OngletConsentement({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const { config } = useAuth();
  const { parUid } = useMembresEquipe({ actif: true });
  const requete = useMemo(() => refs.consentements(dossier.id), [dossier.id]);
  const etat = useCollection(requete);
  const [recueil, setRecueil] = useState(false);
  const [aRetirer, setARetirer] = useState<AvecId<Consentement> | null>(null);

  const entrees = useMemo(() => etat.donnees.map(entree), [etat.donnees]);
  const historique = useMemo(
    () => [...entrees].sort((a, b) => b.dateMs - a.dateMs || b.creeMs - a.creeMs),
    [entrees],
  );
  const courant = consentementCourant(entrees);
  const aujourdhui = dateCivileAujourdhui();
  const statut = statutConsentementEffectif(dossier.consentement, aujourdhui);
  const peutRecueillir = droits.modifierBase && !droits.fige && !!droits.uid;
  const peutRetirer = droits.modifierBase && !!droits.uid && !!courant && !courant.revoque;

  return (
    <div className="space-y-4">
      {droits.fige && droits.modifierBase && (
        <BandeauFige>
          Ce dossier n’est plus actif : seul le retrait du consentement reste possible.
        </BandeauFige>
      )}
      <Section
        id="etat-consentement"
        titre="Consentement en vigueur"
        description={<IndicateurAttente actif={etat.ecrituresEnAttente} />}
        actions={
          <>
            {peutRecueillir && (
              <Button className="min-h-11 md:min-h-8" onClick={() => setRecueil(true)}>
                <ShieldPlusIcon aria-hidden />
                {statut === 'absent' ? 'Recueillir le consentement' : 'Renouveler ou modifier'}
              </Button>
            )}
            {peutRetirer && courant && (
              <Button
                variant="outline"
                className="min-h-11 md:min-h-8"
                onClick={() => setARetirer(courant.doc)}
              >
                <ShieldXIcon aria-hidden />
                Retirer
              </Button>
            )}
          </>
        }
      >
        <ListeInfos>
          <Info libelle="État">
            <BadgeConsentement resume={dossier.consentement} />
          </Info>
          <Info libelle="Valide jusqu’au">
            {dossier.consentement.expireLe
              ? formaterDate(dossier.consentement.expireLe)
              : statut === 'valide'
                ? 'Sans échéance'
                : undefined}
          </Info>
          <Info libelle="Partage au sein de l’équipe">{oui(dossier.consentement.partageEquipe)}</Info>
          <Info libelle="Partage avec les partenaires">{oui(dossier.consentement.partagePartenaires)}</Info>
        </ListeInfos>
      </Section>

      <Section
        id="texte-consentement"
        titre="Texte de consentement de l’organisme"
        description="Texte présenté à la personne lors du recueil. Il est modifiable par l’administration (paramètres)."
      >
        <TexteConsentement
          texte={config.organisme.mentionsConsentement}
          version={config.organisme.versionConsentement}
        />
      </Section>

      <Section id="historique-consentement" titre="Historique des consentements">
        <EtatListe etat={etat} vide="Aucun consentement recueilli pour ce dossier.">
          <ol className="space-y-3">
            {historique.map(({ doc: c }) => {
              const membre = parUid.get(c.recueilliPar);
              return (
                <li key={c.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{formaterDate(c.date)}</span>
                    <Badge variant="secondary">{LIBELLES_MODE_CONSENTEMENT[c.mode]}</Badge>
                    {c.revocation ? (
                      <Badge variant="destructive">Retiré</Badge>
                    ) : courant?.doc.id === c.id ? (
                      <Badge>En vigueur</Badge>
                    ) : (
                      <Badge variant="outline">Remplacé</Badge>
                    )}
                    <span className="text-muted-foreground text-xs">Version {c.versionTexte}</span>
                  </div>
                  <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground inline">Signataire : </dt>
                      <dd className="inline">{c.signataire}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground inline">Recueilli par : </dt>
                      <dd className="inline">{membre ? nomMembre(membre) : 'Membre de l’équipe'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground inline">Équipe / partenaires : </dt>
                      <dd className="inline">
                        {oui(c.partageEquipe)} / {oui(c.partagePartenaires)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground inline">Validité : </dt>
                      <dd className="inline">
                        {c.valideJusquau ? `jusqu’au ${formaterDate(c.valideJusquau)}` : 'sans échéance'}
                      </dd>
                    </div>
                    {c.creeLe && (
                      <div>
                        <dt className="text-muted-foreground inline">Consigné le : </dt>
                        <dd className="inline">{formaterDateHeure(c.creeLe)}</dd>
                      </div>
                    )}
                  </dl>
                  {c.signatureDataUrl && (
                    <Image
                      src={c.signatureDataUrl}
                      alt={`Signature de ${c.signataire}`}
                      width={240}
                      height={80}
                      unoptimized
                      className="mt-2 h-20 w-auto rounded border bg-white"
                    />
                  )}
                  {c.documentId && droits.lireDocumentsAdministratifs && (
                    <Button asChild variant="link" className="min-h-11 px-0 md:min-h-8">
                      <Link href={lienFicheDossier(dossier.id, 'documents')}>
                        <FileTextIcon aria-hidden />
                        Voir le formulaire signé (onglet Documents)
                      </Link>
                    </Button>
                  )}
                  {c.revocation && (
                    <p className="text-destructive mt-2">
                      Retiré le {formaterDateHeure(c.revocation.date)}
                      {c.revocation.motif ? ` — ${c.revocation.motif}` : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </EtatListe>
      </Section>

      {peutRecueillir && droits.uid && recueil && (
        <DialogueConsentement
          dossier={dossier}
          uid={droits.uid}
          existants={entrees}
          papierPermis={droits.ecrireDocumentAdministratif}
          ouvert
          surChangementOuvert={setRecueil}
        />
      )}
      {droits.uid && aRetirer && (
        <DialogueRetrait
          dossier={dossier}
          uid={droits.uid}
          consentement={aRetirer}
          entrees={entrees}
          fermer={() => setARetirer(null)}
        />
      )}
    </div>
  );
}

/** Retrait (révocation) d'un consentement, avec motif facultatif. */
function DialogueRetrait({
  dossier,
  uid,
  consentement,
  entrees,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  consentement: AvecId<Consentement>;
  entrees: readonly EntreeAvecDoc[];
  fermer: () => void;
}) {
  const [motif, setMotif] = useState('');

  const retirer = () => {
    const apres = entrees.map((e) => (e.doc.id === consentement.id ? { ...e, revoque: true } : e));
    revoquerConsentement({
      dossier,
      uid,
      consentementId: consentement.id,
      motif: motif.trim() || undefined,
      resume: resumeConsentement(apres, dateCivileAujourdhui()),
    });
    toast.success('Consentement retiré', { description: 'Le partage d’informations est suspendu.' });
    fermer();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Retirer le consentement ?</DialogTitle>
          <DialogDescription>
            Le partage d’informations (équipe élargie et partenaires) sera suspendu. Le retrait est définitif
            : un nouveau consentement devra être recueilli pour reprendre le partage.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="motif-retrait">Motif (facultatif)</Label>
          <Textarea
            id="motif-retrait"
            value={motif}
            onChange={(e) => setMotif(e.target.value)}
            maxLength={2000}
            rows={3}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button variant="destructive" className="min-h-11 md:min-h-9" onClick={retirer}>
            Retirer le consentement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
