import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Pool } from '../../db/pool.js';
import type { QueueKeys } from '../queue-keys.js';
import { redact } from './redact.js';
import { SourceError, type HttpGet, type KubeClient, type PrometheusClient, type PromSeries } from './sources.js';
import {
  autoscalingView,
  componentOf,
  constraintView,
  hpaView,
  kubeEventView,
  parseVaultAudit,
  podView,
  scaledObjectView,
  workloadView,
  type AutoscalingView,
  type ConstraintView,
  type KConstraint,
  type KEvent,
  type KHpa,
  type KList,
  type KPod,
  type KScaledObject,
  type KWorkload,
  type OpsEvent,
  type PodView,
  type VaultAuditEntry,
  type WorkloadView,
} from './views.js';

/**
 * Thu thập trạng thái vận hành cho trang admin và đẩy tới các kết nối SSE đang mở.
 *
 * - Chỉ chạy khi có ít nhất một admin đang mở trang (dừng 30 s sau khi người cuối rời đi).
 * - Mỗi `intervalMs` (mặc định 3 s): Pod, workload, autoscaler, sự kiện Kubernetes, hàng đợi Redis, bài nộp, audit log
 *   Vault. Sự kiện mới được đẩy ngay ở chu kỳ phát hiện ra chúng (độ trễ tối đa ~ intervalMs).
 * - Mỗi 15 s: biểu đồ Prometheus (15 phút gần nhất), luật Gatekeeper, sức khoẻ Vault.
 * - Mỗi nguồn lỗi độc lập: một nguồn hỏng chỉ làm thẻ của nó báo lỗi, các thẻ khác vẫn cập nhật.
 */

export type SourceName = 'kubernetes' | 'prometheus' | 'redis' | 'database' | 'gatekeeper' | 'vault';
export interface SourceStatus {
  ok: boolean;
  /** false: nguồn chưa cấu hình/chưa cài (không phải lỗi). */
  configured: boolean;
  error: string | null;
  at: string;
}

export interface GradingView {
  queue: { pending: number; inflight: number; dead: number; results: number };
  processing: { workerId: string; jobs: number; alive: boolean }[];
  db: { queued: number; running: number; finished1h: number; retried1h: number; systemErrors1h: number };
  recent: {
    id: string;
    problem: string;
    language: string;
    status: string;
    attempt: number;
    workerId: string | null;
    waitMs: number | null;
    gradingMs: number | null;
    finishedAt: string;
  }[];
}

export interface GatekeeperView {
  installed: boolean;
  pods: { name: string; status: string; healthy: boolean }[];
  constraints: ConstraintView[];
}

export interface VaultView {
  installed: boolean;
  /** Backend có dùng Vault để mã hoá mã nguồn bài nộp không (SOURCE_ENCRYPTION). */
  encryption: 'vault' | 'off';
  pod: { status: string; healthy: boolean } | null;
  health: { initialized: boolean; sealed: boolean; standby: boolean; version: string } | null;
  /** Đếm từ audit log trong 15 phút gần nhất (mọi client, không riêng Pod Backend này). */
  transit: Record<'encrypt' | 'decrypt' | 'login', { ok: number; error: number }>;
  recent: VaultAuditEntry[];
  auditSeen: boolean;
}

export interface OpsSnapshot {
  at: string;
  instance: string;
  intervalMs: number;
  namespaces: string[];
  sources: Record<SourceName, SourceStatus>;
  pods: PodView[];
  workloads: WorkloadView[];
  autoscaling: AutoscalingView | null;
  grading: GradingView | null;
  gatekeeper: GatekeeperView | null;
  vault: VaultView | null;
}

export interface ChartSeries {
  name: string;
  points: [number, number | null][];
}
export interface Chart {
  id: string;
  title: string;
  unit: string;
  series: ChartSeries[];
}
export interface OpsCharts {
  at: string;
  rangeMinutes: number;
  stepSeconds: number;
  charts: Chart[];
  error: string | null;
}

export interface OpsListener {
  snapshot: (snapshot: OpsSnapshot) => void;
  events: (events: OpsEvent[]) => void;
  charts: (charts: OpsCharts) => void;
  /** Máy chủ sắp dừng: đóng kết nối để client nối lại vào Pod khác. */
  close?: () => void;
}

export interface OpsMonitorDeps {
  kube: KubeClient | null;
  prometheus: PrometheusClient | null;
  pool: Pool;
  redis: Redis;
  keys: QueueKeys;
  namespaces: string[];
  intervalMs: number;
  instance: string;
  logger: Logger;
  vault: { encryption: 'vault' | 'off'; addr?: string; transitMount: string; httpGet?: HttpGet };
  workerNamespace?: string;
  workerName?: string;
  now?: () => number;
}

const SLOW_EVERY_MS = 15_000;
const IDLE_STOP_MS = 30_000;
const HISTORY_LIMIT = 200;
const EVENT_MAX_AGE_MS = 60 * 60 * 1000;
const CHART_RANGE_MIN = 15;
const CHART_STEP_S = 15;
const TRANSIT_WINDOW_MS = 15 * 60 * 1000;

function errorText(error: unknown): string {
  if (error instanceof SourceError) return error.message;
  return redact(error instanceof Error ? error.message : String(error), 200);
}

export class OpsMonitor {
  private readonly listeners = new Set<OpsListener>();
  private timer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private running = false;
  private lastSlow = 0;

  private snapshot: OpsSnapshot | null = null;
  private charts: OpsCharts | null = null;
  private history: OpsEvent[] = [];
  private readonly seen = new Set<string>();

  // Trạng thái để suy ra sự kiện
  private prevPods = new Map<string, PodView>();
  private prevProcessing = new Map<string, { jobs: number; alive: boolean }>();
  private gradingSince: Date | null = null;
  private vaultSince: string | null = null;
  private vaultOps: VaultAuditEntry[] = [];
  private auditSeen = false;
  private slowCache: { gatekeeper: ConstraintView[]; vaultHealth: VaultView['health']; vaultHealthError: string | null } = {
    gatekeeper: [],
    vaultHealth: null,
    vaultHealthError: null,
  };
  private slowStatus: Partial<Record<SourceName, SourceStatus>> = {};

  constructor(private readonly deps: OpsMonitorDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** Đăng ký nhận cập nhật; nhận ngay trạng thái gần nhất (nếu có). Trả hàm huỷ đăng ký. */
  subscribe(listener: OpsListener): () => void {
    this.listeners.add(listener);
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.snapshot) listener.snapshot(this.snapshot);
    if (this.history.length > 0) listener.events([...this.history]);
    if (this.charts) listener.charts(this.charts);
    if (!this.running) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.running && !this.idleTimer) {
        this.idleTimer = setTimeout(() => this.stop(), IDLE_STOP_MS);
        this.idleTimer.unref();
      }
    };
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  private start(): void {
    this.running = true;
    const loop = async () => {
      if (!this.running) return;
      await this.tick();
      if (this.running) {
        this.timer = setTimeout(() => void loop(), this.deps.intervalMs);
        this.timer.unref();
      }
    };
    void loop();
  }

  /** Dừng hẳn (SIGTERM): đóng mọi kết nối SSE để server.close() không phải chờ. */
  shutdown(): void {
    this.stop();
    for (const listener of [...this.listeners]) listener.close?.();
    this.listeners.clear();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.timer = null;
    this.idleTimer = null;
  }

  private emit<K extends 'snapshot' | 'events' | 'charts'>(kind: K, payload: Parameters<OpsListener[K]>[0]): void {
    for (const listener of this.listeners) {
      try {
        (listener[kind] as (p: typeof payload) => void)(payload);
      } catch (error) {
        this.deps.logger.warn({ err: errorText(error) }, 'Không gửi được cập nhật vận hành');
      }
    }
  }

  private pushEvents(candidates: OpsEvent[]): void {
    const cutoff = this.now() - EVENT_MAX_AGE_MS;
    const fresh = candidates.filter((e) => {
      if (this.seen.has(e.id)) return false;
      this.seen.add(e.id);
      const t = Date.parse(e.at);
      return Number.isNaN(t) || t >= cutoff;
    });
    if (this.seen.size > 5000) {
      const keep = [...this.seen].slice(-2500);
      this.seen.clear();
      for (const id of keep) this.seen.add(id);
    }
    if (fresh.length === 0) return;
    fresh.sort((a, b) => a.at.localeCompare(b.at));
    this.history = [...this.history, ...fresh].slice(-HISTORY_LIMIT);
    this.emit('events', fresh);
  }

  /** Một chu kỳ thu thập. Công khai để test gọi trực tiếp. */
  async tick(): Promise<void> {
    const at = this.iso();
    const status = (ok: boolean, error: string | null = null, configured = true): SourceStatus => ({
      ok,
      configured,
      error,
      at,
    });
    const sources: Partial<Record<SourceName, SourceStatus>> = {};
    const events: OpsEvent[] = [];

    // Kubernetes ---------------------------------------------------------------------------------
    let pods: PodView[] = this.snapshot?.pods ?? [];
    let workloads: WorkloadView[] = this.snapshot?.workloads ?? [];
    let autoscaling: AutoscalingView | null = this.snapshot?.autoscaling ?? null;
    if (this.deps.kube) {
      try {
        const k = await this.collectKubernetes();
        pods = k.pods;
        workloads = k.workloads;
        autoscaling = k.autoscaling;
        events.push(...k.events, ...this.podChanges(pods));
        sources.kubernetes = status(k.errors.length === 0, k.errors.length > 0 ? k.errors.join('; ') : null);
      } catch (error) {
        sources.kubernetes = status(false, errorText(error));
      }
    } else {
      sources.kubernetes = status(false, 'Chưa cấu hình quyền đọc Kubernetes API (OPS_MONITOR_ENABLED)', false);
    }

    // Hàng đợi + bài nộp -------------------------------------------------------------------------
    let grading: GradingView | null = this.snapshot?.grading ?? null;
    try {
      const g = await this.collectGrading();
      grading = g.view;
      events.push(...g.events);
      sources.redis = status(true);
      sources.database = status(true);
    } catch (error) {
      const text = errorText(error);
      const source: SourceName = /redis|ECONNREFUSED.*6379|NOPERM/i.test(text) ? 'redis' : 'database';
      sources[source] = status(false, text);
    }

    // Chu kỳ chậm: Prometheus, Gatekeeper, sức khoẻ Vault -----------------------------------------
    if (this.now() - this.lastSlow >= SLOW_EVERY_MS) {
      this.lastSlow = this.now();
      await this.slowTick(at);
    }
    Object.assign(sources, this.slowStatus);

    // Vault: audit log (nhanh) -------------------------------------------------------------------
    const vault = await this.collectVault(pods, events);
    sources.vault = vault.status;
    const gatekeeperPods = pods.filter((p) => p.namespace === 'gatekeeper-system');
    const gatekeeperInstalled = workloads.some((w) => w.namespace === 'gatekeeper-system' && w.desired > 0);
    if (!sources.gatekeeper) {
      sources.gatekeeper = status(gatekeeperInstalled, gatekeeperInstalled ? null : 'Gatekeeper không chạy', gatekeeperInstalled);
    }

    this.snapshot = {
      at,
      instance: this.deps.instance,
      intervalMs: this.deps.intervalMs,
      namespaces: this.deps.namespaces,
      sources: {
        kubernetes: sources.kubernetes,
        prometheus: sources.prometheus ?? status(false, 'Chưa cấu hình OPS_PROMETHEUS_URL', false),
        redis: sources.redis ?? status(false, 'Không đọc được'),
        database: sources.database ?? status(false, 'Không đọc được'),
        gatekeeper: sources.gatekeeper,
        vault: sources.vault,
      },
      pods,
      workloads,
      autoscaling,
      grading,
      gatekeeper: this.deps.kube
        ? {
            installed: gatekeeperInstalled,
            pods: gatekeeperPods.map((p) => ({ name: p.name, status: p.status, healthy: p.healthy })),
            constraints: this.slowCache.gatekeeper,
          }
        : null,
      vault: vault.view,
    };
    this.emit('snapshot', this.snapshot);
    this.pushEvents(events);
  }

  // --- Kubernetes ------------------------------------------------------------------------------

  private async collectKubernetes(): Promise<{
    pods: PodView[];
    workloads: WorkloadView[];
    autoscaling: AutoscalingView;
    events: OpsEvent[];
    errors: string[];
  }> {
    const kube = this.deps.kube!;
    const workerNs = this.deps.workerNamespace ?? 'cloudjudge-judge';
    const workerName = this.deps.workerName ?? 'grading-worker';
    const errors: string[] = [];
    const soft = async <T>(path: string, fallback: T, quiet404 = false): Promise<T> => {
      try {
        return await kube.json<T>(path);
      } catch (error) {
        if (!(quiet404 && error instanceof SourceError && error.status === 404)) errors.push(errorText(error));
        return fallback;
      }
    };
    const empty = <T>(): KList<T> => ({ items: [] });

    const perNs = await Promise.all(
      this.deps.namespaces.map(async (ns) => {
        const [p, d, s, e] = await Promise.all([
          soft<KList<KPod>>(`/api/v1/namespaces/${ns}/pods`, empty(), true),
          soft<KList<KWorkload>>(`/apis/apps/v1/namespaces/${ns}/deployments`, empty(), true),
          soft<KList<KWorkload>>(`/apis/apps/v1/namespaces/${ns}/statefulsets`, empty(), true),
          soft<KList<KEvent>>(`/api/v1/namespaces/${ns}/events`, empty(), true),
        ]);
        return { ns, p, d, s, e };
      }),
    );
    const [hpaLists, scaledObjects] = await Promise.all([
      Promise.all(
        this.deps.namespaces
          .filter((ns) => ns === workerNs || ns === 'cloudjudge')
          .map((ns) => soft<KList<KHpa>>(`/apis/autoscaling/v2/namespaces/${ns}/horizontalpodautoscalers`, empty(), true)),
      ),
      soft<KList<KScaledObject>>(`/apis/keda.sh/v1alpha1/namespaces/${workerNs}/scaledobjects`, empty(), true),
    ]);

    const pods = perNs
      .flatMap((x) => x.p.items.map(podView))
      .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
    const workloads = perNs.flatMap((x) => [
      ...x.d.items.map((w) => workloadView('Deployment', { ...w, metadata: { ...w.metadata, namespace: x.ns } })),
      ...x.s.items.map((w) => workloadView('StatefulSet', { ...w, metadata: { ...w.metadata, namespace: x.ns } })),
    ]);
    const hpas = hpaLists.flatMap((l) => l.items.map(hpaView));
    const autoscaling = autoscalingView(
      workerName,
      workloads.filter((w) => w.namespace === workerNs),
      hpas,
      scaledObjects.items.map(scaledObjectView),
    );
    const events = perNs
      .flatMap((x) => x.e.items)
      .map((e) => kubeEventView(e, workerName))
      .filter((e): e is OpsEvent => e !== null);
    return { pods, workloads, autoscaling, events, errors: [...new Set(errors)] };
  }

  /** Sự kiện suy ra từ thay đổi Pod giữa hai chu kỳ: khởi động lại, đổi trạng thái sẵn sàng. */
  private podChanges(pods: PodView[]): OpsEvent[] {
    const out: OpsEvent[] = [];
    const at = this.iso();
    const first = this.prevPods.size === 0;
    const next = new Map(pods.map((p) => [`${p.namespace}/${p.name}`, p]));
    if (!first) {
      for (const [key, pod] of next) {
        const prev = this.prevPods.get(key);
        if (!prev) continue;
        if (pod.restarts > prev.restarts) {
          out.push({
            id: `pod-restart:${key}:${pod.restarts}`,
            at,
            source: pod.namespace === 'vault' ? 'vault' : pod.namespace === 'gatekeeper-system' ? 'gatekeeper' : 'kubernetes',
            level: pod.lastRestartReason === 'OOMKilled' ? 'error' : 'warning',
            title: 'Pod khởi động lại',
            detail: `${pod.name}: lần thứ ${pod.restarts}${pod.lastRestartReason ? `, lý do ${pod.lastRestartReason}` : ''}`,
            namespace: pod.namespace,
            object: `Pod/${pod.name}`,
          });
        }
        if (prev.healthy && !pod.healthy && pod.status !== 'Terminating') {
          out.push({
            id: `pod-unready:${key}:${at}`,
            at,
            source: 'kubernetes',
            level: 'warning',
            title: 'Pod không còn sẵn sàng',
            detail: `${pod.name}: ${pod.status} (${pod.ready}/${pod.containers} container sẵn sàng)`,
            namespace: pod.namespace,
            object: `Pod/${pod.name}`,
          });
        } else if (!prev.healthy && pod.healthy && pod.status === 'Running') {
          out.push({
            id: `pod-ready:${key}:${at}`,
            at,
            source: pod.component === (this.deps.workerName ?? 'grading-worker') ? 'autoscaling' : 'kubernetes',
            level: 'info',
            title: 'Pod sẵn sàng',
            detail: `${pod.name} (${pod.ready}/${pod.containers} container)`,
            namespace: pod.namespace,
            object: `Pod/${pod.name}`,
          });
        }
      }
    }
    this.prevPods = next;
    return out;
  }

  // --- Chấm bài --------------------------------------------------------------------------------

  private async scan(pattern: string): Promise<string[]> {
    const found: string[] = [];
    let cursor = '0';
    do {
      const [next, keys] = await this.deps.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = next;
      found.push(...keys);
    } while (cursor !== '0');
    return found.sort();
  }

  private async collectGrading(): Promise<{ view: GradingView; events: OpsEvent[] }> {
    const { redis, keys, pool } = this.deps;
    const [pending, inflight, dead, results] = await Promise.all([
      redis.llen(keys.pending),
      redis.llen(keys.inflight),
      redis.llen(keys.dead),
      redis.llen(keys.results),
    ]);
    const processingKeys = await this.scan(`${keys.workerProcessingPrefix}:*`);
    const processing = await Promise.all(
      processingKeys.map(async (key) => {
        const workerId = key.slice(keys.workerProcessingPrefix.length + 1);
        const [jobs, alive] = await Promise.all([redis.llen(key), redis.exists(`${keys.heartbeatPrefix}:${workerId}`)]);
        return { workerId, jobs, alive: alive === 1 };
      }),
    );

    const counts = await pool.query<{
      now: Date;
      queued: string;
      running: string;
      finished_1h: string;
      retried_1h: string;
      system_errors_1h: string;
    }>(
      `SELECT now(),
              count(*) FILTER (WHERE status = 'queued') AS queued,
              count(*) FILTER (WHERE status = 'running') AS running,
              count(*) FILTER (WHERE finished_at > now() - interval '1 hour') AS finished_1h,
              count(*) FILTER (WHERE attempt > 1 AND coalesce(started_at, created_at) > now() - interval '1 hour') AS retried_1h,
              count(*) FILTER (WHERE status = 'system_error' AND finished_at > now() - interval '1 hour') AS system_errors_1h
       FROM submissions
       WHERE status IN ('queued', 'running') OR created_at > now() - interval '1 hour'
          OR finished_at > now() - interval '1 hour' OR started_at > now() - interval '1 hour'`,
    );
    const row = counts.rows[0];
    const dbNow = row?.now ?? new Date(this.now());
    const since = this.gradingSince ?? new Date(dbNow.getTime() - 10 * 60 * 1000);
    const activity = await pool.query<{
      id: string;
      slug: string;
      language: string;
      status: string;
      attempt: number;
      worker_id: string | null;
      created_at: Date;
      started_at: Date | null;
      finished_at: Date | null;
    }>(
      `SELECT s.id, p.slug, s.language, s.status, s.attempt, s.worker_id, s.created_at, s.started_at, s.finished_at
       FROM submissions s JOIN problems p ON p.id = s.problem_id
       WHERE s.finished_at > $1 OR s.started_at > $1 OR s.created_at > $1
       ORDER BY greatest(s.created_at, s.started_at, s.finished_at) DESC
       LIMIT 200`,
      [since],
    );
    const recentRows = await pool.query<{
      id: string;
      slug: string;
      language: string;
      status: string;
      attempt: number;
      worker_id: string | null;
      created_at: Date;
      started_at: Date | null;
      finished_at: Date;
    }>(
      `SELECT s.id, p.slug, s.language, s.status, s.attempt, s.worker_id, s.created_at, s.started_at, s.finished_at
       FROM submissions s JOIN problems p ON p.id = s.problem_id
       WHERE s.finished_at > now() - interval '1 day'
       ORDER BY s.finished_at DESC LIMIT 8`,
    );
    const firstRun = this.gradingSince === null;
    this.gradingSince = dbNow;

    const events: OpsEvent[] = [];
    if (!firstRun) events.push(...this.gradingEvents(activity.rows, since));
    events.push(...this.workerRecovery(processing));

    const ms = (a: Date | null, b: Date | null) => (a && b ? Math.max(0, b.getTime() - a.getTime()) : null);
    return {
      view: {
        queue: { pending, inflight, dead, results },
        processing,
        db: {
          queued: Number(row?.queued ?? 0),
          running: Number(row?.running ?? 0),
          finished1h: Number(row?.finished_1h ?? 0),
          retried1h: Number(row?.retried_1h ?? 0),
          systemErrors1h: Number(row?.system_errors_1h ?? 0),
        },
        recent: recentRows.rows.map((r) => ({
          id: r.id,
          problem: r.slug,
          language: r.language,
          status: r.status,
          attempt: r.attempt,
          workerId: r.worker_id,
          waitMs: ms(r.created_at, r.started_at),
          gradingMs: ms(r.started_at, r.finished_at),
          finishedAt: r.finished_at.toISOString(),
        })),
      },
      events,
    };
  }

  private gradingEvents(
    rows: {
      id: string;
      slug: string;
      language: string;
      status: string;
      attempt: number;
      worker_id: string | null;
      created_at: Date;
      started_at: Date | null;
      finished_at: Date | null;
    }[],
    since: Date,
  ): OpsEvent[] {
    const after = (d: Date | null) => d !== null && d.getTime() > since.getTime();
    const finished = rows.filter((r) => after(r.finished_at));
    const started = rows.filter((r) => after(r.started_at) && !after(r.finished_at));
    const created = rows.filter((r) => after(r.created_at) && !after(r.started_at) && !after(r.finished_at));
    const out: OpsEvent[] = [];
    const short = (id: string) => id.slice(0, 8);
    const at = (d: Date | null) => (d ?? new Date(this.now())).toISOString();

    // Tải lớn (k6): gộp thành một dòng thay vì hàng trăm dòng
    if (finished.length > 5) {
      const byStatus = new Map<string, number>();
      for (const r of finished) byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
      out.push({
        id: `grading-batch:${since.toISOString()}`,
        at: this.iso(),
        source: 'grading',
        level: byStatus.has('system_error') ? 'warning' : 'info',
        title: `${finished.length} bài chấm xong`,
        detail: [...byStatus].map(([s, n]) => `${s} ${n}`).join(', '),
      });
    } else {
      for (const r of finished) {
        const took = r.started_at && r.finished_at ? `${((r.finished_at.getTime() - r.started_at.getTime()) / 1000).toFixed(1)} s` : '—';
        out.push({
          id: `grading-done:${r.id}:${r.attempt}`,
          at: at(r.finished_at),
          source: 'grading',
          level: r.status === 'system_error' ? 'error' : 'info',
          title: r.status === 'system_error' ? 'Chấm bài lỗi hệ thống' : 'Chấm xong',
          detail: `#${short(r.id)} ${r.slug} (${r.language}): ${r.status}, chấm ${took}${r.worker_id ? `, ${r.worker_id}` : ''}${r.attempt > 1 ? `, lần ${r.attempt}` : ''}`,
          object: `Submission/${r.id}`,
        });
      }
    }
    if (started.length > 5) {
      out.push({
        id: `grading-started-batch:${since.toISOString()}`,
        at: this.iso(),
        source: 'grading',
        level: 'info',
        title: `${started.length} bài bắt đầu chấm`,
        detail: `${started.filter((r) => r.attempt > 1).length} bài là lần chấm lại`,
      });
    } else {
      for (const r of started) {
        out.push({
          id: `grading-start:${r.id}:${r.attempt}`,
          at: at(r.started_at),
          source: 'grading',
          level: r.attempt > 1 ? 'warning' : 'info',
          title: r.attempt > 1 ? `Chấm lại (lần ${r.attempt})` : 'Bắt đầu chấm',
          detail: `#${short(r.id)} ${r.slug} (${r.language})${r.worker_id ? ` trên ${r.worker_id}` : ''}`,
          object: `Submission/${r.id}`,
        });
      }
    }
    if (created.length > 5) {
      out.push({
        id: `grading-queued-batch:${since.toISOString()}`,
        at: this.iso(),
        source: 'grading',
        level: 'info',
        title: `${created.length} bài vào hàng đợi`,
        detail: '',
      });
    } else {
      for (const r of created) {
        out.push({
          id: `grading-queued:${r.id}:${r.attempt}`,
          at: at(r.created_at),
          source: 'grading',
          level: 'info',
          title: 'Bài mới vào hàng đợi',
          detail: `#${short(r.id)} ${r.slug} (${r.language})`,
          object: `Submission/${r.id}`,
        });
      }
    }
    return out;
  }

  /** Worker mất heartbeat khi đang giữ job -> cảnh báo; danh sách processing của nó biến mất -> job đã được trả về. */
  private workerRecovery(processing: { workerId: string; jobs: number; alive: boolean }[]): OpsEvent[] {
    const out: OpsEvent[] = [];
    const at = this.iso();
    const next = new Map(processing.map((p) => [p.workerId, { jobs: p.jobs, alive: p.alive }]));
    for (const p of processing) {
      const prev = this.prevProcessing.get(p.workerId);
      if (!p.alive && p.jobs > 0 && (prev === undefined || prev.alive)) {
        out.push({
          id: `worker-dead:${p.workerId}:${at}`,
          at,
          source: 'grading',
          level: 'error',
          title: 'Worker mất heartbeat khi đang giữ job',
          detail: `${p.workerId} giữ ${p.jobs} job. Reaper của Worker còn sống sẽ trả job về hàng đợi (heartbeat hết hạn sau 30 s).`,
          object: `Worker/${p.workerId}`,
        });
      }
    }
    for (const [workerId, prev] of this.prevProcessing) {
      const now = next.get(workerId);
      if (!prev.alive && prev.jobs > 0 && (!now || now.jobs === 0)) {
        out.push({
          id: `worker-recovered:${workerId}:${at}`,
          at,
          source: 'grading',
          level: 'info',
          title: 'Đã phục hồi job của Worker chết',
          detail: `${prev.jobs} job của ${workerId} đã được trả về hàng đợi để chấm lại.`,
          object: `Worker/${workerId}`,
        });
      }
    }
    this.prevProcessing = next;
    return out;
  }

  // --- Vault -----------------------------------------------------------------------------------

  private async collectVault(
    pods: PodView[],
    events: OpsEvent[],
  ): Promise<{ view: VaultView | null; status: SourceStatus }> {
    const at = this.iso();
    const pod = pods.find((p) => p.namespace === 'vault' && p.component === 'vault') ?? null;
    const installed = pod !== null;
    let auditError: string | null = null;
    if (this.deps.kube && pod && pod.healthy) {
      try {
        const query = this.vaultSince
          ? `sinceTime=${encodeURIComponent(this.vaultSince)}`
          : `sinceSeconds=${TRANSIT_WINDOW_MS / 1000}`;
        const text = await this.deps.kube.text(
          `/api/v1/namespaces/vault/pods/${encodeURIComponent(pod.name)}/log?container=vault&timestamps=true&limitBytes=2000000&${query}`,
        );
        const lines = text.split('\n').filter((l) => l.length > 0);
        const lastStamp = lines.length > 0 ? lines[lines.length - 1]!.split(' ')[0] : undefined;
        if (lastStamp && !Number.isNaN(Date.parse(lastStamp))) this.vaultSince = lastStamp;
        const entries = parseVaultAudit(text, this.deps.vault.transitMount);
        if (entries.length > 0) this.auditSeen = true;
        const known = new Set(this.vaultOps.map((e) => e.id));
        const fresh = entries.filter((e) => !known.has(e.id));
        this.vaultOps = [...this.vaultOps, ...fresh];
        for (const e of fresh.filter((x) => !x.ok)) {
          events.push({
            id: `vault-audit:${e.id}`,
            at: e.at,
            source: 'vault',
            level: 'error',
            title: /permission denied/i.test(e.error ?? '') ? 'Vault từ chối quyền' : 'Vault trả lỗi',
            detail: `${e.operation} ${e.path}: ${e.error}${e.client ? ` (client ${e.client})` : ''}`,
            namespace: 'vault',
          });
        }
      } catch (error) {
        auditError = `Không đọc được audit log: ${errorText(error)}`;
      }
    }
    const cutoff = this.now() - TRANSIT_WINDOW_MS;
    this.vaultOps = this.vaultOps.filter((e) => Date.parse(e.at) >= cutoff).slice(-2000);
    const transit = {
      encrypt: { ok: 0, error: 0 },
      decrypt: { ok: 0, error: 0 },
      login: { ok: 0, error: 0 },
    };
    for (const e of this.vaultOps) {
      if (e.kind === 'other') continue;
      transit[e.kind][e.ok ? 'ok' : 'error']++;
    }
    const health = this.slowCache.vaultHealth;
    const healthError = this.slowCache.vaultHealthError;
    const problems = [
      !installed ? 'Vault không chạy' : null,
      installed && pod && !pod.healthy ? `Pod vault: ${pod.status}` : null,
      health?.sealed ? 'Vault đang sealed' : null,
      healthError,
      auditError,
    ].filter((x): x is string => x !== null);
    return {
      view: this.deps.kube
        ? {
            installed,
            encryption: this.deps.vault.encryption,
            pod: pod && { status: pod.status, healthy: pod.healthy },
            health,
            transit,
            recent: this.vaultOps.slice(-12).reverse(),
            auditSeen: this.auditSeen,
          }
        : null,
      status: { ok: problems.length === 0, configured: installed, error: problems.join('; ') || null, at },
    };
  }

  // --- Chu kỳ chậm -----------------------------------------------------------------------------

  private async slowTick(at: string): Promise<void> {
    const tasks: Promise<void>[] = [];
    if (this.deps.prometheus) {
      tasks.push(
        this.collectCharts(at).then(
          (charts) => {
            this.charts = charts;
            this.slowStatus.prometheus = { ok: charts.error === null, configured: true, error: charts.error, at };
            this.emit('charts', charts);
          },
          (error: unknown) => {
            this.slowStatus.prometheus = { ok: false, configured: true, error: errorText(error), at };
          },
        ),
      );
    }
    if (this.deps.kube) {
      tasks.push(
        this.collectConstraints().then(
          (constraints) => {
            this.slowCache.gatekeeper = constraints;
            delete this.slowStatus.gatekeeper;
          },
          (error: unknown) => {
            const notInstalled = error instanceof SourceError && error.status === 404;
            this.slowCache.gatekeeper = [];
            this.slowStatus.gatekeeper = {
              ok: false,
              configured: !notInstalled,
              error: notInstalled ? 'Chưa cài Gatekeeper (không có ConstraintTemplate)' : errorText(error),
              at,
            };
          },
        ),
      );
    }
    if (this.deps.vault.addr && this.deps.vault.httpGet) {
      const get = this.deps.vault.httpGet;
      const url = `${this.deps.vault.addr.replace(/\/+$/, '')}/v1/sys/health?standbyok=true&sealedcode=200&uninitcode=200&perfstandbyok=true`;
      tasks.push(
        get(url, { Accept: 'application/json' }).then(
          (res) => {
            const body = JSON.parse(res.body) as { initialized?: boolean; sealed?: boolean; standby?: boolean; version?: string };
            this.slowCache.vaultHealth = {
              initialized: body.initialized ?? false,
              sealed: body.sealed ?? true,
              standby: body.standby ?? false,
              version: typeof body.version === 'string' ? body.version.slice(0, 40) : '',
            };
            this.slowCache.vaultHealthError = null;
          },
          () => {
            this.slowCache.vaultHealth = null;
            this.slowCache.vaultHealthError = 'Không gọi được /v1/sys/health của Vault';
          },
        ),
      );
    }
    await Promise.all(tasks);
  }

  private async collectConstraints(): Promise<ConstraintView[]> {
    const kube = this.deps.kube!;
    const templates = await kube.json<KList<{ spec?: { crd?: { spec?: { names?: { kind?: string } } } } }>>(
      '/apis/templates.gatekeeper.sh/v1/constrainttemplates',
    );
    const kinds = templates.items
      .map((t) => t.spec?.crd?.spec?.names?.kind)
      .filter((k): k is string => typeof k === 'string' && /^[A-Za-z0-9]+$/.test(k));
    const lists = await Promise.all(
      kinds.map((kind) =>
        kube
          .json<KList<Omit<KConstraint, 'kind'>>>(`/apis/constraints.gatekeeper.sh/v1beta1/${kind.toLowerCase()}`)
          .then((l) => l.items.map((c) => constraintView({ ...c, kind })))
          .catch(() => [] as ConstraintView[]),
      ),
    );
    return lists.flat().sort((a, b) => a.name.localeCompare(b.name));
  }

  private async collectCharts(at: string): Promise<OpsCharts> {
    const prom = this.deps.prometheus!;
    const end = Math.floor(this.now() / 1000);
    const start = end - CHART_RANGE_MIN * 60;
    const nsRe = this.deps.namespaces.filter((n) => n !== 'keda').join('|');
    const workerNs = this.deps.workerNamespace ?? 'cloudjudge-judge';
    const workerName = this.deps.workerName ?? 'grading-worker';
    const errors: string[] = [];
    const q = async (query: string): Promise<PromSeries[]> => {
      try {
        return await prom.range(query, start, end, CHART_STEP_S);
      } catch (error) {
        errors.push(errorText(error));
        return [];
      }
    };
    // Số liệu cấp Pod (cgroup của Pod, container=""): Pod chạy gVisor (Worker) chỉ có số liệu ở cấp này, số liệu theo
    // từng container của nó bằng 0. Một Pod có thể có hai chuỗi (id cgroup khác nhau) -> max, không cộng.
    const container = `namespace=~"${nsRe}",container="",pod!=""`;
    const [cpu, mem, throughput, wait50, wait95, grade50, grade95, wDesired, wAvail, queue] = await Promise.all([
      q(`max by (namespace, pod) (rate(container_cpu_usage_seconds_total{${container}}[1m]))`),
      q(`max by (namespace, pod) (container_memory_working_set_bytes{${container}})`),
      q('sum(rate(cloudjudge_worker_jobs_total[1m])) * 60'),
      q('histogram_quantile(0.5, sum by (le) (rate(cloudjudge_worker_queue_wait_seconds_bucket[2m])))'),
      q('histogram_quantile(0.95, sum by (le) (rate(cloudjudge_worker_queue_wait_seconds_bucket[2m])))'),
      q('histogram_quantile(0.5, sum by (le) (rate(cloudjudge_worker_grading_duration_seconds_bucket[2m])))'),
      q('histogram_quantile(0.95, sum by (le) (rate(cloudjudge_worker_grading_duration_seconds_bucket[2m])))'),
      q(`max(kube_deployment_spec_replicas{namespace="${workerNs}",deployment="${workerName}"})`),
      q(`max(kube_deployment_status_replicas_available{namespace="${workerNs}",deployment="${workerName}"})`),
      q('max by (key) (redis_key_size{key=~"cloudjudge:grading:(pending|dead)"})'),
    ]);
    const one = (name: string, s: PromSeries[], scale = 1): ChartSeries[] =>
      s.length === 0 ? [] : [{ name, points: s[0]!.points.map(([t, v]) => [t, v === null ? null : v * scale]) }];
    return {
      at,
      rangeMinutes: CHART_RANGE_MIN,
      stepSeconds: CHART_STEP_S,
      error: errors.length > 0 ? [...new Set(errors)].join('; ') : null,
      charts: [
        { id: 'cpu', title: 'CPU theo thành phần', unit: 'mCPU', series: byComponent(cpu, 1000) },
        { id: 'memory', title: 'RAM theo thành phần', unit: 'MiB', series: byComponent(mem, 1 / (1024 * 1024)) },
        {
          id: 'workers',
          title: 'Số Worker',
          unit: 'Pod',
          series: [...one('Mong muốn', wDesired), ...one('Sẵn sàng', wAvail)],
        },
        {
          id: 'queue',
          title: 'Độ dài hàng đợi',
          unit: 'job',
          series: queue.map((s) => ({
            name: s.labels['key']?.endsWith(':dead') ? 'Lỗi (dead)' : 'Đang chờ',
            points: s.points,
          })),
        },
        { id: 'throughput', title: 'Tốc độ chấm', unit: 'bài/phút', series: one('Bài chấm xong', throughput) },
        {
          id: 'wait',
          title: 'Thời gian chờ trong hàng đợi',
          unit: 's',
          series: [...one('p50', wait50), ...one('p95', wait95)],
        },
        {
          id: 'grading',
          title: 'Thời gian chấm một bài',
          unit: 's',
          series: [...one('p50', grade50), ...one('p95', grade95)],
        },
      ],
    };
  }
}

/** Cộng các chuỗi theo Pod thành chuỗi theo thành phần (backend, grading-worker, postgres...). */
export function byComponent(series: PromSeries[], scale: number): ChartSeries[] {
  const groups = new Map<string, Map<number, number>>();
  const times = new Set<number>();
  for (const s of series) {
    const name = componentOf(s.labels['pod'] ?? 'khác');
    const group = groups.get(name) ?? new Map<number, number>();
    groups.set(name, group);
    for (const [t, v] of s.points) {
      times.add(t);
      if (v !== null) group.set(t, (group.get(t) ?? 0) + v * scale);
    }
  }
  const sorted = [...times].sort((a, b) => a - b);
  return [...groups]
    .map(([name, group]) => ({
      name,
      points: sorted.map((t): [number, number | null] => [t, group.has(t) ? Math.round(group.get(t)! * 10) / 10 : null]),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
