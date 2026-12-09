import type { AppConfig } from '../config/env.js';

export interface QueueKeys {
  pending: string;
  workerProcessingPrefix: string;
  dead: string;
  inflight: string;
  results: string;
  resultsProcessingPrefix: string;
  heartbeatPrefix: string;
  rateLimitPrefix: string;
}

/** Tên khóa Redis — docs/worker-contract.md mục 1.1. */
export function queueKeys(config: AppConfig): QueueKeys {
  return {
    pending: config.REDIS_QUEUE_PENDING,
    workerProcessingPrefix: config.REDIS_QUEUE_PROCESSING_PREFIX,
    dead: config.REDIS_QUEUE_DEAD,
    inflight: config.REDIS_QUEUE_INFLIGHT,
    results: config.REDIS_RESULTS,
    resultsProcessingPrefix: config.REDIS_RESULTS_PROCESSING_PREFIX,
    heartbeatPrefix: config.REDIS_HEARTBEAT_PREFIX,
    rateLimitPrefix: config.REDIS_RATE_LIMIT_PREFIX,
  };
}
