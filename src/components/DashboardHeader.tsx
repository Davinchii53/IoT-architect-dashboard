import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Moon, RefreshCw, Settings2, Sun, Sunrise } from 'lucide-react'
import type { CircadianTheme, ThemePreference } from '../hooks/useCircadianTheme'
import type { DemoScenario } from '../hooks/useSmartKosMqtt'
import type { BrokerConnectionState, NodeStatusState } from '../types/mqtt'

interface DashboardHeaderProps {
  roomId: string
  brokerUrl: string
  clientId: string
  brokerState: BrokerConnectionState
  brokerError: string | null
  nodeStatus: NodeStatusState
  isDemoMode: boolean
  activeDemoScenario: DemoScenario | null
  themePreference: ThemePreference
  resolvedTheme: CircadianTheme
  clockLabel: string
  onThemeChange: (next: ThemePreference) => void
  onReconnectLive: () => void
  onRunDemoScenario: (scenario: DemoScenario) => void
  onExitDemoMode: () => void
  onOpenConfig: () => void
}

const BROKER_STATUS_TEXT: Record<BrokerConnectionState, string> = {
  connected: 'Broker Connected',
  connecting: 'Connecting…',
  reconnecting: 'Reconnecting…',
  disconnected: 'Broker Offline',
  error: 'Broker Error',
}

export function DashboardHeader({
  roomId,
  brokerUrl,
  clientId,
  brokerState,
  brokerError,
  nodeStatus,
  isDemoMode,
  activeDemoScenario,
  themePreference,
  resolvedTheme,
  clockLabel,
  onThemeChange,
  onReconnectLive,
  onRunDemoScenario,
  onExitDemoMode,
  onOpenConfig,
}: DashboardHeaderProps) {
  const [demoMenuOpen, setDemoMenuOpen] = useState(false)
  const demoMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!demoMenuOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (demoMenuRef.current && !demoMenuRef.current.contains(e.target as Node)) {
        setDemoMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDemoMenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [demoMenuOpen])

  const brokerDotClass = isDemoMode
    ? 'bg-[var(--accent-buffered)]'
    : brokerState === 'connected'
      ? 'bg-[var(--accent-quiet)]'
      : brokerState === 'connecting' || brokerState === 'reconnecting'
        ? 'bg-[var(--accent-peak)] animate-pulse'
        : 'bg-[var(--accent-breach)]'

  const nodeDotClass =
    nodeStatus.online === true
      ? 'bg-[var(--accent-quiet)]'
      : nodeStatus.online === false
        ? 'bg-[var(--accent-breach)]'
        : 'bg-[var(--text-muted)] opacity-50'

  const handleSelectScenario = (scenario: DemoScenario) => {
    setDemoMenuOpen(false)
    onRunDemoScenario(scenario)
  }

  return (
    <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-7xl px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Editorial Wordmark + Inline Node Status */}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1.5">
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-2xl font-normal tracking-tight text-[var(--text-primary)] sm:text-[26px]">
                Smart Kos
              </h1>
              <span className="font-mono-num text-xs font-medium text-[var(--text-muted)]">
                {roomId}
              </span>
            </div>

            <span
              aria-hidden="true"
              className="hidden h-3.5 w-px bg-[var(--border-hairline)] sm:inline-block"
            />

            <div
              data-testid="node-status-badge"
              className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]"
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${nodeDotClass}`} />
              {nodeStatus.online === true ? (
                <span>
                  Node Online
                  {nodeStatus.ip ? (
                    <span className="font-mono-num ml-1.5 text-[var(--text-muted)]">
                      · {nodeStatus.ip}
                    </span>
                  ) : null}
                </span>
              ) : nodeStatus.online === false ? (
                <span className="text-[var(--accent-breach)]">Node Offline (LWT)</span>
              ) : (
                <span className="text-[var(--text-muted)]">Node Status Pending</span>
              )}
            </div>
          </div>

          {/* Right: Broker State + Circadian Theme Switcher + Compact Utilities */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Broker Connection Indicator */}
            <div
              data-testid="broker-status-badge"
              title={brokerError ?? `${brokerUrl} (${clientId})`}
              className="inline-flex items-center gap-2 px-1 py-1 text-xs font-medium text-[var(--text-secondary)]"
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${brokerDotClass}`} />
              <span className="whitespace-nowrap">
                {isDemoMode ? 'Local Demo Replay' : BROKER_STATUS_TEXT[brokerState]}
              </span>
            </div>

            {!isDemoMode && (brokerState === 'disconnected' || brokerState === 'error') && (
              <button
                type="button"
                onClick={onReconnectLive}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] md:min-h-[36px]"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                Reconnect
              </button>
            )}

            {/* Circadian Theme Segmented Pill */}
            <div
              role="group"
              aria-label="Color theme mode"
              data-testid="theme-switcher"
              className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={themePreference === 'auto'}
                onClick={() => onThemeChange('auto')}
                title={`Auto clock theme (${resolvedTheme === 'morning' ? 'Morning light' : 'Night dark'} at ${clockLabel})`}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors md:min-h-[32px] ${
                  themePreference === 'auto'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sunrise className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Auto</span>
                <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                  {clockLabel}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={themePreference === 'morning'}
                onClick={() => onThemeChange('morning')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors md:min-h-[32px] ${
                  themePreference === 'morning'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Morning</span>
              </button>

              <button
                type="button"
                aria-pressed={themePreference === 'night'}
                onClick={() => onThemeChange('night')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors md:min-h-[32px] ${
                  themePreference === 'night'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Night</span>
              </button>
            </div>

            {/* Demo Popover Menu */}
            <div ref={demoMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={demoMenuOpen}
                aria-haspopup="menu"
                onClick={() => setDemoMenuOpen((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors md:min-h-[36px] ${
                  isDemoMode
                    ? 'border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] text-[var(--accent-buffered)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{isDemoMode ? `Demo: ${activeDemoScenario}` : 'Demo'}</span>
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              </button>

              {demoMenuOpen && (
                <div
                  role="menu"
                  aria-label="Local demo scenarios"
                  className="absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
                >
                  <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Local Replay Scenarios
                  </p>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectScenario('ambient')}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <span>Ambient Quiet</span>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      ~39 dB
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectScenario('clap-vs-breach')}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <span>Clap vs Breach</span>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      Filter
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectScenario('offline-buffer-flush')}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <span>Buffer Sync Demo</span>
                    <span className="font-mono-num text-[11px] text-[var(--accent-buffered)]">
                      Flush
                    </span>
                  </button>

                  {isDemoMode && (
                    <>
                      <div className="my-1 border-t border-[var(--border-hairline)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setDemoMenuOpen(false)
                          onExitDemoMode()
                        }}
                        className="flex w-full items-center rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--accent-quiet)] transition-colors hover:bg-[var(--accent-quiet-soft)]"
                      >
                        Return to Live Broker
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Quiet Hours Settings Button */}
            <button
              type="button"
              onClick={onOpenConfig}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:min-h-[36px]"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span>Quiet Hours</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  )
}
