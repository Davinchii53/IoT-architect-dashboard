import type { MqttClient } from 'mqtt'
import { describe, expect, it, vi } from 'vitest'
import { connectSmartKosMqtt } from './mqttService'

class MockMqttEmitter {
  private listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  public connected = false
  public subscribe = vi.fn((_topic: string, _opts: unknown, cb?: (err: Error | null) => void) => {
    cb?.(null)
  })
  public publish = vi.fn(
    (_topic: string, _payload: string, _opts: unknown, cb?: (err?: Error) => void) => {
      cb?.()
    },
  )
  public end = vi.fn()

  on(event: string, listener: (...args: unknown[]) => void) {
    const current = this.listeners.get(event) ?? []
    current.push(listener)
    this.listeners.set(event, current)
    return this
  }

  emitEvent(event: string, ...args: unknown[]) {
    if (event === 'connect') this.connected = true
    if (event === 'close' || event === 'offline') this.connected = false
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args)
    }
  }
}

describe('connectSmartKosMqtt', () => {
  it('subscribes to wildcard topic and routes status, telemetry, alert, and config publish', async () => {
    const emitter = new MockMqttEmitter()
    const onBrokerStateChange = vi.fn()
    const onStatusMessage = vi.fn()
    const onTelemetryMessage = vi.fn()
    const onAlertMessage = vi.fn()
    const onConfigMessage = vi.fn()
    const onUnhandledPacket = vi.fn()

    const conn = connectSmartKosMqtt({
      brokerUrl: 'ws://broker.emqx.io:8083/mqtt',
      clientId: 'smartkos-dash-test123',
      roomId: 'kos_kamar_01',
      clientFactory: () => emitter as unknown as MqttClient,
      handlers: {
        onBrokerStateChange,
        onStatusMessage,
        onTelemetryMessage,
        onAlertMessage,
        onConfigMessage,
        onUnhandledPacket,
      },
    })

    expect(onBrokerStateChange).toHaveBeenCalledWith('connecting', null)

    emitter.emitEvent('connect')
    expect(onBrokerStateChange).toHaveBeenCalledWith('connected', null)
    expect(emitter.subscribe).toHaveBeenCalledWith(
      'smartkos/kos_kamar_01/#',
      { qos: 1 },
      expect.any(Function),
    )

    emitter.emitEvent(
      'message',
      'smartkos/kos_kamar_01/status',
      Buffer.from('{"online":true,"ip":"192.168.1.50"}'),
    )
    expect(onStatusMessage).toHaveBeenCalledWith({ online: true, ip: '192.168.1.50' })

    emitter.emitEvent(
      'message',
      'smartkos/kos_kamar_01/telemetry',
      Buffer.from(
        '{"ts":1764950400,"db_avg":41.2,"db_peak":46.8,"quiet_hours":true,"buffered":false}',
      ),
    )
    expect(onTelemetryMessage).toHaveBeenCalledWith({
      ts: 1764950400,
      db_avg: 41.2,
      db_peak: 46.8,
      quiet_hours: true,
      buffered: false,
    })

    emitter.emitEvent(
      'message',
      'smartkos/kos_kamar_01/alert',
      Buffer.from(
        '{"ts":1764950412,"db_avg":68.5,"db_peak":74.1,"duration_s":4,"threshold_db":60.0,"buffered":true}',
      ),
    )
    expect(onAlertMessage).toHaveBeenCalledWith({
      ts: 1764950412,
      db_avg: 68.5,
      db_peak: 74.1,
      duration_s: 4,
      threshold_db: 60.0,
      buffered: true,
    })

    emitter.emitEvent(
      'message',
      'smartkos/kos_kamar_01/config',
      Buffer.from(
        '{"enabled":true,"quiet_start":"21:15","quiet_end":"05:45","threshold_db":55.5,"breach_duration_s":7}',
      ),
    )
    expect(onConfigMessage).toHaveBeenCalledWith({
      enabled: true,
      quiet_start: '21:15',
      quiet_end: '05:45',
      threshold_db: 55.5,
      breach_duration_s: 7,
    })

    emitter.emitEvent('message', 'smartkos/kos_kamar_01/config', Buffer.from('{}'))
    expect(onUnhandledPacket).toHaveBeenCalledWith(
      'smartkos/kos_kamar_01/config',
      'Invalid /config JSON payload',
    )

    emitter.emitEvent('message', 'smartkos/kos_kamar_01/telemetry', Buffer.from('{bad'))
    expect(onUnhandledPacket).toHaveBeenCalledWith(
      'smartkos/kos_kamar_01/telemetry',
      'Invalid /telemetry JSON payload',
    )

    await conn.publishConfig({
      enabled: true,
      quiet_start: '22:30',
      quiet_end: '06:15',
      threshold_db: 58.0,
      breach_duration_s: 5,
    })
    expect(emitter.publish).toHaveBeenCalledWith(
      'smartkos/kos_kamar_01/config',
      JSON.stringify({
        enabled: true,
        quiet_start: '22:30',
        quiet_end: '06:15',
        threshold_db: 58,
        breach_duration_s: 5,
      }),
      { qos: 1, retain: true },
      expect.any(Function),
    )

    conn.disconnect()
    expect(emitter.end).toHaveBeenCalledWith(true)
  })
})
