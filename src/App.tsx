import { useState } from 'react'
import { AlertTriangle, DatabaseBackup } from 'lucide-react'
import { AcousticDialCard } from './components/AcousticDialCard'
import { AlertLogPanel } from './components/AlertLogPanel'
import { ConfigDrawer } from './components/ConfigDrawer'
import { DashboardHeader } from './components/DashboardHeader'
import { NoiseTelemetryChart } from './components/NoiseTelemetryChart'
import { QuietHoursHorizonCard } from './components/QuietHoursHorizonCard'
import { useCircadianTheme } from './hooks/useCircadianTheme'
import { useSmartKosMqtt } from './hooks/useSmartKosMqtt'
import { formatWibTime } from './utils/telemetry'

export function App() {
  const {
    roomId,
    topics,
    brokerUrl,
    clientId,
    brokerState,
    brokerError,
    nodeStatus,
    telemetryHistory,
    latestTelemetry,
    alerts,
    syncedBufferedCount,
    lastBufferedSyncAt,
    totalPacketsReceived,
    lastPacketAt,
    isDemoMode,
    activeDemoScenario,
    roomConfig,
    lastConfigSyncAt,
    publishConfig,
    reconnectLive,
    clearHistory,
    runDemoScenario,
    exitDemoMode,
  } = useSmartKosMqtt()

  const {
    preference: themePreference,
    setPreference: setThemePreference,
    resolvedTheme,
    clockLabel,
    nextTransitionLabel,
    dayProgressPercent,
  } = useCircadianTheme()

  const [configOpen, setConfigOpen] = useState(false)

  const activeThresholdDb = roomConfig.threshold_db
  const isCurrentlyBreaching =
    latestTelemetry !== null && latestTelemetry.db_avg >= activeThresholdDb

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <DashboardHeader
        roomId={roomId}
        brokerUrl={brokerUrl}
        clientId={clientId}
        brokerState={brokerState}
        brokerError={brokerError}
        nodeStatus={nodeStatus}
        isDemoMode={isDemoMode}
        activeDemoScenario={activeDemoScenario}
        themePreference={themePreference}
        resolvedTheme={resolvedTheme}
        clockLabel={clockLabel}
        onThemeChange={setThemePreference}
        onReconnectLive={reconnectLive}
        onRunDemoScenario={runDemoScenario}
        onExitDemoMode={exitDemoMode}
        onOpenConfig={() => setConfigOpen(true)}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Contextual Demo / Breach / Sync Banners */}
        {(isCurrentlyBreaching || syncedBufferedCount > 0 || (brokerError && !isDemoMode)) && (
          <div className="space-y-2.5">
            {brokerError && !isDemoMode && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-breach-border)] bg-[var(--accent-breach-soft)] px-4 py-2.5 text-xs text-[var(--accent-breach)]"
              >
                <span className="font-semibold">MQTT Warning: {brokerError}</span>
                <button
                  type="button"
                  onClick={reconnectLive}
                  className="font-semibold underline hover:no-underline"
                >
                  Retry connection
                </button>
              </div>
            )}

            {isCurrentlyBreaching && latestTelemetry && (
              <div
                role="alert"
                data-testid="active-breach-banner"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--accent-breach-border)] bg-[var(--accent-breach-soft)] px-4 py-3 text-sm text-[var(--accent-breach)]"
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                  <div>
                    <span className="font-semibold">Sustained Quiet-Hours Breach Active: </span>
                    <span className="font-mono-num font-semibold">
                      {latestTelemetry.db_avg.toFixed(1)} dB avg /{' '}
                      {latestTelemetry.db_peak.toFixed(1)} dB peak
                    </span>
                    <span className="ml-2 text-xs">
                      (Limit {activeThresholdDb.toFixed(1)} dB)
                    </span>
                  </div>
                </div>
                <span className="font-mono-num text-xs font-semibold">
                  {formatWibTime(latestTelemetry.ts)}
                </span>
              </div>
            )}

            {syncedBufferedCount > 0 && (
              <div
                data-testid="buffered-sync-banner"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] px-4 py-2.5 text-xs text-[var(--accent-buffered)] sm:text-sm"
              >
                <div className="flex items-center gap-2">
                  <DatabaseBackup
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="font-semibold">Offline Buffer Synced:</strong>{' '}
                    <span className="font-mono-num font-bold">{syncedBufferedCount}</span> cached
                    reading{syncedBufferedCount === 1 ? '' : 's'} merged in chronological order from
                    the ESP32 circular RAM buffer.
                  </span>
                </div>
                {lastBufferedSyncAt && (
                  <span className="font-mono-num text-xs font-medium">
                    Synced at {formatWibTime(lastBufferedSyncAt)}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Row 1: Sculptural Acoustic Dial (5 cols) + Rolling Noise Chart (7 cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <AcousticDialCard
              latestTelemetry={latestTelemetry}
              alerts={alerts}
              syncedBufferedCount={syncedBufferedCount}
              lastBufferedSyncAt={lastBufferedSyncAt}
              thresholdDb={activeThresholdDb}
              breachDurationS={roomConfig.breach_duration_s}
              roomConfig={roomConfig}
            />
          </div>
          <div className="min-w-0 lg:col-span-7">
            <NoiseTelemetryChart
              points={telemetryHistory}
              alerts={alerts}
              thresholdDb={activeThresholdDb}
            />
          </div>
        </div>

        {/* Row 2: Breach Journal (7 cols) + Circadian Horizon & Edge Privacy (5 cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <AlertLogPanel
              alerts={alerts}
              thresholdDb={activeThresholdDb}
              breachDurationS={roomConfig.breach_duration_s}
            />
          </div>
          <div className="min-w-0 lg:col-span-5">
            <QuietHoursHorizonCard
              resolvedTheme={resolvedTheme}
              clockLabel={clockLabel}
              nextTransitionLabel={nextTransitionLabel}
              dayProgressPercent={dayProgressPercent}
              roomConfig={roomConfig}
              lastConfigSyncAt={lastConfigSyncAt}
              wildcardTopic={topics.wildcard}
              totalPacketsReceived={totalPacketsReceived}
              lastPacketAt={lastPacketAt}
              hasHistory={telemetryHistory.length > 0 || alerts.length > 0}
              onOpenConfig={() => setConfigOpen(true)}
              onClearHistory={clearHistory}
            />
          </div>
        </div>
      </main>

      <ConfigDrawer
        open={configOpen}
        configTopic={topics.config}
        config={roomConfig}
        lastConfigSyncAt={lastConfigSyncAt}
        brokerState={brokerState}
        isDemoMode={isDemoMode}
        onClose={() => setConfigOpen(false)}
        onPublishConfig={publishConfig}
      />
    </div>
  )
}

export default App
