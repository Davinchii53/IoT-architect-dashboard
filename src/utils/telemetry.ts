import { DEFAULT_THRESHOLD_DB, MAX_ALERT_HISTORY, MAX_CHART_CAPACITY } from '../config/mqttConfig'
import type {
  AlertPayload,
  AlertRecord,
  NodeStatusPayload,
  RoomAcousticEvaluation,
  TelemetryPayload,
  TelemetryPoint,
} from '../types/mqtt'

const wibTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const wibDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseMqttJson(raw: string): unknown | null {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

export function parseStatusPayload(raw: string): NodeStatusPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed) || typeof parsed.online !== 'boolean') {
    return null
  }
  const ip = typeof parsed.ip === 'string' && parsed.ip.trim().length > 0 ? parsed.ip.trim() : undefined
  return ip !== undefined ? { online: parsed.online, ip } : { online: parsed.online }
}

export function parseTelemetryPayload(raw: string): TelemetryPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed)) {
    return null
  }
  if (
    !isFiniteNumber(parsed.ts) ||
    !isFiniteNumber(parsed.db_avg) ||
    !isFiniteNumber(parsed.db_peak) ||
    typeof parsed.quiet_hours !== 'boolean' ||
    typeof parsed.buffered !== 'boolean'
  ) {
    return null
  }
  return {
    ts: parsed.ts,
    db_avg: parsed.db_avg,
    db_peak: parsed.db_peak,
    quiet_hours: parsed.quiet_hours,
    buffered: parsed.buffered,
  }
}

export function parseAlertPayload(raw: string): AlertPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed)) {
    return null
  }
  if (
    !isFiniteNumber(parsed.ts) ||
    !isFiniteNumber(parsed.db_avg) ||
    !isFiniteNumber(parsed.db_peak) ||
    !isFiniteNumber(parsed.duration_s) ||
    !isFiniteNumber(parsed.threshold_db) ||
    typeof parsed.buffered !== 'boolean'
  ) {
    return null
  }
  return {
    ts: parsed.ts,
    db_avg: parsed.db_avg,
    db_peak: parsed.db_peak,
    duration_s: parsed.duration_s,
    threshold_db: parsed.threshold_db,
    buffered: parsed.buffered,
  }
}

/**
 * ESP32 firmware emits Unix epoch seconds (e.g. 1764950400).
 * Supports millisecond timestamps if ever provided by normalizing values < 1e12.
 */
export function normalizeTimestampMs(ts: number): number {
  return ts < 1_000_000_000_000 ? ts * 1000 : ts
}

export function formatWibTime(ts: number): string {
  return `${wibTimeFormatter.format(new Date(normalizeTimestampMs(ts)))} WIB`
}

export function formatWibDateTime(ts: number): string {
  return `${wibDateTimeFormatter.format(new Date(normalizeTimestampMs(ts)))} WIB`
}

export function formatDb(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }
  return value.toFixed(1)
}

/**
 * Merges an incoming telemetry sample in ascending chronological order by `ts`.
 * Essential for the offline-buffering demo: when buffered readings flush after
 * reconnect, older timestamps slot cleanly before newer live readings.
 */
export function mergeTelemetryPoint(
  existing: TelemetryPoint[],
  incoming: TelemetryPoint,
  maxPoints: number = MAX_CHART_CAPACITY,
): { points: TelemetryPoint[]; added: boolean } {
  if (existing.some((item) => item.ts === incoming.ts)) {
    return { points: existing, added: false }
  }
  const next = [...existing, incoming].sort((a, b) => a.ts - b.ts)
  const trimmed = next.length > maxPoints ? next.slice(next.length - maxPoints) : next
  return { points: trimmed, added: true }
}

/**
 * Merges a breach alert in reverse-chronological order (newest first), deduplicating by (ts, duration_s).
 */
export function mergeAlertRecord(
  existing: AlertRecord[],
  incoming: AlertRecord,
  maxAlerts: number = MAX_ALERT_HISTORY,
): { alerts: AlertRecord[]; added: boolean } {
  if (existing.some((item) => item.ts === incoming.ts && item.duration_s === incoming.duration_s)) {
    return { alerts: existing, added: false }
  }
  const next = [incoming, ...existing].sort((a, b) => b.ts - a.ts)
  const trimmed = next.length > maxAlerts ? next.slice(0, maxAlerts) : next
  return { alerts: trimmed, added: true }
}

export function evaluateRoomAcousticState(
  latest: TelemetryPoint | null,
  thresholdDb: number = DEFAULT_THRESHOLD_DB,
): RoomAcousticEvaluation {
  if (!latest) {
    return {
      state: 'unknown',
      label: 'Awaiting Signal',
      detail: 'Waiting for 2s ESP32 telemetry packets on /telemetry.',
      hasTransientSpike: false,
    }
  }

  const avgOver = latest.db_avg >= thresholdDb
  const peakOver = latest.db_peak >= thresholdDb

  if (avgOver) {
    return {
      state: 'breach',
      label: 'Loud / Breach',
      detail: `Average noise (${latest.db_avg.toFixed(1)} dB) is at or above the ${thresholdDb.toFixed(1)} dB limit.`,
      hasTransientSpike: false,
    }
  }

  if (peakOver) {
    return {
      state: 'quiet',
      label: 'Quiet',
      detail: `Brief transient peak (${latest.db_peak.toFixed(1)} dB) ignored unless sustained 3+ seconds.`,
      hasTransientSpike: true,
    }
  }

  return {
    state: 'quiet',
    label: 'Quiet',
    detail: `Ambient level (${latest.db_avg.toFixed(1)} dB) is within the ${thresholdDb.toFixed(1)} dB quiet threshold.`,
    hasTransientSpike: false,
  }
}
