import assert from 'node:assert/strict';
import { computePriority } from './model';
import { addWorkingDays, addWorkingMinutes, computeSla, nextWorkingInstant } from './sla';

const ict = (isoLocal: string) => {
  const [date, time] = isoLocal.split(' ');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh - 7, mm, 0, 0));
};

assert.equal(computePriority({ type: 'BUG', impact: 'MANY', workaround: 'NO' }), 'P1');
assert.equal(computePriority({ type: 'DATA', impact: 'MANY', workaround: 'YES' }), 'P2');
assert.equal(computePriority({ type: 'BUG', impact: 'DEPARTMENT', workaround: 'NO' }), 'P2');
assert.equal(computePriority({ type: 'BUG', impact: 'DEPARTMENT', workaround: 'YES' }), 'P3');
assert.equal(computePriority({ type: 'DATA', impact: 'SELF', workaround: 'NO' }), 'P3');
assert.equal(computePriority({ type: 'QUESTION', impact: 'MANY', workaround: 'NO' }), 'P4');
assert.equal(computePriority({ type: 'IDEA' }), 'P4');

assert.equal(addWorkingMinutes(ict('2026-11-02 09:00'), 60).toISOString(), ict('2026-11-02 10:00').toISOString());
assert.equal(addWorkingMinutes(ict('2026-11-06 17:00'), 60).toISOString(), ict('2026-11-07 08:30').toISOString());
assert.equal(addWorkingMinutes(ict('2026-11-07 17:00'), 60).toISOString(), ict('2026-11-09 08:30').toISOString());
assert.equal(nextWorkingInstant(ict('2026-11-08 12:00')).toISOString(), ict('2026-11-09 08:00').toISOString());
assert.equal(addWorkingDays(ict('2026-11-02 10:00'), 1).toISOString(), ict('2026-11-03 10:00').toISOString());
assert.equal(addWorkingDays(ict('2026-11-07 10:00'), 1).toISOString(), ict('2026-11-09 10:00').toISOString());

const p1 = computeSla('P1', ict('2026-11-02 09:00'));
assert.equal(p1.responseDueAt, ict('2026-11-02 10:00').toISOString());
assert.equal(p1.fixDueAt, ict('2026-11-03 09:00').toISOString());
const p4 = computeSla('P4', ict('2026-11-02 09:00'));
assert.equal(p4.responseDueAt, ict('2026-11-04 09:00').toISOString());
assert.equal(p4.fixDueAt, '');

console.log('sla.test.ts: all assertions passed');
