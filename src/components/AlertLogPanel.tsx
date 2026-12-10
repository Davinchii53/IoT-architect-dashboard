import { AlertOctagon, Clock, DatabaseBackup, ShieldCheck } from 'lucide-react'
import { DEFAULT_BREACH_DURATION_S, DEFAULT_THRESHOLD_DB } from '../config/mqttConfig'
import type { AlertRecord } from '../types/mqtt'
import { formatWibDateTime } from '../utils/telemetry'

interface AlertLogPanelProps {
  alerts: AlertRecord[]
  thresholdDb?: number
  breachDurationS?: number
}

export function AlertLogPanel({
  alerts,
  thresholdDb = DEFAULT_THRESHOLD_DB,
  breachDurationS = DEFAULT_BREACH_DURATION_S,
}: AlertLogPanelProps) {
  const durationUnit = breachDurationS === 1 ? 'second' : 'seconds'
  return (
    <section
      aria-label="Sustained quiet hours breach journal"
      className="flex min-w-0 flex-col rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3.5">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-normal text-[var(--text-primary)] sm:text-2xl">
            Breach Journal
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Reverse-chronological sustained events ({thresholdDb.toFixed(1)} dB or higher for{' '}
            {breachDurationS}+ continuous {durationUnit}).
          </p>
        </div>
        <span className="font-mono-num shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]">
          {alerts.length}
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="mt-4 flex min-h-[220px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] px-4 text-center">
          <ShieldCheck
            className="h-7 w-7 text-[var(--accent-quiet)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">
            No Sustained Breaches Recorded
          </p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
            Transient sounds like a cough or single clap are filtered on the ESP32. Only noise
            remaining at or above{' '}
            <span className="font-mono-num font-semibold">{thresholdDb.toFixed(1)} dB</span> for{' '}
            {breachDurationS}+ {durationUnit} appears in this log.
          </p>
        </div>
      ) : (
        <div className="mt-2 max-h-[340px] divide-y divide-[var(--border-hairline)] overflow-y-auto pr-1">
          {alerts.map((alert) => (
            <article
              key={alert.id}
              data-testid="alert-log-item"
              className="py-3.5 first:pt-2 last:pb-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <AlertOctagon
                    className={`h-4 w-4 shrink-0 ${
                      alert.buffered ? 'text-[var(--accent-buffered)]' : 'text-[var(--accent-breach)]'
                    }`}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="font-mono-num">{formatWibDateTime(alert.ts)}</span>
                </div>

                {alert.buffered ? (
                  <span
                    data-testid="alert-buffered-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-buffered)]"
                  >
                    <DatabaseBackup className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                    Buffered / Synced
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-[var(--accent-breach-border)] bg-[var(--accent-breach-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-breach)]">
                    Live Breach
                  </span>
                )}
              </div>

              <div className="font-mono-num mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                <div>
                  <span className="mr-1.5 text-[11px] text-[var(--text-muted)]">Avg</span>
                  <span className="font-semibold text-[var(--accent-breach)]">
                    {alert.db_avg.toFixed(1)} dB
                  </span>
                </div>
                <div>
                  <span className="mr-1.5 text-[11px] text-[var(--text-muted)]">Peak</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {alert.db_peak.toFixed(1)} dB
                  </span>
                </div>
                <div className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                  <Clock className="h-3 w-3 text-[var(--text-muted)]" strokeWidth={1.6} aria-hidden="true" />
                  <span className="font-semibold">{alert.duration_s}s</span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Limit {alert.threshold_db.toFixed(1)} dB
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
