// Tests de l'heure de Paris (changements d'heure compris) et des horaires d'édition.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { currentEdition, dueEdition } from '../src/digest.ts';
import { clip, hourStart, normText, parisDay, parisHHMM, previousDay } from '../src/util.ts';

test('Début d’heure de Paris en hiver, en été et le jour du passage à l’heure d’été', () => {
  assert.equal(new Date(hourStart('2026-12-11', 0)).toISOString(), '2026-12-10T23:00:00.000Z'); // UTC+1
  assert.equal(new Date(hourStart('2026-07-01', 0)).toISOString(), '2026-06-30T22:00:00.000Z'); // UTC+2
  assert.equal(new Date(hourStart('2026-03-29', 3)).toISOString(), '2026-03-29T01:00:00.000Z'); // après le saut
});

test('Jour, heure et veille à Paris', () => {
  const t = Date.parse('2026-12-10T23:30:00Z'); // 00 h 30 à Paris le 11
  assert.equal(parisDay(t), '2026-12-11');
  assert.equal(parisHHMM(t), '00:30');
  assert.equal(previousDay('2026-03-01'), '2026-02-28');
  assert.equal(previousDay('2027-01-01'), '2026-12-31');
});

test('Éditions du digest : fenêtre de 5 min après 7 h, 12 h et 18 h (heure de Paris)', () => {
  assert.equal(dueEdition(Date.parse('2026-12-11T06:02:00Z')), 'matin'); // 7 h 02 à Paris
  assert.equal(dueEdition(Date.parse('2026-12-11T06:06:00Z')), null); // 7 h 06 : trop tard
  assert.equal(dueEdition(Date.parse('2026-07-01T16:00:00Z')), 'soir'); // 18 h en été
  assert.equal(currentEdition(Date.parse('2026-12-11T14:00:00Z')), 'midi'); // 15 h
});

test('Texte : normalisation et coupe propre', () => {
  assert.equal(normText('Élysée : l’Assemblée vote !'), 'elysee l assemblee vote');
  assert.equal(clip('Un titre assez long pour être coupé', 20), 'Un titre assez long…');
});

test('Classement de secours des brèves horaires', async () => {
  const { guessTheme, fixTheme } = await import('../src/hourly.ts');
  assert.equal(guessTheme('Le gouvernement dépose 118 amendements pour le budget 2027'), 'politique');
  assert.equal(guessTheme('Le prix du litre de SP95 atteint 1,960 euro'), 'economie');
  assert.equal(guessTheme('Un Ehpad privé condamné à une amende'), 'societe');
  assert.equal(fixTheme('international', 'La marine saisit 7 tonnes de cocaïne au large de la Martinique'), 'societe');
  assert.equal(fixTheme('international', 'La France regrette l’absence de Zelensky au G20'), 'international');
});
