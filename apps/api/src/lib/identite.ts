/**
 * Identity Toolkit (Firebase Authentication avec Identity Platform) — API d'administration REST v1.
 *
 * Points de terminaison (authentifiés par le jeton d'accès du compte de service, rôle firebaseauth.admin) :
 *   POST /v1/projects/{p}/accounts               création (signUp) — `customAttributes` n'y est pas accepté
 *   POST /v1/projects/{p}/accounts:update        revendications, désactivation, validSince (révocation),
 *                                                `mfa: {}` (retrait de tous les seconds facteurs), courriel vérifié,
 *                                                mot de passe (`password`)
 *   POST /v1/projects/{p}/accounts:lookup        recherche par courriel ou par uid (plusieurs uid par appel :
 *                                                `lireLot`, au plus `TAILLE_LOT_LOOKUP`)
 *   POST /v1/projects/{p}/accounts:delete        suppression
 *   POST /v1/projects/{p}/accounts:sendOobCode   PASSWORD_RESET ; `returnOobLink: true` → lien renvoyé, aucun envoi
 *
 * ⚠ Syntaxe TypeScript « effaçable » uniquement : ce module est aussi chargé par les scripts Node.
 */

export interface CompteAuth {
  uid: string;
  courriel: string | null;
  desactive: boolean;
  courrielVerifie: boolean;
  /** Au moins un second facteur inscrit (TOTP). */
  mfaInscrite: boolean;
  revendications: Record<string, unknown>;
}

export class ErreurIdentite extends Error {
  readonly statutHttp: number;
  /** Code de l'API (`EMAIL_EXISTS`, `USER_NOT_FOUND`…). */
  readonly code: string;

  constructor(statutHttp: number, code: string) {
    super(`Identity Toolkit : ${code} (HTTP ${statutHttp})`);
    this.name = 'ErreurIdentite';
    this.statutHttp = statutHttp;
    this.code = code;
  }
}

export interface OptionsIdentite {
  projectId: string;
  jeton: () => Promise<string> | string;
  /** Défaut : https://identitytoolkit.googleapis.com (émulateur : http://hote:9099/identitytoolkit.googleapis.com). */
  urlBase?: string;
}

interface UtilisateurRest {
  localId: string;
  email?: string;
  emailVerified?: boolean;
  disabled?: boolean;
  customAttributes?: string;
  mfaInfo?: unknown[];
}

/** Identifiants au plus par appel `accounts:lookup` dans `lireLot`. */
export const TAILLE_LOT_LOOKUP = 100;

/** Mot de passe aléatoire fort (256 bits), jamais renvoyé ni journalisé. */
export function motDePasseAleatoire(): string {
  const o = crypto.getRandomValues(new Uint8Array(32));
  let s = '';
  for (const b of o) s += String.fromCharCode(b);
  return `${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}Aa1!`;
}

export interface ModificationCompte {
  revendications?: Record<string, unknown>;
  desactive?: boolean;
  /** Révoque les jetons de rafraîchissement (validSince = maintenant). */
  revoquerJetons?: boolean;
  /** Retire tous les seconds facteurs inscrits. */
  supprimerMfa?: boolean;
  courrielVerifie?: boolean;
  nomAffiche?: string;
  /** Nouveau mot de passe (jamais journalisé). */
  motDePasse?: string;
}

export class Identite {
  readonly projectId: string;
  private readonly fournisseurJeton: () => Promise<string> | string;
  private readonly urlBase: string;

  constructor(o: OptionsIdentite) {
    this.projectId = o.projectId;
    this.fournisseurJeton = o.jeton;
    this.urlBase = (o.urlBase ?? 'https://identitytoolkit.googleapis.com').replace(/\/$/, '');
  }

  private async appeler<R>(operation: string, corps: unknown): Promise<R> {
    const jeton = await this.fournisseurJeton();
    const rep = await fetch(`${this.urlBase}/v1/projects/${this.projectId}/accounts${operation}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' },
      body: JSON.stringify(corps),
    });
    if (!rep.ok) {
      let code = 'ERREUR_INCONNUE';
      try {
        const e = (await rep.json()) as { error?: { message?: string } };
        // Le message est un code (« EMAIL_EXISTS », « USER_NOT_FOUND : … »).
        if (e.error?.message) code = e.error.message.split(/[ :]/)[0] || code;
      } catch {
        /* ignoré */
      }
      throw new ErreurIdentite(rep.status, code);
    }
    return (await rep.json()) as R;
  }

  private versCompte(u: UtilisateurRest): CompteAuth {
    let revendications: Record<string, unknown> = {};
    if (u.customAttributes) {
      try {
        revendications = JSON.parse(u.customAttributes) as Record<string, unknown>;
      } catch {
        revendications = {};
      }
    }
    return {
      uid: u.localId,
      courriel: u.email ?? null,
      desactive: u.disabled === true,
      courrielVerifie: u.emailVerified === true,
      mfaInscrite: Array.isArray(u.mfaInfo) && u.mfaInfo.length > 0,
      revendications,
    };
  }

  /** Crée un compte courriel + mot de passe. Sans mot de passe fourni : mot de passe aléatoire fort. */
  async creerCompte(o: {
    courriel: string;
    motDePasse?: string;
    courrielVerifie: boolean;
    nomAffiche?: string;
    uid?: string;
  }): Promise<string> {
    const r = await this.appeler<{ localId: string }>('', {
      email: o.courriel,
      password: o.motDePasse ?? motDePasseAleatoire(),
      emailVerified: o.courrielVerifie,
      ...(o.nomAffiche ? { displayName: o.nomAffiche.slice(0, 200) } : {}),
      ...(o.uid ? { localId: o.uid } : {}),
    });
    return r.localId;
  }

  /** Une seule sous-requête pour toutes les modifications demandées. */
  async modifier(uid: string, m: ModificationCompte): Promise<void> {
    const corps: Record<string, unknown> = { localId: uid };
    if (m.revendications) {
      const s = JSON.stringify(m.revendications);
      if (s.length > 1000) throw new Error('Revendications trop volumineuses (1000 octets max).');
      corps.customAttributes = s;
    }
    if (m.desactive !== undefined) corps.disableUser = m.desactive;
    if (m.revoquerJetons) corps.validSince = String(Math.floor(Date.now() / 1000));
    if (m.supprimerMfa) corps.mfa = {};
    if (m.courrielVerifie !== undefined) corps.emailVerified = m.courrielVerifie;
    if (m.nomAffiche !== undefined) corps.displayName = m.nomAffiche.slice(0, 200);
    if (m.motDePasse !== undefined) corps.password = m.motDePasse;
    await this.appeler(':update', corps);
  }

  definirRevendications(uid: string, revendications: Record<string, unknown>): Promise<void> {
    return this.modifier(uid, { revendications });
  }

  desactiver(uid: string, desactive: boolean): Promise<void> {
    return this.modifier(uid, { desactive, revoquerJetons: desactive });
  }

  revoquerJetons(uid: string): Promise<void> {
    return this.modifier(uid, { revoquerJetons: true });
  }

  supprimerFacteursMfa(uid: string): Promise<void> {
    return this.modifier(uid, { supprimerMfa: true, revoquerJetons: true });
  }

  async chercherParCourriel(courriel: string): Promise<CompteAuth | null> {
    const r = await this.appeler<{ users?: UtilisateurRest[] }>(':lookup', { email: [courriel] });
    const u = r.users?.[0];
    return u ? this.versCompte(u) : null;
  }

  async lire(uid: string): Promise<CompteAuth | null> {
    const r = await this.appeler<{ users?: UtilisateurRest[] }>(':lookup', { localId: [uid] });
    const u = r.users?.[0];
    return u ? this.versCompte(u) : null;
  }

  /**
   * Lecture groupée de comptes par identifiant (`accounts:lookup` accepte plusieurs `localId`) : une
   * sous-requête par tranche de `TAILLE_LOT_LOOKUP` identifiants. Un compte absent n'a pas d'entrée.
   */
  async lireLot(uids: readonly string[]): Promise<Map<string, CompteAuth>> {
    const res = new Map<string, CompteAuth>();
    const uniques = [...new Set(uids)];
    for (let i = 0; i < uniques.length; i += TAILLE_LOT_LOOKUP) {
      const r = await this.appeler<{ users?: UtilisateurRest[] }>(':lookup', {
        localId: uniques.slice(i, i + TAILLE_LOT_LOOKUP),
      });
      for (const u of r.users ?? []) res.set(u.localId, this.versCompte(u));
    }
    return res;
  }

  async supprimer(uid: string): Promise<void> {
    await this.appeler(':delete', { localId: uid });
  }

  /**
   * Lien de (ré)initialisation du mot de passe.
   * - `envoyer: true`  → Firebase envoie le courriel (modèle du projet) ; aucun lien renvoyé.
   * - `envoyer: false` → le lien est renvoyé, rien n'est envoyé.
   */
  async lienMotDePasse(
    courriel: string,
    o: { envoyer: boolean; continueUrl?: string },
  ): Promise<{ lien: string | null }> {
    const r = await this.appeler<{ oobLink?: string }>(':sendOobCode', {
      requestType: 'PASSWORD_RESET',
      email: courriel,
      ...(o.envoyer ? {} : { returnOobLink: true }),
      ...(o.continueUrl ? { continueUrl: o.continueUrl } : {}),
    });
    return { lien: r.oobLink ?? null };
  }
}
