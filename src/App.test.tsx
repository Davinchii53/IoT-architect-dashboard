import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

class MockLiveClient {
  private listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  public connected = false
  public published: Array<{ topic: string; payload: string; opts: unknown }> = []

  on(event: string, listener: (...args: unknown[]) => void) {
    const current = this.listeners.get(event) ?? []
    current.push(listener)
    this.listeners.set(event, current)
    return this
  }

  subscribe(_topic: string, _opts: unknown, cb?: (err: Error | null) => void) {
    cb?.(null)
  }

  publish(topic: string, payload: string, opts: unknown, cb?: (err?: Error) => void) {
    this.published.push({ topic, payload, opts })
    cb?.()
  }

  end() {
    this.connected = false
  }

  emit(event: string, ...args: unknown[]) {
    if (event === 'connect') this.connected = true
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args)
    }
  }
}

let activeClient: MockLiveClient

vi.mock('mqtt', () => ({
  default: {
    connect: vi.fn(() => {
      activeClient = new MockLiveClient()
      return activeClient
    }),
  },
}))

describe('Smart Kos Dashboard integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('renders live status, telemetry KPIs, sustained alerts, and buffered packet catch-up', () => {
    render(<App />)

    expect(screen.getByText('Smart Kos')).toBeInTheDocument()
    expect(screen.getByText('kos_kamar_01')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-db-avg')).toHaveTextContent('—')
    expect(screen.getByTestId('theme-switcher')).toBeInTheDocument()

    act(() => {
      activeClient.emit('connect')
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/status',
        JSON.stringify({ online: true, ip: '192.168.1.42' }),
      )
    })

    expect(screen.getByTestId('broker-status-badge')).toHaveTextContent('Broker Connected')
    expect(screen.getByTestId('node-status-badge')).toHaveTextContent('Node Online')
    expect(screen.getByTestId('node-status-badge')).toHaveTextContent('192.168.1.42')

    act(() => {
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/telemetry',
        JSON.stringify({
          ts: 1764950400,
          db_avg: 41.2,
          db_peak: 46.8,
          quiet_hours: true,
          buffered: false,
        }),
      )
    })

    expect(screen.getByTestId('quiet-hours-badge')).toHaveTextContent('Quiet Hours Active')
    expect(screen.getByTestId('kpi-db-avg')).toHaveTextContent('41.2')
    expect(screen.getByTestId('kpi-db-peak')).toHaveTextContent('46.8 dB')
    expect(screen.getByTestId('kpi-room-state')).toHaveTextContent('Quiet')

    // Sustained breach alert + buffered telemetry catch-up
    act(() => {
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/telemetry',
        JSON.stringify({
          ts: 1764950394,
          db_avg: 65.4,
          db_peak: 71.0,
          quiet_hours: true,
          buffered: true,
        }),
      )
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/alert',
        JSON.stringify({
          ts: 1764950412,
          db_avg: 68.5,
          db_peak: 74.1,
          duration_s: 4,
          threshold_db: 60.0,
          buffered: true,
        }),
      )
    })

    expect(screen.getByTestId('kpi-alert-count')).toHaveTextContent('1')
    expect(screen.getByTestId('kpi-buffered-count')).toHaveTextContent('2')
    expect(screen.getByTestId('buffered-sync-banner')).toHaveTextContent('2')
    expect(screen.getByTestId('chart-buffered-badge')).toHaveTextContent('1 buffered synced')

    const alertItem = screen.getByTestId('alert-log-item')
    expect(alertItem).toHaveTextContent('05 Dec, 23:00:12 WIB')
    expect(alertItem).toHaveTextContent('68.5 dB')
    expect(alertItem).toHaveTextContent('74.1 dB')
    expect(alertItem).toHaveTextContent('4s')
    expect(screen.getByTestId('alert-buffered-badge')).toHaveTextContent('Buffered / Synced')

    // LWT offline update
    act(() => {
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/status',
        JSON.stringify({ online: false }),
      )
    })

    expect(screen.getByTestId('node-status-badge')).toHaveTextContent('Node Offline (LWT)')

    // Circadian theme controls: Morning / Night / Auto
    fireEvent.click(screen.getByRole('button', { name: 'Morning' }))
    expect(document.documentElement.dataset.theme).toBe('morning')

    fireEvent.click(screen.getByRole('button', { name: 'Night' }))
    expect(document.documentElement.dataset.theme).toBe('night')

    fireEvent.click(screen.getByRole('button', { name: /Auto/i }))
    expect(['morning', 'night']).toContain(document.documentElement.dataset.theme)
  })

  it('hydrates config from localStorage and updates dynamically from retained/live MQTT /config', () => {
    window.localStorage.setItem(
      'smartkos_config_kos_kamar_01',
      JSON.stringify({
        enabled: true,
        start_hour: 0,
        end_hour: 0,
        threshold_db: 52.5,
        breach_duration_s: 6,
      }),
    )

    render(<App />)

    expect(screen.getByTestId('quiet-window-summary')).toHaveTextContent('24/7 (Always On)')
    expect(screen.getByTestId('noise-filter-summary')).toHaveTextContent(
      '52.5 dB sustained 6+ seconds',
    )

    act(() => {
      activeClient.emit('connect')
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/telemetry',
        JSON.stringify({
          ts: 1764950400,
          db_avg: 55.0,
          db_peak: 58.2,
          quiet_hours: true,
          buffered: false,
        }),
      )
    })

    // 55.0 dB breaches the hydrated 52.5 dB threshold
    expect(screen.getByTestId('chart-threshold-label')).toHaveTextContent('52.5 dB')
    expect(screen.getByTestId('kpi-room-state')).toHaveTextContent('Loud / Breach')

    // Incoming retained/live config raises threshold to 65.0 dB, sets breach_duration_s to 10, and changes schedule to 22:00 - 06:00
    act(() => {
      activeClient.emit(
        'message',
        'smartkos/kos_kamar_01/config',
        JSON.stringify({
          enabled: true,
          start_hour: 22,
          end_hour: 6,
          threshold_db: 65.0,
          breach_duration_s: 10,
        }),
      )
    })

    expect(screen.getByTestId('chart-threshold-label')).toHaveTextContent('65.0 dB')
    expect(screen.getByTestId('kpi-room-state')).toHaveTextContent('Quiet')
    expect(screen.getByTestId('quiet-window-summary')).toHaveTextContent('22:00 – 06:00')
    expect(screen.getByTestId('noise-filter-summary')).toHaveTextContent(
      '65.0 dB sustained 10+ seconds',
    )
    expect(JSON.parse(window.localStorage.getItem('smartkos_config_kos_kamar_01') ?? '{}')).toEqual(
      {
        enabled: true,
        start_hour: 22,
        end_hour: 6,
        threshold_db: 65,
        breach_duration_s: 10,
      },
    )
  })

  it('persists Quiet Hours Settings to localStorage and publishes retained MQTT config on Save', async () => {
    render(<App />)

    act(() => {
      activeClient.emit('connect')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Quiet Hours' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('config-start-hour'), { target: { value: '0' } })
    fireEvent.change(screen.getByTestId('config-end-hour'), { target: { value: '0' } })
    expect(screen.getByTestId('config-schedule-mode')).toHaveTextContent('24/7 Mode')

    fireEvent.change(screen.getByTestId('config-threshold-input'), { target: { value: '55.5' } })
    fireEvent.change(screen.getByTestId('config-breach-duration-input'), {
      target: { value: '12' },
    })
    fireEvent.click(screen.getByTestId('config-enabled-toggle'))

    await act(async () => {
      fireEvent.click(screen.getByTestId('config-save-button'))
    })

    expect(activeClient.published).toHaveLength(1)
    expect(activeClient.published[0]).toEqual({
      topic: 'smartkos/kos_kamar_01/config',
      payload: JSON.stringify({
        enabled: false,
        start_hour: 0,
        end_hour: 0,
        threshold_db: 55.5,
        breach_duration_s: 12,
      }),
      opts: { qos: 1, retain: true },
    })

    expect(JSON.parse(window.localStorage.getItem('smartkos_config_kos_kamar_01') ?? '{}')).toEqual(
      {
        enabled: false,
        start_hour: 0,
        end_hour: 0,
        threshold_db: 55.5,
        breach_duration_s: 12,
      },
    )

    expect(screen.getByTestId('config-save-button')).toHaveTextContent('Saved & synced')
    expect(screen.getByTestId('quiet-window-summary')).toHaveTextContent('Disabled')
    expect(screen.getByTestId('noise-filter-summary')).toHaveTextContent(
      '55.5 dB sustained 12+ seconds',
    )
  })
})
