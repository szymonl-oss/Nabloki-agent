// iCalendar (RFC 5545) feed, so the team can subscribe in Google or Outlook Calendar.
import type { CalendarEvent } from "./index";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");

/** Lines longer than 75 octets are folded with CRLF + space. */
function fold(line: string) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, "utf8") > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = "";
    }
    current += ch;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function toIcs(events: CalendarEvent[], opts: { name: string; title: (e: CalendarEvent) => string; url: (e: CalendarEvent) => string; now?: Date }) {
  const now = stamp((opts.now ?? new Date()).toISOString());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nabloki//Calendar//PL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(opts.name)}`];
  for (const e of events) {
    const start = e.allDay ? `DTSTART;VALUE=DATE:${day(e.date)}` : `DTSTART:${stamp(e.date)}`;
    const end = e.allDay ? `DTEND;VALUE=DATE:${day(new Date(Date.parse(e.date) + 86_400_000).toISOString())}` : `DTEND:${stamp(new Date(Date.parse(e.date) + 30 * 60_000).toISOString())}`;
    lines.push("BEGIN:VEVENT", `UID:${e.id}@nabloki`, `DTSTAMP:${now}`, start, end, `SUMMARY:${esc(opts.title(e))}`, `DESCRIPTION:${esc(`${e.clientName ?? ""} · ${e.campaignName}\n${opts.url(e)}`)}`, `URL:${opts.url(e)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
