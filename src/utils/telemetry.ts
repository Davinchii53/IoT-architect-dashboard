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
  RoomConfig,
  TelemetryPayload,
  TelemetryPoint,
} from '../types/mqtt'
import {
  hasValidConfigField,
  isValidHHMM,
  normalizeTime,
  parseConfigPayload,
  timeToMinutes,
  toCanonicalRoomConfig,
} from './quietHours'

export { parseConfigPayload }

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

export function parseTimestampSeconds(value: unknown): number | null {
  if (isFiniteNumber(value)) {
    return value
  }
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return null
  }

  const wibMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed)
  if (wibMatch) {
    const [, y, mo, d, h, mi, s] = wibMatch
    const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}+07:00`)
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const ms = Date.parse(trimmed)
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
  }

  if (
    trimmed.toLowerCase() === 'unsynced' ||
    /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(trimmed)
  ) {
    return Math.floor(Date.now() / 1000)
  }

  return null
}

export function parseTelemetryPayload(raw: string): TelemetryPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed)) {
    return null
  }

  // Timestamp: prefer `ts`, fall back to numeric or WIB/ISO `time`
  const ts =
    parsed.ts !== undefined
      ? parseTimestampSeconds(parsed.ts)
      : parseTimestampSeconds(parsed.time)
  if (ts === null) {
    return null
  }

  // Decibels: prefer `db_avg`/`db_peak`, fall back to `db`
  let dbAvg: number
  let dbPeak: number
  if (isFiniteNumber(parsed.db_avg) && isFiniteNumber(parsed.db_peak)) {
    dbAvg = parsed.db_avg
    dbPeak = parsed.db_peak
  } else if (isFiniteNumber(parsed.db)) {
    dbAvg = parsed.db
    dbPeak = isFiniteNumber(parsed.db_peak) ? parsed.db_peak : parsed.db
  } else {
    return null
  }

  // Quiet flag: support `quiet_hours` and/or `quiet_active`
  let quietHours: boolean
  if (parsed.quiet_active !== undefined) {
    if (typeof parsed.quiet_active !== 'boolean') return null
    if (parsed.quiet_hours !== undefined && typeof parsed.quiet_hours !== 'boolean') return null
    quietHours = typeof parsed.quiet_hours === 'boolean' ? parsed.quiet_hours : parsed.quiet_active
  } else if (typeof parsed.quiet_hours === 'boolean') {
    quietHours = parsed.quiet_hours
  } else {
    return null
  }

  // Buffered flag: required for legacy 5-field packets, defaults to false when new ESP32 fields are present
  let buffered: boolean
  if (parsed.buffered !== undefined) {
    if (typeof parsed.buffered !== 'boolean') return null
    buffered = parsed.buffered
  } else if (
    parsed.db !== undefined ||
    parsed.quiet_active !== undefined ||
    parsed.time !== undefined
  ) {
    buffered = false
  } else {
    return null
  }

  const result: TelemetryPayload = {
    ts,
    db_avg: dbAvg,
    db_peak: dbPeak,
    quiet_hours: quietHours,
    buffered,
  }

  if (isFiniteNumber(parsed.db)) result.db = parsed.db
  if (typeof parsed.time === 'string') result.time = parsed.time
  if (typeof parsed.quiet_active === 'boolean') result.quiet_active = parsed.quiet_active
  if (typeof parsed.quiet_start === 'string' && isValidHHMM(parsed.quiet_start.trim())) {
    result.quiet_start = parsed.quiet_start.trim()
  }
  if (typeof parsed.quiet_end === 'string' && isValidHHMM(parsed.quiet_end.trim())) {
    result.quiet_end = parsed.quiet_end.trim()
  }
  if (typeof parsed.enabled === 'boolean') result.enabled = parsed.enabled
  if (
    isFiniteNumber(parsed.threshold_db) &&
    parsed.threshold_db >= MIN_THRESHOLD_DB &&
    parsed.threshold_db <= MAX_THRESHOLD_DB
  ) {
    result.threshold_db = Math.round(parsed.threshold_db * 10) / 10
  }
  if (
    isFiniteNumber(parsed.breach_duration_s) &&
    Number.isInteger(parsed.breach_duration_s) &&
    parsed.breach_duration_s >= MIN_BREACH_DURATION_S &&
    parsed.breach_duration_s <= MAX_BREACH_DURATION_S
  ) {
    result.breach_duration_s = parsed.breach_duration_s
  }

  return result
}

export function parseAlertPayload(raw: string): AlertPayload | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed)) {
    return null
  }

  const ts = parseTimestampSeconds(parsed.ts !== undefined ? parsed.ts : parsed.time)
  if (ts === null) {
    return null
  }

  const dbAvg = isFiniteNumber(parsed.db_avg)
    ? parsed.db_avg
    : isFiniteNumber(parsed.db)
      ? parsed.db
      : null
  const dbPeak = isFiniteNumber(parsed.db_peak) ? parsed.db_peak : dbAvg
  const durationS = isFiniteNumber(parsed.duration_s)
    ? parsed.duration_s
    : isFiniteNumber(parsed.breach_duration_s)
      ? parsed.breach_duration_s
      : null

  if (
    dbAvg === null ||
    dbPeak === null ||
    durationS === null ||
    !isFiniteNumber(parsed.threshold_db)
  ) {
    return null
  }

  if (parsed.buffered !== undefined && typeof parsed.buffered !== 'boolean') {
    return null
  }

  return {
    ts,
    db_avg: dbAvg,
    db_peak: dbPeak,
    duration_s: durationS,
    threshold_db: parsed.threshold_db,
    buffered: parsed.buffered ?? false,
  }
}

export function parseConfigMessageJson(
  raw: string,
  prev: RoomConfig = DEFAULT_ROOM_CONFIG,
): RoomConfig | null {
  const parsed = parseMqttJson(raw)
  if (!isRecord(parsed) || !hasValidConfigField(parsed)) {
    return null
  }
  return parseConfigPayload(parsed, prev)
}

export function loadStoredRoomConfig(roomId: string): RoomConfig {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return { ...DEFAULT_ROOM_CONFIG }
    }
    const raw = window.localStorage.getItem(buildConfigStorageKey(roomId))
    if (!raw) {
      return { ...DEFAULT_ROOM_CONFIG }
    }
    const parsed = parseMqttJson(raw)
    if (!isRecord(parsed)) {
      return { ...DEFAULT_ROOM_CONFIG }
    }
    const migrated = parseConfigPayload(parsed, DEFAULT_ROOM_CONFIG)
    if (
      'start_hour' in parsed ||
      'end_hour' in parsed ||
      !isValidHHMM(String(parsed.quiet_start ?? '')) ||
      !isValidHHMM(String(parsed.quiet_end ?? ''))
    ) {
      saveStoredRoomConfig(roomId, migrated)
    }
    return migrated
  } catch {
    return { ...DEFAULT_ROOM_CONFIG }
  }
}

export function saveStoredRoomConfig(roomId: string, config: RoomConfig): void {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return
    }
    const canonical = toCanonicalRoomConfig(config)
    window.localStorage.setItem(buildConfigStorageKey(roomId), JSON.stringify(canonical))
  } catch {
    // Ignore storage quota / security errors
  }
}

export function formatQuietWindowSummary(config: RoomConfig): string {
  if (!config.enabled) {
    return 'Disabled'
  }
  const start = normalizeTime(config.quiet_start, DEFAULT_ROOM_CONFIG.quiet_start)
  const end = normalizeTime(config.quiet_end, DEFAULT_ROOM_CONFIG.quiet_end)
  if (start === end) {
    return `${start} – ${end} (Window disabled)`
  }
  return `${start} – ${end}`
}

export function getQuietWindowSegments(
  config: RoomConfig,
): Array<{ leftPercent: number; widthPercent: number }> {
  if (!config.enabled) {
    return []
  }
  const startMin = timeToMinutes(config.quiet_start, DEFAULT_ROOM_CONFIG.quiet_start)
  const endMin = timeToMinutes(config.quiet_end, DEFAULT_ROOM_CONFIG.quiet_end)
  if (startMin === endMin) {
    return []
  }
  if (startMin < endMin) {
    return [
      {
        leftPercent: (startMin / 1440) * 100,
        widthPercent: ((endMin - startMin) / 1440) * 100,
      },
    ]
  }
  const segments: Array<{ leftPercent: number; widthPercent: number }> = []
  if (endMin > 0) {
    segments.push({
      leftPercent: 0,
      widthPercent: (endMin / 1440) * 100,
    })
  }
  segments.push({
    leftPercent: (startMin / 1440) * 100,
    widthPercent: ((1440 - startMin) / 1440) * 100,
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
