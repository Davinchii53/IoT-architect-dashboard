import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Activity, DatabaseBackup } from 'lucide-react'
import {
  DEFAULT_THRESHOLD_DB,
  MAX_CHART_CAPACITY,
  MIN_CHART_CAPACITY,
} from '../config/mqttConfig'
import type { AlertRecord, TelemetryPoint } from '../types/mqtt'
import { formatWibTime } from '../utils/telemetry'

interface NoiseTelemetryChartProps {
  points: TelemetryPoint[]
  alerts: AlertRecord[]
  thresholdDb?: number
}

const CHART_HEIGHT = 310
const MARGIN = { top: 20, right: 20, bottom: 34, left: 46 }
const Y_MIN_DB = 25

function computeY(db: number, yMaxDb: number, plotHeight: number): number {
  const clamped = Math.max(Y_MIN_DB, Math.min(yMaxDb, db))
  const ratio = (clamped - Y_MIN_DB) / (yMaxDb - Y_MIN_DB)
  return MARGIN.top + plotHeight - ratio * plotHeight
}

function computeX(index: number, total: number, plotWidth: number): number {
  if (total <= 1) {
    return MARGIN.left + plotWidth / 2
  }
  return MARGIN.left + (index / (total - 1)) * plotWidth
}

export function NoiseTelemetryChart({
  points,
  alerts,
  thresholdDb = DEFAULT_THRESHOLD_DB,
}: NoiseTelemetryChartProps) {
  const [windowSize, setWindowSize] = useState<60 | 100>(MAX_CHART_CAPACITY as 100)
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [containerWidth, setContainerWidth] = useState<number>(720)
  const gradientId = useId()

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry && entry.contentRect.width > 0) {
        setContainerWidth(Math.round(entry.contentRect.width))
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const visiblePoints = useMemo(() => {
    const count = Math.max(MIN_CHART_CAPACITY, windowSize)
    return points.slice(-count)
  }, [points, windowSize])

  const bufferedInWindow = useMemo(
    () => visiblePoints.filter((p) => p.buffered).length,
    [visiblePoints],
  )

  const yMaxDb = useMemo(() => {
    let maxVal = Math.max(80, thresholdDb)
    for (const p of visiblePoints) {
      if (p.db_peak > maxVal) maxVal = p.db_peak
      if (p.db_avg > maxVal) maxVal = p.db_avg
    }
    return Math.ceil((maxVal + 5) / 10) * 10
  }, [visiblePoints, thresholdDb])

  const plotWidth = Math.max(200, containerWidth - MARGIN.left - MARGIN.right)
  const plotHeight = CHART_HEIGHT - MARGIN.top - MARGIN.bottom

  const avgPath = useMemo(() => {
    if (visiblePoints.length === 0) return ''
    return visiblePoints
      .map((p, idx) => {
        const x = computeX(idx, visiblePoints.length, plotWidth)
        const y = computeY(p.db_avg, yMaxDb, plotHeight)
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
      })
      .join(' ')
  }, [visiblePoints, plotWidth, plotHeight, yMaxDb])

  const areaPath = useMemo(() => {
    if (visiblePoints.length === 0) return ''
    const baselineY = MARGIN.top + plotHeight
    const firstX = computeX(0, visiblePoints.length, plotWidth)
    const lastX = computeX(visiblePoints.length - 1, visiblePoints.length, plotWidth)
    return `${avgPath} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`
  }, [avgPath, visiblePoints.length, plotWidth, plotHeight])

  const peakPath = useMemo(() => {
    if (visiblePoints.length === 0) return ''
    return visiblePoints
      .map((p, idx) => {
        const x = computeX(idx, visiblePoints.length, plotWidth)
        const y = computeY(p.db_peak, yMaxDb, plotHeight)
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
      })
      .join(' ')
  }, [visiblePoints, plotWidth, plotHeight, yMaxDb])

  const yTicks = useMemo(() => {
    const ticks: number[] = []
    for (let db = 30; db <= yMaxDb; db += 10) {
      ticks.push(db)
    }
    return ticks
  }, [yMaxDb])

  const xTickIndices = useMemo(() => {
    const n = visiblePoints.length
    if (n === 0) return []
    if (n <= 4) return visiblePoints.map((_, i) => i)
    const steps = 4
    const indices = new Set<number>()
    for (let i = 0; i <= steps; i++) {
      indices.add(Math.round((i / steps) * (n - 1)))
    }
    return Array.from(indices)
  }, [visiblePoints])

  const visibleAlertPins = useMemo(() => {
    if (visiblePoints.length === 0 || alerts.length === 0) return []
    const minTs = visiblePoints[0].ts
    const maxTs = visiblePoints[visiblePoints.length - 1].ts
    const pins: Array<{ alert: AlertRecord; x: number; y: number }> = []

    for (const alert of alerts) {
      if (alert.ts < minTs - 4 || alert.ts > maxTs + 4) continue
      let nearestIdx = 0
      let nearestDiff = Number.POSITIVE_INFINITY
      visiblePoints.forEach((p, idx) => {
        const diff = Math.abs(p.ts - alert.ts)
        if (diff < nearestDiff) {
          nearestDiff = diff
          nearestIdx = idx
        }
      })
      pins.push({
        alert,
        x: computeX(nearestIdx, visiblePoints.length, plotWidth),
        y: computeY(alert.db_avg, yMaxDb, plotHeight),
      })
    }
    return pins
  }, [alerts, visiblePoints, plotWidth, plotHeight, yMaxDb])

  const thresholdY = computeY(thresholdDb, yMaxDb, plotHeight)
  const safeHoveredIndex =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < visiblePoints.length
      ? hoveredIndex
      : null
  const hoveredPoint = safeHoveredIndex !== null ? visiblePoints[safeHoveredIndex] : null

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (visiblePoints.length === 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = e.clientX - rect.left - MARGIN.left
    if (visiblePoints.length === 1) {
      setHoveredIndex(0)
      return
    }
    const clampedRatio = Math.max(0, Math.min(1, relX / plotWidth))
    const idx = Math.round(clampedRatio * (visiblePoints.length - 1))
    setHoveredIndex(idx)
  }

  return (
    <section
      aria-label="Real-time decibel telemetry chart"
      className="flex min-w-0 flex-col rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-normal text-[var(--text-primary)] sm:text-2xl">
              Acoustic Timeline
            </h2>
            {bufferedInWindow > 0 && (
              <span
                data-testid="chart-buffered-badge"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-buffered-border)] bg-[var(--accent-buffered-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-buffered)]"
              >
                <DatabaseBackup className="h-3 w-3 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-num">{bufferedInWindow} buffered synced</span>
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Rolling <span className="font-mono-num">db_avg</span> and{' '}
            <span className="font-mono-num">db_peak</span> readings against the{' '}
            <span className="font-mono-num">{thresholdDb.toFixed(1)} dB</span> quiet-hours ceiling.
          </p>
        </div>

        {/* Rolling Window Controls */}
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] p-0.5">
          {([60, 100] as const).map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => setWindowSize(size)}
              className={`min-h-[36px] whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors sm:min-h-[30px] ${
                windowSize === size
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Last {size} pts
            </button>
          ))}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[var(--border-hairline)] pb-3 text-xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full bg-[var(--accent-quiet)]"
          />
          <span>
            Average (<span className="font-mono-num">db_avg</span>)
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-0.5 w-4 border-t-2 border-dashed border-[var(--accent-peak)]"
          />
          <span>
            Peak (<span className="font-mono-num">db_peak</span>)
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-0.5 w-4 border-t-2 border-dashed border-[var(--accent-breach)]"
          />
          <span>Threshold ({thresholdDb.toFixed(1)} dB)</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-buffered)]">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 rotate-45 border border-[var(--accent-buffered)] bg-[var(--accent-buffered-soft)]"
          />
          <span>
            Buffered (<span className="font-mono-num">buffered: true</span>)
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-breach)]">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full border border-[var(--bg-surface)] bg-[var(--accent-breach)]"
          />
          <span>Sustained Alert</span>
        </span>
      </div>

      {/* Chart Area */}
      <div ref={containerRef} className="relative mt-4 w-full min-w-0">
        {visiblePoints.length === 0 ? (
          <div className="flex h-[310px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-4 text-center">
            <Activity
              className="h-7 w-7 text-[var(--text-muted)]"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">
              Waiting for Live Telemetry
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
              Subscribed to{' '}
              <span className="font-mono-num text-[var(--text-secondary)]">
                smartkos/kos_kamar_01/telemetry
              </span>
              . Readings arrive every 2 seconds when the ESP32 node is online, or open Demo in the
              header to replay scenarios locally.
            </p>
          </div>
        ) : (
          <div className="relative">
            <svg
              role="img"
              aria-label="Real-time decibel level chart"
              width={containerWidth}
              height={CHART_HEIGHT}
              viewBox={`0 0 ${containerWidth} ${CHART_HEIGHT}`}
              className="block w-full select-none overflow-visible"
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setHoveredIndex(null)}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-area-top)" />
                  <stop offset="100%" stopColor="var(--chart-area-bottom)" />
                </linearGradient>
              </defs>

              {/* Above-threshold subtle danger zone */}
              <rect
                x={MARGIN.left}
                y={MARGIN.top}
                width={plotWidth}
                height={Math.max(0, thresholdY - MARGIN.top)}
                fill="var(--chart-breach-zone)"
              />

              {/* Horizontal Gridlines & Y Ticks */}
              {yTicks.map((db) => {
                const y = computeY(db, yMaxDb, plotHeight)
                return (
                  <g key={db}>
                    <line
                      x1={MARGIN.left}
                      x2={MARGIN.left + plotWidth}
                      y1={y}
                      y2={y}
                      stroke="var(--chart-grid)"
                      strokeWidth="1"
                    />
                    <text
                      x={MARGIN.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="font-mono-num fill-[var(--text-muted)] text-[10px]"
                    >
                      {db}
                    </text>
                  </g>
                )
              })}

              {/* Y-axis unit label */}
              <text
                x={12}
                y={MARGIN.top + 8}
                className="font-mono-num fill-[var(--text-muted)] text-[10px] font-semibold"
              >
                dB
              </text>

              {/* Buffered point vertical bands */}
              {visiblePoints.map((point, idx) => {
                if (!point.buffered) return null
                const x = computeX(idx, visiblePoints.length, plotWidth)
                const stepW =
                  visiblePoints.length > 1
                    ? Math.max(4, plotWidth / visiblePoints.length)
                    : 12
                return (
                  <rect
                    key={`buf-band-${point.id}`}
                    x={x - stepW / 2}
                    y={MARGIN.top}
                    width={stepW}
                    height={plotHeight}
                    fill="var(--chart-buffered-band)"
                  />
                )
              })}

              {/* Quiet-Hours Threshold Reference Line */}
              <line
                data-testid="chart-threshold-line"
                x1={MARGIN.left}
                x2={MARGIN.left + plotWidth}
                y1={thresholdY}
                y2={thresholdY}
                stroke="var(--accent-breach)"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
              <g
                transform={`translate(${MARGIN.left + plotWidth - 78}, ${Math.max(MARGIN.top + 2, thresholdY - 18)})`}
              >
                <rect
                  width="76"
                  height="16"
                  rx="4"
                  fill="var(--accent-breach-soft)"
                  stroke="var(--accent-breach-border)"
                />
                <text
                  data-testid="chart-threshold-label"
                  x="38"
                  y="11"
                  textAnchor="middle"
                  className="font-mono-num fill-[var(--accent-breach)] text-[10px] font-semibold"
                >
                  {thresholdDb.toFixed(1)} dB
                </text>
              </g>

              {/* Area + Avg + Peak Paths */}
              {visiblePoints.length > 1 && (
                <>
                  <path d={areaPath} fill={`url(#${gradientId})`} />
                  <path
                    d={peakPath}
                    fill="none"
                    stroke="var(--accent-peak)"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    strokeLinejoin="round"
                  />
                  <path
                    d={avgPath}
                    fill="none"
                    stroke="var(--accent-quiet)"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </>
              )}

              {/* Data Points */}
              {visiblePoints.map((point, idx) => {
                const x = computeX(idx, visiblePoints.length, plotWidth)
                const yAvg = computeY(point.db_avg, yMaxDb, plotHeight)

                if (point.buffered) {
                  return (
                    <g key={`pt-${point.id}`} data-buffered="true">
                      <polygon
                        points={`${x},${yAvg - 5} ${x + 5},${yAvg} ${x},${yAvg + 5} ${x - 5},${yAvg}`}
                        fill="var(--accent-buffered)"
                        stroke="var(--bg-surface)"
                        strokeWidth="1.2"
                      />
                    </g>
                  )
                }

                if (point.db_avg >= thresholdDb || visiblePoints.length <= 20) {
                  return (
                    <circle
                      key={`pt-${point.id}`}
                      cx={x}
                      cy={yAvg}
                      r={point.db_avg >= thresholdDb ? 3.8 : 2.5}
                      fill={
                        point.db_avg >= thresholdDb
                          ? 'var(--accent-breach)'
                          : 'var(--accent-quiet)'
                      }
                      stroke="var(--bg-surface)"
                      strokeWidth="1"
                    />
                  )
                }

                return null
              })}

              {/* Sustained Alert Overlay Pins */}
              {visibleAlertPins.map(({ alert, x, y }) => (
                <g key={`pin-${alert.id}`}>
                  <circle cx={x} cy={y} r="7" fill="var(--accent-breach)" fillOpacity="0.22" />
                  <circle
                    cx={x}
                    cy={y}
                    r="3.8"
                    fill="var(--accent-breach)"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.5"
                  />
                </g>
              ))}

              {/* X Axis Time Labels (WIB) */}
              {xTickIndices.map((idx) => {
                const point = visiblePoints[idx]
                if (!point) return null
                const x = computeX(idx, visiblePoints.length, plotWidth)
                return (
                  <text
                    key={`xtick-${point.id}-${idx}`}
                    x={x}
                    y={CHART_HEIGHT - 8}
                    textAnchor="middle"
                    className="font-mono-num fill-[var(--text-muted)] text-[10px]"
                  >
                    {formatWibTime(point.ts).replace(' WIB', '')}
                  </text>
                )
              })}

              {/* Hover Crosshair */}
              {safeHoveredIndex !== null && hoveredPoint && (
                <g>
                  <line
                    x1={computeX(safeHoveredIndex, visiblePoints.length, plotWidth)}
                    x2={computeX(safeHoveredIndex, visiblePoints.length, plotWidth)}
                    y1={MARGIN.top}
                    y2={MARGIN.top + plotHeight}
                    stroke="var(--text-muted)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={computeX(safeHoveredIndex, visiblePoints.length, plotWidth)}
                    cy={computeY(hoveredPoint.db_avg, yMaxDb, plotHeight)}
                    r="5"
                    fill={
                      hoveredPoint.buffered
                        ? 'var(--accent-buffered)'
                        : hoveredPoint.db_avg >= thresholdDb
                          ? 'var(--accent-breach)'
                          : 'var(--accent-quiet)'
                    }
                    stroke="var(--bg-surface)"
                    strokeWidth="2"
                  />
                </g>
              )}
            </svg>

            {/* Floating Hover Tooltip */}
            {hoveredPoint && safeHoveredIndex !== null && (
              <div
                className="pointer-events-none absolute top-2 z-10 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3.5 py-2.5 text-xs shadow-md backdrop-blur-xs"
                style={{
                  left:
                    computeX(safeHoveredIndex, visiblePoints.length, plotWidth) >
                    containerWidth * 0.62
                      ? undefined
                      : `${Math.max(
                          12,
                          computeX(safeHoveredIndex, visiblePoints.length, plotWidth) + 12,
                        )}px`,
                  right:
                    computeX(safeHoveredIndex, visiblePoints.length, plotWidth) >
                    containerWidth * 0.62
                      ? `${Math.max(
                          12,
                          containerWidth -
                            computeX(safeHoveredIndex, visiblePoints.length, plotWidth) +
                            12,
                        )}px`
                      : undefined,
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                    {formatWibTime(hoveredPoint.ts)}
                  </span>
                  {hoveredPoint.buffered ? (
                    <span className="rounded-full bg-[var(--accent-buffered-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-buffered)]">
                      Buffered / Synced
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--accent-quiet-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-quiet)]">
                      Live
                    </span>
                  )}
                </div>
                <div className="font-mono-num mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                  <span className="text-[var(--text-muted)]">db_avg:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {hoveredPoint.db_avg.toFixed(1)} dB
                  </span>
                  <span className="text-[var(--text-muted)]">db_peak:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {hoveredPoint.db_peak.toFixed(1)} dB
                  </span>
                  <span className="text-[var(--text-muted)]">quiet_hours:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {(hoveredPoint.quiet_active ?? hoveredPoint.quiet_hours) ? 'active' : 'inactive'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
