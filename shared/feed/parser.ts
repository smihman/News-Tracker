// Parseur RSS 2.0 / RSS 1.0 (RDF) / Atom volontairement minimaliste.
// Pas de dépendance et peu de CPU : l'offre gratuite de Cloudflare Workers
// limite le temps CPU par exécution, un parseur XML complet serait trop lourd.

export interface FeedItem {
  url: string;
  title: string;
  summary: string | null;
  image: string | null;
  author: string | null;
  publishedAt: number | null; // epoch ms
}

const SUMMARY_MAX = 400;
const TITLE_FROM_TEXT_MAX = 160;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»',
  hellip: '…', ndash: '–', mdash: '—', bull: '•', middot: '·', deg: '°',
  euro: '€', copy: '©', reg: '®', trade: '™', shy: '', zwnj: '', zwj: '',
  thinsp: ' ', ensp: ' ', emsp: ' ', times: '×',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', aacute: 'á',
  acirc: 'â', auml: 'ä', ccedil: 'ç', icirc: 'î', iuml: 'ï', iacute: 'í',
  ocirc: 'ô', ouml: 'ö', oacute: 'ó', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  uacute: 'ú', ntilde: 'ñ', oelig: 'œ', aelig: 'æ', szlig: 'ß',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Agrave: 'À', Acirc: 'Â', Ccedil: 'Ç',
  Icirc: 'Î', Ocirc: 'Ô', Ucirc: 'Û', OElig: 'Œ', AElig: 'Æ',
};

export function decodeEntities(s: string): string {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+\d*);/g, (m, e: string) => {
    if (e.charCodeAt(0) === 35 /* # */) {
      const hex = e[1] === 'x' || e[1] === 'X';
      const code = hex ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

function stripCdata(s: string): string {
  return s.indexOf('<![CDATA[') === -1 ? s : s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

/** Contenu brut d'une balise (CDATA retiré, entités décodées) : peut contenir du HTML. */
function rawHtml(raw: string): string {
  return decodeEntities(stripCdata(raw));
}

/** Texte brut à partir d'un contenu potentiellement HTML. */
function toText(raw: string): string {
  let s = rawHtml(raw);
  if (s.indexOf('<') !== -1) {
    s = s
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    s = decodeEntities(s);
  }
  return s.replace(/\s+/g, ' ').trim();
}

function escRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const tagReCache = new Map<string, RegExp>();
function tagContent(block: string, name: string): string | null {
  let re = tagReCache.get(name);
  if (!re) {
    const n = escRe(name);
    re = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}\\s*>`, 'i');
    tagReCache.set(name, re);
  }
  const m = re.exec(block);
  return m ? m[1] : null;
}

function firstContent(block: string, names: string[]): string | null {
  for (const n of names) {
    const c = tagContent(block, n);
    if (c !== null && c.trim() !== '') return c;
  }
  return null;
}

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

/** Attributs de toutes les occurrences d'une balise (ouvrante ou auto-fermante). */
function tagsAttrs(block: string, name: string): Record<string, string>[] {
  const re = new RegExp(`<${escRe(name)}\\b([^>]*)>`, 'gi');
  const out: Record<string, string>[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) out.push(parseAttrs(m[1]));
  return out;
}

const IMG_EXT = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;

function pickImage(block: string): string | null {
  // 1. media:content (souvent dans media:group)
  for (const a of tagsAttrs(block, 'media:content')) {
    if (!a.url) continue;
    const medium = a.medium?.toLowerCase();
    const type = a.type?.toLowerCase();
    if (medium === 'image' || type?.startsWith('image/')) return a.url;
    if (!medium && !type) return a.url;
    if (IMG_EXT.test(a.url) && medium !== 'video' && medium !== 'audio') return a.url;
  }
  // 2. media:thumbnail
  for (const a of tagsAttrs(block, 'media:thumbnail')) if (a.url) return a.url;
  // 3. enclosure image
  for (const a of tagsAttrs(block, 'enclosure')) {
    if (a.url && (a.type?.toLowerCase().startsWith('image/') || IMG_EXT.test(a.url))) return a.url;
  }
  // 4. première <img> du contenu HTML (meilleure résolution du srcset si présent)
  const html = firstContent(block, ['content:encoded', 'content', 'description', 'summary']);
  if (html) {
    const m = /<img\b([^>]*)>/i.exec(rawHtml(html));
    if (m) {
      const a = parseAttrs(m[1]);
      const best = bestFromSrcset(a.srcset ?? a['data-srcset']) ?? a['data-src'] ?? a['data-lazy-src'] ?? a.src;
      if (best && /^https?:\/\//i.test(best)) return best;
    }
  }
  return null;
}

/** Plus grande image d'un srcset, plafonnée à ~1600 px (inutile d'aller au-delà sur mobile). */
function bestFromSrcset(srcset: string | undefined): string | null {
  if (!srcset) return null;
  let best: string | null = null;
  let bestW = 0;
  for (const part of srcset.split(',')) {
    const [u, d] = part.trim().split(/\s+/);
    const w = d?.endsWith('w') ? parseInt(d, 10) : 0;
    if (u && w <= 1600 && w >= bestW) {
      best = u;
      bestW = w;
    }
  }
  return best;
}

/** Adresse web absolue (http ou https). */
export const isWebUrl = (u: string) => /^https?:\/\/[^\s]+$/i.test(u.trim());

function pickLink(block: string, atom: boolean): string | null {
  if (atom) {
    let fallback: string | null = null;
    for (const a of tagsAttrs(block, 'link')) {
      if (!a.href) continue;
      const rel = a.rel?.toLowerCase();
      if (!rel || rel === 'alternate') {
        if (!a.type || a.type.includes('html')) return a.href;
        fallback ??= a.href;
      }
    }
    if (fallback) return fallback;
  }
  const link = tagContent(block, 'link');
  if (link) {
    const t = toText(link);
    if (/^https?:\/\//i.test(t)) return t;
  }
  const orig = tagContent(block, 'feedburner:origLink');
  if (orig) return toText(orig);
  // guid permalink
  const guidAttrs = tagsAttrs(block, 'guid')[0];
  const guid = tagContent(block, 'guid');
  if (guid && guidAttrs?.ispermalink !== 'false') {
    const t = toText(guid);
    if (/^https?:\/\//i.test(t)) return t;
  }
  // RDF : <item rdf:about="...">
  const about = /^\s*<item\b[^>]*\brdf:about\s*=\s*["']([^"']+)["']/i.exec(block);
  if (about) return decodeEntities(about[1]);
  return null;
}

const TZ: Record<string, string> = { CEST: '+0200', CET: '+0100', BST: '+0100', UTC: '+0000', Z: '+0000' };

export function parseDate(raw: string | null): number | null {
  if (!raw) return null;
  let t = toText(raw);
  if (!t) return null;
  let ms = Date.parse(t);
  if (Number.isFinite(ms)) return ms;
  t = t.replace(/\b(CEST|CET|BST|UTC)\b/, (z) => TZ[z] ?? z);
  ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : null;
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.–-]+$/, '') + '…';
}

/** Les `max` premiers blocs <tag>…</tag> : on s'arrête là, sans parcourir la suite du fichier. */
function blocks(xml: string, tag: string, max: number): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?</${tag}\\s*>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while (out.length < max && (m = re.exec(xml))) out.push(m[0]);
  return out;
}

/** Entrées lues par flux : les flux sont triés du plus récent au plus ancien, la suite est de l'archive. */
export const MAX_ITEMS = 50;

export function parseFeed(xml: string, maxItems = MAX_ITEMS): FeedItem[] {
  let atom = false;
  let raw = blocks(xml, 'item', maxItems);
  if (raw.length === 0) {
    raw = blocks(xml, 'entry', maxItems);
    atom = raw.length > 0;
  }
  const items: FeedItem[] = [];
  for (const b of raw) {
    const url = pickLink(b, atom);
    const titleRaw = tagContent(b, 'title');
    let title = titleRaw ? toText(titleRaw) : '';

    const sumRaw = firstContent(b, ['description', 'summary', 'content:encoded', 'content', 'media:description']);
    const summaryText = sumRaw ? toText(sumRaw) : '';
    // Posts de réseaux sociaux (Bluesky, Mastodon) : pas de titre, le début du texte en tient lieu
    if (!title && summaryText) title = truncate(summaryText, TITLE_FROM_TEXT_MAX);
    // Lien web obligatoire : un lien « javascript: » ou « data: » d'un flux ne doit jamais être ouvert
    if (!url || !isWebUrl(url) || !title) continue;
    const summary =
      summaryText && summaryText !== title && !(title.endsWith('…') && summaryText.length <= TITLE_FROM_TEXT_MAX + 40)
        ? truncate(summaryText, SUMMARY_MAX)
        : null;

    const authorRaw = firstContent(b, ['dc:creator', 'author']);
    let author = authorRaw ? toText(authorRaw) : null;
    if (author && /^\S+@\S+(\s|$)/.test(author)) author = author.replace(/^\S+@\S+\s*\(?|\)$/g, '').trim() || null;
    if (author && author.length > 120) author = truncate(author, 120);

    const publishedAt = parseDate(firstContent(b, ['pubDate', 'dc:date', 'published', 'updated', 'a10:updated']));

    const image = pickImage(b);
    items.push({ url, title, summary, image: image && isWebUrl(image) ? image : null, author: author || null, publishedAt });
  }
  return items;
}
