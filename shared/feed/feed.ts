// Téléchargement d'un flux : requêtes conditionnelles, détection de l'encodage,
// normalisation des URL. Code portable : Cloudflare Workers, Node 22+ et React Native
// (dans l'app, passer `preferText: true` : TextDecoder n'y est pas garanti).

import { parseFeed, type FeedItem } from './parser.ts';

const UA = 'Mozilla/5.0 (compatible; NewsAggregator/0.1; lecteur RSS personnel)';

export class FeedError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface FetchResult {
  status: number;
  notModified: boolean;
  items: FeedItem[];
  etag: string | null;
  lastModified: string | null;
  bytes: number;
}

export interface FetchOptions {
  etag?: string | null;
  lastModified?: string | null;
  timeoutMs?: number;
  /** Lire le corps avec res.text() (UTF-8) plutôt qu'en binaire + détection d'encodage. */
  preferText?: boolean;
}

/** Équivalent de AbortSignal.timeout(), absent de certains environnements (React Native). */
function timeoutSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, clear: () => clearTimeout(t) };
}

function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return s;
}

function decodeBody(buf: ArrayBuffer, contentType: string | null): string {
  const bytes = new Uint8Array(buf);
  let charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? '')?.[1];
  if (!charset) {
    const head = latin1(bytes.subarray(0, 300));
    charset = /<\?xml[^>]*encoding\s*=\s*["']([\w-]+)["']/i.exec(head)?.[1];
  }
  const cs = (charset ?? 'utf-8').toLowerCase();
  if (cs === 'utf-8' || cs === 'utf8') return new TextDecoder('utf-8').decode(bytes);
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    return latin1(bytes);
  }
}

export async function fetchFeed(feedUrl: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5',
    'Accept-Language': 'fr-FR,fr;q=0.9',
  };
  if (opts.etag) headers['If-None-Match'] = opts.etag;
  if (opts.lastModified) headers['If-Modified-Since'] = opts.lastModified;

  const timer = timeoutSignal(opts.timeoutMs ?? 15000);
  let res: Response;
  let text: string;
  let bytes: number;
  try {
    try {
      res = await fetch(feedUrl, { headers, redirect: 'follow', signal: timer.signal });
    } catch (e) {
      const msg = timer.signal.aborted ? 'Délai dépassé' : e instanceof Error ? e.message : String(e);
      throw new FeedError(`Réseau : ${msg}`, 0);
    }
    if (res.status === 304) {
      return { status: 304, notModified: true, items: [], etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), bytes: 0 };
    }
    if (!res.ok) throw new FeedError(`HTTP ${res.status}`, res.status);

    if (opts.preferText) {
      text = await res.text();
      bytes = text.length;
    } else {
      const buf = await res.arrayBuffer();
      text = decodeBody(buf, res.headers.get('content-type'));
      bytes = buf.byteLength;
    }
  } finally {
    timer.clear();
  }

  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 5000))) {
    throw new FeedError('Réponse non RSS (page HTML ou protection anti-robots ?)', res.status);
  }
  const items = parseFeed(text);
  for (const it of items) it.url = normalizeUrl(it.url);
  return {
    status: res.status,
    notModified: false,
    items,
    etag: res.headers.get('etag'),
    lastModified: res.headers.get('last-modified'),
    bytes,
  };
}

/**
 * Image d'aperçu (og:image / twitter:image) d'une page article, comme un aperçu de lien.
 * Ne lit que le début du HTML (les balises meta sont dans le <head>).
 */
export async function fetchOgImage(pageUrl: string, timeoutMs = 8000): Promise<string | null> {
  let res: Response;
  const timer = timeoutSignal(timeoutMs);
  try {
    res = await fetch(pageUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'fr-FR,fr;q=0.9' },
      redirect: 'follow',
      signal: timer.signal,
    });
  } catch {
    timer.clear();
    return null;
  }
  if (!res.ok || !res.body) return null;

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let html = '';
  try {
    while (html.length < 200_000) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
  } catch {
    /* délai dépassé ou flux interrompu : on analyse ce qui a été reçu */
  } finally {
    timer.clear();
    reader.cancel().catch(() => {});
  }

  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/(?:property|name)\s*=\s*["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i.test(tag)) continue;
    const c = /\bcontent\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag);
    const v = c && (c[1] ?? c[2]);
    if (!v) continue;
    try {
      const img = new URL(v.replace(/&amp;/g, '&'), res.url || pageUrl);
      // Seulement des images web (jamais javascript:, data:…)
      if (img.protocol === 'https:' || img.protocol === 'http:') return img.toString();
    } catch {
      /* URL invalide : on essaie la suivante */
    }
  }
  return null;
}

export interface SourceOptions {
  stripTitleSuffix?: string;
  /** expression régulière (Unicode) retirée du début/de l'intérieur des titres */
  stripTitlePattern?: string;
  noSummary?: boolean;
}

const patternCache = new Map<string, RegExp | null>();
function compile(p: string): RegExp | null {
  if (!patternCache.has(p)) {
    try {
      patternCache.set(p, new RegExp(p, 'u'));
    } catch {
      patternCache.set(p, null);
    }
  }
  return patternCache.get(p) ?? null;
}

/** Applique les options propres à une source (ex. « - Les Echos » ajouté par Google News). */
export function adaptItems<T extends { title: string; summary: string | null }>(items: T[], opts: SourceOptions): T[] {
  const suffix = opts.stripTitleSuffix?.toLowerCase();
  const pattern = opts.stripTitlePattern ? compile(opts.stripTitlePattern) : null;
  for (const it of items) {
    if (suffix && it.title.toLowerCase().endsWith(suffix)) it.title = it.title.slice(0, -suffix.length).trim();
    if (pattern) {
      const cleaned = it.title.replace(pattern, '').trim();
      if (cleaned.length >= 10) it.title = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
    if (opts.noSummary) it.summary = null;
  }
  return items;
}

const TRACKING = /^(utm_|xtor$|xtref$|at_|echobox|fbclid$|gclid$|mc_cid$|mc_eid$|ens_|actid$|actcampaigntype$|sp_|cmp$)/i;

export function normalizeUrl(u: string): string {
  try {
    const url = new URL(u.trim());
    url.hash = '';
    for (const k of [...url.searchParams.keys()]) if (TRACKING.test(k)) url.searchParams.delete(k);
    return url.toString();
  } catch {
    return u.trim();
  }
}

/** Identifiant stable d'un article : hash SHA-256 (tronqué) de son URL normalisée. */
export async function articleId(url: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return [...new Uint8Array(digest).subarray(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
