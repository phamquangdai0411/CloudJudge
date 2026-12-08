// Exactly 300 planned iterations, no arrival-rate boundary ambiguity.
// Only against an explicitly selected isolated test URL with verified sandbox limits.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import { baseOptions, createUsers, getProblemId, pickSolution, submitAndWait } from './lib/common.js';
import { gradingMetrics } from './lib/metrics.js';
import { researchPlan } from './lib/research-plan.js';
const profile = __ENV.PROFILE || 'steady';
const seed = Number(__ENV.SEED || '1');
const plan = researchPlan(profile, seed);
const metrics = gradingMetrics();
const accepted = new Counter('cj_submissions_accepted');
const terminal = new Counter('cj_submissions_terminal');
const falseTle = new Counter('cj_false_tle');
const systemErrors = new Counter('cj_system_errors');
const lag = new Trend('cj_schedule_lag_ms', true);
export const options = {
  ...baseOptions(),
  setupTimeout: '120s',
  scenarios: { submissions: { executor: 'shared-iterations', vus: 300, iterations: 300, maxDuration: '40m' } },
  thresholds: {
    cj_submissions_accepted: ['count==300'],
    cj_submissions_terminal: ['count==300'],
    cj_verdict_mismatch: ['rate==0'],
    cj_submit_failed: ['count==0'],
    cj_grading_timeout: ['count==0'],
  },
};
export function setup() {
  if (__ENV.ISOLATED_TEST !== '1') throw new Error('Set ISOLATED_TEST=1 only for your isolated verified test environment');
  accepted.add(0); terminal.add(0); falseTle.add(0); systemErrors.add(0);
  metrics.submitFailed.add(0); metrics.timedOut.add(0);
  const users = createUsers(20);
  return { users, problemId: getProblemId(users[0].token), seed, profile };
}
// k6's default --summary-export can include setup_data (and its JWTs).
// Persist numeric metrics only, while preserving structured values/thresholds for replay.
export function handleSummary(data) {
  return { '/results/summary.json': JSON.stringify({ metrics: data.metrics }, null, 2) };
}
export default function (data) {
  const item = plan[exec.scenario.iterationInTest];
  const target = exec.scenario.startTime + item.offsetS * 1000;
  const remaining = target - Date.now();
  if (remaining > 0) sleep(remaining / 1000);
  lag.add(Math.max(0, Date.now() - target));
  const solution = pickSolution(item.solutionIndex);
  const result = submitAndWait(data.users[item.index % data.users.length], data.problemId,
    solution, metrics, { timeoutS: 1200 });
  if (result.submitted) accepted.add(1);
  if (result.final) {
    terminal.add(1);
    falseTle.add(solution.expected === 'accepted' && result.submission.status === 'time_limit_exceeded' ? 1 : 0);
    systemErrors.add(result.submission.status === 'system_error' ? 1 : 0);
  }
}
