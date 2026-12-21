import "server-only";
import { webpayAvailable } from "@/lib/webpay/sdk";
import { reminderReference } from "@/lib/webpay/reminder";
import { emailLogoHtml } from "@/lib/mail/templates";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { clientPool, clientTable } from "./db";
import { clientFingerprint } from "./privacy";
import { enviarConResend, resendConfigured, type EnvioCorreo, type ResultadoEnvio } from "@/lib/mail/resend";
import { CONTACTO_EMAIL } from "@/lib/solicitudes/types";

const timeZone = "America/Santiago";
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
const localHour = new Intl.DateTimeFormat("en", { timeZone, hour: "numeric", hourCycle: "h23" });
const queue = () => clientTable("oc_client_installment_reminders");

type Job = { customer_id: string; attempts: number; recipient_hash: string | null };
type Send = (message: EnvioCorreo) => Promise<ResultadoEnvio>;
type Outcome = "accepted" | "failed" | "skipped" | "review";

export function installmentReminderDate(now: Date) {
  const day = new Date(`${localDate.format(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

export function installmentRemindersEnabled() {
  return process.env.NODE_ENV === "production" && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production")
    && process.env.CLIENT_INSTALLMENT_REMINDERS_ENABLED === "true";
}

function outstandingDue() {
  return `EXISTS (SELECT 1 FROM ${clientTable("oc_client_sales")} s
      JOIN ${clientTable("oc_client_installments")} i ON i.sale_id=s.id
      WHERE s.user_id=u.id AND s.status='active' AND s.remaining>0 AND i.due_date=$1::date AND i.paid<i.amount)`;
}

export async function previewInstallmentReminders(now = new Date()) {
  const dueDate = installmentReminderDate(now);
  const { rows: [row] } = await clientPool().query<Record<"eligible" | Outcome | "pending", number>>(`
    SELECT COUNT(*) FILTER (WHERE u."emailVerified" AND ${outstandingDue()})::int AS eligible,
      COUNT(*) FILTER (WHERE j.state='accepted')::int AS accepted,
      COUNT(*) FILTER (WHERE j.state='review')::int AS review,
      COUNT(*) FILTER (WHERE j.state='failed')::int AS failed,
      COUNT(*) FILTER (WHERE j.state='skipped')::int AS skipped,
      COUNT(*) FILTER (WHERE j.state IN ('pending','processing'))::int AS pending
    FROM ${clientTable("oc_client_user")} u
    LEFT JOIN ${queue()} j ON j.customer_id=u.id AND j.due_date=$1::date
  `, [dueDate]);
  return { dueDate, enabled: installmentRemindersEnabled(), providerConfigured: resendConfigured(), ...row };
}

function email(to: string, customerId: string, dueDate: string): EnvioCorreo {
  const enabled = webpayAvailable();
  const url = new URL(enabled ? "/mi-cuenta/ingresar" : "/mi-cuenta/cuotas", process.env.CLIENT_APP_URL || "https://opticaycristal.cl");
  if (enabled) url.searchParams.set("cuota", reminderReference(customerId, dueDate));
  const link = url.toString();
  const action = "Pagar mi cuota con Webpay";
  const html = enabled ? `
    <div lang="es" style="max-width:540px;margin:auto;padding:24px;font:16px/1.5 Arial,sans-serif;color:#301320">
      ${emailLogoHtml()}
      <h2>Tu próxima cuota vence mañana</h2>
      <p>Ingresa a tu cuenta para revisar el monto y confirmar el pago con Transbank.</p>
      <p><a href="${link}" style="display:inline-block;background:#681d32;color:#fff;border-radius:8px;padding:14px 22px;font-weight:bold;text-decoration:none">${action}</a></p>
      <p>Si ya pagaste, puedes responder a este correo para consultar a nuestro equipo.</p>
    </div>` : "";
  return {
    to,
    subject: "Tienes un aviso en Mi cuenta · Óptica & Cristal",
    text: `Hola. Tienes una novedad en Mi cuenta.\n\nTu próxima cuota vence mañana. Entra para consultar el estado y las opciones de pago.\n\n${enabled ? action + ": " : ""}${link}\n\nSi ya realizaste el pago, puedes consultar a nuestro equipo respondiendo este correo.\n\nÓptica & Cristal`,
    html,
    textOnly: !enabled,
    replyTo: CONTACTO_EMAIL,
    idempotencyKey: `installment-reminder/${clientFingerprint(customerId, "installment-reminder-customer")}/${dueDate}`,
    tags: [{ name: "category", value: "installment-reminder" }],
  };
}

async function claimReminder(dueDate: string, token: string) {
  const { rows: [job] } = await clientPool().query<Job>(`
    WITH candidate AS (
      SELECT customer_id FROM ${queue()} WHERE due_date=$1::date AND attempts<2
        AND (state='pending' OR (state='processing' AND lease_until<now()))
        AND (first_attempt_at IS NULL OR first_attempt_at>=now()-interval '23 hours')
      ORDER BY customer_id FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE ${queue()} j SET state='processing', lease_token=$2, lease_until=now()+interval '2 minutes', updated_at=now()
    FROM candidate c WHERE j.customer_id=c.customer_id AND j.due_date=$1::date
    RETURNING j.customer_id, j.attempts, j.recipient_hash
  `, [dueDate, token]);
  return job;
}

async function settle(dueDate: string, job: Job, token: string, state: Outcome, code: string, providerId?: string) {
  const { rows: [row] } = await clientPool().query<{ state: Outcome }>(`
    UPDATE ${queue()} SET state=$4, result_code=$5, provider_id=$6, lease_token=NULL, lease_until=NULL, updated_at=now()
    WHERE customer_id=$1 AND due_date=$2::date AND state='processing' AND lease_token=$3
    RETURNING state
  `, [job.customer_id, dueDate, token, state, code, providerId ?? null]);
  return row?.state;
}

async function sendReminder(dueDate: string, job: Job, token: string, send: Send, canRetry: () => boolean) {
  const pool = clientPool();
  let previousRecipient = job.recipient_hash;
  for (let attempts = job.attempts; attempts < 2; attempts++) {
    // A payment, void sale, or address change may have arrived since queuing or during a retry.
    const { rows: [recipient] } = await pool.query<{ email: string }>(`
      SELECT u.email FROM ${clientTable("oc_client_user")} u
      WHERE u.id=$2 AND u."emailVerified" AND ${outstandingDue()}
    `, [dueDate, job.customer_id]);
    if (!recipient) return settle(dueDate, job, token, attempts ? "review" : "skipped", "no_longer_eligible");
    const recipientHash = clientFingerprint(recipient.email, "installment-reminder-recipient");
    if (previousRecipient && previousRecipient !== recipientHash) return settle(dueDate, job, token, "review", "recipient_changed");
    previousRecipient = recipientHash;
    const increment = await pool.query(`
      UPDATE ${queue()} SET attempts=attempts+1, recipient_hash=$4, first_attempt_at=COALESCE(first_attempt_at,now()), updated_at=now()
      WHERE customer_id=$2 AND due_date=$1::date AND state='processing' AND lease_token=$3 AND lease_until>now()
        AND EXISTS (SELECT 1 FROM ${clientTable("oc_client_user")} u WHERE u.id=$2 AND u.email=$5
          AND u."emailVerified" AND ${outstandingDue()})
      RETURNING attempts
    `, [dueDate, job.customer_id, token, recipientHash, recipient.email]);
    if (!increment.rows.length) return settle(dueDate, job, token, attempts ? "review" : "skipped", "no_longer_eligible");
    let result: ResultadoEnvio;
    try { result = await send(email(recipient.email, job.customer_id, dueDate)); }
    catch { result = { ok: false, id: null, error: "transport_unconfirmed" }; }
    if (result.ok && result.id) return settle(dueDate, job, token, "accepted", "provider_accepted", result.id);
    const status = result.httpStatus;
    const rejected = status && status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status);
    if (rejected) return settle(dueDate, job, token, attempts ? "review" : "failed", "provider_rejected");
    if (!canRetry()) break;
    if (status === 429) {
      await delay(1_000);
      if (!canRetry()) break;
    }
  }
  return settle(dueDate, job, token, "review", "provider_unconfirmed");
}

export async function runInstallmentReminders({ now = new Date(), transport }: { now?: Date; transport?: Send } = {}) {
  const dueDate = installmentReminderDate(now);
  if (!transport && (!installmentRemindersEnabled() || !resendConfigured())) return { dueDate, disabled: true };
  const hour = Number(localHour.format(now));
  if (hour < 9 || hour >= 18) return { dueDate, outsideWindow: true };

  const started = Date.now();
  const pool = clientPool();
  await pool.query(`
    UPDATE ${queue()} SET state=CASE WHEN attempts=0 THEN 'skipped' ELSE 'review' END,
      result_code='send_window_expired', lease_token=NULL, lease_until=NULL, updated_at=now()
    WHERE state IN ('pending','processing') AND due_date<$1::date
      AND (lease_until IS NULL OR lease_until<now())
  `, [dueDate]);
  await pool.query(`
    UPDATE ${queue()} SET state='review', result_code='provider_unconfirmed', lease_token=NULL, lease_until=NULL, updated_at=now()
    WHERE state='processing' AND due_date=$1::date AND lease_until<now()
      AND (attempts>=2 OR first_attempt_at<now()-interval '23 hours')
  `, [dueDate]);
  await pool.query(`
    INSERT INTO ${queue()} (customer_id, due_date)
    SELECT u.id, $1::date FROM ${clientTable("oc_client_user")} u
    WHERE u."emailVerified" AND ${outstandingDue()}
    ON CONFLICT (customer_id, due_date) DO NOTHING
  `, [dueDate]);

  const counts = { accepted: 0, failed: 0, skipped: 0, review: 0 };
  let nextSend = 0;
  const send = transport ?? (async (message: EnvioCorreo) => {
    const slot = Math.max(Date.now(), nextSend);
    nextSend = slot + 250;
    if (slot > Date.now()) await delay(slot - Date.now());
    return enviarConResend(message);
  });
  const canStart = () => Date.now() - started < 36_000;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (canStart()) {
      const token = randomUUID();
      const job = await claimReminder(dueDate, token);
      if (!job) return;
      const state = await sendReminder(dueDate, job, token, send, canStart);
      if (state) counts[state]++;
    }
  }));
  const { rows: [row] } = await pool.query<{ pending: number }>(`
    SELECT COUNT(*)::int AS pending FROM ${queue()} WHERE due_date=$1::date AND state IN ('pending','processing')
  `, [dueDate]);
  return { dueDate, ...counts, pending: row.pending };
}
