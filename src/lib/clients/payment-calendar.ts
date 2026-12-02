import "server-only";
import { clientPool, clientTable as t } from "./db";
import { todayChile } from "./sales";

const monthFormat = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "UTC" });
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);

export function calendarPeriod(month?: string, day?: string, today = todayChile()) {
  const selectedMonth = typeof month === "string" && /^[2-8]\d{3}-(0[1-9]|1[0-2])$/.test(month) ? month : today.slice(0, 7);
  const start = `${selectedMonth}-01`;
  const first = utcDay(start), year = first.getUTCFullYear(), index = first.getUTCMonth();
  const end = isoDay(new Date(Date.UTC(year, index + 1, 1)));
  const selectedDay = typeof day === "string" && /^\d{4}-\d{2}-(0[1-9]|[12]\d|3[01])$/.test(day) && day >= start && day < end && isoDay(utcDay(day)) === day ? day : null;
  return {
    start, end, today, month: selectedMonth, day: selectedDay,
    label: monthFormat.format(first),
    dayLabel: selectedDay ? dayFormat.format(utcDay(selectedDay)) : null,
    previous: isoDay(new Date(Date.UTC(year, index - 1, 1))).slice(0, 7),
    following: end.slice(0, 7),
    offset: (first.getUTCDay() + 6) % 7,
    days: new Date(Date.UTC(year, index + 1, 0)).getUTCDate(),
  };
}

type CalendarSale = {
  saleId: string; customerId: string; customer: string; product: string;
  control: string | null; date: string; amount: number;
};
export type CalendarInstallment = CalendarSale & {
  id: string; number: number; pending: number; remaining: number;
  signatureRecorded: boolean;
};
export type CalendarPayment = CalendarSale & {
  id: string; interest: number; method: "cash" | "transfer" | null; hasReceipt: boolean;
};

export async function getPaymentCalendar(period: ReturnType<typeof calendarPeriod>) {
  const sales = t("oc_client_sales"), users = t("oc_client_user"), controls = t("oc_client_sale_controls");
  const installments = t("oc_client_installments"), payments = t("oc_client_payments"), receipts = t("oc_client_payment_receipts");
  const saleFields = 's.id AS "saleId", u.id AS "customerId", u.name AS customer, s.product_name AS product, c.control_number AS control';
  const [pending, registered, totals] = await Promise.all([
    clientPool().query<CalendarInstallment>(`
      SELECT ${saleFields}, i.id, i.number, i.due_date::text AS date, i.amount, i.amount-i.paid AS pending, s.remaining,
        (s.signed_at IS NOT NULL) AS "signatureRecorded"
      FROM ${installments} i JOIN ${sales} s ON s.id=i.sale_id JOIN ${users} u ON u.id=s.user_id
      LEFT JOIN ${controls} c ON c.sale_id=s.id
      WHERE s.status='active' AND s.remaining>0 AND i.paid<i.amount
        AND (i.due_date >= $1::date AND i.due_date < $2::date OR i.due_date < LEAST($1::date,$3::date))
      ORDER BY i.due_date, u.name, s.id, i.number
    `, [period.start, period.end, period.today]),
    clientPool().query<CalendarPayment>(`
      SELECT ${saleFields}, p.id, p.paid_on::text AS date, p.amount, p.interest_amount AS interest, r.method,
        (r.receipt_hash IS NOT NULL) AS "hasReceipt"
      FROM ${payments} p JOIN ${sales} s ON s.id=p.sale_id JOIN ${users} u ON u.id=s.user_id
      LEFT JOIN ${controls} c ON c.sale_id=s.id LEFT JOIN ${receipts} r ON r.payment_id=p.id
      WHERE s.status='active' AND p.reversed_at IS NULL AND (p.amount>0 OR p.interest_amount>0)
        AND p.paid_on >= $1::date AND p.paid_on < $2::date
      ORDER BY p.paid_on DESC, p.created_at DESC, p.id
    `, [period.start, period.end]),
    clientPool().query<{ overdue: string; today: string }>(`
      SELECT coalesce(sum(i.amount-i.paid) FILTER (WHERE i.due_date < $1::date), 0) AS overdue,
        coalesce(sum(i.amount-i.paid) FILTER (WHERE i.due_date = $1::date), 0) AS today
      FROM ${installments} i JOIN ${sales} s ON s.id=i.sale_id
      WHERE s.status='active' AND s.remaining>0 AND i.paid<i.amount AND i.due_date <= $1::date
    `, [period.today]),
  ]);
  const month = pending.rows.filter(row => row.date >= period.start);
  return {
    month, overdue: pending.rows.filter(row => row.date < period.start), registered: registered.rows,
    overdueCapital: Number(totals.rows[0]?.overdue ?? 0), dueToday: Number(totals.rows[0]?.today ?? 0),
  };
}
