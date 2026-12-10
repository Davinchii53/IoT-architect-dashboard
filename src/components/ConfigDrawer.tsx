import { useState } from 'react'
import { Send, X } from 'lucide-react'
import { DEFAULT_CONFIG_DRAFT } from '../config/mqttConfig'
import type { BrokerConnectionState, RoomConfigPayload } from '../types/mqtt'

interface ConfigDrawerProps {
  open: boolean
  configTopic: string
  brokerState: BrokerConnectionState
  isDemoMode: boolean
  onClose: () => void
  onPublishConfig: (config: RoomConfigPayload) => Promise<void>
}

export function ConfigDrawer({
  open,
  configTopic,
  brokerState,
  isDemoMode,
  onClose,
  onPublishConfig,
}: ConfigDrawerProps) {
  const [draft, setDraft] = useState<RoomConfigPayload>(DEFAULT_CONFIG_DRAFT)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!open) return null

  const canPublish = !isDemoMode && brokerState === 'connected' && !submitting

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setStatusMessage(null)
    try {
      await onPublishConfig(draft)
      setStatusMessage(`Published retained JSON config to ${configTopic}.`)
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to publish config.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="config-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-xs"
      style={{ backgroundColor: 'var(--scrim)' }}
    >
      <div className="w-full max-w-lg rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-3.5">
          <div>
            <h2
              id="config-dialog-title"
              className="font-display text-xl font-normal text-[var(--text-primary)]"
            >
              Bidirectional Config Contract
            </h2>
            <p className="font-mono-num mt-0.5 text-xs text-[var(--text-muted)]">{configTopic}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close config dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        <p className="mt-3.5 rounded-2xl border border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
          The MQTT service layer exposes <span className="font-mono-num">publishConfig()</span>{' '}
          for future firmware updates supporting remote quiet-hours scheduling and decibel threshold
          control.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Threshold (dB)
              <input
                type="number"
                step="0.5"
                min="35"
                max="100"
                value={draft.threshold_db}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, threshold_db: Number(e.target.value) }))
                }
                className="font-mono-num mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Min Duration (s)
              <input
                type="number"
                min="1"
                max="30"
                value={draft.min_duration_s}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, min_duration_s: Number(e.target.value) }))
                }
                className="font-mono-num mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Cooldown (s)
              <input
                type="number"
                min="1"
                max="120"
                value={draft.cooldown_s}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, cooldown_s: Number(e.target.value) }))
                }
                className="font-mono-num mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Quiet Hours Start (WIB)
              <input
                type="time"
                value={draft.quiet_hours_start}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, quiet_hours_start: e.target.value }))
                }
                className="font-mono-num mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Quiet Hours End (WIB)
              <input
                type="time"
                value={draft.quiet_hours_end}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, quiet_hours_end: e.target.value }))
                }
                className="font-mono-num mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>
          </div>

          <pre className="font-mono-num overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-3.5 text-[11px] text-[var(--text-primary)]">
            {JSON.stringify(draft, null, 2)}
          </pre>

          {statusMessage && (
            <p className="text-xs font-medium text-[var(--accent-buffered)]">{statusMessage}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-full border border-[var(--border-hairline)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={!canPublish}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-on-primary)] transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              {submitting ? 'Publishing…' : 'Publish Retained Config'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
