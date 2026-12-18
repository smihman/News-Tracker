// Tests de la vue « Sujets » : rangement des brèves (réponse de l'IA, replis) et contenu du « point ».
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildStories, hourLabel, type StoryReport } from '../../shared/stories.ts';
import { spanOf } from '../src/hourly.ts';
import { matchStory, placeBreves, pointContent, related, repairAssignments, sameTitle } from '../src/stories.ts';

const known = [
  { id: 's1', title: 'Mobilisation du 19 décembre', theme: 'societe' },
  { id: 's2', title: 'Procès de Vincent Bolloré', theme: 'societe' },
];
const counter = (start: number) => {
  let n = start;
  return () => `s${++n}`;
};

test('Réponse de l’IA : sujet existant, nouveau sujet partagé, rubrique refusée, réponse absente', () => {
  const breves = [
    { text: 'La préfecture interdit le parcours République-Nation.', theme: 'societe' },
    { text: 'Un séisme de magnitude 6 frappe le Gansu.', theme: 'international' },
    { text: 'Le bilan du séisme du Gansu atteint 61 morts.', theme: 'international' },
    { text: 'Le Sénat adopte le budget de la Sécurité sociale.', theme: 'politique' },
    { text: 'Un nouveau film de Cédric Klapisch sort en salles.', theme: 'culture' },
  ];
  const raw = { b1: 'S1', b2: '+ Séisme au Gansu', b3: '+ « Séisme au Gansu »', b4: '+ Politique française' };
  const ctx = (id: string) => (id === 's1' ? 'Mobilisation du 19 décembre. Les syndicats défileront de République à Nation.' : '');
  const { assign, created } = placeBreves(raw, breves, known, counter(2), ctx);
  assert.equal(assign[0], 's1');
  assert.equal(assign[1], 's3');
  assert.equal(assign[2], 's3', 'même nouveau sujet pour les deux brèves');
  assert.equal(created[0].title, 'Séisme au Gansu');
  assert.equal(created[0].theme, 'international');
  // Rubrique interdite et réponse absente : sujet titré par la brève elle-même
  assert.equal(created[1].title, breves[3].text);
  assert.equal(created[2].title, breves[4].text);
  assert.deepEqual(assign, ['s1', 's3', 's3', 's4', 's5']);
});

test('Rapprochement sans aucun mot commun refusé : nouveau sujet plutôt qu’un mélange', () => {
  const polony = [{ id: 's1', title: 'Natacha Polony affirme avoir réuni 320 parrainages', theme: 'politique' }];
  const belgique = 'Bart De Wever, premier ministre démissionnaire en Belgique, ouvre la voie à des élections anticipées.';
  const { assign, created } = placeBreves({ b1: 's1' }, [{ text: belgique, theme: 'international' }], polony, counter(1));
  assert.equal(assign[0], 's2');
  assert.equal(created[0].theme, 'international');
  // Suite d'une affaire : un nom en commun suffit ; les sigles comptent
  assert.ok(related('William Sheller raconte l’origine de son tube.', 'Décès William Sheller'));
  assert.ok(related('La BCE relève encore ses taux.', 'Décision BCE attendue'));
  assert.ok(!related('Le gouvernement annonce un plan.', 'Le gouvernement israélien'), 'mots trop courants ignorés');
});

test('Réparation sans IA : une brève sans rapport avec son sujet en est détachée', () => {
  const rep = (hour: number, texts: [string, string][]) => ({
    day: '2026-12-18',
    hour,
    generatedAt: hour,
    headline: '',
    count: texts.length,
    model: null,
    themes: [{ key: 'economie', label: 'Économie', summary: '', articles: [], breves: texts.map(([text, s]) => ({ text, s, articles: [], top: true })) }],
  });
  const reports = [
    rep(5, [['Toulouse devient la troisième ville de France.', 's1']]),
    rep(8, [
      ['Le budget 2027 prévoit des changements pour les retraités.', 's1'],
      ['Toulouse dépasse Lyon en population.', 's1'],
    ]),
  ];
  const { changed, created } = repairAssignments(reports, [{ id: 's1', title: 'Toulouse troisième ville de France', theme: 'economie' }], counter(1));
  assert.equal(created.length, 1);
  assert.equal(created[0].id, 's2');
  assert.equal(reports[1].themes[0].breves[0].s, 's2', 'le budget part dans un sujet à lui');
  assert.equal(reports[1].themes[0].breves[1].s, 's1', 'la suite sur Toulouse reste');
  assert.equal(changed.size, 1);
});

test('Identifiant inconnu inventé par l’IA : nouveau sujet, jamais un sujet inexistant', () => {
  const { assign, created } = placeBreves({ b1: 's99' }, [{ text: 'Une brève.', theme: 'autre' }], known, counter(2));
  assert.equal(assign[0], 's3');
  assert.equal(created.length, 1);
});

test('Titres quasi identiques reconnus ; brève secondaire rattachée par ressemblance', () => {
  assert.ok(sameTitle('Procès de Vincent Bolloré', 'Le procès Vincent Bolloré'));
  assert.ok(!sameTitle('Séisme au Gansu', 'Séisme en Turquie'));
  assert.equal(matchStory('Mobilisation du 19 décembre : la CGT maintient son appel', known)?.id, 's1');
  assert.equal(matchStory('Un incendie ravage un entrepôt à Lyon', known), null);
});

test('Regroupement par sujet : ordre chronologique inverse, importance, nombre de médias', () => {
  const reports: StoryReport[] = [
    { day: 'j', hour: 9, generatedAt: 9, themes: [{ key: 'societe', breves: [{ text: 'A1', articles: ['x1'], s: 's1' }] }] },
    {
      day: 'j',
      hour: 10,
      generatedAt: 10,
      themes: [
        { key: 'societe', breves: [{ text: 'A2', articles: ['x2', 'x3'], top: true, s: 's1' }] },
        { key: 'culture', breves: [{ text: 'B1', articles: ['x4'], s: 's2' }, { text: 'sans sujet', articles: ['x5'] }] },
      ],
    },
  ];
  const src: Record<string, string> = { x1: 'lemonde', x2: 'figaro', x3: 'liberation', x4: 'lemonde' };
  const stories = buildStories(reports, { s1: { title: 'Mobilisation', theme: 'societe' } }, (id) => src[id]);
  assert.equal(stories.length, 2);
  assert.equal(stories[0].id, 's1');
  assert.equal(stories[0].top, true);
  assert.equal(stories[0].sources, 3);
  assert.deepEqual(stories[0].updates.map((u) => u.text), ['A2', 'A1']);
  assert.equal(stories[1].title, 'B1', 'sans titre connu : le texte de la brève');
});

test('Le point : sujets importants récents, thèmes masqués exclus, complété par les grands sujets', () => {
  const mk = (id: string, theme: string, top: boolean, lastAt: number) => ({
    id,
    title: `Sujet ${id}`,
    theme,
    top,
    articles: [],
    sources: 1,
    lastAt,
    updates: [{ hour: 1, at: lastAt, text: `Fait ${id}`, articles: [], top }],
  });
  const stories = [mk('s1', 'culture', true, 50), mk('s2', 'politique', true, 10), mk('s3', 'societe', true, 60), mk('s4', 'societe', false, 70)];
  const p = pointContent(stories, 40, ['culture'], 19)!;
  assert.equal(p.title, 'Le point de 19 h');
  const lines = p.body.split('\n');
  assert.equal(lines[0], '• Sujet s3 — Fait s3');
  assert.ok(lines.some((l) => l.includes('Sujet s2')), 'complété par un grand sujet plus ancien');
  assert.ok(!p.body.includes('s1') && !p.body.includes('s4'), 'ni thème masqué ni sujet secondaire');
  assert.equal(pointContent([], 0, [], 12), null);
});

test('Nuit regroupée : le rapport de 1 h couvre 1 h → 6 h, repère « Nuit »', () => {
  assert.equal(spanOf(1), 5);
  assert.equal(spanOf(0), 1);
  assert.equal(spanOf(7), 1);
  assert.equal(hourLabel({ hour: 1, endHour: 6 }), 'Nuit');
  assert.equal(hourLabel({ hour: 15 }), '15 h');
});
