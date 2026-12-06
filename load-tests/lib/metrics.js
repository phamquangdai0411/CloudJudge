import { Counter, Rate, Trend } from 'k6/metrics';

/** Metric riêng của CloudJudge (đơn vị ms). */
export function gradingMetrics() {
  return {
    queueWait: new Trend('cj_queue_wait', true), // createdAt -> startedAt: chờ trong hàng đợi (gồm thời gian KEDA bật Worker)
    gradingTime: new Trend('cj_grading_time', true), // startedAt -> finishedAt: Worker chấm
    endToEnd: new Trend('cj_end_to_end', true), // createdAt -> finishedAt
    verdictMismatch: new Rate('cj_verdict_mismatch'), // verdict khác mong đợi
    submitFailed: new Counter('cj_submit_failed'),
    timedOut: new Counter('cj_grading_timeout'),
  };
}
