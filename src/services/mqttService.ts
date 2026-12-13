import mqtt, { type IClientOptions, type MqttClient } from 'mqtt'
import { DEFAULT_ROOM_CONFIG, buildRoomTopics } from '../config/mqttConfig'
import type {
  AlertPayload,
  BrokerConnectionState,
  NodeStatusPayload,
  RoomConfigPayload,
  RoomTopics,
  TelemetryPayload,
} from '../types/mqtt'
import { toCanonicalRoomConfig } from '../utils/quietHours'
import {
  parseAlertPayload,
  parseConfigMessageJson,
  parseStatusPayload,
  parseTelemetryPayload,
} from '../utils/telemetry'

export interface SmartKosMqttHandlers {
  onBrokerStateChange: (state: BrokerConnectionState, errorMessage?: string | null) => void
  onStatusMessage: (payload: NodeStatusPayload) => void
  onTelemetryMessage: (payload: TelemetryPayload) => void
  onAlertMessage: (payload: AlertPayload) => void
  onConfigMessage?: (payload: RoomConfigPayload) => void
  onUnhandledPacket?: (topic: string, reason: string) => void
}

export interface SmartKosMqttConnection {
  readonly clientId: string
  readonly brokerUrl: string
  readonly topics: RoomTopics
  publishConfig: (config: RoomConfigPayload) => Promise<void>
  disconnect: () => void
}

export interface ConnectSmartKosOptions {
  brokerUrl: string
  clientId: string
  roomId: string
  handlers: SmartKosMqttHandlers
  getCurrentConfig?: () => RoomConfigPayload
  clientFactory?: (url: string, options: IClientOptions) => MqttClient
}

/**
 * Creates and manages a single MQTT-over-WebSocket session for a Smart Kos room.
 * Encapsulates topic routing and exposes `publishConfig` so bidirectional
 * `smartkos/<roomId>/config` publishing can be wired in without touching UI code.
 */
export function connectSmartKosMqtt({
  brokerUrl,
  clientId,
  roomId,
  handlers,
  getCurrentConfig,
  clientFactory,
}: ConnectSmartKosOptions): SmartKosMqttConnection {
  const topics = buildRoomTopics(roomId)
  const connectFn = clientFactory ?? mqtt.connect

  handlers.onBrokerStateChange('connecting', null)

  const client = connectFn(brokerUrl, {
    clientId,
    clean: true,
    reconnectPeriod: 3000,
    connectTimeout: 10000,
    keepalive: 30,
  })

  let disposed = false

  const subscribeRoom = () => {
    client.subscribe(topics.wildcard, { qos: 1 }, (err) => {
      if (disposed) return
      if (err) {
        handlers.onBrokerStateChange('error', `Subscription failed: ${err.message}`)
      }
    })
  }

  client.on('connect', () => {
    if (disposed) return
    handlers.onBrokerStateChange('connected', null)
    subscribeRoom()
  })

  client.on('reconnect', () => {
    if (disposed) return
    handlers.onBrokerStateChange('reconnecting', null)
  })

  client.on('offline', () => {
    if (disposed) return
    handlers.onBrokerStateChange('disconnected', 'Network or broker offline')
  })

  client.on('close', () => {
    if (disposed) return
    handlers.onBrokerStateChange('disconnected', null)
  })

  client.on('error', (err) => {
    if (disposed) return
    handlers.onBrokerStateChange('error', err.message || 'MQTT client error')
  })

  client.on('message', (topic, messageBuffer) => {
    if (disposed) return
    const raw = messageBuffer.toString()

    if (topic === topics.status) {
      const parsed = parseStatusPayload(raw)
      if (parsed) {
        handlers.onStatusMessage(parsed)
      } else {
        handlers.onUnhandledPacket?.(topic, 'Invalid /status JSON payload')
      }
      return
    }

    if (topic === topics.telemetry) {
      const parsed = parseTelemetryPayload(raw)
      if (parsed) {
        handlers.onTelemetryMessage(parsed)
      } else {
        handlers.onUnhandledPacket?.(topic, 'Invalid /telemetry JSON payload')
      }
      return
    }

    if (topic === topics.alert) {
      const parsed = parseAlertPayload(raw)
      if (parsed) {
        handlers.onAlertMessage(parsed)
      } else {
        handlers.onUnhandledPacket?.(topic, 'Invalid /alert JSON payload')
      }
      return
    }

    if (topic === topics.config) {
      const parsed = parseConfigMessageJson(raw, getCurrentConfig?.() ?? DEFAULT_ROOM_CONFIG)
      if (parsed) {
        handlers.onConfigMessage?.(parsed)
      } else {
        handlers.onUnhandledPacket?.(topic, 'Invalid /config JSON payload')
      }
      return
    }
  })

  return {
    clientId,
    brokerUrl,
    topics,
    publishConfig: (config: RoomConfigPayload) =>
      new Promise<void>((resolve, reject) => {
        if (disposed || !client.connected) {
          reject(new Error('Cannot publish config while MQTT broker is disconnected'))
          return
        }
        const canonical = toCanonicalRoomConfig(config, getCurrentConfig?.() ?? DEFAULT_ROOM_CONFIG)
        client.publish(topics.config, JSON.stringify(canonical), { qos: 1, retain: true }, (err) => {
          if (err) {
            reject(err)
          } else {
            resolve()
          }
        })
      }),
    disconnect: () => {
      disposed = true
      client.end(true)
    },
  }
}
