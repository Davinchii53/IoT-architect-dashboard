import { useEffect, useRef, useState } from 'react'
import { Check, Clock, Send, SlidersHorizontal, X } from 'lucide-react'
import {
  MAX_BREACH_DURATION_S,
  MAX_THRESHOLD_DB,
  MIN_BREACH_DURATION_S,
  MIN_THRESHOLD_DB,
  THRESHOLD_STEP_DB,
} from '../config/mqttConfig'
import type { BrokerConnectionState, RoomConfigPayload } from '../types/mqtt'
import {
  buildHHMM,
  describeQuietWindow,
  isSameRoomConfig,
  parseHHMM,
  toCanonicalRoomConfig,
} from '../utils/quietHours'
import { formatQuietWindowSummary, formatWibTime } from '../utils/telemetry'

interface ConfigDrawerProps {
  open: boolean
  configTopic: string
  config: RoomConfigPayload
  lastConfigSyncAt: number | null
  brokerState: BrokerConnectionState
  isDemoMode: boolean
  onClose: () => void
  onPublishConfig: (config: RoomConfigPayload) => Promise<{ syncedToBroker: boolean }>
}

const HOURS = Array.from({ length: 24 }, (_, idx) => idx)
const MINUTES = Array.from({ length: 60 }, (_, idx) => idx)

function getScheduleModeLabel(draft: RoomConfigPayload): string {
  if (!draft.enabled) return 'Enforcement Disabled'
  return describeQuietWindow(draft.quiet_start, draft.quiet_end).label
}

function ConfigDrawerContent({
  configTopic,
  config,
  lastConfigSyncAt,
  brokerState,
  isDemoMode,
  onClose,
  onPublishConfig,
}: Omit<ConfigDrawerProps, 'open'>) {
  const canonicalConfig = toCanonicalRoomConfig(config)
  const [prevConfig, setPrevConfig] = useState<RoomConfigPayload>(canonicalConfig)
  const [draft, setDraft] = useState<RoomConfigPayload>(canonicalConfig)
  const [isDirty, setIsDirty] = useState(false)
  const [brokerUpdatedWhileDirty, setBrokerUpdatedWhileDirty] = useState(false)
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'success' | 'info' | 'warning'
    message: string
  } | null>(null)
  const [savedConfirmed, setSavedConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const savedTimerRef = useRef<number | null>(null)

  if (!isSameRoomConfig(prevConfig, canonicalConfig)) {
    setPrevConfig(canonicalConfig)
    if (isDirty) {
      setBrokerUpdatedWhileDirty(!isSameRoomConfig(draft, canonicalConfig))
    } else {
      setDraft(canonicalConfig)
      setBrokerUpdatedWhileDirty(false)
    }
  }

  const clearSavedTimer = () => {
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current)
      savedTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearSavedTimer()
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const updateDraft = (updater: (prev: RoomConfigPayload) => RoomConfigPayload) => {
    clearSavedTimer()
    setSavedConfirmed(false)
    setStatusFeedback(null)
    const next = toCanonicalRoomConfig(updater(draft), draft)
    const dirty = !isSameRoomConfig(next, canonicalConfig)
    setDraft(next)
    setIsDirty(dirty)
    if (!dirty) {
      setBrokerUpdatedWhileDirty(false)
    }
  }

  const handleCancel = () => {
    if (isDirty) {
      clearSavedTimer()
      setDraft(canonicalConfig)
      setIsDirty(false)
      setBrokerUpdatedWhileDirty(false)
      setSavedConfirmed(false)
      setStatusFeedback(null)
      return
    }
    onClose()
  }

  const handleThresholdChange = (rawValue: string) => {
    const numeric = Number(rawValue)
    if (!Number.isFinite(numeric)) return
    const clamped = Math.max(MIN_THRESHOLD_DB, Math.min(MAX_THRESHOLD_DB, numeric))
    const rounded = Math.round(clamped * 10) / 10
    updateDraft((prev) => ({ ...prev, threshold_db: rounded }))
  }

  const handleBreachDurationChange = (rawValue: string) => {
    const numeric = Number(rawValue)
    if (!Number.isFinite(numeric)) return
    const clamped = Math.max(MIN_BREACH_DURATION_S, Math.min(MAX_BREACH_DURATION_S, numeric))
    const rounded = Math.round(clamped)
    updateDraft((prev) => ({ ...prev, breach_duration_s: rounded }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    clearSavedTimer()
    setSubmitting(true)
    setSavedConfirmed(false)
    setStatusFeedback(null)

    try {
      const payloadToPublish = toCanonicalRoomConfig(draft, canonicalConfig)
      const result = await onPublishConfig(payloadToPublish)
      setIsDirty(false)
      setBrokerUpdatedWhileDirty(false)
      if (result.syncedToBroker) {
        setSavedConfirmed(true)
        setStatusFeedback({
          tone: 'success',
          message: `Saved to localStorage and published retained config to ${configTopic}.`,
        })
        savedTimerRef.current = window.setTimeout(() => {
          setSavedConfirmed(false)
          savedTimerRef.current = null
        }, 3000)
      } else {
        setStatusFeedback({
          tone: 'info',
          message: 'Saved locally (Demo mode — return to live broker to sync to ESP32).',
        })
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Broker unavailable'
      setStatusFeedback({
        tone: 'warning',
        message: `Saved locally — could not publish to broker: ${reason}`,
      })
    } finally {
      setSubmitting(false)
    }
  }

  const scheduleModeLabel = getScheduleModeLabel(draft)
  const windowDescription = describeQuietWindow(draft.quiet_start, draft.quiet_end)
  const isDisabledWindow = windowDescription.type === 'disabled-window'
  const windowSummary = formatQuietWindowSummary(draft)
  const startParts = parseHHMM(draft.quiet_start)
  const endParts = parseHHMM(draft.quiet_end)
  const canonicalPreview = toCanonicalRoomConfig(draft, canonicalConfig)
  const brokerReady = !isDemoMode && brokerState === 'connected'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="config-dialog-title"
      className="fixed inset-0 z-50 flex justify-end backdrop-blur-xs"
      style={{ backgroundColor: 'var(--scrim)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <SlidersHorizontal
                className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2
                id="config-dialog-title"
                className="font-display text-xl font-normal text-[var(--text-primary)]"
              >
                Quiet Hours Settings
              </h2>
            </div>
            <p className="font-mono-num mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {configTopic}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quiet Hours Settings"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto px-5 py-5 sm:px-6">
          <div className="flex-1 space-y-5">
            {/* Sync Status Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    brokerReady ? 'bg-[var(--accent-quiet)]' : 'bg-[var(--accent-peak)]'
                  }`}
                />
                <span className="font-medium text-[var(--text-secondary)]">
                  {brokerReady
                    ? 'Broker ready · Retained QoS 1'
                    : isDemoMode
                      ? 'Demo mode · Local persistence only'
                      : 'Broker offline · Will save locally'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="config-sync-state"
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    isDirty
                      ? 'border-[var(--accent-peak-border)] bg-[var(--accent-peak-soft)] text-[var(--accent-peak)]'
                      : lastConfigSyncAt
                        ? 'border-[var(--accent-quiet-border)] bg-[var(--accent-quiet-soft)] text-[var(--accent-quiet)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {isDirty
                    ? brokerUpdatedWhileDirty
                      ? 'Unsaved changes · Broker updated'
                      : 'Unsaved changes'
                    : lastConfigSyncAt
                      ? 'Synced from broker'
                      : 'Local config'}
                </span>
                {lastConfigSyncAt && (
                  <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                    {formatWibTime(lastConfigSyncAt)}
                  </span>
                )}
              </div>
            </div>

            {/* 1. Quiet Hours Enabled Toggle */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-4">
              <div>
                <p id="quiet-hours-toggle-label" className="text-sm font-semibold text-[var(--text-primary)]">
                  Quiet Hours Enforcement
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Enable scheduled noise alerts and threshold monitoring on the ESP32.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft.enabled}
                aria-labelledby="quiet-hours-toggle-label"
                data-testid="config-enabled-toggle"
                onClick={() => updateDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  draft.enabled
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-[var(--bg-surface)] shadow-xs transition-transform ${
                    draft.enabled ? 'translate-x-6' : 'translate-x-1 bg-[var(--text-muted)]'
                  }`}
                />
              </button>
            </div>

            {/* 2. Quiet Start & Quiet End 24-Hour Minute-Precision Selectors */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  <span>Active Window (WIB 24h)</span>
                </div>
                <span
                  data-testid="config-schedule-mode"
                  className={`font-mono-num rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    !draft.enabled
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
                      : isDisabledWindow
                        ? 'border-[var(--accent-peak-border)] bg-[var(--accent-peak-soft)] text-[var(--accent-peak)]'
                        : 'border-[var(--accent-quiet-border)] bg-[var(--accent-quiet-soft)] text-[var(--accent-quiet)]'
                  }`}
                >
                  {scheduleModeLabel} · {windowSummary}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <fieldset className="space-y-1.5">
                  <legend className="text-xs font-medium text-[var(--text-secondary)]">
                    Quiet Start ({startParts.formatted})
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Quiet Start Hour"
                      data-testid="config-quiet-start-hour"
                      value={startParts.hour}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          quiet_start: buildHHMM(Number(e.target.value), startParts.minute),
                        }))
                      }
                      className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {HOURS.map((hour) => (
                        <option key={`start-hh-${hour}`} value={hour}>
                          {String(hour).padStart(2, '0')} h
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Quiet Start Minute"
                      data-testid="config-quiet-start-minute"
                      value={startParts.minute}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          quiet_start: buildHHMM(startParts.hour, Number(e.target.value)),
                        }))
                      }
                      className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {MINUTES.map((minute) => (
                        <option key={`start-mm-${minute}`} value={minute}>
                          {String(minute).padStart(2, '0')} m
                        </option>
                      ))}
                    </select>
                  </div>
                </fieldset>

                <fieldset className="space-y-1.5">
                  <legend className="text-xs font-medium text-[var(--text-secondary)]">
                    Quiet End ({endParts.formatted})
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Quiet End Hour"
                      data-testid="config-quiet-end-hour"
                      value={endParts.hour}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          quiet_end: buildHHMM(Number(e.target.value), endParts.minute),
                        }))
                      }
                      className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {HOURS.map((hour) => (
                        <option key={`end-hh-${hour}`} value={hour}>
                          {String(hour).padStart(2, '0')} h
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Quiet End Minute"
                      data-testid="config-quiet-end-minute"
                      value={endParts.minute}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          quiet_end: buildHHMM(endParts.hour, Number(e.target.value)),
                        }))
                      }
                      className="font-mono-num w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {MINUTES.map((minute) => (
                        <option key={`end-mm-${minute}`} value={minute}>
                          {String(minute).padStart(2, '0')} m
                        </option>
                      ))}
                    </select>
                  </div>
                </fieldset>
              </div>

              <div
                data-testid="config-schedule-badge"
                className={`rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                  isDisabledWindow
                    ? 'border-[var(--accent-peak-border)] bg-[var(--accent-peak-soft)] text-[var(--accent-peak)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <span className="font-semibold">{windowDescription.label}:</span>{' '}
                <span className="font-mono-num">{windowDescription.detail}</span>
              </div>
            </div>

            {/* 3. Noise Threshold (dB) Slider + Numeric Input */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="config-threshold-input"
                  className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Noise Threshold (dB)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="config-threshold-input"
                    data-testid="config-threshold-input"
                    type="number"
                    min={MIN_THRESHOLD_DB}
                    max={MAX_THRESHOLD_DB}
                    step={THRESHOLD_STEP_DB}
                    value={draft.threshold_db}
                    onChange={(e) => handleThresholdChange(e.target.value)}
                    className="font-mono-num w-20 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 text-right text-sm font-semibold text-[var(--text-primary)]"
                  />
                  <span className="font-mono-num text-xs font-medium text-[var(--text-muted)]">
                    dB
                  </span>
                </div>
              </div>

              <input
                aria-label="Noise Threshold slider"
                data-testid="config-threshold-slider"
                type="range"
                min={MIN_THRESHOLD_DB}
                max={MAX_THRESHOLD_DB}
                step={THRESHOLD_STEP_DB}
                value={draft.threshold_db}
                onChange={(e) => handleThresholdChange(e.target.value)}
                className="w-full cursor-pointer accent-[var(--accent-primary)]"
              />

              <div className="font-mono-num flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>{MIN_THRESHOLD_DB} dB</span>
                <span>60 dB (Default)</span>
                <span>{MAX_THRESHOLD_DB} dB</span>
              </div>
            </div>

            {/* 4. Breach Duration (seconds) Slider + Numeric Input */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="config-breach-duration-input"
                  className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Breach Duration (seconds)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="config-breach-duration-input"
                    data-testid="config-breach-duration-input"
                    type="number"
                    min={MIN_BREACH_DURATION_S}
                    max={MAX_BREACH_DURATION_S}
                    step={1}
                    value={draft.breach_duration_s}
                    onChange={(e) => handleBreachDurationChange(e.target.value)}
                    className="font-mono-num w-20 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 text-right text-sm font-semibold text-[var(--text-primary)]"
                  />
                  <span className="font-mono-num text-xs font-medium text-[var(--text-muted)]">
                    s
                  </span>
                </div>
              </div>

              <input
                aria-label="Breach Duration slider"
                data-testid="config-breach-duration-slider"
                type="range"
                min={MIN_BREACH_DURATION_S}
                max={MAX_BREACH_DURATION_S}
                step={1}
                value={draft.breach_duration_s}
                onChange={(e) => handleBreachDurationChange(e.target.value)}
                className="w-full cursor-pointer accent-[var(--accent-primary)]"
              />

              <div className="font-mono-num flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>{MIN_BREACH_DURATION_S} s</span>
                <span>3 s (Default)</span>
                <span>{MAX_BREACH_DURATION_S} s</span>
              </div>

              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                Noise must stay at or above the threshold for this duration to trigger an alert.
              </p>
            </div>

            {/* 5. Retained Payload Preview */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Retained MQTT Payload (QoS 1)
              </p>
              <pre className="font-mono-num overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-3.5 text-[11px] text-[var(--text-primary)]">
                {JSON.stringify(canonicalPreview, null, 2)}
              </pre>
            </div>

            {statusFeedback && (
              <p
                role="status"
                data-testid="config-status-feedback"
                className={`rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
                  statusFeedback.tone === 'success'
                    ? 'border-[var(--accent-quiet-border)] bg-[var(--accent-quiet-soft)] text-[var(--accent-quiet)]'
                    : statusFeedback.tone === 'warning'
                      ? 'border-[var(--accent-peak-border)] bg-[var(--accent-peak-soft)] text-[var(--accent-peak)]'
                      : 'border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] text-[var(--accent-buffered)]'
                }`}
              >
                {statusFeedback.message}
              </p>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              data-testid="config-cancel-button"
              onClick={handleCancel}
              className="min-h-[40px] rounded-full border border-[var(--border-hairline)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              {isDirty ? 'Cancel' : 'Close'}
            </button>
            <button
              type="submit"
              data-testid="config-save-button"
              disabled={submitting}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                savedConfirmed
                  ? 'bg-[var(--accent-quiet)] text-[var(--bg-surface)]'
                  : 'bg-[var(--accent-primary)] text-[var(--accent-on-primary)]'
              }`}
            >
              {savedConfirmed ? (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  Saved &amp; synced
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                  {submitting ? 'Syncing…' : 'Save & Sync to ESP32'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function ConfigDrawer({ open, ...rest }: ConfigDrawerProps) {
  if (!open) return null
  return <ConfigDrawerContent {...rest} />
}
