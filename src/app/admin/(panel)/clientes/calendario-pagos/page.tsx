import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AttachPaymentReceipt } from "@/components/clients/AttachPaymentReceipt";
import { RecordPayment } from "@/components/clients/RecordPayment";
import { customerAdminSession } from "@/lib/clients/admin";
import { previewInstallmentReminders } from "@/lib/clients/installment-reminders";
import { calendarPeriod, getPaymentCalendar, type CalendarInstallment } from "@/lib/clients/payment-calendar";
import { clp } from "@/lib/clients/types";
import ui from "@/components/clients/ClientSpace.module.css";
import styles from "./PaymentCalendar.module.css";

export const dynamic = "force-dynamic";
const path = "/admin/clientes/calendario-pagos";
const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const shortDate = (date: string) => date.split("-").reverse().join("/");
const sumPending = (rows: CalendarInstallment[]) => rows.reduce((total, row) => total + row.pending, 0);
function customerLink(row: { customerId: string; saleId: string }, signature = false) {
  const params = new URLSearchParams({ cobro: row.saleId });
  if (signature) params.set("firma", "1");
  return `/admin/clientes/${encodeURIComponent(row.customerId)}?${params}${signature ? "#firma" : "#cobro"}`;
}

function calendarLink(month: string, day?: string | null, installment?: string) {
  const params = new URLSearchParams({ mes: month });
  if (day) params.set("dia", day);
  if (installment) params.set("abono", installment);
  return `${path}?${params}`;
}

type Props = { searchParams: Promise<{ mes?: string; dia?: string; abono?: string }> };

export default async function PaymentCalendarPage({ searchParams }: Props) {
  const staff = await customerAdminSession(true);
  if (!staff) return <AdminAccessDenied />;
  const { mes, dia, abono } = await searchParams;
  const period = calendarPeriod(mes, dia);
  let data;
  let reminders: Awaited<ReturnType<typeof previewInstallmentReminders>> | null = null;
  try {
    [data, reminders] = await Promise.all([
      getPaymentCalendar(period),
      staff.role === "seller" ? null : previewInstallmentReminders().catch(() => null),
    ]);
  } catch {
    return <main className={styles.page} id="contenido-principal">
      <h1>Calendario de pagos</h1>
      <p role="alert">No pudimos cargar el calendario. Inténtalo nuevamente.</p>
      <Link href={calendarLink(period.month, period.day)}>Reintentar</Link>
    </main>;
  }
  const monthRows = period.day ? data.month.filter(row => row.date === period.day) : data.month;
  const registered = period.day ? data.registered.filter(row => row.date === period.day) : data.registered;
  const dueByDay = new Map<string, { count: number; pending: number }>();
  for (const row of data.month) {
    const current = dueByDay.get(row.date) ?? { count: 0, pending: 0 };
    current.count += 1;
    current.pending += row.pending;
    dueByDay.set(row.date, current);
  }
  const selected = [...monthRows, ...data.overdue].find(row => row.id === abono);
  const paymentRows = (rows: CalendarInstallment[]) => <ul className={styles.rows}>
    {rows.map(row => (
      <li key={row.id}>
        <div className={styles.row}>
          <div>
            <Link href={customerLink(row)} className={styles.customer}>{row.customer}</Link>
            <p>{row.product}{row.control ? ` · ${row.control}` : ""}</p>
            <p>Cuota {row.number} · {shortDate(row.date)}</p>
            {!row.signatureRecorded && <p className={styles.signature}>
              {staff.role === "seller" ? "Firma pendiente" : <Link href={customerLink(row, true)}>Firma pendiente · Confirmar firma</Link>}
            </p>}
          </div>
          <div className={styles.amount}>
            <strong>{clp(row.pending)}</strong>
            {row.pending < row.amount && <span>de {clp(row.amount)}</span>}
            <span className={row.date < period.today ? styles.overdue : styles.pending}>
              {row.date < period.today ? "Vencida" : row.date === period.today ? "Vence hoy" : "Pendiente"}
            </span>
          </div>
          <Link className={styles.action} href={`${calendarLink(period.month, period.day, row.id)}#registrar-abono`}>
            Registrar abono
          </Link>
        </div>
        {selected?.id === row.id && <section className={styles.editor} id="registrar-abono" aria-label={`Abono de ${row.customer}`}>
          <p>Saldo de la compra: <strong>{clp(row.remaining)}</strong>. El abono se aplica a las cuotas más antiguas primero.</p>
          <Link href={calendarLink(period.month, period.day)} className={ui.textLink}>Cerrar formulario</Link>
          <RecordPayment key={row.id} saleId={row.saleId} remaining={row.remaining}
            collection={{ date: period.today, amount: row.pending }} />
        </section>}
      </li>
    ))}
  </ul>;

  return <main className={styles.page} id="contenido-principal">
    <header className={styles.intro}>
      <CalendarDays aria-hidden="true" />
      <div><h1>Calendario de pagos</h1>
        <p>Consulta vencimientos, registra abonos y adjunta comprobantes.</p></div>
    </header>
    <div className={styles.metrics}>
      <div><span>Capital pendiente del mes</span><strong>{clp(sumPending(data.month))}</strong></div>
      <div><span>Vence hoy</span><strong>{clp(data.dueToday)}</strong></div>
      <div><span>Capital vencido al {shortDate(period.today)}</span><strong>{clp(data.overdueCapital)}</strong></div>
    </div>
    {reminders && <aside className={styles.reminderStatus} aria-label="Recordatorios por correo">
      <strong>Recordatorios por correo</strong>
      {reminders.enabled && reminders.providerConfigured
        ? <p>Activos el día anterior al vencimiento. Para el {shortDate(reminders.dueDate)}: {reminders.eligible} con correo verificado
          {reminders.accepted > 0 && ` · ${reminders.accepted} aceptados por el proveedor`}
          {reminders.review > 0 && ` · ${reminders.review} por revisar`}.</p>
        : <p>{reminders.enabled ? "Falta configurar el proveedor de correo." : "Envío programado desactivado."}</p>}
    </aside>}
    <section className={styles.panel} aria-labelledby="mes-calendario">
      <div className={styles.monthBar}>
        <Link href={calendarLink(period.previous)} aria-label="Mes anterior"><ArrowLeft size={19} aria-hidden="true" /></Link>
        <h2 id="mes-calendario">{period.label}</h2>
        <Link href={calendarLink(period.following)} aria-label="Mes siguiente"><ArrowRight size={19} aria-hidden="true" /></Link>
      </div>
      <div className={styles.calendar}>
        {weekdays.map(day => <span className={styles.weekday} key={day}>{day}</span>)}
        {Array.from({ length: period.offset }, (_, i) => <span key={`empty-${i}`} aria-hidden="true" />)}
        {Array.from({ length: period.days }, (_, i) => {
          const day = i + 1, date = `${period.month}-${String(day).padStart(2, "0")}`;
          const info = dueByDay.get(date);
          return <Link key={date} prefetch={false} href={`${calendarLink(period.month, date)}#cuotas-pendientes`}
            className={styles.day} data-has-due={Boolean(info)} data-today={date === period.today}
            aria-current={period.day === date ? "date" : undefined}
            aria-label={`${shortDate(date)} · ${info ? `${info.count} cuota${info.count === 1 ? "" : "s"} · ${clp(info.pending)}` : "Sin cuotas pendientes"}`}>
            <span>{day}</span>{info && <small>{clp(info.pending)}</small>}
          </Link>;
        })}
      </div>
      <div className={styles.periodLinks}>
        <Link href={calendarLink(period.today.slice(0, 7))}>Mes actual</Link>
        {period.day && <Link href={calendarLink(period.month)}>Ver mes completo</Link>}
        <Link href="#pagos-registrados">Ir a pagos registrados</Link>
      </div>
    </section>
    <section className={styles.panel} id="cuotas-pendientes" aria-labelledby="cuotas-title">
      <h2 id="cuotas-title">{period.dayLabel ? `Cuotas del ${period.dayLabel}` : "Cuotas pendientes del mes"}</h2>
      {monthRows.length ? paymentRows(monthRows) : <p className={styles.empty}>No hay cuotas pendientes para este período.</p>}
    </section>
    {data.overdue.length > 0 && <section className={styles.panel} aria-labelledby="cuotas-vencidas-title">
      <h2 id="cuotas-vencidas-title">Vencidas de meses anteriores</h2>
      {paymentRows(data.overdue)}
    </section>}
    <section className={styles.panel} id="pagos-registrados" aria-labelledby="pagos-registrados-title">
      <h2 id="pagos-registrados-title">Pagos registrados</h2>
      {registered.length ? <ul className={styles.rows}>{registered.map(row => (
        <li key={row.id}>
          <div className={styles.row}>
            <div>
              <Link href={customerLink(row)} className={styles.customer}>{row.customer}</Link>
              <p>{row.product}{row.control ? ` · ${row.control}` : ""}</p>
              <p>{shortDate(row.date)}{row.method && ` · ${row.method === "cash" ? "Efectivo" : "Transferencia"}`}</p>
            </div>
            <div className={styles.amount}>
              <strong>{clp(row.amount + row.interest)}</strong>
              {row.interest > 0 && <span>Incluye {clp(row.interest)} de mora</span>}
            </div>
            {row.hasReceipt
              ? <a className={styles.action} href={`/api/admin/clientes/calendario-pagos?comprobante=${encodeURIComponent(row.id)}`}>Descargar comprobante</a>
              : <AttachPaymentReceipt paymentId={row.id} />}
          </div>
        </li>
      ))}</ul> : <p className={styles.empty}>No hay pagos registrados para este período.</p>}
    </section>
  </main>;
}
