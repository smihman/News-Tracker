// Tests des règles d'alerte : regroupement des titres par sujet, mots d'urgence, seuils et nuit.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowedAtHour, clusterTitles, foreignTooSmall, isCandidate, isUrgentTitle } from '../src/alerts.ts';
import { validToken } from '../src/push.ts';

test('Les titres sur le même fait sont regroupés, les autres non', () => {
  const items = [
    { title: 'Séisme en Chine : au moins 61 morts' },
    { title: 'Chine : le bilan du séisme s’alourdit, 61 morts' },
    { title: 'Budget 2027 : deux motions de censure débattues à l’Assemblée' },
    { title: 'Le PSG s’impose face à Lens en Ligue 1' },
    { title: 'Motions de censure contre le budget : le gouvernement Lecornu menacé' },
  ];
  const groups = clusterTitles(items).map((g) => g.map((i) => items.indexOf(i)).sort());
  assert.deepEqual(groups.sort((a, b) => a[0] - b[0]), [[0, 1], [2, 4], [3]]);
});

test('Mots d’urgence repérés, accents et majuscules compris', () => {
  assert.ok(isUrgentTitle('ALERTE INFO - Attentat à Lyon'));
  assert.ok(isUrgentTitle('Le Premier ministre a présenté sa démission'));
  assert.ok(isUrgentTitle('Séisme meurtrier au Japon'));
  assert.ok(!isUrgentTitle('Les dix meilleurs films de l’année'));
  assert.ok(!isUrgentTitle('Élucider le mystère des pyramides')); // « élu » seulement en mot entier
});

test('Un sujet est examiné à 3 médias (2 si urgent), puis quand sa couverture double', () => {
  assert.equal(isCandidate(2, 0, false), false);
  assert.equal(isCandidate(2, 0, true), true);
  assert.equal(isCandidate(3, 0, false), true);
  assert.equal(isCandidate(5, 3, false), false);
  assert.equal(isCandidate(6, 3, false), true);
});

test('La nuit, seules les alertes « majeur » partent', () => {
  assert.equal(allowedAtHour('annonce', 2), false);
  assert.equal(allowedAtHour('annonce', 23), false);
  assert.equal(allowedAtHour('annonce', 7), true);
  assert.equal(allowedAtHour('majeur', 3), true);
});

test('Jetons Firebase : format vérifié avant inscription', () => {
  assert.ok(validToken('fXk2' + 'a'.repeat(100) + ':APA91b' + 'Z_-'.repeat(20)));
  assert.ok(!validToken('court'));
  assert.ok(!validToken('a'.repeat(80) + ' ; DROP TABLE'));
  assert.ok(!validToken(42));
});

test('Catastrophe à l’étranger : alerte seulement au-delà de 100 morts', () => {
  assert.equal(foreignTooSmall('etranger', 'catastrophe', 61), true);
  assert.equal(foreignTooSmall('etranger', 'catastrophe', 250), false);
  assert.equal(foreignTooSmall('etranger', 'guerre', 0), false);
  assert.equal(foreignTooSmall('france', 'catastrophe', 3), false);
});
