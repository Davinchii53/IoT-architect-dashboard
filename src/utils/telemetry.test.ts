import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ROOM_CONFIG, buildConfigStorageKey } from '../config/mqttConfig'
import type { AlertRecord, TelemetryPoint } from '../types/mqtt'
import {
  evaluateRoomAcousticState,
  formatHourLabel,
  formatQuietWindowSummary,
  formatWibDateTime,
  formatWibTime,
  getQuietWindowSegments,
  loadStoredRoomConfig,
  mergeAlertRecord,
  mergeTelemetryPoint,
  parseAlertPayload,
  parseConfigPayload,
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
  })

  it('parses valid alert payloads and rejects malformed payloads', () => {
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
    expect(parseAlertPayload('{"ts":1764950412,"db_avg":68.5}')).toBeNull()
  })

  it('parses valid config payloads and rejects invalid hours, thresholds, durations, or types', () => {
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60.0,"breach_duration_s":3}',
      ),
    ).toEqual({
      enabled: true,
      start_hour: 22,
      end_hour: 6,
      threshold_db: 60,
      breach_duration_s: 3,
    })

    // Legacy 4-field payload defaults breach_duration_s to 3
    expect(
      parseConfigPayload('{"enabled":false,"start_hour":0,"end_hour":0,"threshold_db":55.55}'),
    ).toEqual({
      enabled: false,
      start_hour: 0,
      end_hour: 0,
      threshold_db: 55.6,
      breach_duration_s: 3,
    })

    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":1}',
      ),
    ).toEqual({
      enabled: true,
      start_hour: 22,
      end_hour: 6,
      threshold_db: 60,
      breach_duration_s: 1,
    })

    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":30}',
      ),
    ).toEqual({
      enabled: true,
      start_hour: 22,
      end_hour: 6,
      threshold_db: 60,
      breach_duration_s: 30,
    })

    expect(
      parseConfigPayload(
        '{"enabled":"yes","start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":3}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":24,"end_hour":6,"threshold_db":60,"breach_duration_s":3}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22.5,"end_hour":6,"threshold_db":60,"breach_duration_s":3}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":25,"breach_duration_s":3}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":105,"breach_duration_s":3}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":0}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":31}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":2.5}',
      ),
    ).toBeNull()
    expect(
      parseConfigPayload(
        '{"enabled":true,"start_hour":22,"end_hour":6,"threshold_db":60,"breach_duration_s":"3"}',
      ),
    ).toBeNull()
    expect(parseConfigPayload('not-json')).toBeNull()
  })
})

describe('Room config storage and quiet window helpers', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('loads default config when empty or corrupt and persists round-trips', () => {
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(DEFAULT_ROOM_CONFIG)

    window.localStorage.setItem(buildConfigStorageKey('kos_kamar_01'), '{corrupt')
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(DEFAULT_ROOM_CONFIG)

    const custom = {
      enabled: true,
      start_hour: 0,
      end_hour: 0,
      threshold_db: 54.5,
      breach_duration_s: 8,
    }
    saveStoredRoomConfig('kos_kamar_01', custom)
    expect(loadStoredRoomConfig('kos_kamar_01')).toEqual(custom)
  })

  it('formats hours, summaries, and 24-hour horizon segments', () => {
    expect(formatHourLabel(0)).toBe('00:00')
    expect(formatHourLabel(22)).toBe('22:00')

    expect(
      formatQuietWindowSummary({
        enabled: true,
        start_hour: 22,
        end_hour: 6,
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('22:00 – 06:00')
    expect(
      formatQuietWindowSummary({
        enabled: true,
        start_hour: 0,
        end_hour: 0,
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('24/7 (Always On)')
    expect(
      formatQuietWindowSummary({
        enabled: false,
        start_hour: 22,
        end_hour: 6,
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toBe('Disabled')

    // Overnight 22 -> 6 wraps into [0..25%] and [91.66%..100%]
    const overnight = getQuietWindowSegments({
      enabled: true,
      start_hour: 22,
      end_hour: 6,
      threshold_db: 60,
      breach_duration_s: 3,
    })
    expect(overnight).toHaveLength(2)
    expect(overnight[0]).toEqual({ leftPercent: 0, widthPercent: 25 })
    expect(overnight[1].leftPercent).toBeCloseTo((22 / 24) * 100)
    expect(overnight[1].widthPercent).toBeCloseTo((2 / 24) * 100)

    // Daytime 9 -> 17
    expect(
      getQuietWindowSegments({
        enabled: true,
        start_hour: 9,
        end_hour: 17,
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toEqual([{ leftPercent: 37.5, widthPercent: (8 / 24) * 100 }])

    // 24/7 mode
    expect(
      getQuietWindowSegments({
        enabled: true,
        start_hour: 0,
        end_hour: 0,
        threshold_db: 60,
        breach_duration_s: 3,
      }),
    ).toEqual([{ leftPercent: 0, widthPercent: 100 }])

    // Disabled
    expect(
      getQuietWindowSegments({
        enabled: false,
        start_hour: 22,
        end_hour: 6,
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
