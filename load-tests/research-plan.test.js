import assert from 'node:assert/strict';
import test from 'node:test';
import { researchPlan } from './lib/research-plan.js';
test('two profiles have exactly 300 scheduled jobs and the same seeded corpus', () => {
  const steady = researchPlan('steady', 42);
  const late = researchPlan('late', 42);
  assert.equal(steady.length, 300);
  assert.equal(late.filter(x => x.offsetS < 480).length, 60);
  assert.equal(late.filter(x => x.offsetS >= 480 && x.offsetS < 600).length, 240);
  assert.ok(steady.every(x => x.offsetS > 0 && x.offsetS < 600));
  assert.deepEqual(steady.map(x => x.solutionIndex), late.map(x => x.solutionIndex));
  assert.deepEqual([...new Set(steady.map(x => x.solutionIndex))].sort((a,b) => a-b), Array.from({length:300}, (_,i) => i));
  assert.deepEqual(steady, researchPlan('steady', 42));
  assert.notDeepEqual(steady.map(x => x.solutionIndex), researchPlan('steady', 43).map(x => x.solutionIndex));
});
test('invalid research parameters fail before load', () => {
  assert.throws(() => researchPlan('burst', 1));
  for (const seed of [0, -1, 1.5, NaN, 0x100000000]) assert.throws(() => researchPlan('steady', seed));
});
