import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ROOM_CONFIG, buildConfigStorageKey } from '../config/mqttConfig'
import type { AlertRecord, TelemetryPoint } from '../types/mqtt'
import {
  evaluateRoomAcousticState,
  formatQuietWindowSummary,
  formatWibDateTime,
  formatWibTime,
  getQuietWindowSegments,
  loadStoredRoomConfig,
  mergeAlertRecord,
  mergeTelemetryPoint,
  parseAlertPayload,
  parseConfigMessageJson,
  parseStatusPayload,
  parseTelemetryPayload,
  saveStoredRoomConfig,
} from './telemetry'

describe('MQTT payload parsers', () => {
  it('parses online and LWT offline status payloads', () => {
    expect(parseStatusPayload('{"online":true,"ip":"192.168.1.42"}')).toEqual({
      online: true,
      ip: '192.168.1.42',
    })
    expect(parseStatusPayload('{"online":false}')).toEqual({ online: false })
    expect(parseStatusPayload('{"online":"yes"}')).toBeNull()
    expect(parseStatusPayload('not-json')).toBeNull()
  })

  it('parses valid telemetry payloads and rejects malformed payloads', () => {
    const valid = parseTelemetryPayload(
      '{"ts":1764950400,"db_avg":41.2,"db_peak":46.8,"quiet_hours":true,"buffered":false}',
    )
    expect(valid).toEqual({
      ts: 1764950400,
      db_avg: 41.2,
      db_peak: 46.8,
      quiet_hours: true,
      buffered: false,
    })
    expect(parseTelemetryPayload('{"ts":"1764950400"}')).toBeNull()

    const esp32MinuteTelemetry = parseTelemetryPayload(
      '{"db":43.2,"time":"22:35","quiet_active":true,"quiet_start":"22:30","quiet_end":"06:15","enabled":true,"threshold_db":65,"breach_duration_s":5}',
    )
    expect(esp32MinuteTelemetry).toMatchObject({
      db_avg: 43.2,
      db_peak: 43.2,
      quiet_hours: true,
      quiet_active: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      enabled: true,
      threshold_db: 65,
      breach_duration_s: 5,
      db: 43.2,
      time: '22:35',
      buffered: false,
    })

    const wibTelemetry = parseTelemetryPayload(
      '{"room":"kos_kamar_01","db":43.2,"enabled":true,"quiet_active":true,"quiet_start":"22:30","quiet_end":"06:15","threshold_db":65,"breach_duration_s":5,"time":"2026-12-13 23:30:15"}',
    )
    expect(wibTelemetry).not.toBeNull()
    expect(formatWibDateTime(wibTelemetry!.ts)).toBe('13 Dec, 23:30:15 WIB')
  })

  it('parses valid alert payloads including ESP32 WIB string timestamps and rejects malformed payloads', () => {
    const valid = parseAlertPayload(
      '{"ts":1764950412,"db_avg":68.5,"db_peak":74.1,"duration_s":4,"threshold_db":60.0,"buffered":false}',
    )
    expect(valid).toEqual({
      ts: 1764950412,
      db_avg: 68.5,
      db_peak: 74.1,
      duration_s: 4,
      threshold_db: 60.0,
      buffered: false,
    })

    const esp32StringTsAlert = parseAlertPayload(
      '{"room":"kos_kamar_01","ts":"2026-12-13 23:30:15","db_avg":71.2,"db_peak":78.4,"threshold_db":65,"duration_s":5,"buffered":false}',
    )
    expect(esp32StringTsAlert).toMatchObject({
      db_avg: 71.2,
      db_peak: 78.4,
      threshold_db: 65,
      duration_s: 5,
      buffered: false,
    })
    expect(formatWibDateTime(esp32StringTsAlert!.ts)).toBe('13 Dec, 23:30:15 WIB')

    const unsyncedAlert = parseAlertPayload(
      '{"room":"kos_kamar_01","ts":"unsynced","db_avg":71.2,"db_peak":78.4,"threshold_db":65,"duration_s":5,"buffered":false}',
    )
    expect(unsyncedAlert).not.toBeNull()
    expect(typeof unsyncedAlert!.ts).toBe('number')

    expect(parseAlertPayload('{"ts":1764950412,"db_avg":68.5}')).toBeNull()
    expect(
      parseAlertPayload(
        '{"ts":"not-a-date","db_avg":71.2,"db_peak":78.4,"threshold_db":65,"duration_s":5,"buffered":false}',
      ),
    ).toBeNull()
  })

  it('parses canonical, legacy, and partial config payloads and rejects empty/corrupt JSON', () => {
    expect(
      parseConfigMessageJson(
        '{"enabled":true,"quiet_start":"22:30","quiet_end":"06:15","threshold_db":65,"breach_duration_s":5}',
      ),
    ).toEqual({
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 65,
      breach_duration_s: 5,
    })

    // Legacy 4-field payload migrates start_hour/end_hour and defaults breach_duration_s to 3
    expect(
      parseConfigMessageJson('{"enabled":false,"start_hour":0,"end_hour":0,"threshold_db":55.55}'),
    ).toEqual({
      enabled: false,
      quiet_start: '00:00',
      quiet_end: '00:00',
      threshold_db: 55.6,
      breach_duration_s: 3,
    })

    // Partial update preserves previous config fields
    expect(
      parseConfigMessageJson('{"quiet_end":"06:45"}', {
        enabled: true,
        quiet_start: '22:30',
        quiet_end: '06:15',
        threshold_db: 65,
        breach_duration_s: 5,
      }),
    ).toEqual({
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:45',
      threshold_db: 65,
      breach_duration_s: 5,
    })

    expect(parseConfigMessageJson('{}')).toBeNull()
    expect(parseConfigMessageJson('{"enabled":"yes"}')).toBeNull()
    expect(parseConfigMessageJson('not-json')).toBeNull()
  })
})

describe('Room config storage and quiet window helpers', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('loads default config, migrates legacy localStorage cleanly, and persists round-trips', () => {
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(DEFAULT_ROOM_CONFIG)

    window.localStorage.setItem(buildConfigStorageKey('kos_kamar_01'), '{corrupt')
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(DEFAULT_ROOM_CONFIG)

    // Legacy start_hour / end_hour entry migrates cleanly in-place
    window.localStorage.setItem(
      buildConfigStorageKey('kos_kamar_01'),
      JSON.stringify({
        enabled: true,
        start_hour: 22,
        end_hour: 6,
        threshold_db: 62,
        breach_duration_s: 4,
      }),
    )
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual({
      enabled: true,
      quiet_start: '22:00',
      quiet_end: '06:00',
      threshold_db: 62,
      breach_duration_s: 4,
    })
    expect(
      JSON.parse(window.localStorage.getItem(buildConfigStorageKey('kos_kamar_01')) ?? '{}'),
    ).toEqual({
      enabled: true,
      quiet_start: '22:00',
      quiet_end: '06:00',
      threshold_db: 62,
      breach_duration_s: 4,
    })

    const custom = {
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 54.5,
      breach_duration_s: 8,
    }
    saveStoredRoomConfig('kos_kamar_01', custom)
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(custom)
  })

  it('formats HH:MM summaries and minute-accurate 24-hour horizon segments', () => {
    expect(
      formatQuietWindowSummary({
        enabled: true,
        quiet_start: '22:30',
        quiet_end: '06:15',
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('22:30 – 06:15')
    expect(
      formatQuietWindowSummary({
        enabled: true,
        quiet_start: '00:00',
        quiet_end: '00:00',
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('00:00 – 00:00 (Window disabled)')
    expect(
      formatQuietWindowSummary({
        enabled: false,
        quiet_start: '22:30',
        quiet_end: '06:15',
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('Disabled')

    // Overnight 22:30 -> 06:15 wraps into [0..375/1440] and [1350/1440..100%]
    const overnight = getQuietWindowSegments({
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 60,
      breach_duration_s: 3,
    })
    expect(overnight).toHaveLength(2)
    expect(overnight[0].leftPercent).toBe(0)
    expect(overnight[0].widthPercent).toBeCloseTo((375 / 1440) * 100)
    expect(overnight[1].leftPercent).toBeCloseTo((1350 / 1440) * 100)
    expect(overnight[1].widthPercent).toBeCloseTo((90 / 1440) * 100)

    // Same-day 14:05 -> 14:10
    const sameDay = getQuietWindowSegments({
      enabled: true,
      quiet_start: '14:05',
      quiet_end: '14:10',
      threshold_db: 60,
      breach_duration_s: 3,
    })
    expect(sameDay).toHaveLength(1)
    expect(sameDay[0].leftPercent).toBeCloseTo((845 / 1440) * 100)
    expect(sameDay[0].widthPercent).toBeCloseTo((5 / 1440) * 100)

    // Matching start and end disables quiet window
    expect(
      getQuietWindowSegments({
        enabled: true,
        quiet_start: '00:00',
        quiet_end: '00:00',
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toEqual([])

    // Disabled
    expect(
      getQuietWindowSegments({
        enabled: false,
        quiet_start: '22:30',
        quiet_end: '06:15',
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toEqual([])
  })
})

describe('WIB formatting and chronological merging', () => {
  it('formats epoch seconds in Asia/Jakarta (WIB) timezone', () => {
    // 1764950400 = 2025-12-05T16:00:00Z = 2025-12-05 23:00:00 WIB
    expect(formatWibTime(1764950400)).toBe('23:00:00 WIB')
    expect(formatWibDateTime(1764950400)).toBe('05 Dec, 23:00:00 WIB')
  })

  it('slots buffered telemetry packets into chronological order and deduplicates', () => {
    const liveOlder: TelemetryPoint = {
      id: '1',
      ts: 1000,
      db_avg: 39.0,
      db_peak: 42.0,
      quiet_hours: true,
      buffered: false,
      receivedAt: 1,
    }
    const liveNewer: TelemetryPoint = {
      id: '2',
      ts: 1010,
      db_avg: 41.2,
      db_peak: 45.0,
      quiet_hours: true,
      buffered: false,
      receivedAt: 2,
    }
    const bufferedCatchup: TelemetryPoint = {
      id: '3',
      ts: 1004,
      db_avg: 65.4,
      db_peak: 70.1,
      quiet_hours: true,
      buffered: true,
      receivedAt: 3,
    }

    let state = mergeTelemetryPoint([], liveOlder, 100).points
    state = mergeTelemetryPoint(state, liveNewer, 100).points
    const merged = mergeTelemetryPoint(state, bufferedCatchup, 100)

    expect(merged.added).toBe(true)
    expect(merged.points.map((p) => p.ts)).toEqual([1000, 1004, 1010])
    expect(merged.points[1].buffered).toBe(true)

    const duplicate = mergeTelemetryPoint(merged.points, bufferedCatchup, 100)
    expect(duplicate.added).toBe(false)
    expect(duplicate.points).toHaveLength(3)
  })

  it('caps telemetry history to rolling capacity', () => {
    let list: TelemetryPoint[] = []
    for (let i = 1; i <= 5; i++) {
      list = mergeTelemetryPoint(
        list,
        {
          id: `${i}`,
          ts: 1000 + i,
          db_avg: 40,
          db_peak: 44,
          quiet_hours: true,
          buffered: false,
          receivedAt: i,
        },
        3,
      ).points
    }
    expect(list.map((p) => p.ts)).toEqual([1003, 1004, 1005])
  })

  it('orders alerts reverse-chronologically and deduplicates', () => {
    const first: AlertRecord = {
      id: 'a1',
      ts: 1000,
      db_avg: 64.0,
      db_peak: 69.0,
      duration_s: 3,
      threshold_db: 60.0,
      buffered: true,
      receivedAt: 2,
    }
    const second: AlertRecord = {
      id: 'a2',
      ts: 1020,
      db_avg: 68.5,
      db_peak: 74.1,
      duration_s: 4,
      threshold_db: 60.0,
      buffered: false,
      receivedAt: 1,
    }

    const r1 = mergeAlertRecord([], first)
    const r2 = mergeAlertRecord(r1.alerts, second)
    expect(r2.alerts.map((a) => a.ts)).toEqual([1020, 1000])

    const dup = mergeAlertRecord(r2.alerts, first)
    expect(dup.added).toBe(false)
    expect(dup.alerts).toHaveLength(2)
  })
})

describe('Room acoustic classification', () => {
  it('distinguishes awaiting signal, quiet ambient, transient peak, and breach', () => {
    expect(evaluateRoomAcousticState(null, 60).state).toBe('unknown')

    expect(
      evaluateRoomAcousticState(
        {
          id: '1',
          ts: 1,
          db_avg: 40.5,
          db_peak: 44.2,
          quiet_hours: true,
          buffered: false,
          receivedAt: 1,
        },
        60,
      ),
    ).toMatchObject({ state: 'quiet', label: 'Quiet', hasTransientSpike: false })

    expect(
      evaluateRoomAcousticState(
        {
          id: '2',
          ts: 2,
          db_avg: 46.0,
          db_peak: 68.2,
          quiet_hours: true,
          buffered: false,
          receivedAt: 2,
        },
        60,
      ),
    ).toMatchObject({ state: 'quiet', label: 'Quiet', hasTransientSpike: true })

    expect(
      evaluateRoomAcousticState(
        {
          id: '3',
          ts: 3,
          db_avg: 64.5,
          db_peak: 71.0,
          quiet_hours: true,
          buffered: false,
          receivedAt: 3,
        },
        60,
      ),
    ).toMatchObject({ state: 'breach', label: 'Loud / Breach' })
  })
})
