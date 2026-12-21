export const labels = {
  reserve: "Envío de WhatsApp reservado",
  sent: "WhatsApp enviado",
  failed: "Envío descartado o fallido confirmado",
  other: "Otra gestión escrita del equipo",
  promise: "Promesa de pago",
  hold: "Pausa por comprobante o revisión",
  resume: "Revisión resuelta y pausa levantada",
};
export type EventKind = keyof typeof labels;
export type ReminderEvent = { kind: EventKind; day: string; until: string | null };
export const localDay = (date: Date) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit"
}).format(date);
export function dayNumber(day: string) {
  const ms = Date.parse(day + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(ms) ||
      new Date(ms).toISOString().slice(0,10) !== day) throw Error("Fecha no válida");
  return ms / 86400000;
}
export function isDue(today: string, due: string, amount: number, paid: number) {
  const days = dayNumber(today) - dayNumber(due);
  return Number.isSafeInteger(paid) && paid >= 0 && Number.isSafeInteger(amount) &&
    amount > paid && (days === -3 || days >= 0);
}
// Most recent first. Count written contacts across channels and credits for one person.
export function canRecord(rows: ReminderEvent[], event: ReminderEvent) {
  const { kind, day, until } = event;
  const now = dayNumber(day);
  if (!Object.hasOwn(labels, kind)) return false;
  if (kind === "promise") {
    if (!until) return false;
    const delay = dayNumber(until) - now;
    return delay >= 0 && delay <= 7;
  }
  if (until !== null) return false;
  const pending = rows.find(e => ["reserve","sent","failed"].includes(e.kind))?.kind === "reserve";
  if (kind === "sent" || kind === "failed") return pending;
  const paused = rows.find(e => e.kind === "hold" || e.kind === "resume")?.kind === "hold";
  if (kind === "resume") return paused;
  if (kind === "hold") return !paused;
  if (kind === "other") return true;
  if (pending || paused || new Date(day + "T00:00:00Z").getUTCDay() === 0) return false;
  if (rows.some(e => e.kind === "promise" && e.until && e.until >= day)) return false;
  const contacts = rows.filter(e => e.kind === "sent" || e.kind === "other");
  return !rows.some(e => e.kind === "reserve" && e.day === day) &&
    !contacts.some(e => now - dayNumber(e.day) < 2) &&
    contacts.filter(e => now - dayNumber(e.day) < 7).length < 2;
}
