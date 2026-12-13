import { describe, expect, it } from 'vitest'
import { DEFAULT_ROOM_CONFIG } from '../config/mqttConfig'
import type { RoomConfig } from '../types/mqtt'
import {
  buildHHMM,
  describeQuietWindow,
  isValidHHMM,
  normalizeTime,
  parseConfigPayload,
  timeToMinutes,
  toCanonicalRoomConfig,
} from './quietHours'

describe('quietHours helpers', () => {
  it('validates strict 24-hour HH:MM format', () => {
    expect(isValidHHMM('00:00')).toBe(true)
    expect(isValidHHMM('22:30')).toBe(true)
    expect(isValidHHMM('23:59')).toBe(true)

    expect(isValidHHMM('24:00')).toBe(false)
    expect(isValidHHMM('22:60')).toBe(false)
    expect(isValidHHMM('9:00')).toBe(false)
    expect(isValidHHMM('NaN:NaN')).toBe(false)
    expect(isValidHHMM('')).toBe(false)
  })

  it('normalizes HH:MM strings, legacy integer hours, and invalid inputs safely', () => {
    expect(normalizeTime('22:30', '22:00')).toBe('22:30')
    expect(normalizeTime(' 06:15 ', '06:00')).toBe('06:15')
    expect(normalizeTime(22, '00:00')).toBe('22:00')
    expect(normalizeTime(0, '22:00')).toBe('00:00')
    expect(normalizeTime(6, '00:00')).toBe('06:00')

    expect(normalizeTime(24, '22:00')).toBe('22:00')
    expect(normalizeTime(-1, '06:00')).toBe('06:00')
    expect(normalizeTime(22.5, '22:00')).toBe('22:00')
    expect(normalizeTime('bad', '22:00')).toBe('22:00')
    expect(normalizeTime(null, '06:15')).toBe('06:15')
    expect(normalizeTime(Number.NaN, '06:15')).toBe('06:15')
    expect(normalizeTime(undefined, 'invalid-fallback')).toBe('00:00')
  })

  it('builds HH:MM and converts to minutes', () => {
    expect(buildHHMM(22, 30)).toBe('22:30')
    expect(buildHHMM(6, 5)).toBe('06:05')
    expect(timeToMinutes('00:00')).toBe(0)
    expect(timeToMinutes('14:05')).toBe(845)
    expect(timeToMinutes('23:59')).toBe(1439)
  })

  it('hydrates canonical config, falls back to legacy start_hour/end_hour, and preserves prev fields', () => {
    const prev: RoomConfig = {
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 65,
      breach_duration_s: 5,
    }

    // Partial update from external Telegram/MQTTX client
    const partial = parseConfigPayload({ quiet_end: '06:45' }, prev)
    expect(partial).toEqual({
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:45',
      threshold_db: 65,
      breach_duration_s: 5,
    })

    // Legacy payload migration omits start_hour / end_hour
    const legacy = parseConfigPayload(
      {
        enabled: false,
        start_hour: 21,
        end_hour: 5,
        threshold_db: 58.5,
      },
      DEFAULT_ROOM_CONFIG,
    )
    expect(legacy).toEqual({
      enabled: false,
      quiet_start: '21:00',
      quiet_end: '05:00',
      threshold_db: 58.5,
      breach_duration_s: 3,
    })
    expect('start_hour' in legacy).toBe(false)
    expect('end_hour' in legacy).toBe(false)

    // Canonical keys take priority over legacy keys if both are present
    const mixed = parseConfigPayload(
      {
        quiet_start: '22:45',
        quiet_end: '06:30',
        start_hour: 20,
        end_hour: 7,
      },
      prev,
    )
    expect(mixed.quiet_start).toBe('22:45')
    expect(mixed.quiet_end).toBe('06:30')
  })

  it('strips extra keys in toCanonicalRoomConfig', () => {
    const dirty = {
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 65,
      breach_duration_s: 5,
      start_hour: 22,
      end_hour: 6,
    } as unknown as RoomConfig

    const canonical = toCanonicalRoomConfig(dirty)
    expect(Object.keys(canonical).sort()).toEqual([
      'breach_duration_s',
      'enabled',
      'quiet_end',
      'quiet_start',
      'threshold_db',
    ])
  })

  it('describes overnight, same-day, and matching-disabled quiet windows', () => {
    expect(describeQuietWindow('22:30', '06:15')).toEqual({
      type: 'overnight',
      label: 'Overnight window',
      detail: '22:30 – 06:15 next day',
    })

    expect(describeQuietWindow('14:05', '14:10')).toEqual({
      type: 'same-day',
      label: 'Same-day window',
      detail: '14:05 – 14:10 today',
    })

    expect(describeQuietWindow('00:00', '00:00')).toMatchObject({
      type: 'disabled-window',
      label: 'Quiet window disabled',
    })
  })
})
