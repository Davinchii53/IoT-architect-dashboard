import { describe, expect, it } from 'vitest'
import {
  formatLocalClock,
  getClockMinutePercent,
  getNextThemeTransitionLabel,
  resolveClockTheme,
} from './useCircadianTheme'

function makeLocalDate(hour: number, minute: number): Date {
  return new Date(2026, 11, 9, hour, minute, 0, 0)
}

describe('useCircadianTheme helpers', () => {
  it('resolves morning (06:00-17:59) and night (18:00-05:59) boundaries accurately', () => {
    expect(resolveClockTheme(makeLocalDate(0, 0))).toBe('night')
    expect(resolveClockTheme(makeLocalDate(5, 59))).toBe('night')
    expect(resolveClockTheme(makeLocalDate(6, 0))).toBe('morning')
    expect(resolveClockTheme(makeLocalDate(12, 0))).toBe('morning')
    expect(resolveClockTheme(makeLocalDate(17, 59))).toBe('morning')
    expect(resolveClockTheme(makeLocalDate(18, 0))).toBe('night')
    expect(resolveClockTheme(makeLocalDate(23, 59))).toBe('night')
  })

  it('computes next theme transition label', () => {
    expect(getNextThemeTransitionLabel(makeLocalDate(9, 30))).toBe('Night theme at 18:00')
    expect(getNextThemeTransitionLabel(makeLocalDate(23, 1))).toBe('Morning theme at 06:00')
    expect(getNextThemeTransitionLabel(makeLocalDate(4, 15))).toBe('Morning theme at 06:00')
  })

  it('computes 24-hour clock minute percentage and 24h HH:mm label', () => {
    expect(getClockMinutePercent(makeLocalDate(0, 0))).toBe(0)
    expect(getClockMinutePercent(makeLocalDate(12, 0))).toBe(50)
    expect(getClockMinutePercent(makeLocalDate(18, 0))).toBe(75)
    expect(formatLocalClock(makeLocalDate(6, 5))).toBe('06:05')
    expect(formatLocalClock(makeLocalDate(23, 1))).toBe('23:01')
  })
})
