// Đột biến nộp bài (tiêu chí 7.2): BURST bài được nộp gần như cùng lúc rồi chờ chấm xong hết. Chạy 2 lần — Worker cố
// định 1 bản sao và KEDA tự co giãn — rồi so sánh thời gian xử lý hết hàng đợi (makespan) và thông lượng.
//   load-tests/run.sh submit-burst            (chế độ đặt bằng WORKER_MODE trong run.sh)
// Biến môi trường: BURST (60), USERS (20).
import { baseOptions, createUsers, getProblemId, pickSolution, submitAndWait, scenarioIndex } from './lib/common.js';
import { gradingMetrics } from './lib/metrics.js';

const BURST = Number(__ENV.BURST || 60);

export const options = {
  ...baseOptions(),
  setupTimeout: '120s',
  scenarios: {
    burst: {
      executor: 'shared-iterations',
      vus: BURST,
      iterations: BURST,
      maxDuration: '20m',
    },
  },
  thresholds: {
    cj_verdict_mismatch: ['rate==0'],
    cj_grading_timeout: ['count==0'],
    cj_submit_failed: ['count==0'],
  },
};

const metrics = gradingMetrics();

export function setup() {
  const users = createUsers(Number(__ENV.USERS || 20));
  return { users, problemId: getProblemId(users[0].token) };
}

// Makespan (bài đầu tiên được tạo -> bài cuối cùng chấm xong) và thông lượng được run.sh tính bằng truy vấn CSDL
// theo RUN_ID sau khi k6 kết thúc: chính xác hơn và không phụ thuộc việc chia VU của k6.
export default function (data) {
  const n = scenarioIndex();
  submitAndWait(data.users[n % data.users.length], data.problemId, pickSolution(n), metrics, { timeoutS: 1200 });
}
