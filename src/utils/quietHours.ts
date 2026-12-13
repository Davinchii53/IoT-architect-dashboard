import {
  DEFAULT_ROOM_CONFIG,
  MAX_BREACH_DURATION_S,
  MAX_THRESHOLD_DB,
  MIN_BREACH_DURATION_S,
  MIN_THRESHOLD_DB,
} from '../config/mqttConfig'
import type { RoomConfig } from '../types/mqtt'

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isValidHourInt(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value <= 23
}

/**
 * Validates strict 24-hour "HH:MM" strings ("00:00" through "23:59").
 */
export function isValidHHMM(value: string): boolean {
  return typeof value === 'string' && HHMM_REGEX.test(value)
}

/**
 * Normalizes a valid "HH:MM" string or legacy integer hour (0..23 -> "HH:00").
 * Falls back safely on invalid inputs without ever producing "NaN:NaN".
 */
export function normalizeTime(value: unknown, fallback: string): string {
  const safeFallback = isValidHHMM(fallback) ? fallback : '00:00'

  if (typeof value === 'string') {
    const trimmed = value.trim()
    return isValidHHMM(trimmed) ? trimmed : safeFallback
  }

  if (isValidHourInt(value)) {
    return `${String(value).padStart(2, '0')}:00`
  }

  return safeFallback
}

export function parseHHMM(
  value: string,
  fallback = '00:00',
): { hour: number; minute: number; formatted: string } {
  const formatted = normalizeTime(value, fallback)
  const [hh, mm] = formatted.split(':')
  return {
    hour: Number(hh),
    minute: Number(mm),
    formatted,
  }
}

export function buildHHMM(hour: number, minute: number): string {
  const safeHour = Number.isFinite(hour) ? Math.max(0, Math.min(23, Math.round(hour))) : 0
  const safeMinute = Number.isFinite(minute) ? Math.max(0, Math.min(59, Math.round(minute))) : 0
  return `${String(safeHour).padStart(2, '0')}:${String(safeMinute).padStart(2, '0')}`
}

export function timeToMinutes(value: string, fallback = '00:00'): number {
  const { hour, minute } = parseHHMM(value, fallback)
  return hour * 60 + minute
}

export function hasValidConfigField(raw: Record<string, unknown>): boolean {
  if (typeof raw.enabled === 'boolean') return true

  if (
    (typeof raw.quiet_start === 'string' && isValidHHMM(raw.quiet_start.trim())) ||
    isValidHourInt(raw.quiet_start)
  ) {
    return true
  }

  if (
    (typeof raw.quiet_end === 'string' && isValidHHMM(raw.quiet_end.trim())) ||
    isValidHourInt(raw.quiet_end)
  ) {
    return true
  }

  if (isValidHourInt(raw.start_hour) || isValidHourInt(raw.end_hour)) {
    return true
  }

  if (
    isFiniteNumber(raw.threshold_db) &&
    raw.threshold_db >= MIN_THRESHOLD_DB &&
    raw.threshold_db <= MAX_THRESHOLD_DB
  ) {
    return true
  }

  if (
    isFiniteNumber(raw.breach_duration_s) &&
    Number.isInteger(raw.breach_duration_s) &&
    raw.breach_duration_s >= MIN_BREACH_DURATION_S &&
    raw.breach_duration_s <= MAX_BREACH_DURATION_S
  ) {
    return true
  }

  return false
}

/**
 * Hydrates canonical RoomConfig from a raw object (MQTT /config, partial update, or legacy localStorage).
 * Prefers `quiet_start`/`quiet_end`, falls back to legacy `start_hour`/`end_hour`, and preserves
 * `prev` values for any omitted fields. Emits only the 5 canonical keys.
 */
export function parseConfigPayload(
  raw: Record<string, unknown>,
  prev: RoomConfig = DEFAULT_ROOM_CONFIG,
): RoomConfig {
  const prevEnabled =
    typeof prev.enabled === 'boolean' ? prev.enabled : DEFAULT_ROOM_CONFIG.enabled
  const prevStart = normalizeTime(prev.quiet_start, DEFAULT_ROOM_CONFIG.quiet_start)
  const prevEnd = normalizeTime(prev.quiet_end, DEFAULT_ROOM_CONFIG.quiet_end)
  const prevThreshold =
    isFiniteNumber(prev.threshold_db) &&
    prev.threshold_db >= MIN_THRESHOLD_DB &&
    prev.threshold_db <= MAX_THRESHOLD_DB
      ? Math.round(prev.threshold_db * 10) / 10
      : DEFAULT_ROOM_CONFIG.threshold_db
  const prevDuration =
    isFiniteNumber(prev.breach_duration_s) &&
    Number.isInteger(prev.breach_duration_s) &&
    prev.breach_duration_s >= MIN_BREACH_DURATION_S &&
    prev.breach_duration_s <= MAX_BREACH_DURATION_S
      ? prev.breach_duration_s
      : DEFAULT_ROOM_CONFIG.breach_duration_s

  const startFallback =
    raw.start_hour !== undefined ? normalizeTime(raw.start_hour, prevStart) : prevStart
  const quiet_start =
    raw.quiet_start !== undefined ? normalizeTime(raw.quiet_start, startFallback) : startFallback

  const endFallback =
    raw.end_hour !== undefined ? normalizeTime(raw.end_hour, prevEnd) : prevEnd
  const quiet_end =
    raw.quiet_end !== undefined ? normalizeTime(raw.quiet_end, endFallback) : endFallback

  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : prevEnabled

  const threshold_db =
    isFiniteNumber(raw.threshold_db) &&
    raw.threshold_db >= MIN_THRESHOLD_DB &&
    raw.threshold_db <= MAX_THRESHOLD_DB
      ? Math.round(raw.threshold_db * 10) / 10
      : prevThreshold

  const breach_duration_s =
    isFiniteNumber(raw.breach_duration_s) &&
    Number.isInteger(raw.breach_duration_s) &&
    raw.breach_duration_s >= MIN_BREACH_DURATION_S &&
    raw.breach_duration_s <= MAX_BREACH_DURATION_S
      ? raw.breach_duration_s
      : prevDuration

  return {
    enabled,
    quiet_start,
    quiet_end,
    threshold_db,
    breach_duration_s,
  }
}

export function toCanonicalRoomConfig(
  config: RoomConfig,
  fallback: RoomConfig = DEFAULT_ROOM_CONFIG,
): RoomConfig {
  const safeThreshold = isFiniteNumber(config.threshold_db)
    ? Math.round(
        Math.max(MIN_THRESHOLD_DB, Math.min(MAX_THRESHOLD_DB, config.threshold_db)) * 10,
      ) / 10
    : fallback.threshold_db
  const safeDuration = isFiniteNumber(config.breach_duration_s)
    ? Math.max(
        MIN_BREACH_DURATION_S,
        Math.min(MAX_BREACH_DURATION_S, Math.round(config.breach_duration_s)),
      )
    : fallback.breach_duration_s

  return {
    enabled: Boolean(config.enabled),
    quiet_start: normalizeTime(config.quiet_start, fallback.quiet_start),
    quiet_end: normalizeTime(config.quiet_end, fallback.quiet_end),
    threshold_db: safeThreshold,
    breach_duration_s: safeDuration,
  }
}

export function isSameRoomConfig(a: RoomConfig, b: RoomConfig): boolean {
  return (
    a.enabled === b.enabled &&
    a.quiet_start === b.quiet_start &&
    a.quiet_end === b.quiet_end &&
    a.threshold_db === b.threshold_db &&
    a.breach_duration_s === b.breach_duration_s
  )
}

export interface QuietWindowDescription {
  type: 'disabled-window' | 'overnight' | 'same-day'
  label: string
  detail: string
}

export function describeQuietWindow(
  quietStart: string,
  quietEnd: string,
): QuietWindowDescription {
  const start = normalizeTime(quietStart, DEFAULT_ROOM_CONFIG.quiet_start)
  const end = normalizeTime(quietEnd, DEFAULT_ROOM_CONFIG.quiet_end)
  const startMin = timeToMinutes(start)
  const endMin = timeToMinutes(end)

  if (startMin === endMin) {
    return {
      type: 'disabled-window',
      label: 'Quiet window disabled',
      detail: `Matching start and end (${start} – ${end}) disables the quiet window on the ESP32.`,
    }
  }

  if (startMin > endMin) {
    return {
      type: 'overnight',
      label: 'Overnight window',
      detail: `${start} – ${end} next day`,
    }
  }

  return {
    type: 'same-day',
    label: 'Same-day window',
    detail: `${start} – ${end} today`,
  }
}
