// Tests du parseur RSS/Atom partagé : `npm test` (node:test, sans dépendance).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { adaptItems, normalizeUrl } from '../../shared/feed/feed.ts';
import { decodeEntities, parseDate, parseFeed } from '../../shared/feed/parser.ts';

test('RSS 2.0 : CDATA, entités, date, media:content, résumé HTML', () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item>
      <title><![CDATA[Budget : l&#8217;Assemblée vote &amp; débat]]></title>
      <link>https://exemple.fr/article-1?utm_source=rss&amp;id=4</link>
      <pubDate>Thu, 11 Dec 2026 08:30:00 +0100</pubDate>
      <dc:creator>Jeanne Martin</dc:creator>
      <description>&lt;p&gt;Un &lt;b&gt;résumé&lt;/b&gt; avec du HTML.&lt;/p&gt;</description>
      <media:content url="https://img.exemple.fr/a.jpg" medium="image" width="800"/>
    </item>
  </channel></rss>`;
  const [it] = parseFeed(xml);
  assert.equal(it.title, 'Budget : l’Assemblée vote & débat');
  assert.equal(it.summary, 'Un résumé avec du HTML.');
  assert.equal(it.image, 'https://img.exemple.fr/a.jpg');
  assert.equal(it.author, 'Jeanne Martin');
  assert.equal(it.publishedAt, Date.parse('2026-12-11T07:30:00Z'));
  assert.equal(normalizeUrl(it.url), 'https://exemple.fr/article-1?id=4');
});

test('Atom : lien alternate, date published, résumé', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title type="html">Titre Atom</title>
      <link rel="self" href="https://exemple.fr/self"/>
      <link rel="alternate" type="text/html" href="https://exemple.fr/atom-1"/>
      <published>2026-12-10T18:00:00Z</published>
      <summary>Résumé Atom</summary>
    </entry>
  </feed>`;
  const [it] = parseFeed(xml);
  assert.equal(it.url, 'https://exemple.fr/atom-1');
  assert.equal(it.summary, 'Résumé Atom');
  assert.equal(it.publishedAt, Date.parse('2026-12-10T18:00:00Z'));
});

test('Image : plus grande version du srcset (≤ 1600 px)', () => {
  const xml = `<rss><channel><item><title>T</title><link>https://e.fr/x</link>
    <content:encoded><![CDATA[<img src="https://e.fr/s-125x86.jpg" srcset="https://e.fr/s-330.jpg 330w, https://e.fr/s-1340.jpg 1340w, https://e.fr/s-2400.jpg 2400w">]]></content:encoded>
  </item></channel></rss>`;
  assert.equal(parseFeed(xml)[0].image, 'https://e.fr/s-1340.jpg');
});

test('Article sans titre ou sans lien ignoré', () => {
  const xml = `<rss><channel><item><title></title><link>https://e.fr/1</link></item><item><title>Sans lien</title></item></channel></rss>`;
  assert.equal(parseFeed(xml).length, 0);
});

test('Google News : suffixe retiré et résumé ignoré', () => {
  const items = adaptItems([{ title: 'Les taux remontent - Les Echos', summary: 'Les taux remontent Les Echos' }], {
    stripTitleSuffix: ' - Les Echos',
    noSummary: true,
  });
  assert.deepEqual(items[0], { title: 'Les taux remontent', summary: null });
});

test('Post de réseau social sans titre (Bluesky) : le texte devient le titre', () => {
  const xml = `<rss><channel><item>
    <link>https://bsky.app/profile/x/post/1</link>
    <description>❗️ [ 🌍 MONDE | 🔐 CYBERSÉCURITÉ ] 🔸 Des failles de sécurité découvertes dans six pays.</description>
    <pubDate>Thu, 11 Dec 2026 10:21:00 +0000</pubDate>
  </item></channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].summary, null); // texte court : déjà entièrement dans le titre
  adaptItems(items, { stripTitlePattern: '^[^\\p{L}\\p{N}«"(]*\\[[^\\]]{0,80}\\][^\\p{L}\\p{N}«"(]*' });
  assert.equal(items[0].title, 'Des failles de sécurité découvertes dans six pays.');
});

test('Vidéo YouTube : description media:description et miniature', () => {
  const xml = `<feed><entry>
    <title>Interview en direct</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
    <published>2026-12-10T21:30:00+00:00</published>
    <media:group><media:thumbnail url="https://i1.ytimg.com/vi/abc/hqdefault.jpg" width="480"/>
    <media:description>Invité : économiste.</media:description></media:group>
  </entry></feed>`;
  const [it] = parseFeed(xml);
  assert.equal(it.url, 'https://www.youtube.com/watch?v=abc');
  assert.equal(it.summary, 'Invité : économiste.');
  assert.equal(it.image, 'https://i1.ytimg.com/vi/abc/hqdefault.jpg');
});

test('Dates avec fuseau abrégé et entités numériques', () => {
  assert.equal(parseDate('Thu, 11 Dec 2026 09:00:00 CEST'), Date.parse('2026-12-11T07:00:00Z'));
  assert.equal(parseDate('pas une date'), null);
  assert.equal(decodeEntities('&#x00E9;t&eacute; &laquo;ok&raquo;'), 'été «ok»');
});

test('Sécurité : liens et images non web (javascript:, data:) ignorés', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title>Piège</title><link href="javascript:alert(1)"/></entry>
    <entry><title>Image piégée</title><link href="https://exemple.fr/ok"/>
      <media:thumbnail url="javascript:alert(2)"/></entry>
  </feed>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://exemple.fr/ok');
  assert.equal(items[0].image, null);
});
