import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  DEFAULT_ROOM_ID,
  MAX_CHART_CAPACITY,
  buildRoomTopics,
  createClientId,
  resolveBrokerUrl,
} from '../config/mqttConfig'
import {
  type SmartKosMqttConnection,
  connectSmartKosMqtt,
} from '../services/mqttService'
import type {
  AlertPayload,
  AlertRecord,
  BrokerConnectionState,
  NodeStatusPayload,
  NodeStatusState,
  RoomConfigPayload,
  RoomTopics,
  TelemetryPayload,
  TelemetryPoint,
} from '../types/mqtt'
import {
  isSameRoomConfig,
  parseConfigPayload,
  toCanonicalRoomConfig,
} from '../utils/quietHours'
import {
  loadStoredRoomConfig,
  mergeAlertRecord,
  mergeTelemetryPoint,
  saveStoredRoomConfig,
} from '../utils/telemetry'

export type DemoScenario = 'ambient' | 'clap-vs-breach' | 'offline-buffer-flush'

interface DashboardState {
  brokerState: BrokerConnectionState
  brokerError: string | null
  nodeStatus: NodeStatusState
  telemetryHistory: TelemetryPoint[]
  alerts: AlertRecord[]
  syncedBufferedCount: number
  lastBufferedSyncAt: number | null
  totalPacketsReceived: number
  lastPacketAt: number | null
  isDemoMode: boolean
  activeDemoScenario: DemoScenario | null
}

type DashboardAction =
  | { type: 'RESET_FOR_LIVE' }
  | { type: 'BROKER_STATE'; state: BrokerConnectionState; errorMessage: string | null }
  | { type: 'STATUS_MESSAGE'; payload: NodeStatusPayload; receivedAt: number }
  | { type: 'TELEMETRY_MESSAGE'; payload: TelemetryPayload; receivedAt: number }
  | { type: 'ALERT_MESSAGE'; payload: AlertPayload; receivedAt: number }
  | { type: 'ENTER_DEMO'; scenario: DemoScenario }
  | { type: 'CLEAR_LOGS' }

function createInitialState(): DashboardState {
  return {
    brokerState: 'connecting',
    brokerError: null,
    nodeStatus: {
      online: null,
      ip: null,
      lastUpdatedAt: null,
    },
    telemetryHistory: [],
    alerts: [],
    syncedBufferedCount: 0,
    lastBufferedSyncAt: null,
    totalPacketsReceived: 0,
    lastPacketAt: null,
    isDemoMode: false,
    activeDemoScenario: null,
  }
}

function dashboardReducer(state: DashboardState, action: DashboardAction): DashboardState {
  switch (action.type) {
    case 'RESET_FOR_LIVE':
      return {
        ...createInitialState(),
        brokerState: 'connecting',
      }

    case 'BROKER_STATE':
      return {
        ...state,
        brokerState: action.state,
        brokerError: action.errorMessage,
      }

    case 'STATUS_MESSAGE':
      return {
        ...state,
        nodeStatus: {
          online: action.payload.online,
          ip: action.payload.online ? (action.payload.ip ?? state.nodeStatus.ip) : null,
          lastUpdatedAt: action.receivedAt,
        },
        totalPacketsReceived: state.totalPacketsReceived + 1,
        lastPacketAt: action.receivedAt,
      }

    case 'TELEMETRY_MESSAGE': {
      const point: TelemetryPoint = {
        ...action.payload,
        id: `tel-${action.payload.ts}-${action.receivedAt}`,
        receivedAt: action.receivedAt,
      }
      const { points, added } = mergeTelemetryPoint(
        state.telemetryHistory,
        point,
        MAX_CHART_CAPACITY,
      )
      const isNewBuffered = added && action.payload.buffered
      return {
        ...state,
        telemetryHistory: points,
        syncedBufferedCount: isNewBuffered
          ? state.syncedBufferedCount + 1
          : state.syncedBufferedCount,
        lastBufferedSyncAt: isNewBuffered ? action.receivedAt : state.lastBufferedSyncAt,
        totalPacketsReceived: state.totalPacketsReceived + 1,
        lastPacketAt: action.receivedAt,
      }
    }

    case 'ALERT_MESSAGE': {
      const record: AlertRecord = {
        ...action.payload,
        id: `alt-${action.payload.ts}-${action.payload.duration_s}`,
        receivedAt: action.receivedAt,
      }
      const { alerts, added } = mergeAlertRecord(state.alerts, record)
      const isNewBuffered = added && action.payload.buffered
      return {
        ...state,
        alerts,
        syncedBufferedCount: isNewBuffered
          ? state.syncedBufferedCount + 1
          : state.syncedBufferedCount,
        lastBufferedSyncAt: isNewBuffered ? action.receivedAt : state.lastBufferedSyncAt,
        totalPacketsReceived: state.totalPacketsReceived + 1,
        lastPacketAt: action.receivedAt,
      }
    }

    case 'ENTER_DEMO':
      return {
        ...createInitialState(),
        brokerState: 'connected',
        isDemoMode: true,
        activeDemoScenario: action.scenario,
      }

    case 'CLEAR_LOGS':
      return {
        ...state,
        telemetryHistory: [],
        alerts: [],
        syncedBufferedCount: 0,
        lastBufferedSyncAt: null,
      }
  }
}

export interface UseSmartKosMqttResult {
  roomId: string
  topics: RoomTopics
  brokerUrl: string
  clientId: string
  brokerState: BrokerConnectionState
  brokerError: string | null
  nodeStatus: NodeStatusState
  telemetryHistory: TelemetryPoint[]
  latestTelemetry: TelemetryPoint | null
  alerts: AlertRecord[]
  latestAlert: AlertRecord | null
  syncedBufferedCount: number
  lastBufferedSyncAt: number | null
  totalPacketsReceived: number
  lastPacketAt: number | null
  isDemoMode: boolean
  activeDemoScenario: DemoScenario | null
  roomConfig: RoomConfigPayload
  lastConfigSyncAt: number | null
  publishConfig: (config: RoomConfigPayload) => Promise<{ syncedToBroker: boolean }>
  reconnectLive: () => void
  clearHistory: () => void
  runDemoScenario: (scenario: DemoScenario) => void
  exitDemoMode: () => void
}

export function useSmartKosMqtt(roomId: string = DEFAULT_ROOM_ID): UseSmartKosMqttResult {
  const [state, dispatch] = useReducer(dashboardReducer, undefined, createInitialState)
  const [roomConfig, setRoomConfig] = useState<RoomConfigPayload>(() =>
    loadStoredRoomConfig(roomId),
  )
  const [lastConfigSyncAt, setLastConfigSyncAt] = useState<number | null>(null)
  const roomConfigRef = useRef<RoomConfigPayload>(roomConfig)
  const lastAuthoritativeConfigAtRef = useRef<number>(0)
  const initialRoomRef = useRef(roomId)

  useEffect(() => {
    roomConfigRef.current = roomConfig
  }, [roomConfig])

  const brokerUrl = useMemo(() => resolveBrokerUrl(), [])
  const [clientId, setClientId] = useState<string>(() => createClientId())
  const topics = useMemo(() => buildRoomTopics(roomId), [roomId])
  const connectionRef = useRef<SmartKosMqttConnection | null>(null)
  const demoTimersRef = useRef<number[]>([])
  const [sessionEpoch, bumpSessionEpoch] = useReducer((x: number) => x + 1, 0)

  useEffect(() => {
    if (initialRoomRef.current === roomId) {
      return
    }
    initialRoomRef.current = roomId
    setRoomConfig(loadStoredRoomConfig(roomId))
    setLastConfigSyncAt(null)
  }, [roomId])

  const clearDemoTimers = useCallback(() => {
    for (const id of demoTimersRef.current) {
      window.clearTimeout(id)
    }
    demoTimersRef.current = []
  }, [])

  useEffect(() => {
    if (state.isDemoMode) {
      connectionRef.current?.disconnect()
      connectionRef.current = null
      return
    }

    const conn = connectSmartKosMqtt({
      brokerUrl,
      clientId,
      roomId,
      getCurrentConfig: () => roomConfigRef.current,
      handlers: {
        onBrokerStateChange: (nextState, errorMessage = null) => {
          dispatch({ type: 'BROKER_STATE', state: nextState, errorMessage })
        },
        onStatusMessage: (payload) => {
          dispatch({ type: 'STATUS_MESSAGE', payload, receivedAt: Date.now() })
        },
        onTelemetryMessage: (payload) => {
          const now = Date.now()
          dispatch({ type: 'TELEMETRY_MESSAGE', payload, receivedAt: now })

          const hasEmbeddedConfig =
            payload.quiet_start !== undefined ||
            payload.quiet_end !== undefined ||
            payload.enabled !== undefined ||
            payload.threshold_db !== undefined ||
            payload.breach_duration_s !== undefined

          if (hasEmbeddedConfig && now - lastAuthoritativeConfigAtRef.current > 4000) {
            const merged = parseConfigPayload(
              payload as unknown as Record<string, unknown>,
              roomConfigRef.current,
            )
            if (!isSameRoomConfig(roomConfigRef.current, merged)) {
              roomConfigRef.current = merged
              saveStoredRoomConfig(roomId, merged)
              setRoomConfig(merged)
              setLastConfigSyncAt(now)
            }
          }
        },
        onAlertMessage: (payload) => {
          dispatch({ type: 'ALERT_MESSAGE', payload, receivedAt: Date.now() })
        },
        onConfigMessage: (payload) => {
          const now = Date.now()
          lastAuthoritativeConfigAtRef.current = now
          saveStoredRoomConfig(roomId, payload)
          if (!isSameRoomConfig(roomConfigRef.current, payload)) {
            roomConfigRef.current = payload
            setRoomConfig(payload)
          }
          setLastConfigSyncAt(now)
        },
      },
    })

    connectionRef.current = conn

    return () => {
      conn.disconnect()
      if (connectionRef.current === conn) {
        connectionRef.current = null
      }
    }
  }, [brokerUrl, clientId, roomId, state.isDemoMode, sessionEpoch])

  useEffect(() => {
    return () => clearDemoTimers()
  }, [clearDemoTimers])

  const reconnectLive = useCallback(() => {
    clearDemoTimers()
    setClientId(createClientId())
    dispatch({ type: 'RESET_FOR_LIVE' })
    bumpSessionEpoch()
  }, [clearDemoTimers])

  const exitDemoMode = useCallback(() => {
    reconnectLive()
  }, [reconnectLive])

  const clearHistory = useCallback(() => {
    dispatch({ type: 'CLEAR_LOGS' })
  }, [])

  const publishConfig = useCallback(
    async (config: RoomConfigPayload): Promise<{ syncedToBroker: boolean }> => {
      const normalized = toCanonicalRoomConfig(config, roomConfigRef.current)
      const now = Date.now()
      lastAuthoritativeConfigAtRef.current = now
      roomConfigRef.current = normalized

      saveStoredRoomConfig(roomId, normalized)
      setRoomConfig(normalized)

      if (state.isDemoMode) {
        return { syncedToBroker: false }
      }
      if (!connectionRef.current) {
        throw new Error('Saved locally, but MQTT connection is not initialized')
      }
      await connectionRef.current.publishConfig(normalized)
      setLastConfigSyncAt(Date.now())
      return { syncedToBroker: true }
    },
    [roomId, state.isDemoMode],
  )

  const runDemoScenario = useCallback(
    (scenario: DemoScenario) => {
      clearDemoTimers()
      dispatch({ type: 'ENTER_DEMO', scenario })

      const schedule = (delayMs: number, fn: () => void) => {
        const timerId = window.setTimeout(fn, delayMs)
        demoTimersRef.current.push(timerId)
      }

      const nowSec = Math.floor(Date.now() / 1000)

      if (scenario === 'ambient') {
        dispatch({
          type: 'STATUS_MESSAGE',
          payload: { online: true, ip: '192.168.1.42' },
          receivedAt: Date.now(),
        })
        const baseline = [38.4, 39.1, 40.2, 37.9, 41.0, 39.6, 38.8, 40.5]
        baseline.forEach((dbAvg, idx) => {
          const ts = nowSec - (baseline.length - 1 - idx) * 2
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ts,
              db_avg: dbAvg,
              db_peak: Number((dbAvg + 4.1).toFixed(1)),
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })
        return
      }

      if (scenario === 'clap-vs-breach') {
        dispatch({
          type: 'STATUS_MESSAGE',
          payload: { online: true, ip: '192.168.1.42' },
          receivedAt: Date.now(),
        })
        // Quiet baseline followed by a 1-second transient clap (no alert), then 4s sustained speech (alert fires)
        const prePoints: TelemetryPayload[] = [
          { ts: nowSec - 14, db_avg: 38.6, db_peak: 42.1, quiet_hours: true, buffered: false },
          { ts: nowSec - 12, db_avg: 39.2, db_peak: 43.0, quiet_hours: true, buffered: false },
          { ts: nowSec - 10, db_avg: 46.8, db_peak: 67.4, quiet_hours: true, buffered: false },
          { ts: nowSec - 8, db_avg: 40.1, db_peak: 44.5, quiet_hours: true, buffered: false },
        ]
        prePoints.forEach((payload) => {
          dispatch({ type: 'TELEMETRY_MESSAGE', payload, receivedAt: Date.now() })
        })

        schedule(700, () => {
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ts: nowSec - 6,
              db_avg: 63.4,
              db_peak: 69.8,
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })

        schedule(1400, () => {
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ts: nowSec - 4,
              db_avg: 68.5,
              db_peak: 74.1,
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
          dispatch({
            type: 'ALERT_MESSAGE',
            payload: {
              ts: nowSec - 4,
              db_avg: 68.5,
              db_peak: 74.1,
              duration_s: 4,
              threshold_db: roomConfigRef.current.threshold_db,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })

        schedule(2400, () => {
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ts: nowSec - 2,
              db_avg: 44.3,
              db_peak: 49.0,
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })
        return
      }

      if (scenario === 'offline-buffer-flush') {
        // Step 1: Online baseline up to T-18s, then simulate LWT offline drop
        dispatch({
          type: 'STATUS_MESSAGE',
          payload: { online: true, ip: '192.168.1.42' },
          receivedAt: Date.now(),
        })
        ;[
          { ts: nowSec - 22, db_avg: 39.0, db_peak: 42.4 },
          { ts: nowSec - 20, db_avg: 40.3, db_peak: 44.1 },
          { ts: nowSec - 18, db_avg: 39.8, db_peak: 43.2 },
        ].forEach((sample) => {
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ...sample,
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })

        schedule(600, () => {
          dispatch({
            type: 'STATUS_MESSAGE',
            payload: { online: false },
            receivedAt: Date.now(),
          })
        })

        // Step 2: Reconnect + live point at T-0, then flush buffered gap (T-16s..T-4s)
        schedule(1800, () => {
          dispatch({
            type: 'STATUS_MESSAGE',
            payload: { online: true, ip: '192.168.1.42' },
            receivedAt: Date.now(),
          })
          dispatch({
            type: 'TELEMETRY_MESSAGE',
            payload: {
              ts: nowSec - 2,
              db_avg: 41.2,
              db_peak: 45.7,
              quiet_hours: true,
              buffered: false,
            },
            receivedAt: Date.now(),
          })
        })

        const bufferedGap = [
          { ts: nowSec - 16, db_avg: 42.5, db_peak: 46.8 },
          { ts: nowSec - 14, db_avg: 58.2, db_peak: 63.0 },
          { ts: nowSec - 12, db_avg: 66.1, db_peak: 71.9 },
          { ts: nowSec - 10, db_avg: 69.4, db_peak: 75.2 },
          { ts: nowSec - 8, db_avg: 62.8, db_peak: 68.0 },
          { ts: nowSec - 6, db_avg: 45.6, db_peak: 50.1 },
        ]

        bufferedGap.forEach((sample, idx) => {
          schedule(2400 + idx * 180, () => {
            dispatch({
              type: 'TELEMETRY_MESSAGE',
              payload: {
                ...sample,
                quiet_hours: true,
                buffered: true,
              },
              receivedAt: Date.now(),
            })
            if (sample.ts === nowSec - 10) {
              dispatch({
                type: 'ALERT_MESSAGE',
                payload: {
                  ts: sample.ts,
                  db_avg: 66.1,
                  db_peak: 75.2,
                  duration_s: 6,
                  threshold_db: roomConfigRef.current.threshold_db,
                  buffered: true,
                },
                receivedAt: Date.now(),
              })
            }
          })
        })
      }
    },
    [clearDemoTimers],
  )

  const latestTelemetry =
    state.telemetryHistory.length > 0
      ? state.telemetryHistory[state.telemetryHistory.length - 1]
      : null
  const latestAlert = state.alerts.length > 0 ? state.alerts[0] : null

  return {
    roomId,
    topics,
    brokerUrl,
    clientId,
    brokerState: state.brokerState,
    brokerError: state.brokerError,
    nodeStatus: state.nodeStatus,
    telemetryHistory: state.telemetryHistory,
    latestTelemetry,
    alerts: state.alerts,
    latestAlert,
    syncedBufferedCount: state.syncedBufferedCount,
    lastBufferedSyncAt: state.lastBufferedSyncAt,
    totalPacketsReceived: state.totalPacketsReceived,
    lastPacketAt: state.lastPacketAt,
    isDemoMode: state.isDemoMode,
    activeDemoScenario: state.activeDemoScenario,
    roomConfig,
    lastConfigSyncAt,
    publishConfig,
    reconnectLive,
    clearHistory,
    runDemoScenario,
    exitDemoMode,
  }
}
