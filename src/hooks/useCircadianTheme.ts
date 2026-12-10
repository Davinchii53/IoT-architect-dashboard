import { useEffect, useState } from 'react'

export type CircadianTheme = 'morning' | 'night'
export type ThemePreference = 'auto' | CircadianTheme

const localClockFormatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/**
 * Morning light UI runs from 06:00 to 17:59; Night dark UI runs from 18:00 to 05:59.
 */
export function resolveClockTheme(date: Date): CircadianTheme {
  const hour = date.getHours()
  return hour >= 6 && hour < 18 ? 'morning' : 'night'
}

export function getClockMinutePercent(date: Date): number {
  const minutes = date.getHours() * 60 + date.getMinutes()
  return (minutes / 1440) * 100
}

export function formatLocalClock(date: Date): string {
  return localClockFormatter.format(date)
}

export function getNextThemeTransitionLabel(date: Date): string {
  return resolveClockTheme(date) === 'morning'
    ? 'Night theme at 18:00'
    : 'Morning theme at 06:00'
}

export interface UseCircadianThemeResult {
  preference: ThemePreference
  setPreference: (next: ThemePreference) => void
  resolvedTheme: CircadianTheme
  now: Date
  clockLabel: string
  nextTransitionLabel: string
  dayProgressPercent: number
}

export function useCircadianTheme(): UseCircadianThemeResult {
  const [preference, setPreference] = useState<ThemePreference>('auto')
  const [now, setNow] = useState<Date>(() => new Date())

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date())
    }, 30_000)
    return () => window.clearInterval(intervalId)
  }, [])

  const resolvedTheme: CircadianTheme =
    preference === 'auto' ? resolveClockTheme(now) : preference

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.style.colorScheme = resolvedTheme === 'night' ? 'dark' : 'light'
  }, [resolvedTheme])

  return {
    preference,
    setPreference,
    resolvedTheme,
    now,
    clockLabel: formatLocalClock(now),
    nextTransitionLabel: getNextThemeTransitionLabel(now),
    dayProgressPercent: getClockMinutePercent(now),
  }
}
