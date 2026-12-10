import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

class MockLiveClient {
  private listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  public connected = false

  on(event: string, listener: (...args: unknown[]) => void) {
    const current = this.listeners.get(event) ?? []
    current.push(listener)
    this.listeners.set(event, current)
    return this
  }

  subscribe(_topic: string, _opts: unknown, cb?: (err: Error | null) => void) {
    cb?.(null)
  }

  publish(_topic: string, _payload: string, _opts: unknown, cb?: (err?: Error) => void) {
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
})
