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
 * Planned bidirectional config contract for `smartkos/<roomId>/config`.
 * Keeps the MQTT layer ready for dashboard-side threshold and schedule updates.
 */
export interface RoomConfigPayload {
  threshold_db: number
  min_duration_s: number
  cooldown_s: number
  quiet_hours_start: string
  quiet_hours_end: string
}

export type RoomAcousticState = 'quiet' | 'breach' | 'unknown'

export interface RoomAcousticEvaluation {
  state: RoomAcousticState
  label: 'Quiet' | 'Loud / Breach' | 'Awaiting Signal'
  detail: string
  hasTransientSpike: boolean
}
