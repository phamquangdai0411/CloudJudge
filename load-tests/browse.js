// Duyệt bài tập: danh sách (có lọc/tìm) và chi tiết đề — đo latency API khi chỉ có truy vấn đọc.
//   load-tests/run.sh browse
// Biến môi trường: RATE (20 request-lượt/giây), DURATION (2m), USERS (10).
import http from 'k6/http';
import { check } from 'k6';
import { baseOptions, BASE_URL, createUsers, PROBLEM_SLUG } from './lib/common.js';

const RATE = Number(__ENV.RATE || 20);
const DURATION = __ENV.DURATION || '2m';

export const options = {
  ...baseOptions(),
  scenarios: {
    browse: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:GET /problems}': ['p(95)<500'],
    'http_req_duration{name:GET /problems/:slug}': ['p(95)<500'],
  },
};

export function setup() {
  return { users: createUsers(Number(__ENV.USERS || 10)) };
}

const QUERIES = ['', '?difficulty=easy', '?search=t%E1%BB%95ng', '?page=1&pageSize=50', '?tag=so-hoc'];

export default function (data) {
  const user = data.users[__ITER % data.users.length];
  const params = (name) => ({ headers: { Authorization: `Bearer ${user.token}` }, tags: { name } });
  const list = http.get(`${BASE_URL}/problems${QUERIES[__ITER % QUERIES.length]}`, params('GET /problems'));
  check(list, { 'danh sách 200': (r) => r.status === 200 });
  const detail = http.get(`${BASE_URL}/problems/${PROBLEM_SLUG}`, params('GET /problems/:slug'));
  check(detail, { 'chi tiết 200': (r) => r.status === 200 && r.json('samples').length > 0 });
}
