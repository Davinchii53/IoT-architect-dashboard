import type { RoomConfigPayload, RoomTopics } from '../types/mqtt'

export const DEFAULT_ROOM_ID = 'kos_kamar_01'
export const TOPIC_PREFIX = 'smartkos'

export const BROKER_WS_URL = 'ws://broker.emqx.io:8083/mqtt'
export const BROKER_WSS_URL = 'wss://broker.emqx.io:8084/mqtt'

export const DEFAULT_THRESHOLD_DB = 60.0
export const DEFAULT_QUIET_HOURS_ENABLED = true
export const DEFAULT_QUIET_START_HOUR = 22
export const DEFAULT_QUIET_END_HOUR = 6
export const MIN_THRESHOLD_DB = 30
export const MAX_THRESHOLD_DB = 100
export const THRESHOLD_STEP_DB = 0.5

export const SUSTAINED_BREACH_SECONDS = 3
export const DEFAULT_BREACH_DURATION_S = SUSTAINED_BREACH_SECONDS
export const MIN_BREACH_DURATION_S = 1
export const MAX_BREACH_DURATION_S = 30
export const ALERT_COOLDOWN_SECONDS = 10

export const DEFAULT_CHART_CAPACITY = 80
export const MAX_CHART_CAPACITY = 100
export const MIN_CHART_CAPACITY = 60
export const MAX_ALERT_HISTORY = 100

export const BASELINE_QUIET_RANGE = '36–42 dB'
export const BASELINE_SPEECH_RANGE = '57–65 dB'

export const DEFAULT_ROOM_CONFIG: RoomConfigPayload = {
  enabled: DEFAULT_QUIET_HOURS_ENABLED,
  start_hour: DEFAULT_QUIET_START_HOUR,
  end_hour: DEFAULT_QUIET_END_HOUR,
  threshold_db: DEFAULT_THRESHOLD_DB,
  breach_duration_s: DEFAULT_BREACH_DURATION_S,
}

export function buildConfigStorageKey(roomId: string = DEFAULT_ROOM_ID): string {
  return `smartkos_config_${roomId}`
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
