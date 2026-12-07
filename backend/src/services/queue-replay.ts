import { withTransaction, type Pool } from '../db/pool.js';

/** Explicit operator reconciliation only. Never called automatically by the API.
 * Reuses immutable outbox payload/job_id/attempt; delivery remains at least once.
 */
export async function replayUnfinished(pool: Pool, olderThanSeconds: number, apply = false): Promise<string[]> {
  if (!Number.isInteger(olderThanSeconds) || olderThanSeconds < 7500) {
    throw new Error('Replay age must be at least 7500 seconds');
  }
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `SELECT o.id FROM outbox_events o JOIN submissions s ON s.id = o.aggregate_id
       WHERE o.event_type = 'grading.job' AND o.published_at < now() - ($1::int * interval '1 second')
         AND s.status IN ('queued', 'running') AND (o.payload->>'attempt')::int = s.attempt
       ORDER BY o.id LIMIT 100 FOR UPDATE OF o, s SKIP LOCKED`,
      [olderThanSeconds],
    );
    const ids = rows.map((row) => row.id);
    if (apply && ids.length) {
      await client.query('UPDATE outbox_events SET published_at = NULL WHERE id = ANY ($1::bigint[])', [ids]);
    }
    return ids;
  });
}
