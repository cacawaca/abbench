import test from 'node:test';
import assert from 'node:assert/strict';
import { addBusinessMinutes, businessMinutesBetween } from '../src/calendar.js';

const at = (s) => new Date(`${s}:00Z`);
const cal = { open: '09:00', close: '18:00', holidays: ['2026-11-03'] };

test('minutes are added inside business hours only', () => {
  assert.deepEqual(addBusinessMinutes(at('2026-11-05T10:00'), 60), at('2026-11-05T11:00'));
  assert.deepEqual(addBusinessMinutes(at('2026-11-05T17:30'), 60), at('2026-11-06T09:30'));
  assert.deepEqual(addBusinessMinutes(at('2026-11-06T17:30'), 60), at('2026-11-09T09:30'), 'over the weekend');
  assert.deepEqual(addBusinessMinutes(at('2026-11-02T17:30'), 60, cal), at('2026-11-04T09:30'), 'over a holiday');
});

test('business minutes between two moments', () => {
  assert.equal(businessMinutesBetween(at('2026-11-05T17:00'), at('2026-11-06T10:00')), 120);
  assert.equal(businessMinutesBetween(at('2026-11-07T10:00'), at('2026-11-08T10:00')), 0);
});
