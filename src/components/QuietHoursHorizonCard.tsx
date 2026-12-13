import { Settings2, ShieldCheck, Trash2 } from 'lucide-react'
import type { CircadianTheme } from '../hooks/useCircadianTheme'
import type { RoomConfigPayload } from '../types/mqtt'
import {
  formatQuietWindowSummary,
  formatWibDateTime,
  getQuietWindowSegments,
} from '../utils/telemetry'

interface QuietHoursHorizonCardProps {
  resolvedTheme: CircadianTheme
  clockLabel: string
  nextTransitionLabel: string
  dayProgressPercent: number
  roomConfig: RoomConfigPayload
  lastConfigSyncAt: number | null
  wildcardTopic: string
  totalPacketsReceived: number
  lastPacketAt: number | null
  hasHistory: boolean
  onOpenConfig: () => void
  onClearHistory: () => void
}

export function QuietHoursHorizonCard({
  resolvedTheme,
  clockLabel,
  nextTransitionLabel,
  dayProgressPercent,
  roomConfig,
  lastConfigSyncAt,
  wildcardTopic,
  totalPacketsReceived,
  lastPacketAt,
  hasHistory,
  onOpenConfig,
  onClearHistory,
}: QuietHoursHorizonCardProps) {
  const clampedProgress = Math.max(1, Math.min(99, dayProgressPercent))
  const quietSummary = formatQuietWindowSummary(roomConfig)
  const quietSegments = getQuietWindowSegments(roomConfig)

  return (
    <section
      aria-label="Circadian schedule and edge privacy profile"
      className="flex min-w-0 flex-col justify-between rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-normal text-[var(--text-primary)] sm:text-2xl">
              Circadian Horizon
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Dynamic UI schedule (06:00 Morning · 18:00 Night) & Quiet Hours policy.
            </p>
          </div>
          <span className="font-mono-num rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
            {resolvedTheme === 'morning' ? 'Morning' : 'Night'} · {clockLabel}
          </span>
        </div>

        {/* 24-Hour Circadian Horizon Bar: 00:00 -> 24:00 */}
        <div className="mt-5">
          <div className="relative h-7 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]">
            {/* 00:00 - 06:00 Night (0% - 25%) */}
            <div
              className="absolute inset-y-0 left-0 bg-[var(--accent-buffered-soft)]"
              style={{ width: '25%' }}
            />
            {/* 06:00 - 18:00 Morning (25% - 75%) */}
            <div
              className="absolute inset-y-0 bg-[var(--accent-peak-soft)]"
              style={{ left: '25%', width: '50%' }}
            />
            {/* 18:00 - 24:00 Night (75% - 100%) */}
            <div
              className="absolute inset-y-0 right-0 bg-[var(--accent-buffered-soft)]"
              style={{ width: '25%' }}
            />

            {/* Dynamic Quiet Hours Enforcement Overlay */}
            {quietSegments.map((seg, idx) => (
              <div
                key={`quiet-seg-${idx}`}
                title={`Quiet Hours: ${quietSummary}`}
                className="absolute bottom-0 h-1.5 bg-[var(--accent-buffered)] opacity-75 transition-all duration-300"
                style={{ left: `${seg.leftPercent}%`, width: `${seg.widthPercent}%` }}
              />
            ))}

            {/* Live Clock Marker */}
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-0.5 bg-[var(--text-primary)]"
              style={{ left: `${clampedProgress}%` }}
            >
              <span className="absolute top-1/2 left-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--accent-primary)] shadow-xs" />
            </div>
          </div>

          <div className="font-mono-num mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span>{nextTransitionLabel}</span>
            <div className="flex flex-wrap items-center gap-2">
              {lastConfigSyncAt !== null && (
                <span
                  data-testid="horizon-config-synced-badge"
                  className="rounded-full border border-[var(--accent-quiet-border)] bg-[var(--accent-quiet-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-quiet)]"
                >
                  Synced from broker
                </span>
              )}
              <span
                data-testid="quiet-window-summary"
                className={`font-mono-num text-[11px] ${
                  roomConfig.enabled ? 'text-[var(--accent-buffered)]' : 'text-[var(--text-muted)]'
                }`}
              >
                Quiet window: {quietSummary}
              </span>
            </div>
          </div>
        </div>

        {/* Hairline Architecture & Privacy Summary */}
        <dl className="mt-5 divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] text-xs">
          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <ShieldCheck
                className="h-3.5 w-3.5 shrink-0 text-[var(--accent-quiet)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Edge Privacy
            </dt>
            <dd className="text-right text-[var(--text-muted)]">
              DOIT ESP32 + INMP441 (DB_OFFSET = 100.0) · Numeric dB only
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="font-medium text-[var(--text-secondary)]">Noise Filter</dt>
            <dd
              data-testid="noise-filter-summary"
              className="text-right text-[var(--text-muted)]"
            >
              {roomConfig.threshold_db.toFixed(1)} dB sustained {roomConfig.breach_duration_s}+{' '}
              second{roomConfig.breach_duration_s === 1 ? '' : 's'} · 10s cooldown
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="font-medium text-[var(--text-secondary)]">MQTT Subscription</dt>
            <dd className="font-mono-num text-right text-[var(--text-primary)]">
              {wildcardTopic}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="font-medium text-[var(--text-secondary)]">Session Telemetry</dt>
            <dd className="font-mono-num text-right text-[var(--text-muted)]">
              {totalPacketsReceived} packets
              {lastPacketAt ? ` · ${formatWibDateTime(lastPacketAt)}` : ''}
            </dd>
          </div>
        </dl>
      </div>

      {/* Subtle Footer Actions */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
        <button
          type="button"
          onClick={onOpenConfig}
          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] sm:min-h-[34px]"
        >
          <Settings2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
          Quiet Hours Settings
        </button>

        <button
          type="button"
          onClick={onClearHistory}
          disabled={!hasHistory}
          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[34px]"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
          Clear Session
        </button>
      </div>
    </section>
  )
}
