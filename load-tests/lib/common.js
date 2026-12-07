// Hàm dùng chung cho các kịch bản k6 của CloudJudge. Xem load-tests/README.md.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import { randomString } from './util.js';

export const BASE_URL = __ENV.BASE_URL || 'https://cloudjudge.local/api/v1';
export const PROBLEM_SLUG = __ENV.PROBLEM_SLUG || 'sample-sum';

/** Option chung: TARGET_IP -> phân giải cloudjudge.local về IP minikube (không cần sửa /etc/hosts). */
export function baseOptions() {
  const options = { discardResponseBodies: false, summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'] };
  if (__ENV.TARGET_IP) options.hosts = { 'cloudjudge.local': __ENV.TARGET_IP };
  return options;
}

const json = { headers: { 'Content-Type': 'application/json' } };
const auth = (token) => ({ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });

/**
 * Đăng ký `count` tài khoản sinh viên thử (email ngẫu nhiên theo lần chạy) và đăng nhập. Mật khẩu sinh ngẫu nhiên
 * trong bộ nhớ k6, không ghi ra file. Trả về [{ token }].
 */
export function createUsers(count) {
  // RUN_ID (run.sh đặt) có trong email -> tra cứu bài nộp của đúng lần chạy này trong CSDL
  const run = (__ENV.RUN_ID || `${Date.now().toString(36)}${randomString(4)}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const users = [];
  for (let i = 0; i < count; i += 1) {
    const email = `k6-${run}-${i}@loadtest.invalid`;
    const password = randomString(24);
    const reg = http.post(`${BASE_URL}/auth/register`, JSON.stringify({ email, password, fullName: `K6 ${i}` }), json);
    if (reg.status !== 201) fail(`Đăng ký thất bại (${reg.status}): ${reg.body}`);
    const login = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password }), json);
    if (login.status !== 200) fail(`Đăng nhập thất bại (${login.status})`);
    users.push({ token: login.json('accessToken') });
  }
  return users;
}

export function getProblemId(token) {
  const res = http.get(`${BASE_URL}/problems/${PROBLEM_SLUG}`, auth(token));
  if (res.status !== 200) fail(`Không lấy được đề ${PROBLEM_SLUG} (${res.status})`);
  return res.json('id');
}

/**
 * Bài nộp mẫu cho đề sample-sum (tổng hai số) cùng verdict mong đợi. Tỉ lệ `weight` mô phỏng một buổi thực hành:
 * đa số đúng, có sai đáp án, lỗi biên dịch và vòng lặp vô hạn (TLE — job nặng nhất, chiếm Worker lâu nhất).
 */
export const SOLUTIONS = [
  { name: 'python-ac', weight: 30, language: 'python', expected: 'accepted', source: 'a, b = map(int, input().split())\nprint(a + b)\n' },
  { name: 'c-ac', weight: 25, language: 'c', expected: 'accepted', source: '#include <stdio.h>\nint main(void){long long a,b;if(scanf("%lld %lld",&a,&b)!=2)return 1;printf("%lld\\n",a+b);return 0;}\n' },
  { name: 'cpp-ac', weight: 20, language: 'cpp', expected: 'accepted', source: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}\n' },
  { name: 'python-wa', weight: 10, language: 'python', expected: 'wrong_answer', source: 'a, b = map(int, input().split())\nprint(a - b)\n' },
  { name: 'c-ce', weight: 5, language: 'c', expected: 'compile_error', source: 'int main(void){ return x; }\n' },
  { name: 'python-tle', weight: 10, language: 'python', expected: 'time_limit_exceeded', source: 'while True:\n    pass\n' },
];
const TOTAL_WEIGHT = SOLUTIONS.reduce((s, x) => s + x.weight, 0);

/** Chọn bài nộp theo số thứ tự (tất định: cùng số lượt -> cùng tỉ lệ giữa các lần chạy). */
export function pickSolution(n) {
  let r = (n * 37) % TOTAL_WEIGHT; // 37 nguyên tố cùng nhau với 100 -> trải đều
  for (const s of SOLUTIONS) {
    if (r < s.weight) return s;
    r -= s.weight;
  }
  return SOLUTIONS[0];
}

const FINAL = new Set(['accepted', 'wrong_answer', 'time_limit_exceeded', 'memory_limit_exceeded', 'output_limit_exceeded', 'runtime_error', 'compile_error', 'system_error']);

/**
 * Nộp một bài rồi hỏi trạng thái mỗi `pollS` giây tới khi có kết quả cuối (tối đa `timeoutS`).
 * Trả về { submitted, final, submission } — submission có createdAt/startedAt/finishedAt do server ghi.
 */
export function submitAndWait(user, problemId, solution, metrics, { pollS = 1, timeoutS = 300 } = {}) {
  const res = http.post(
    `${BASE_URL}/submissions`,
    JSON.stringify({ problemId, language: solution.language, sourceCode: solution.source }),
    { ...auth(user.token), tags: { name: 'POST /submissions' } },
  );
  if (!check(res, { 'nộp bài 202': (r) => r.status === 202 })) {
    metrics.submitFailed.add(1, { status: String(res.status) });
    return { submitted: false };
  }
  const id = res.json('id');
  const deadline = Date.now() + timeoutS * 1000;
  let submission = null;
  while (Date.now() < deadline) {
    sleep(pollS);
    const r = http.get(`${BASE_URL}/submissions/${id}`, { ...auth(user.token), tags: { name: 'GET /submissions/:id' } });
    if (r.status !== 200) continue;
    submission = r.json();
    if (FINAL.has(submission.status)) break;
  }
  if (!submission || !FINAL.has(submission.status)) {
    metrics.timedOut.add(1);
    return { submitted: true, final: false };
  }
  const created = Date.parse(submission.createdAt);
  const started = Date.parse(submission.startedAt ?? submission.finishedAt);
  const finished = Date.parse(submission.finishedAt);
  // Thời điểm do server ghi (CSDL + Worker), không phụ thuộc chu kỳ hỏi của k6
  metrics.queueWait.add(started - created);
  metrics.gradingTime.add(finished - started);
  metrics.endToEnd.add(finished - created);
  const ok = submission.status === solution.expected;
  metrics.verdictMismatch.add(ok ? 0 : 1, { solution: solution.name });
  if (!ok) console.warn(`${solution.name}: mong đợi ${solution.expected}, nhận ${submission.status} (${id})`);
  return { submitted: true, final: true, submission };
}

export function scenarioIndex() {
  return exec.scenario.iterationInTest;
}
