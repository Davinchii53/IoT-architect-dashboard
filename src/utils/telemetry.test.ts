import { describe, expect, it } from 'vitest'
import type { AlertRecord, TelemetryPoint } from '../types/mqtt'
import {
  evaluateRoomAcousticState,
  formatWibDateTime,
  formatWibTime,
  mergeAlertRecord,
  mergeTelemetryPoint,
  parseAlertPayload,
  parseStatusPayload,
  parseTelemetryPayload,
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
