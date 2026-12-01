const pad2 = (n: number): string => String(n).padStart(2, '0')

/** 本地日期 → YYYY-MM-DD */
export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** YYYY-MM-DD → 本地零点 Date */
export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function todayKey(): string {
  return toDateKey(new Date())
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  next.setDate(next.getDate() + days)
  return next
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

interface CalendarCell {
  date: Date
  key: string
}

function getWeekStart(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7))
}

function getCalendarCells(start: Date, length: number): CalendarCell[] {
  return Array.from({ length }, (_, index) => {
    const date = addDays(start, index)
    return { date, key: toDateKey(date) }
  })
}

export function getWeekGrid(date: Date): CalendarCell[] {
  return getCalendarCells(getWeekStart(date), 7)
}

/** 月视图网格：周一为每周第一天，固定 6 行 × 7 列 */
export function getMonthGrid(year: number, monthIndex: number): CalendarCell[] {
  return getCalendarCells(getWeekStart(new Date(year, monthIndex, 1)), 42)
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  return `${year} 年 ${monthIndex + 1} 月`
}

export function formatWeekTitle(start: Date, end: Date): string {
  const firstMonth = formatMonthTitle(start.getFullYear(), start.getMonth())
  let lastMonth = ''
  if (start.getFullYear() !== end.getFullYear()) {
    lastMonth = `${formatMonthTitle(end.getFullYear(), end.getMonth())} `
  } else if (start.getMonth() !== end.getMonth()) {
    lastMonth = `${end.getMonth() + 1} 月 `
  }
  return `${firstMonth} ${start.getDate()} 日 – ${lastMonth}${end.getDate()} 日`
}
