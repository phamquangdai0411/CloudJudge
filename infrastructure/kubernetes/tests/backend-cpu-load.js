// Tạo tải CPU lên Backend qua Ingress để kiểm tra HPA (tiêu chí 6.3).
// Đây là kiểm thử khói hạ tầng, KHÔNG phải load test chính thức (GĐ7, thư mục load-tests/).
// Chạy: docker run --rm -i --network minikube -e TARGET=http://$(minikube ip) grafana/k6 run - < backend-cpu-load.js
import http from 'k6/http';

const TARGET = __ENV.TARGET || 'http://192.168.49.2';

export const options = {
  scenarios: {
    steady: { executor: 'constant-vus', vus: Number(__ENV.VUS || 30), duration: __ENV.DURATION || '3m' },
  },
};

export default function () {
  http.get(`${TARGET}/api/v1/health`, { headers: { Host: 'cloudjudge.local' } });
}
