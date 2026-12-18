// Envoi de notifications push via Firebase Cloud Messaging (API HTTP v1), sans service tiers.
// Le Worker s'authentifie avec le compte de service Firebase (secret FCM_SERVICE_ACCOUNT, le JSON complet) :
// JWT signé RS256 → jeton OAuth Google (valable 1 h, gardé en mémoire) → envoi à chaque téléphone inscrit.
// Format « data » : c'est celui que l'app (expo-notifications) affiche elle-même, même app fermée.

export interface PushEnv {
  DB: D1Database;
  FCM_SERVICE_ACCOUNT?: string;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface PushMessage {
  title: string;
  body: string;
  /** canal Android (créé par l'app) */
  channelId: string;
  /** données remises à l'app quand on touche la notification */
  data: Record<string, string>;
}

export interface PushResult {
  devices: number;
  sent: number;
  removed: number;
  error?: string;
}

/** Au-delà, les inscriptions les plus anciennes sont oubliées (limite de sous-requêtes du Worker). */
export const MAX_DEVICES = 30;
const TOKEN_RE = /^[A-Za-z0-9_:-]{60,400}$/;

export const validToken = (t: unknown): t is string => typeof t === 'string' && TOKEN_RE.test(t);

const b64url = (data: ArrayBuffer | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

let cached: { email: string; token: string; exp: number } | null = null;

async function accessToken(sa: ServiceAccount, now: number): Promise<string> {
  if (cached && cached.email === sa.client_email && cached.exp - 5 * 60_000 > now) return cached.token;
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600,
    }),
  );
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`));

  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }),
  });
  if (!r.ok) throw new Error(`OAuth Google ${r.status} : ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  cached = { email: sa.client_email, token: j.access_token, exp: now + j.expires_in * 1000 };
  return j.access_token;
}

export function serviceAccount(env: PushEnv): ServiceAccount | null {
  if (!env.FCM_SERVICE_ACCOUNT) return null;
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT) as ServiceAccount;
    return sa.project_id && sa.client_email && sa.private_key ? sa : null;
  } catch {
    return null;
  }
}

/** Envoie le message à tous les téléphones inscrits ; les inscriptions périmées sont supprimées. */
export async function sendPush(env: PushEnv, msg: PushMessage, tokens?: string[]): Promise<PushResult> {
  const sa = serviceAccount(env);
  // Sans liste : les téléphones inscrits aux alertes urgentes
  const results = tokens
    ? tokens.map((token) => ({ token }))
    : (
        await env.DB.prepare('SELECT token FROM push_devices WHERE alerts = 1 ORDER BY last_seen DESC LIMIT ?')
          .bind(MAX_DEVICES)
          .all<{ token: string }>()
      ).results;
  if (!sa) return { devices: results.length, sent: 0, removed: 0, error: 'FCM_SERVICE_ACCOUNT absent ou invalide' };
  if (!results.length) return { devices: 0, sent: 0, removed: 0 };

  const auth = await accessToken(sa, Date.now());
  const outcomes = await Promise.all(
    results.map(async ({ token }) => {
      try {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              data: { title: msg.title, message: msg.body, body: JSON.stringify(msg.data), channelId: msg.channelId },
              // Priorité haute : remise immédiate même téléphone en veille ; périmée au bout de 3 h
              android: { priority: 'HIGH', ttl: '10800s' },
            },
          }),
        });
        if (r.ok) return 'ok';
        const text = await r.text();
        // Seules les erreurs propres au téléphone (app désinstallée, jeton invalide) retirent l'inscription
        if (r.status === 404 || /UNREGISTERED|not a valid FCM registration token/i.test(text)) return 'gone';
        console.warn(`[push] ${r.status} ${text.slice(0, 200)}`);
        return 'fail';
      } catch (e) {
        console.warn(`[push] ${e instanceof Error ? e.message : e}`);
        return 'fail';
      }
    }),
  );
  const gone = results.filter((_, i) => outcomes[i] === 'gone').map((r) => r.token);
  if (gone.length) {
    const del = env.DB.prepare('DELETE FROM push_devices WHERE token = ?');
    await env.DB.batch(gone.map((t) => del.bind(t)));
  }
  return { devices: results.length, sent: outcomes.filter((o) => o === 'ok').length, removed: gone.length };
}

/**
 * Vérifie auprès de Firebase qu'un jeton appartient bien à l'app (envoi « à blanc », rien n'est remis) :
 * seuls de vrais téléphones Kiosque peuvent s'inscrire. En cas de panne de Google, on accepte.
 */
async function isAppToken(env: PushEnv, token: string): Promise<boolean> {
  const sa = serviceAccount(env);
  if (!sa) return true;
  try {
    const auth = await accessToken(sa, Date.now());
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ validate_only: true, message: { token, data: { check: '1' } } }),
    });
    if (r.ok) return true;
    // Refus seulement pour un jeton invalide, périmé ou d'une autre app ; tout autre souci
    // (quota, panne, droits du compte de service) ne doit pas bloquer les vrais téléphones.
    const text = await r.text();
    return !(r.status === 404 || /UNREGISTERED|SENDER_ID_MISMATCH|not a valid FCM registration token/i.test(text));
  } catch {
    return true;
  }
}

/** Préférences d'un téléphone : alertes urgentes, heures du « point » (0-23), thèmes masqués. */
export interface DevicePrefs {
  alerts: boolean;
  points: number[];
  hide: string[];
}

/**
 * Inscrit un téléphone ; renvoie false si le jeton n'est pas un jeton valide de l'app.
 * Sans préférences (anciennes versions de l'app) : alertes urgentes seulement, le reste inchangé.
 */
export async function registerDevice(env: PushEnv, token: string, now: number, prefs?: DevicePrefs): Promise<boolean> {
  const known = await env.DB.prepare('SELECT 1 AS k FROM push_devices WHERE token = ?').bind(token).first();
  if (!known && !(await isAppToken(env, token))) return false;
  if (prefs) {
    await env.DB.prepare(
      `INSERT INTO push_devices (token, created_at, last_seen, alerts, points, hide) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET last_seen = excluded.last_seen, alerts = excluded.alerts,
         points = excluded.points, hide = excluded.hide`,
    )
      .bind(token, now, now, prefs.alerts ? 1 : 0, JSON.stringify(prefs.points), JSON.stringify(prefs.hide))
      .run();
  } else {
    await env.DB.prepare(
      'INSERT INTO push_devices (token, created_at, last_seen) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET last_seen = excluded.last_seen',
    )
      .bind(token, now, now)
      .run();
  }
  // Plafond : on oublie les plus anciennes inscriptions
  await env.DB.prepare(
    'DELETE FROM push_devices WHERE token NOT IN (SELECT token FROM push_devices ORDER BY last_seen DESC LIMIT ?)',
  )
    .bind(MAX_DEVICES)
    .run();
  return true;
}

export async function unregisterDevice(env: PushEnv, token: string): Promise<void> {
  await env.DB.prepare('DELETE FROM push_devices WHERE token = ?').bind(token).run();
}
