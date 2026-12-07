// Kịch bản chính (đề cương): 300 lượt nộp bài trong 10 phút, tốc độ đều 0,5 lượt/giây.
// Mỗi lượt: nộp bài -> hỏi trạng thái tới khi có kết quả. Đo thời gian chờ hàng đợi, thời gian chấm, end-to-end
// (theo mốc thời gian server ghi) và kiểm tra verdict đúng như mong đợi.
//   load-tests/run.sh submit
// Biến môi trường: SUBMISSIONS (300), DURATION (10m), USERS (20), TARGET_IP, BASE_URL.
import { baseOptions, createUsers, getProblemId, pickSolution, submitAndWait, scenarioIndex } from './lib/common.js';
import { gradingMetrics } from './lib/metrics.js';

const SUBMISSIONS = Number(__ENV.SUBMISSIONS || 300);
const DURATION = __ENV.DURATION || '10m';
const USERS = Number(__ENV.USERS || 20);
const durationS = (() => {
  const m = /^(\d+)(s|m)$/.exec(DURATION);
  if (!m) throw new Error('DURATION dạng 600s hoặc 10m');
  return Number(m[1]) * (m[2] === 'm' ? 60 : 1);
})();

export const options = {
  ...baseOptions(),
  setupTimeout: '120s',
  scenarios: {
    submit: {
      executor: 'constant-arrival-rate',
      // rate/timeUnit = SUBMISSIONS / DURATION, tính theo số lượt trên mỗi durationS giây
      rate: SUBMISSIONS,
      timeUnit: `${durationS}s`,
      duration: DURATION,
      preAllocatedVUs: 60,
      maxVUs: 150,
      gracefulStop: '5m', // lượt nộp cuối vẫn được chờ tới khi chấm xong
    },
  },
  thresholds: {
    'http_req_failed{name:POST /submissions}': ['rate<0.01'],
    'http_req_duration{name:POST /submissions}': ['p(95)<1000'],
    cj_verdict_mismatch: ['rate==0'],
    cj_grading_timeout: ['count==0'],
    cj_submit_failed: ['count==0'],
  },
};

const metrics = gradingMetrics();

export function setup() {
  // 20 người dùng: 30 lượt/phút chia đều -> 1,5 lượt/phút/người, dưới giới hạn 10 lượt/phút của Backend
  const users = createUsers(USERS);
  return { users, problemId: getProblemId(users[0].token) };
}

export default function (data) {
  const n = scenarioIndex();
  submitAndWait(data.users[n % data.users.length], data.problemId, pickSolution(n), metrics);
}
