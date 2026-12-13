import { Moon } from 'lucide-react'
import { DEFAULT_BREACH_DURATION_S, DEFAULT_THRESHOLD_DB } from '../config/mqttConfig'
import type { AlertRecord, RoomConfigPayload, TelemetryPoint } from '../types/mqtt'
import { evaluateRoomAcousticState, formatDb, formatWibTime } from '../utils/telemetry'

interface AcousticDialCardProps {
  latestTelemetry: TelemetryPoint | null
  alerts: AlertRecord[]
  syncedBufferedCount: number
  lastBufferedSyncAt: number | null
  thresholdDb?: number
  breachDurationS?: number
  roomConfig?: RoomConfigPayload
}

const DIAL_MIN_DB = 25
const DIAL_MAX_DB = 100
const START_ANGLE = 145
const SWEEP_ANGLE = 250
const CENTER = 120
const RADIUS = 90

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, startDeg)
  const end = polarToCartesian(cx, cy, r, endDeg)
  const largeArc = endDeg - startDeg > 180 ? 1 : 0
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
}

function dbToAngle(db: number): number {
  const clamped = Math.max(DIAL_MIN_DB, Math.min(DIAL_MAX_DB, db))
  const ratio = (clamped - DIAL_MIN_DB) / (DIAL_MAX_DB - DIAL_MIN_DB)
  return START_ANGLE + ratio * SWEEP_ANGLE
}

export function AcousticDialCard({
  latestTelemetry,
  alerts,
  syncedBufferedCount,
  lastBufferedSyncAt,
  thresholdDb = DEFAULT_THRESHOLD_DB,
  breachDurationS = DEFAULT_BREACH_DURATION_S,
  roomConfig,
}: AcousticDialCardProps) {
  const evaluation = evaluateRoomAcousticState(latestTelemetry, thresholdDb, breachDurationS)
  const quietHoursActive = latestTelemetry
    ? (latestTelemetry.quiet_active ?? latestTelemetry.quiet_hours)
    : null
  const scheduleSuffix =
    roomConfig && roomConfig.enabled && roomConfig.quiet_start !== roomConfig.quiet_end
      ? ` · ${roomConfig.quiet_start} – ${roomConfig.quiet_end}`
      : ''

  const trackPath = describeArc(CENTER, CENTER, RADIUS, START_ANGLE, START_ANGLE + SWEEP_ANGLE)
  const valueAngle = latestTelemetry ? dbToAngle(latestTelemetry.db_avg) : START_ANGLE
  const hasFill = latestTelemetry !== null && valueAngle > START_ANGLE + 1
  const fillPath = hasFill ? describeArc(CENTER, CENTER, RADIUS, START_ANGLE, valueAngle) : ''

  const thresholdAngle = dbToAngle(thresholdDb)
  const tickInner = polarToCartesian(CENTER, CENTER, RADIUS - 10, thresholdAngle)
  const tickOuter = polarToCartesian(CENTER, CENTER, RADIUS + 10, thresholdAngle)
  const tickLabel = polarToCartesian(CENTER, CENTER, RADIUS + 23, thresholdAngle)

  const peakPos = latestTelemetry
    ? polarToCartesian(CENTER, CENTER, RADIUS, dbToAngle(latestTelemetry.db_peak))
    : null

  const dialAccent =
    evaluation.state === 'breach'
      ? 'var(--accent-breach)'
      : evaluation.hasTransientSpike
        ? 'var(--accent-peak)'
        : evaluation.state === 'quiet'
          ? 'var(--accent-quiet)'
          : 'var(--text-muted)'

  const statePillClass =
    evaluation.state === 'breach'
      ? 'border-[var(--accent-breach-border)] bg-[var(--accent-breach-soft)] text-[var(--accent-breach)]'
      : evaluation.state === 'quiet'
        ? 'border-[var(--accent-quiet-border)] bg-[var(--accent-quiet-soft)] text-[var(--accent-quiet)]'
        : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'

  return (
    <section
      aria-label="Live acoustic instrument"
      className="flex min-w-0 flex-col justify-between rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
    >
      {/* Top Eyebrow & Quiet Hours Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
          Live Acoustic Monitor
        </span>

        <span
          data-testid="quiet-hours-badge"
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            quietHoursActive === true
              ? 'border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] text-[var(--accent-buffered)]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
          }`}
        >
          <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
          <span className="whitespace-nowrap">
            {quietHoursActive === true
              ? `Quiet Hours Active${scheduleSuffix}`
              : quietHoursActive === false
                ? `Quiet Hours Inactive${scheduleSuffix}`
                : roomConfig && !roomConfig.enabled
                  ? 'Quiet Hours Disabled'
                  : `Quiet Hours —${scheduleSuffix}`}
          </span>
        </span>
      </div>

      {/* Center Circular Instrument Dial */}
      <div className="my-4 flex flex-col items-center">
        <div className="relative h-[220px] w-[220px] sm:h-[240px] sm:w-[240px]">
          <svg
            viewBox="0 0 240 240"
            className="h-full w-full overflow-visible"
            role="img"
            aria-label={`Acoustic level dial reading ${formatDb(latestTelemetry?.db_avg)} decibels`}
          >
            {/* Ambient Breathing Halo when Telemetry is Live */}
            {latestTelemetry !== null && (
              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS + 14}
                fill="none"
                stroke={dialAccent}
                strokeWidth="1"
                strokeDasharray="2 6"
                className="acoustic-breathe"
              />
            )}

            {/* Background Track Arc */}
            <path
              d={trackPath}
              fill="none"
              stroke="var(--border-hairline)"
              strokeWidth="12"
              strokeLinecap="round"
            />

            {/* Active Sound Level Arc */}
            {hasFill && (
              <path
                d={fillPath}
                fill="none"
                stroke={dialAccent}
                strokeWidth="12"
                strokeLinecap="round"
              />
            )}

            {/* Peak Tick Dot */}
            {peakPos && (
              <circle
                cx={peakPos.x}
                cy={peakPos.y}
                r="4"
                fill="var(--accent-peak)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            )}

            {/* Threshold Limit Notch */}
            <line
              x1={tickInner.x}
              y1={tickInner.y}
              x2={tickOuter.x}
              y2={tickOuter.y}
              stroke="var(--accent-breach)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <text
              x={tickLabel.x}
              y={tickLabel.y}
              textAnchor="middle"
              dominantBaseline="middle"
              className="font-mono-num fill-[var(--accent-breach)] text-[10px] font-semibold"
            >
              {Number.isInteger(thresholdDb)
                ? `${thresholdDb.toFixed(0)} dB`
                : `${thresholdDb.toFixed(1)} dB`}
            </text>
          </svg>

          {/* Center Readout Overlay */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 pt-3 text-center">
            <span
              data-testid="kpi-db-avg"
              className="font-display-num text-5xl font-light tracking-tight text-[var(--text-primary)] sm:text-[56px]"
              style={{ lineHeight: 1 }}
            >
              {formatDb(latestTelemetry?.db_avg)}
            </span>
            <span className="mt-1.5 text-xs font-medium tracking-wide text-[var(--text-muted)]">
              dB avg
            </span>
            <span
              data-testid="kpi-room-state"
              className={`mt-3 inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold ${statePillClass}`}
            >
              {evaluation.label}
            </span>
          </div>
        </div>

        {/* Concise 1-Line Interpretation */}
        <p className="mt-1 max-w-sm text-center text-xs leading-relaxed text-[var(--text-secondary)]">
          {evaluation.detail}
          {latestTelemetry ? (
            <span className="font-mono-num ml-1.5 text-[var(--text-muted)]">
              · {formatWibTime(latestTelemetry.ts)}
            </span>
          ) : null}
        </p>
      </div>

      {/* Bottom Hairline-Divided 3-Column Strip */}
      <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-4">
        <div className="min-w-0 pr-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Peak Level
          </p>
          <p
            data-testid="kpi-db-peak"
            className={`font-mono-num mt-1 text-base font-semibold sm:text-lg ${
              latestTelemetry && latestTelemetry.db_peak >= thresholdDb
                ? 'text-[var(--accent-peak)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {formatDb(latestTelemetry?.db_peak)} dB
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Baseline 36–42 dB</p>
        </div>

        <div className="min-w-0 px-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Alerts
          </p>
          <p
            data-testid="kpi-alert-count"
            className={`font-mono-num mt-1 text-base font-semibold sm:text-lg ${
              alerts.length > 0 ? 'text-[var(--accent-breach)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {alerts.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {breachDurationS}s+ ≥ {thresholdDb.toFixed(1)} dB
          </p>
        </div>

        <div className="min-w-0 pl-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Synced
          </p>
          <p
            data-testid="kpi-buffered-count"
            className={`font-mono-num mt-1 text-base font-semibold sm:text-lg ${
              syncedBufferedCount > 0
                ? 'text-[var(--accent-buffered)]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {syncedBufferedCount}
          </p>
          <p className="font-mono-num mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
            {lastBufferedSyncAt ? formatWibTime(lastBufferedSyncAt) : 'RAM buffer'}
          </p>
        </div>
      </div>
    </section>
  )
}
