import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { statusOf, noteFor, countsText, directionLines, proposalText, NOTES, NOTES_FOR } from '../../web/js/evidence.js';

const checksDoc = JSON.parse(await readFile(new URL('../../web/data/checks.json', import.meta.url), 'utf8'));
const map = JSON.parse(await readFile(new URL('../../web/data/failure_map.json', import.meta.url), 'utf8'));

test('status is given in words, and a failed or crashed check is never shown as passed', () => {
  assert.equal(statusOf({ status: 'pass' }).label, 'Passed');
  assert.equal(statusOf({ status: 'fail' }).label, 'Failed');
  assert.match(statusOf({ status: 'reported' }).label, /no pass or fail rule/);
  assert.equal(statusOf({ status: 'fail', crashed: true }).label, 'Did not run');
  assert.match(statusOf({ status: 'odd' }).label, /odd/);
});

test('the counts sentence counts every status', () => {
  const s = countsText([{ status: 'pass' }, { status: 'fail' }, { status: 'fail' }, { status: 'reported' }]);
  assert.equal(s, 'We ran 4 checks on the model: 1 passed, 2 failed and 1 had no pass or fail rule.');
  assert.equal(countsText([{ status: 'pass' }]), 'We ran 1 check on the model: 1 passed and 0 failed.');
});

test('a plain note is shown only for the model version and status it was written for', () => {
  assert.ok(noteFor({ id: 'speed', status: 'fail' }, NOTES_FOR));
  assert.equal(noteFor({ id: 'speed', status: 'pass' }, NOTES_FOR), '');
  assert.equal(noteFor({ id: 'speed', status: 'fail' }, 'model-other'), '');
  for (const note of Object.values(NOTES)) assert.doesNotMatch(note, /\d/, 'notes hold no numbers');
});

test('even-damage directions are spelled out, including a case that is not judged', () => {
  const lines = directionLines({ directions: { paranodal: 'hurts', even_all: 'not judged', new_case: 'helps' } });
  assert.equal(lines.length, 3);
  assert.match(lines[0], /stripped from three segments.*warming hurts/);
  assert.match(lines[1], /not judged: in some runs the test signal never started/);
  assert.match(lines[2], /^new case: warming helps/);
  assert.deepEqual(directionLines({}), []);
});

test('the proposal line reports the 12% nerve from the map, whichever way it comes out', () => {
  const mk = (t) => ({ loss_pct: [8, 12], curves: [{ mechanism: 'all', k_block_pct: 0, failure_temp_c: [41, t] }] });
  assert.match(proposalText(mk(38.206)), /fails at 38\.2 °C, so the story uses/);
  assert.match(proposalText(mk(37.4)), /fails at 37\.4 °C\.$/);
  assert.match(proposalText(mk(null)), /does not fail in the range we tested/);
  assert.equal(proposalText({ loss_pct: [8], curves: [] }), '');
});

test('the published checks file: every check has a status in words, and the current notes match it', () => {
  assert.ok(checksDoc.checks.length > 0);
  const version = checksDoc.meta.model_version;
  for (const c of checksDoc.checks) {
    assert.ok(statusOf(c).label);
    if (!checksDoc.meta.fixture && version === NOTES_FOR) assert.ok(noteFor(c, version), `no plain note for ${c.id} with status ${c.status}`);
  }
  if (!map.meta.fixture) assert.ok(proposalText(map));
});
