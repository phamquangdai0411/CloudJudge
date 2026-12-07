import { createPool } from '../db/pool.js';
import { replayUnfinished } from '../services/queue-replay.js';

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL required');
  const apply = process.argv.includes('--apply');
  if (apply && process.env['CONFIRM_QUEUE_REPLAY'] !== 'at-least-once-isolated-test') {
    throw new Error('Apply requires CONFIRM_QUEUE_REPLAY=at-least-once-isolated-test');
  }
  const seconds = Number(process.env['QUEUE_REPLAY_AGE_SECONDS'] ?? 7500);
  const pool = createPool(url, 1);
  try {
    const ids = await replayUnfinished(pool, seconds, apply);
    // Outbox numeric ids only; never payload, student data or credentials.
    process.stdout.write(JSON.stringify({ dryRun: !apply, outboxIds: ids, nextStep: 'outbox relay republishes with the same job_id/attempt' }) + '\n');
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  process.stderr.write('Queue replay failed; inspect configuration and DB health without logging credentials\n');
  process.exitCode = 1;
});
