import assert from 'node:assert/strict';
import test from 'node:test';
import { bucketTransitions } from '../public/timeline.js';

const now = Date.parse('2026-11-26T03:00:12Z');
const event = (kind, age) => ({ kind, occurredAt: new Date(now - age).toISOString() });

test('graphs only recorded transitions within the selected time window', () => {
  const events = [
    event('review', 0), event('submit', 2_000), event('claim', 3_000), event('reopen', 7_000),
    event('review', 300_000), event('claim', 3_600_000), event('claim', -1),
    event('unknown', 1_000), { kind: 'claim', occurredAt: 'not a time' },
  ];
  const minute = bucketTransitions(events, now, 'minute');
  assert.deepEqual(minute.slice(-2), [
    { claim: 1, submit: 0, review: 0, reopen: 1 },
    { claim: 0, submit: 1, review: 1, reopen: 0 },
  ]);
  assert.ok(minute.slice(0, -2).every(bucket => Object.values(bucket).every(value => value === 0)));
  assert.deepEqual(bucketTransitions(events, now, 'hour').slice(-2), [
    { claim: 0, submit: 0, review: 1, reopen: 0 },
    { claim: 1, submit: 1, review: 1, reopen: 1 },
  ]);
});
