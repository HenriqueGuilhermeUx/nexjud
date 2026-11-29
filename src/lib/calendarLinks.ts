// Lembrete de prazo na agenda do advogado: link do Google Agenda e arquivo .ics
// (Outlook, Apple Calendário). O evento é de dia inteiro, no dia do vencimento.

export type CalendarEvent = { title: string; date: string; details?: string; url?: string | null }

const compact = (iso: string) => iso.slice(0, 10).replace(/-/g, "")

function nextDay(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 1))
  return next.toISOString().slice(0, 10)
}

export function googleCalendarUrl(event: CalendarEvent): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title.slice(0, 200),
    dates: `${compact(event.date)}/${compact(nextDay(event.date))}`,
    details: [event.details, event.url].filter(Boolean).join("\n\n").slice(0, 1500),
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

function escapeIcs(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n")
}

export function icsContent(event: CalendarEvent, uid: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NexJud//Prazos//PT-BR",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}@nexjudsolucoes.com.br`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(event.date)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(event.date))}`,
    `SUMMARY:${escapeIcs(event.title.slice(0, 200))}`,
    `DESCRIPTION:${escapeIcs([event.details, event.url].filter(Boolean).join("\n\n").slice(0, 1500))}`,
    "BEGIN:VALARM",
    "TRIGGER:-P1D",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(event.title.slice(0, 120))}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n")
}

export function downloadIcs(event: CalendarEvent, uid: string) {
  const blob = new Blob([icsContent(event, uid)], { type: "text/calendar;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `prazo-${event.date}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function whatsappUrl(message: string) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}

export function mailtoUrl(subject: string, body: string) {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** Dias corridos entre hoje (no fuso do aparelho) e a data ISO (negativo se já passou). */
export function daysUntil(iso: string, today = new Date()): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const due = Date.UTC(y, m - 1, d)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((due - now) / 86_400_000)
}
