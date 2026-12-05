import { pino } from 'pino';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import type { ReadinessCheck } from '../src/routes/health.js';

export function buildTestApp(readinessChecks: ReadinessCheck[] = []) {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  return createApp({ config, logger: pino({ level: 'silent' }), readinessChecks });
}
