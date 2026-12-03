'use client';

import type { AvecId, CategorieDocument, DocumentDossier, StatutDossier } from '@diane/shared';
import { DownloadIcon, FileTextIcon, TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { enregistrerSurAppareil, telechargerFichier } from '@/lib/api';
import { formaterDate, versDate } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { EnvoiDocument } from '../composants/EnvoiDocument';
import { useDocumentsPortail, usePortail } from '../hooks';
import { deposerNouvellePiece, fournirPieceExistante } from '../logique/depot';
import {
  CATEGORIES_PORTAIL,
  classerPieces,
  etatPiece,
  libelleCategoriePortail,
  separerMotifRefus,
  televersementPossibleSur,
} from '../logique/documents';
import { messageErreurPortail } from '../logique/erreurs';

type Piece = AvecId<DocumentDossier>;

const merci = () =>
  toast.success('Document envoyé. Merci !', { description: 'Notre équipe va le vérifier.' });

/** Mes documents : pièces demandées, dépôt libre, et suivi des documents envoyés. */
export default function DocumentsPortailPage() {
  const { uid, dossierId, dossier, modules } = usePortail();
  const statutDossier = dossier.donnees?.statut ?? null;
  const documents = useDocumentsPortail(dossierId);
  const pieces = useMemo(() => classerPieces(documents.donnees), [documents.donnees]);
  const aRefaire = pieces.envoyees.filter((p) => p.statut === 'refuse');

  // Q-27 : consulter les documents partagés ne dépend pas du module de dépôt (seul l'envoi en dépend).
  const depotActif = modules.depotPieces.actif;

  if (!dossierId || !uid) {
    return <AccesRefuse retour={{ href: '/portail/', libelle: 'Retour à mon espace' }} />;
  }

  /** Envoie un fichier pour une pièce existante, ou crée une nouvelle pièce si l'API ne l'accepte pas. */
  const fournir = async (p: Piece, fichier: File) => {
    if (televersementPossibleSur(p)) await fournirPieceExistante(dossierId, p.id, fichier);
    else {
      await deposerNouvellePiece({
        uid,
        dossierId,
        statutDossier,
        categorie: p.categorie,
        nom: p.nom,
        fichier,
      });
    }
    merci();
  };

  return (
    <>
      <EnTetePage
        titre="Mes documents"
        description={
          depotActif
            ? 'Envoyez les documents demandés par votre équipe et suivez leur vérification.'
            : 'Consultez les documents partagés par votre équipe.'
        }
      />
      {!depotActif && (
        <Alert className="mb-4">
          <AlertTitle>L’envoi de documents en ligne est fermé pour le moment</AlertTitle>
          <AlertDescription>
            Apportez les documents demandés à votre équipe, ou envoyez-les plus tard quand l’envoi sera
            rouvert.
          </AlertDescription>
        </Alert>
      )}
      {documents.chargement ? (
        <Chargement libelle="Chargement de vos documents…" />
      ) : documents.erreur ? (
        <Alert variant="destructive">
          <AlertTitle>Vos documents n’ont pas pu être affichés</AlertTitle>
          <AlertDescription>Vérifiez votre connexion, puis rechargez la page.</AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="titre-demandes" className="space-y-3">
            <h2 id="titre-demandes" className="text-xl font-semibold">
              Documents demandés
            </h2>
            {pieces.aFournir.length + aRefaire.length + pieces.inacheves.length === 0 ? (
              <p className="text-base text-muted-foreground">Aucun document à fournir pour le moment.</p>
            ) : (
              <ul className="space-y-3">
                {aRefaire.map((p) => (
                  <CartePiece key={p.id} piece={p} attention>
                    {depotActif && (
                      <EnvoiDocument
                        libelleOuvrir="Envoyer un nouveau document"
                        onEnvoyer={(f) => fournir(p, f)}
                      />
                    )}
                  </CartePiece>
                ))}
                {pieces.aFournir.map((p) => (
                  <CartePiece key={p.id} piece={p}>
                    {depotActif && (
                      <EnvoiDocument libelleOuvrir="Fournir ce document" onEnvoyer={(f) => fournir(p, f)} />
                    )}
                  </CartePiece>
                ))}
                {pieces.inacheves.map((p) => (
                  <CartePiece
                    key={p.id}
                    piece={p}
                    note={
                      depotActif
                        ? 'L’envoi n’a pas été terminé. Choisissez de nouveau le fichier.'
                        : undefined
                    }
                  >
                    {depotActif && (
                      <EnvoiDocument libelleOuvrir="Terminer l’envoi" onEnvoyer={(f) => fournir(p, f)} />
                    )}
                  </CartePiece>
                ))}
              </ul>
            )}
          </section>

          {depotActif && <DepotLibre uid={uid} dossierId={dossierId} statutDossier={statutDossier} />}

          <section aria-labelledby="titre-envoyes" className="space-y-3">
            <h2 id="titre-envoyes" className="text-xl font-semibold">
              Documents envoyés et partagés
            </h2>
            {pieces.envoyees.length === 0 ? (
              <EtatVide
                icone={FileTextIcon}
                titre="Aucun document pour l’instant"
                description="Les documents que vous envoyez ou que votre équipe partage apparaîtront ici."
              />
            ) : (
              <ul className="space-y-3">
                {pieces.envoyees.map((p) => (
                  <CartePiece key={p.id} piece={p} afficherEtat>
                    <BoutonTelecharger dossierId={dossierId} piece={p} />
                  </CartePiece>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function CartePiece({
  piece,
  attention = false,
  afficherEtat = false,
  note,
  children,
}: {
  piece: Piece;
  attention?: boolean;
  afficherEtat?: boolean;
  note?: string;
  children?: ReactNode;
}) {
  const { motif, description } = separerMotifRefus(piece);
  const etat = etatPiece(piece);
  const date = versDate(piece.fichier?.televerseLe ?? piece.creeLe);
  return (
    <li>
      <Card className={cn(attention && 'border-destructive/50')}>
        <CardContent className="space-y-3 pt-4 text-base">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold break-words">{piece.nom}</h3>
              <p className="text-sm text-muted-foreground">
                {libelleCategoriePortail(piece.categorie)}
                {piece.fichier && date ? ` · envoyé le ${formaterDate(date)}` : ''}
              </p>
            </div>
            {(afficherEtat || attention) && (
              <Badge
                variant={
                  etat.ton === 'attention' ? 'destructive' : etat.ton === 'succes' ? 'default' : 'secondary'
                }
              >
                {etat.libelle}
              </Badge>
            )}
          </div>
          {description && <p className="break-words">{description}</p>}
          {motif && (
            <p className="flex gap-2 rounded-md bg-destructive/5 p-2 text-sm">
              <TriangleAlertIcon className="size-4 shrink-0 text-destructive" aria-hidden />
              <span>
                <strong>Pourquoi le refaire :</strong> {motif}
              </span>
            </p>
          )}
          {piece.dateExpiration && (
            <p className="text-sm text-muted-foreground">
              Valable jusqu’au {formaterDate(piece.dateExpiration)}
            </p>
          )}
          {note && <p className="text-sm text-muted-foreground">{note}</p>}
          {children}
        </CardContent>
      </Card>
    </li>
  );
}

function BoutonTelecharger({ dossierId, piece }: { dossierId: string; piece: Piece }) {
  const [chargement, setChargement] = useState(false);
  const telecharger = async () => {
    setChargement(true);
    try {
      const fichier = await telechargerFichier(dossierId, piece.id);
      enregistrerSurAppareil(fichier, piece.fichier?.nomOriginal ?? piece.nom);
      window.setTimeout(fichier.liberer, 60_000);
    } catch (e) {
      toast.error('Le document n’a pas pu être téléchargé.', { description: messageErreurPortail(e) });
    } finally {
      setChargement(false);
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 w-full sm:w-auto"
      disabled={chargement}
      onClick={() => void telecharger()}
    >
      {chargement ? <Spinner aria-hidden /> : <DownloadIcon aria-hidden />}
      Télécharger
    </Button>
  );
}

function DepotLibre({
  uid,
  dossierId,
  statutDossier,
}: {
  uid: string;
  dossierId: string;
  statutDossier: StatutDossier | null;
}) {
  const idNom = useId();
  const idAide = useId();
  const [categorie, setCategorie] = useState<CategorieDocument | ''>('');
  const [nom, setNom] = useState('');

  const envoyer = async (fichier: File) => {
    if (!categorie) return;
    await deposerNouvellePiece({
      uid,
      dossierId,
      statutDossier,
      categorie,
      nom: nom.trim() || libelleCategoriePortail(categorie),
      fichier,
    });
    merci();
    setCategorie('');
    setNom('');
  };

  return (
    <section aria-labelledby="titre-depot-libre" className="space-y-3">
      <h2 id="titre-depot-libre" className="text-xl font-semibold">
        Envoyer un autre document
      </h2>
      <Card>
        <CardContent className="space-y-4 pt-4">
          <fieldset className="space-y-2">
            <legend className="text-base font-medium">1. De quel type de document s’agit-il ?</legend>
            <RadioGroup
              value={categorie}
              onValueChange={(v) => setCategorie(v as CategorieDocument)}
              className="grid gap-2 sm:grid-cols-2"
            >
              {CATEGORIES_PORTAIL.map((c) => (
                <Label
                  key={c.valeur}
                  className="flex min-h-14 cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
                >
                  <RadioGroupItem value={c.valeur} className="mt-1" />
                  <span>
                    <span className="block text-base font-medium">{c.libelle}</span>
                    <span className="block text-sm text-muted-foreground">{c.exemple}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={idNom} className="text-base">
              2. Nom du document (facultatif)
            </Label>
            <Input
              id={idNom}
              value={nom}
              maxLength={200}
              className="h-12 text-base"
              placeholder={categorie ? libelleCategoriePortail(categorie) : 'Ex. : Bail 2026'}
              onChange={(e) => setNom(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <p className="text-base font-medium">3. Le document</p>
            {!categorie && (
              <p id={idAide} className="text-sm text-muted-foreground">
                Choisissez d’abord le type de document ci-dessus.
              </p>
            )}
            <EnvoiDocument
              libelleOuvrir="Choisir le document"
              onEnvoyer={envoyer}
              ouvertParDefaut
              desactive={!categorie}
            />
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
