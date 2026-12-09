import { redact } from './redact.js';

/**
 * Kiểu tối thiểu của các đối tượng Kubernetes được đọc (chỉ những trường dùng tới) và hàm chuyển sang dạng hiển thị.
 * Hàm thuần — kiểm thử không cần cụm.
 */

export interface ObjectMeta {
  name: string;
  namespace?: string;
  uid?: string;
  creationTimestamp?: string;
  deletionTimestamp?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}
export interface KList<T> {
  items: T[];
}
interface ContainerState {
  waiting?: { reason?: string };
  running?: { startedAt?: string };
  terminated?: { reason?: string; exitCode?: number; finishedAt?: string };
}
interface ContainerStatus {
  name: string;
  ready: boolean;
  restartCount: number;
  state?: ContainerState;
  lastState?: ContainerState;
}
export interface KPod {
  metadata: ObjectMeta;
  spec?: { runtimeClassName?: string };
  status?: {
    phase?: string;
    reason?: string;
    startTime?: string;
    containerStatuses?: ContainerStatus[];
    initContainerStatuses?: ContainerStatus[];
  };
}
export interface KEvent {
  metadata: ObjectMeta;
  type?: string;
  reason?: string;
  message?: string;
  involvedObject?: { kind?: string; name?: string; namespace?: string };
  count?: number;
  firstTimestamp?: string | null;
  lastTimestamp?: string | null;
  eventTime?: string | null;
  series?: { count?: number; lastObservedTime?: string };
}
export interface KWorkload {
  metadata: ObjectMeta;
  spec?: { replicas?: number };
  status?: { replicas?: number; readyReplicas?: number; availableReplicas?: number };
}
interface MetricValue {
  averageUtilization?: number;
  averageValue?: string;
  value?: string;
}
interface HpaMetric {
  type: string;
  resource?: { name: string; target?: MetricValue; current?: MetricValue };
  external?: { metric: { name: string }; target?: MetricValue; current?: MetricValue };
}
export interface KHpa {
  metadata: ObjectMeta;
  spec: {
    scaleTargetRef: { kind: string; name: string };
    minReplicas?: number;
    maxReplicas: number;
    metrics?: HpaMetric[];
  };
  status?: {
    currentReplicas?: number;
    desiredReplicas?: number;
    currentMetrics?: HpaMetric[];
    lastScaleTime?: string;
  };
}
interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}
export interface KScaledObject {
  metadata: ObjectMeta;
  spec: {
    scaleTargetRef: { name: string };
    minReplicaCount?: number;
    maxReplicaCount?: number;
    pollingInterval?: number;
    cooldownPeriod?: number;
    triggers?: { type: string; metadata?: Record<string, string> }[];
  };
  status?: { conditions?: Condition[]; hpaName?: string; lastActiveTime?: string };
}
export interface KConstraint {
  kind: string;
  metadata: ObjectMeta;
  spec?: { enforcementAction?: string };
  status?: {
    totalViolations?: number;
    auditTimestamp?: string;
    violations?: { kind?: string; name?: string; namespace?: string; message?: string; enforcementAction?: string }[];
  };
}

// --- Dạng hiển thị ------------------------------------------------------------------------------

export type EventSource = 'kubernetes' | 'autoscaling' | 'grading' | 'gatekeeper' | 'vault';
export type EventLevel = 'info' | 'warning' | 'error';
export interface OpsEvent {
  id: string;
  at: string;
  source: EventSource;
  level: EventLevel;
  title: string;
  detail: string;
  namespace?: string;
  object?: string;
  /** Luật Gatekeeper bị vi phạm (nếu có). */
  rule?: string;
  count?: number;
}

export interface PodView {
  namespace: string;
  name: string;
  component: string;
  status: string;
  healthy: boolean;
  ready: number;
  containers: number;
  restarts: number;
  lastRestartReason: string | null;
  lastRestartAt: string | null;
  startedAt: string | null;
  runtimeClass: string | null;
}

export interface WorkloadView {
  namespace: string;
  kind: 'Deployment' | 'StatefulSet';
  name: string;
  desired: number;
  ready: number;
  available: number;
}

/** backend-696465867d-d7lw6 -> backend; postgres-0 -> postgres; keda-operator-metrics-apiserver-779c7dcb4-hbkpp -> keda-operator-metrics-apiserver */
export function componentOf(podName: string, labels?: Record<string, string>): string {
  const label = labels?.['app.kubernetes.io/name'] ?? labels?.['app'];
  if (label) return label;
  const match = /^(.+?)(?:-[a-z0-9]{6,10})?-(?:[a-z0-9]{5}|\d+)$/.exec(podName);
  return match?.[1] ?? podName;
}

export function podView(pod: KPod): PodView {
  const statuses = pod.status?.containerStatuses ?? [];
  const phase = pod.status?.phase ?? 'Unknown';
  const waiting = [...(pod.status?.initContainerStatuses ?? []), ...statuses]
    .map((c) => c.state?.waiting?.reason)
    .find((r) => r && r !== 'PodInitializing');
  const terminated = statuses.map((c) => c.state?.terminated?.reason).find(Boolean);
  let status = phase;
  if (pod.metadata.deletionTimestamp) status = 'Terminating';
  else if (waiting) status = waiting;
  else if (phase === 'Succeeded') status = 'Completed';
  else if (phase === 'Failed' && terminated) status = terminated;
  else if (pod.status?.reason) status = pod.status.reason;
  const ready = statuses.filter((c) => c.ready).length;
  const last = statuses
    .map((c) => c.lastState?.terminated)
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
  return {
    namespace: pod.metadata.namespace ?? '',
    name: pod.metadata.name,
    component: componentOf(pod.metadata.name, pod.metadata.labels),
    status,
    healthy:
      !pod.metadata.deletionTimestamp &&
      ((phase === 'Running' && statuses.length > 0 && ready === statuses.length) || phase === 'Succeeded'),
    ready,
    containers: statuses.length,
    restarts: statuses.reduce((sum, c) => sum + c.restartCount, 0),
    lastRestartReason: last?.reason ?? null,
    lastRestartAt: last?.finishedAt ?? null,
    startedAt: pod.status?.startTime ?? null,
    runtimeClass: pod.spec?.runtimeClassName ?? null,
  };
}

export function workloadView(kind: WorkloadView['kind'], w: KWorkload): WorkloadView {
  return {
    namespace: w.metadata.namespace ?? '',
    kind,
    name: w.metadata.name,
    desired: w.spec?.replicas ?? 0,
    ready: w.status?.readyReplicas ?? 0,
    available: w.status?.availableReplicas ?? 0,
  };
}

// --- Co giãn -------------------------------------------------------------------------------------

export interface HpaView {
  namespace: string;
  name: string;
  target: string;
  /** keda: HPA do KEDA tạo từ ScaledObject. */
  managedBy: 'keda' | 'hpa';
  min: number;
  max: number;
  current: number;
  desired: number;
  lastScaleTime: string | null;
  metrics: { name: string; current: string | null; target: string | null }[];
}
export interface ScaledObjectView {
  namespace: string;
  name: string;
  target: string;
  min: number;
  max: number;
  pollingInterval: number;
  cooldownPeriod: number;
  ready: boolean;
  active: boolean;
  paused: boolean;
  lastActiveTime: string | null;
  triggers: { type: string; list: string | null; target: string | null }[];
}
export interface AutoscalingView {
  /** Cách Worker đang được co giãn: KEDA (ScaledObject), HPA theo CPU, hay cố định. */
  mode: 'keda' | 'hpa' | 'fixed';
  worker: { desired: number; ready: number; available: number } | null;
  scaledObjects: ScaledObjectView[];
  hpas: HpaView[];
}

function metricText(v: MetricValue | undefined): string | null {
  if (!v) return null;
  if (v.averageUtilization !== undefined) return `${v.averageUtilization}%`;
  return v.averageValue ?? v.value ?? null;
}

export function hpaView(h: KHpa): HpaView {
  const current = new Map(
    (h.status?.currentMetrics ?? []).map((m) => [m.resource?.name ?? m.external?.metric.name ?? m.type, m]),
  );
  return {
    namespace: h.metadata.namespace ?? '',
    name: h.metadata.name,
    target: `${h.spec.scaleTargetRef.kind}/${h.spec.scaleTargetRef.name}`,
    managedBy: h.metadata.labels?.['app.kubernetes.io/managed-by'] === 'keda-operator' || h.metadata.name.startsWith('keda-hpa-') ? 'keda' : 'hpa',
    min: h.spec.minReplicas ?? 1,
    max: h.spec.maxReplicas,
    current: h.status?.currentReplicas ?? 0,
    desired: h.status?.desiredReplicas ?? 0,
    lastScaleTime: h.status?.lastScaleTime ?? null,
    metrics: (h.spec.metrics ?? []).map((m) => {
      const name = m.resource?.name ?? m.external?.metric.name ?? m.type;
      const cur = current.get(name);
      return {
        name,
        current: metricText(cur?.resource?.current ?? cur?.external?.current),
        target: metricText(m.resource?.target ?? m.external?.target),
      };
    }),
  };
}

const conditionTrue = (conditions: Condition[] | undefined, type: string) =>
  conditions?.some((c) => c.type === type && c.status === 'True') ?? false;

export function scaledObjectView(s: KScaledObject): ScaledObjectView {
  return {
    namespace: s.metadata.namespace ?? '',
    name: s.metadata.name,
    target: s.spec.scaleTargetRef.name,
    min: s.spec.minReplicaCount ?? 0,
    max: s.spec.maxReplicaCount ?? 100,
    pollingInterval: s.spec.pollingInterval ?? 30,
    cooldownPeriod: s.spec.cooldownPeriod ?? 300,
    ready: conditionTrue(s.status?.conditions, 'Ready'),
    active: conditionTrue(s.status?.conditions, 'Active'),
    paused: conditionTrue(s.status?.conditions, 'Paused'),
    lastActiveTime: s.status?.lastActiveTime ?? null,
    triggers: (s.spec.triggers ?? []).map((t) => ({
      type: t.type,
      list: t.metadata?.['listName'] ?? null,
      target: t.metadata?.['listLength'] ?? t.metadata?.['value'] ?? null,
    })),
  };
}

export function autoscalingView(
  workerName: string,
  workloads: WorkloadView[],
  hpas: HpaView[],
  scaledObjects: ScaledObjectView[],
): AutoscalingView {
  const worker = workloads.find((w) => w.kind === 'Deployment' && w.name === workerName) ?? null;
  const target = `Deployment/${workerName}`;
  const mode = scaledObjects.some((s) => s.target === workerName)
    ? 'keda'
    : hpas.some((h) => h.target === target)
      ? 'hpa'
      : 'fixed';
  return {
    mode,
    worker: worker && { desired: worker.desired, ready: worker.ready, available: worker.available },
    scaledObjects,
    hpas,
  };
}

// --- Sự kiện Kubernetes --------------------------------------------------------------------------

const TITLES: Record<string, string> = {
  Scheduled: 'Đã xếp lịch Pod',
  Pulled: 'Đã có image',
  Created: 'Đã tạo container',
  Started: 'Container đã chạy',
  Killing: 'Dừng container',
  BackOff: 'Container lỗi, chờ khởi động lại',
  Unhealthy: 'Kiểm tra sức khoẻ thất bại',
  Failed: 'Container lỗi',
  FailedScheduling: 'Không xếp lịch được Pod',
  FailedCreate: 'Không tạo được Pod',
  FailedMount: 'Không gắn được volume',
  SuccessfulCreate: 'Đã tạo Pod',
  SuccessfulDelete: 'Đã xoá Pod',
  ScalingReplicaSet: 'Đổi số bản sao',
  SuccessfulRescale: 'Autoscaler đổi số bản sao',
  FailedGetExternalMetric: 'Autoscaler không đọc được metric',
  FailedGetResourceMetric: 'Autoscaler không đọc được metric CPU',
  FailedComputeMetricsReplicas: 'Autoscaler không tính được số bản sao',
  FailedAdmission: 'Gatekeeper từ chối tạo tài nguyên',
  DryrunViolation: 'Gatekeeper ghi nhận vi phạm (dry-run)',
  AuditViolation: 'Gatekeeper audit phát hiện vi phạm',
  KEDAScaleTargetActivated: 'KEDA kích hoạt Worker (từ 0)',
  KEDAScaleTargetDeactivated: 'KEDA thu Worker về 0',
  KEDAScalersStarted: 'KEDA bắt đầu theo dõi hàng đợi',
  KEDAScalerFailed: 'KEDA không đọc được hàng đợi',
  ScaledObjectReady: 'ScaledObject sẵn sàng',
  OOMKilling: 'Hết bộ nhớ (OOM)',
  Evicted: 'Pod bị đẩy ra khỏi node',
};

/** Lý do Normal đáng hiện (Warning luôn hiện). Pulled/Created/Scheduled bỏ qua để dòng sự kiện không bị nhiễu. */
const NORMAL_REASONS = new Set([
  'Started',
  'Killing',
  'SuccessfulCreate',
  'SuccessfulDelete',
  'ScalingReplicaSet',
  'SuccessfulRescale',
  'KEDAScaleTargetActivated',
  'KEDAScaleTargetDeactivated',
  'KEDAScalersStarted',
  'ScaledObjectReady',
]);

const eventTime = (e: KEvent) =>
  e.series?.lastObservedTime ?? e.lastTimestamp ?? e.eventTime ?? e.firstTimestamp ?? e.metadata.creationTimestamp ?? '';

/** Luật Gatekeeper trong thông báo: "...denied the request: [tên-luật] ..." hoặc "Constraint: tên-luật". */
export function gatekeeperRule(message: string, annotations?: Record<string, string>): string | undefined {
  return (
    annotations?.['constraint_name'] ??
    /\[([a-z0-9][a-z0-9.-]*)\]/.exec(message)?.[1] ??
    /Constraint:\s*([a-z0-9][a-z0-9.-]*)/i.exec(message)?.[1]
  );
}

export function kubeEventView(e: KEvent, workerName = 'grading-worker'): OpsEvent | null {
  const reason = e.reason ?? '';
  const warning = e.type === 'Warning';
  if (!warning && !NORMAL_REASONS.has(reason)) return null;
  const message = e.message ?? '';
  const ns = e.involvedObject?.namespace ?? e.metadata.namespace ?? '';
  const kind = e.involvedObject?.kind ?? '';
  const name = e.involvedObject?.name ?? '';
  let source: EventSource = 'kubernetes';
  if (message.includes('validation.gatekeeper.sh') || ns === 'gatekeeper-system' || /Violation|Admission/.test(reason)) {
    source = 'gatekeeper';
  } else if (
    kind === 'HorizontalPodAutoscaler' ||
    kind === 'ScaledObject' ||
    reason.startsWith('KEDA') ||
    (reason === 'ScalingReplicaSet' && name === workerName)
  ) {
    source = 'autoscaling';
  } else if (ns === 'vault') {
    source = 'vault';
  }
  const rule = source === 'gatekeeper' ? gatekeeperRule(message, e.metadata.annotations) : undefined;
  const level: EventLevel =
    reason === 'FailedAdmission' || reason === 'OOMKilling' || (reason === 'FailedCreate' && rule) ? 'error' : warning ? 'warning' : 'info';
  return {
    id: `k8s:${e.metadata.uid ?? `${ns}/${e.metadata.name}`}:${e.series?.count ?? e.count ?? 1}`,
    at: eventTime(e),
    source,
    level,
    title: TITLES[reason] ?? reason,
    detail: redact(message),
    namespace: ns,
    object: kind && name ? `${kind}/${name}` : undefined,
    ...(rule ? { rule } : {}),
    count: e.series?.count ?? e.count ?? 1,
  };
}

// --- Gatekeeper ----------------------------------------------------------------------------------

export interface ConstraintView {
  kind: string;
  name: string;
  enforcementAction: string;
  totalViolations: number;
  auditAt: string | null;
  violations: { namespace: string; name: string; message: string }[];
}

export function constraintView(c: KConstraint): ConstraintView {
  return {
    kind: c.kind,
    name: c.metadata.name,
    enforcementAction: c.spec?.enforcementAction ?? 'deny',
    totalViolations: c.status?.totalViolations ?? 0,
    auditAt: c.status?.auditTimestamp ?? null,
    violations: (c.status?.violations ?? []).slice(0, 10).map((v) => ({
      namespace: v.namespace ?? '',
      name: `${v.kind ?? ''}/${v.name ?? ''}`,
      message: redact(v.message ?? '', 300),
    })),
  };
}

// --- Vault audit log -----------------------------------------------------------------------------

export interface VaultAuditEntry {
  id: string;
  at: string;
  path: string;
  operation: string;
  /** encrypt | decrypt | login | other */
  kind: 'encrypt' | 'decrypt' | 'login' | 'other';
  ok: boolean;
  error: string | null;
  client: string | null;
}

/**
 * Đọc các dòng audit log (thiết bị `file` ra stdout) của Vault, chỉ lấy bản ghi `response` — có kết quả/lỗi.
 * Chỉ giữ trường cần cho trang admin (đường dẫn, thao tác, lỗi, tên hiển thị của client); token/accessor đã được Vault
 * HMAC và vẫn bị bỏ qua. Dòng có tiền tố thời gian của kubelet (`timestamps=true`) được chấp nhận.
 */
export function parseVaultAudit(text: string, transitMount = 'transit'): VaultAuditEntry[] {
  const out: VaultAuditEntry[] = [];
  for (const raw of text.split('\n')) {
    const start = raw.indexOf('{');
    if (start < 0) continue;
    let entry: {
      type?: string;
      time?: string;
      error?: string;
      auth?: { display_name?: string };
      request?: { id?: string; path?: string; operation?: string };
    };
    try {
      entry = JSON.parse(raw.slice(start)) as typeof entry;
    } catch {
      continue;
    }
    if (entry.type !== 'response' || !entry.request?.path) continue;
    const path = entry.request.path;
    const kind = path.startsWith(`${transitMount}/encrypt/`)
      ? 'encrypt'
      : path.startsWith(`${transitMount}/decrypt/`)
        ? 'decrypt'
        : /^auth\/[^/]+\/login$/.test(path)
          ? 'login'
          : 'other';
    if (kind === 'other' && path.startsWith('sys/')) continue; // health/seal-status của probe: không phải thao tác
    const error = entry.error ? redact(entry.error.replace(/\s+/g, ' '), 200) : null;
    out.push({
      id: `${entry.request.id ?? ''}:${entry.time ?? ''}`,
      at: entry.time ?? '',
      path,
      operation: entry.request.operation ?? '',
      kind,
      ok: !error,
      error,
      client: entry.auth?.display_name ? redact(entry.auth.display_name, 80) : null,
    });
  }
  return out;
}
