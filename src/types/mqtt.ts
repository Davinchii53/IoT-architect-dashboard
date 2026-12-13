export type BrokerConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error'

export interface RoomTopics {
  readonly roomId: string
  readonly wildcard: string
  readonly status: string
  readonly telemetry: string
  readonly alert: string
  readonly config: string
}

export interface NodeStatusPayload {
  online: boolean
  ip?: string
}

export interface NodeStatusState {
  online: boolean | null
  ip: string | null
  lastUpdatedAt: number | null
}

export interface TelemetryPayload {
  ts: number
  db_avg: number
  db_peak: number
  quiet_hours: boolean
  buffered: boolean
  db?: number
  time?: string
  quiet_active?: boolean
  quiet_start?: string
  quiet_end?: string
  enabled?: boolean
  threshold_db?: number
  breach_duration_s?: number
}

export interface TelemetryPoint extends TelemetryPayload {
  id: string
  receivedAt: number
}

export interface AlertPayload {
  ts: number
  db_avg: number
  db_peak: number
  duration_s: number
  threshold_db: number
  buffered: boolean
}

export interface AlertRecord extends AlertPayload {
  id: string
  receivedAt: number
}

/**
 * Bidirectional config contract for `smartkos/<roomId>/config` (retained JSON).
 * Synchronized between the dashboard (localStorage + UI), ESP32 NVS flash, and Telegram bridge.
 */
export interface RoomConfig {
  enabled: boolean
  quiet_start: string
  quiet_end: string
  threshold_db: number
  breach_duration_s: number
}

export type RoomConfigPayload = RoomConfig

export type RoomAcousticState = 'quiet' | 'breach' | 'unknown'

export interface RoomAcousticEvaluation {
  state: RoomAcousticState
  label: 'Quiet' | 'Loud / Breach' | 'Awaiting Signal'
  detail: string
  hasTransientSpike: boolean
}
