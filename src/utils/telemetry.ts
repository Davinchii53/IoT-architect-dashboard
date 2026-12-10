import {
  DEFAULT_BREACH_DURATION_S,
  DEFAULT_ROOM_CONFIG,
  DEFAULT_THRESHOLD_DB,
  MAX_ALERT_HISTORY,
  MAX_BREACH_DURATION_S,
  MAX_CHART_CAPACITY,
  MAX_THRESHOLD_DB,
  MIN_BREACH_DURATION_S,
  MIN_THRESHOLD_DB,
  buildConfigStorageKey,
} from '../config/mqttConfig'
import type {
  AlertPayload,
  AlertRecord,
  NodeStatusPayload,
  RoomAcousticEvaluation,
  RoomConfigPayload,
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

export function parseConfigPayload(raw: string): RoomConfigPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed)) {
    return null
  }
  if (
    typeof parsed.enabled !== 'boolean' ||
    !isFiniteNumber(parsed.start_hour) ||
    !Number.isInteger(parsed.start_hour) ||
    parsed.start_hour < 0 ||
    parsed.start_hour > 23 ||
    !isFiniteNumber(parsed.end_hour) ||
    !Number.isInteger(parsed.end_hour) ||
    parsed.end_hour < 0 ||
    parsed.end_hour > 23 ||
    !isFiniteNumber(parsed.threshold_db) ||
    parsed.threshold_db < MIN_THRESHOLD_DB ||
    parsed.threshold_db > MAX_THRESHOLD_DB
  ) {
    return null
  }

  let breachDurationS = DEFAULT_BREACH_DURATION_S
  if (parsed.breach_duration_s !== undefined) {
    if (
      !isFiniteNumber(parsed.breach_duration_s) ||
      !Number.isInteger(parsed.breach_duration_s) ||
      parsed.breach_duration_s < MIN_BREACH_DURATION_S ||
      parsed.breach_duration_s > MAX_BREACH_DURATION_S
    ) {
      return null
    }
    breachDurationS = parsed.breach_duration_s
  }

  return {
    enabled: parsed.enabled,
    start_hour: parsed.start_hour,
    end_hour: parsed.end_hour,
    threshold_db: Math.round(parsed.threshold_db * 10) / 10,
    breach_duration_s: breachDurationS,
  }
}

export function loadStoredRoomConfig(roomId: string): RoomConfigPayload {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return { ...DEFAULT_ROOM_CONFIG }
    }
    const raw = window.localStorage.getItem(buildConfigStorageKey(roomId))
    if (!raw) {
      return { ...DEFAULT_ROOM_CONFIG }
    }
    return parseConfigPayload(raw) ?? { ...DEFAULT_ROOM_CONFIG }
  } catch {
    return { ...DEFAULT_ROOM_CONFIG }
  }
}

export function saveStoredRoomConfig(roomId: string, config: RoomConfigPayload): void {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return
    }
    window.localStorage.setItem(buildConfigStorageKey(roomId), JSON.stringify(config))
  } catch {
    // Ignore storage quota / security errors
  }
}

export function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

export function is24x7QuietHours(config: RoomConfigPayload): boolean {
  return config.enabled && config.start_hour === config.end_hour
}

export function formatQuietWindowSummary(config: RoomConfigPayload): string {
  if (!config.enabled) {
    return 'Disabled'
  }
  if (config.start_hour === config.end_hour) {
    return '24/7 (Always On)'
  }
  return `${formatHourLabel(config.start_hour)} – ${formatHourLabel(config.end_hour)}`
}

export function getQuietWindowSegments(
  config: RoomConfigPayload,
): Array<{ leftPercent: number; widthPercent: number }> {
  if (!config.enabled) {
    return []
  }
  if (config.start_hour === config.end_hour) {
    return [{ leftPercent: 0, widthPercent: 100 }]
  }
  if (config.start_hour < config.end_hour) {
    return [
      {
        leftPercent: (config.start_hour / 24) * 100,
        widthPercent: ((config.end_hour - config.start_hour) / 24) * 100,
      },
    ]
  }
  const segments: Array<{ leftPercent: number; widthPercent: number }> = []
  if (config.end_hour > 0) {
    segments.push({
      leftPercent: 0,
      widthPercent: (config.end_hour / 24) * 100,
    })
  }
  segments.push({
    leftPercent: (config.start_hour / 24) * 100,
    widthPercent: ((24 - config.start_hour) / 24) * 100,
  })
  return segments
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
  breachDurationS: number = DEFAULT_BREACH_DURATION_S,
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
      detail: `Brief transient peak (${latest.db_peak.toFixed(1)} dB) ignored unless sustained ${breachDurationS}+ second${breachDurationS === 1 ? '' : 's'}.`,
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
