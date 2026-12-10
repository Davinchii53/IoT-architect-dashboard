import type { RoomConfigPayload, RoomTopics } from '../types/mqtt'

export const DEFAULT_ROOM_ID = 'kos_kamar_01'
export const TOPIC_PREFIX = 'smartkos'

export const BROKER_WS_URL = 'ws://broker.emqx.io:8083/mqtt'
export const BROKER_WSS_URL = 'wss://broker.emqx.io:8084/mqtt'

export const DEFAULT_THRESHOLD_DB = 60.0
export const SUSTAINED_BREACH_SECONDS = 3
export const ALERT_COOLDOWN_SECONDS = 10

export const DEFAULT_CHART_CAPACITY = 80
export const MAX_CHART_CAPACITY = 100
export const MIN_CHART_CAPACITY = 60
export const MAX_ALERT_HISTORY = 100

export const BASELINE_QUIET_RANGE = '36–42 dB'
export const BASELINE_SPEECH_RANGE = '57–65 dB'

export const DEFAULT_CONFIG_DRAFT: RoomConfigPayload = {
  threshold_db: DEFAULT_THRESHOLD_DB,
  min_duration_s: SUSTAINED_BREACH_SECONDS,
  cooldown_s: ALERT_COOLDOWN_SECONDS,
  quiet_hours_start: '22:00',
  quiet_hours_end: '06:00',
}

export function buildRoomTopics(roomId: string = DEFAULT_ROOM_ID): RoomTopics {
  const base = `${TOPIC_PREFIX}/${roomId}`
  return {
    roomId,
    wildcard: `${base}/#`,
    status: `${base}/status`,
    telemetry: `${base}/telemetry`,
    alert: `${base}/alert`,
    config: `${base}/config`,
  }
}

export function resolveBrokerUrl(protocol?: string): string {
  const envUrl = import.meta.env.VITE_MQTT_URL
  if (typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return envUrl.trim()
  }
  const activeProtocol =
    protocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:')
  return activeProtocol === 'https:' ? BROKER_WSS_URL : BROKER_WS_URL
}

export function createClientId(prefix = 'smartkos-dash'): string {
  const randomPart = Math.random().toString(36).slice(2, 8)
  const timePart = Date.now().toString(36).slice(-4)
  return `${prefix}-${randomPart}${timePart}`
}
