'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('./feedback.cjs');
const example = 'P2·R3·U7·P1·O2·E71·M14·YSN';

test('counts the three questions independently, retaining skipped and repeated sessions', () => {
  const summary = summarize(['Playtest code: ' + example, example, 'T6·R0·U0·P0·O0·E100·M0·---'].join('\r\n'));
  assert.equal(summary.sessions, 3);
  assert.deepEqual(summary.malformedLines, []);
  assert.equal(summary.counts.choicesMattered.yes, 2);
  assert.equal(summary.counts.understoodOutcome.somewhat, 2);
  assert.deepEqual(summary.counts.wouldPlayTomorrow, {yes:0, somewhat:0, no:2, skipped:1});
});
test('flags bad codes by line and omits private text', () => {
  const summary = summarize('Note: private\nPlaytest code: private\n' + example.replace('E71','E110') + '\n');
  assert.equal(summary.sessions, 0);
  assert.deepEqual(summary.malformedLines, [2,3]);
  assert.ok(!JSON.stringify(summary).includes('private'));
});
