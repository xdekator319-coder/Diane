'use client';

import {
  DOMAINES,
  LIBELLES_DOMAINE,
  LIBELLES_MODULE_PORTAIL,
  MODULES_PORTAIL,
  type ConfigPortailSaisie,
  type Domaine,
  type ModulePortail,
} from '@diane/shared';
import { InfoIcon, LockIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, EnTetePage, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/lib/auth';

import { DerniereModification, EtatConfig, useConfigAdmin } from '../composants/EtatConfig';
import { enregistrerConfig, messageErreur } from '../donnees';
import {
  analyserQuota,
  basculeSensible,
  corpsPortailBascule,
  corpsPortailComplet,
  EFFETS_MODULE_PORTAIL,
  moduleBasculable,
  portailEffectif,
} from '../logique/configuration';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Portail bénéficiaire' }];

function PanneauPortail({ complet }: { complet: boolean }) {
  const etat = useConfigAdmin('portail');
  const config = portailEffectif(etat.donnees);
  const confirmer = useConfirmation();
  const [enCours, setEnCours] = useState<ModulePortail | null>(null);
  const base = useId();

  const basculer = async (module: ModulePortail, actif: boolean) => {
    if (!moduleBasculable(module, complet)) return;
    if (basculeSensible(module, actif)) {
      const domaines = config.modules.autoInscription.domaines;
      const quota = config.modules.autoInscription.quotaMensuel;
      const ok = await confirmer({
        titre: 'Ouvrir l’auto-inscription en ligne ?',
        description: (
          <>
            Toute personne pourra immédiatement créer un compte et déposer une pré-demande depuis la page
            publique d’inscription
            {domaines.length > 0
              ? `, pour les domaines suivants : ${domaines.map((d) => LIBELLES_DOMAINE[d]).join(', ')}`
              : ', pour tous les domaines d’accompagnement'}
            {quota !== null ? `, dans la limite de ${quota} demandes par mois` : ', sans quota mensuel'}.
            Assurez-vous que l’équipe est prête à valider les pré-dossiers.
          </>
        ),
        libelleConfirmer: 'Ouvrir l’auto-inscription',
        destructif: true,
      });
      if (!ok) return;
    } else if (!actif) {
      const ok = await confirmer({
        titre: `Désactiver « ${LIBELLES_MODULE_PORTAIL[module]} » ?`,
        description: EFFETS_MODULE_PORTAIL[module].inactif,
        libelleConfirmer: 'Désactiver',
      });
      if (!ok) return;
    }
    setEnCours(module);
    try {
      await enregistrerConfig(
        'portail',
        complet ? corpsPortailComplet(config, { [module]: actif }) : corpsPortailBascule({ [module]: actif }),
      );
      toast.success(`${LIBELLES_MODULE_PORTAIL[module]} : ${actif ? 'activé' : 'désactivé'}.`);
    } catch (e) {
      toast.error(messageErreur(e, 'La modification n’a pas pu être enregistrée.'));
    } finally {
      setEnCours(null);
    }
  };

  return (
    <EtatConfig etat={etat}>
      <div className="flex flex-col gap-4">
        <Alert>
          <InfoIcon aria-hidden />
          <AlertTitle>Déploiement progressif</AlertTitle>
          <AlertDescription>
            Au lancement, le portail sert d’espace de suivi : les personnes dont l’équipe a ouvert le dossier
            consultent leurs rendez-vous et leur plan, déposent les pièces demandées et écrivent à leur
            équipe, tandis que l’auto-inscription reste fermée. Ouvrez-la plus tard, au moment choisi par
            l’organisme, éventuellement limitée à certains domaines ou à un quota mensuel. Chaque bascule
            prend effet immédiatement et est inscrite au journal d’audit.
          </AlertDescription>
        </Alert>
        {!complet && (
          <Alert>
            <LockIcon aria-hidden />
            <AlertDescription>
              Vous pouvez activer ou désactiver les modules (délégation du basculement). L’auto-inscription
              (son activation comme ses réglages) est réservée au super administrateur : elle permet à toute
              personne de créer un compte et de déposer une demande en ligne.
            </AlertDescription>
          </Alert>
        )}
        <DerniereModification config={etat.donnees} />

        <ul className="grid gap-4 lg:grid-cols-2" aria-label="Modules du portail">
          {MODULES_PORTAIL.map((m) => {
            const actif = config.modules[m].actif;
            const idSwitch = `${base}-${m}`;
            // N-13 : bascule de l'auto-inscription réservée au super administrateur (lecture seule sinon).
            const basculable = moduleBasculable(m, complet);
            return (
              <li key={m}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle role="heading" aria-level={2} className="flex flex-wrap items-center gap-2">
                      {LIBELLES_MODULE_PORTAIL[m]}
                      <Badge variant={actif ? 'default' : 'outline'}>{actif ? 'Activé' : 'Désactivé'}</Badge>
                    </CardTitle>
                    <CardDescription id={`${idSwitch}-effet`}>
                      {actif ? EFFETS_MODULE_PORTAIL[m].actif : EFFETS_MODULE_PORTAIL[m].inactif}
                      {!basculable && (
                        <span className="mt-1 flex items-center gap-1.5">
                          <LockIcon aria-hidden className="size-3.5" />
                          Réservé au super administrateur : vous pouvez consulter cet état, pas le modifier.
                        </span>
                      )}
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className="mt-auto flex items-center gap-3">
                    <Switch
                      id={idSwitch}
                      checked={actif}
                      disabled={enCours !== null || !basculable}
                      aria-describedby={`${idSwitch}-effet`}
                      onCheckedChange={(v) => void basculer(m, v)}
                    />
                    <Label htmlFor={idSwitch}>
                      Module actif<span className="sr-only"> : {LIBELLES_MODULE_PORTAIL[m]}</span>
                    </Label>
                    {enCours === m && <Spinner aria-label="Enregistrement…" />}
                  </CardFooter>
                </Card>
              </li>
            );
          })}
        </ul>

        <ReglagesInscription
          // Remonté seulement quand les réglages enregistrés changent (pas à chaque bascule d'un module).
          key={`${config.modules.autoInscription.domaines.join(',')}|${config.modules.autoInscription.quotaMensuel ?? ''}`}
          config={config}
          modifiable={complet}
        />
      </div>
    </EtatConfig>
  );
}

/** Domaines ouverts et quota mensuel de l'auto-inscription (superadmin ; lecture seule pour un délégué). */
function ReglagesInscription({ config, modifiable }: { config: ConfigPortailSaisie; modifiable: boolean }) {
  const base = useId();
  const initial = config.modules.autoInscription;
  const [domaines, setDomaines] = useState<Domaine[]>(initial.domaines);
  const [quota, setQuota] = useState(initial.quotaMensuel === null ? '' : String(initial.quotaMensuel));
  const [envoi, setEnvoi] = useState(false);
  const analyse = analyserQuota(quota);
  const modifie =
    domaines.join('|') !== initial.domaines.join('|') || analyse.valeur !== initial.quotaMensuel;

  const enregistrer = async () => {
    if (analyse.erreur) return;
    setEnvoi(true);
    try {
      await enregistrerConfig(
        'portail',
        corpsPortailComplet(config, {}, { domaines, quotaMensuel: analyse.valeur }),
      );
      toast.success('Réglages de l’auto-inscription enregistrés.');
    } catch (e) {
      toast.error(messageErreur(e, 'Les réglages n’ont pas pu être enregistrés.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Réglages de l’auto-inscription
        </CardTitle>
        <CardDescription>
          Restreignent l’ouverture de la pré-demande en ligne. Aucun domaine coché : tous les domaines sont
          ouverts.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <fieldset disabled={!modifiable || envoi}>
          <legend className="mb-2 text-sm font-medium">Domaines d’accompagnement ouverts</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {DOMAINES.map((d) => {
              const id = `${base}-${d}`;
              return (
                <div key={d} className="flex min-h-11 items-center gap-3 md:min-h-9">
                  <Checkbox
                    id={id}
                    checked={domaines.includes(d)}
                    disabled={!modifiable || envoi}
                    onCheckedChange={(v) =>
                      setDomaines(DOMAINES.filter((x) => (x === d ? v === true : domaines.includes(x))))
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {LIBELLES_DOMAINE[d]}
                  </Label>
                </div>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-quota`}>Quota mensuel de pré-demandes</Label>
          <Input
            id={`${base}-quota`}
            inputMode="numeric"
            value={quota}
            onChange={(e) => setQuota(e.target.value)}
            disabled={!modifiable || envoi}
            placeholder="Aucun quota"
            aria-invalid={analyse.erreur !== null}
            aria-describedby={`${base}-quota-aide`}
            className="h-11 sm:w-48 md:h-9"
          />
          <p
            id={`${base}-quota-aide`}
            className={analyse.erreur ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}
          >
            {analyse.erreur ??
              'Au-delà, les nouvelles pré-demandes sont refusées jusqu’au mois suivant. Laissez vide pour ne fixer aucun quota.'}
          </p>
        </div>
      </CardContent>
      {modifiable && (
        <CardFooter className="gap-2">
          <Button
            type="button"
            className="h-11 md:h-9"
            disabled={!modifie || analyse.erreur !== null || envoi}
            onClick={() => void enregistrer()}
          >
            {envoi && <Spinner aria-hidden />}
            Enregistrer les réglages
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

/** `/admin/portail/` — activation à la carte des modules du portail bénéficiaire (cahier des charges §2.3). */
export default function PortailConfigPage() {
  const { peut } = useAuth();
  const complet = peut('admin.config');
  const autorise = complet || peut('admin.basculePortail');
  return (
    <>
      <EnTetePage
        titre="Portail bénéficiaire"
        description="Activation à la carte, en temps réel, des fonctionnalités offertes aux personnes accompagnées."
        filAriane={FIL}
      />
      {autorise ? (
        <PanneauPortail complet={complet} />
      ) : (
        <AccesRefuse description="Le paramétrage du portail est réservé au super administrateur et aux administrateurs habilités au basculement des modules." />
      )}
    </>
  );
}
