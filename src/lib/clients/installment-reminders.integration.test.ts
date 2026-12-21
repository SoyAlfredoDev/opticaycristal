// @vitest-environment node
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EnvioCorreo } from "@/lib/mail/resend";

const state = vi.hoisted(() => ({ pool: null as unknown, send: vi.fn() }));
vi.mock("./db", () => ({ clientPool: () => state.pool, clientTable: (name: string) => `"${name}"` }));
vi.mock("@/lib/mail/resend", () => ({ enviarConResend: state.send, resendConfigured: () => Boolean(process.env.RESEND_API_KEY) }));

import { GET } from "@/app/api/cron/recordatorios-cuotas/route";
import { installmentReminderDate, previewInstallmentReminders, runInstallmentReminders } from "./installment-reminders";

const db = new PGlite();
state.pool = { query: (sql: string, params?: unknown[]) => db.query(sql, params) };
const now = new Date("2026-12-18T14:00:00Z");
const tomorrow = "2026-12-19";
const accepted = { ok: true, id: "provider-fake-reference", error: null };
const uncertain = { ok: false, id: null, error: "Uncertain acceptance" };
const transport = () => vi.fn<(message: EnvioCorreo) => Promise<typeof accepted | typeof uncertain>>().mockResolvedValue(accepted);

async function customer(
  name: string,
  options: { verified?: boolean; status?: "active" | "cancelled"; paid?: number; due?: string; sameDay?: boolean } = {},
) {
  const { verified = true, status = "active", paid = 0, due = tomorrow, sameDay = false } = options;
  await db.query(`
    INSERT INTO oc_client_user(id,name,email,"firstName","lastName","rutCipher","rutHash","whatsappCipher","emailVerified")
    VALUES ($1,$1,$1||'@example.invalid','Pago','Prueba','synthetic',$1,'synthetic',$2)
  `, [name, verified]);
  await db.query(`
    INSERT INTO oc_client_sales(id,user_id,request_key,request_data,product_id,product_name,quantity,protected_cost,total,
      net,vat,deposit,credit,remaining,tier_code,max_percent,max_amount,installment_count,identity_checked,commitment_version,created_by,status)
    VALUES ($1,$1,$1,'{}','frames','Prueba',1,10000,30000,25210,4790,18000,12000,$2,'start',40,20000,$3,true,'qa','qa',$4)
  `, [name, 12000 - paid, sameDay ? 2 : 1, status]);
  await db.query(`INSERT INTO oc_client_installments(id,sale_id,number,due_date,amount,paid)
     VALUES ($1,$1,1,$2::date,$3,$4)`, [name, due, sameDay ? 6000 : 12000, paid]);
  if (sameDay) await db.query(`INSERT INTO oc_client_installments(id,sale_id,number,due_date,amount)
      VALUES ($1||'-2',$1,2,$2::date,6000)`, [name, due]);
}

async function jobs() {
  return (await db.query<{ customer_id: string; state: string; attempts: number; recipient_hash: string | null; provider_id: string | null; result_code: string }>(
    "SELECT * FROM oc_client_installment_reminders ORDER BY customer_id",
  )).rows;
}

beforeAll(async () => {
  vi.stubEnv("CLIENT_DATA_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("CRON_SECRET", "qa-reminder-cron");
  for (const file of ["001-customers.sql", "002-sales.sql", "003-audit.sql", "010-payment-commitments.sql", "035-installment-reminders.sql"]) {
    await db.exec(await readFile(`sql/clients/${file}`, "utf8"));
  }
  await db.exec("INSERT INTO oc_client_products VALUES('frames','Lentes',10000,'qa',now())");
}, 30000);

beforeEach(async () => {
  await db.exec("TRUNCATE oc_client_user CASCADE");
  vi.stubEnv("CLIENT_INSTALLMENT_REMINDERS_ENABLED", "false");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("VERCEL_ENV", "");
  state.send.mockReset();
});

afterAll(async () => {
  await db.close();
  vi.unstubAllEnvs();
});

describe.sequential("Recordatorios preventivos de cuotas", () => {
  it("calcula mañana en hora de Santiago, incluso cerca de medianoche y al cambiar de mes", () => {
    expect(installmentReminderDate(new Date("2026-12-19T01:30:00Z"))).toBe(tomorrow);
    expect(installmentReminderDate(new Date("2026-12-31T14:00:00Z"))).toBe("2027-01-01");
  });

  it("deja el cron protegido y permite un diagnóstico agregado sin registrar ni enviar", async () => {
    const url = "http://localhost/api/cron/recordatorios-cuotas";
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await GET(new Request(url, { headers: { Authorization: "Bearer wrong" } }))).status).toBe(401);
    const response = await GET(new Request(`${url}?dry_run=1`, { headers: { Authorization: "Bearer qa-reminder-cron" } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ enabled: false, providerConfigured: false, accepted: 0 });
    expect(await jobs()).toHaveLength(0);
    expect(state.send).not.toHaveBeenCalled();
  });

  it("no envía en producción sin habilitación explícita ni en previews, aunque haya proveedor", async () => {
    await customer("verified");
    expect(await previewInstallmentReminders(now)).toMatchObject({ dueDate: tomorrow, eligible: 1 });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "fake-test-key");
    expect(await runInstallmentReminders({ now })).toMatchObject({ disabled: true });
    vi.stubEnv("CLIENT_INSTALLMENT_REMINDERS_ENABLED", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await runInstallmentReminders({ now })).toMatchObject({ disabled: true });
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await runInstallmentReminders({ now })).toMatchObject({ disabled: true });
    vi.stubEnv("NODE_ENV", "test");
    expect(await jobs()).toHaveLength(0);
    expect(state.send).not.toHaveBeenCalled();
  });

  it("envía solo una vez a la cuenta verificada para mañana, incluso con dos cuotas y corridas concurrentes", async () => {
    await customer("include", { sameDay: true });
    await customer("no-verify", { verified: false });
    await customer("paid", { paid: 12000 });
    await customer("annulled", { status: "cancelled" });
    await customer("past", { due: "2026-12-17" });
    await customer("later", { due: "2026-12-20" });
    const send = transport();
    await Promise.all([runInstallmentReminders({ now, transport: send }), runInstallmentReminders({ now, transport: send })]);
    await runInstallmentReminders({ now, transport: send });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0][0];
    expect(message).toMatchObject({ to: "include@example.invalid", textOnly: true });
    expect(message.subject).not.toMatch(/cuota|mora|deuda|pago/i);
    expect(message.text).toContain("/mi-cuenta/cuotas");
    expect(message.text).not.toMatch(/12[. ]?000|include@example.invalid/);
    expect(message.idempotencyKey).not.toContain("include");
    expect(await jobs()).toMatchObject([{ customer_id: "include", state: "accepted", attempts: 1, provider_id: accepted.id }]);
  });

  it("ofrece Webpay con acceso autenticado y sin datos personales ni montos en el enlace", async () => {
    vi.stubEnv("WEBPAY_ENABLED", "true");
    vi.stubEnv("WEBPAY_ENVIRONMENT", "integration");
    vi.stubEnv("VERCEL_ENV", "preview");
    await customer("payable");
    const send = transport();
    await runInstallmentReminders({ now, transport: send });
    const message = send.mock.calls[0][0];
    expect(message.textOnly).toBe(false);
    expect(message.html).toContain("Pagar mi cuota con Webpay");
    const link = message.html.match(/href="([^"]+)"/)?.[1];
    expect(link).toMatch(/\/mi-cuenta\/ingresar\?cuota=[a-f0-9]{64}$/);
    expect(message.text).toContain(link);
    expect(message.html).not.toMatch(/payable|12[. ]?000|token_ws/);
  });

  it("respeta el horario local y no recupera avisos fuera de su fecha", async () => {
    const send = transport();
    await customer("verified");
    const overnight = new Date("2026-12-18T07:00:00Z");
    expect(await runInstallmentReminders({ now: overnight, transport: send })).toMatchObject({ outsideWindow: true });
    await db.exec("INSERT INTO oc_client_installment_reminders(customer_id,due_date) VALUES ('verified','2026-12-17')");
    await runInstallmentReminders({ now: new Date("2026-12-19T14:00:00Z"), transport: send });
    expect(send).not.toHaveBeenCalled();
    expect(await jobs()).toMatchObject([{ state: "skipped", result_code: "send_window_expired" }]);
  });

  it("revalida la cuota y el destinatario al reintentar con la misma clave", async () => {
    await customer("verified");
    const send = transport().mockResolvedValueOnce(uncertain);
    expect(await runInstallmentReminders({ now, transport: send })).toMatchObject({ accepted: 1 });
    expect(send.mock.calls).toHaveLength(2);
    expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);

    await customer("became-paid");
    const changes = transport().mockImplementationOnce(async () => {
      await db.query("UPDATE oc_client_installments SET paid=amount WHERE id='became-paid'");
      return uncertain;
    });
    expect(await runInstallmentReminders({ now, transport: changes })).toMatchObject({ review: 1 });
    expect(changes).toHaveBeenCalledTimes(1);
    expect((await jobs()).find(row => row.customer_id === "became-paid")).toMatchObject({
      state: "review", result_code: "no_longer_eligible",
    });
  });

  it("descarta una venta anulada ya en cola y evita reintentar a un correo diferente", async () => {
    await customer("cancelled-in-queue");
    await db.query("INSERT INTO oc_client_installment_reminders(customer_id,due_date) VALUES ($1,$2::date)", ["cancelled-in-queue", tomorrow]);
    await db.query("UPDATE oc_client_sales SET status='cancelled' WHERE id='cancelled-in-queue'");
    const neverSend = transport();
    expect(await runInstallmentReminders({ now, transport: neverSend })).toMatchObject({ skipped: 1 });
    expect(neverSend).not.toHaveBeenCalled();

    await customer("changed-address");
    const changes = transport().mockImplementationOnce(async () => {
      await db.query("UPDATE oc_client_user SET email='new-address@example.invalid' WHERE id='changed-address'");
      return uncertain;
    });
    expect(await runInstallmentReminders({ now, transport: changes })).toMatchObject({ review: 1 });
    expect(changes).toHaveBeenCalledTimes(1);
    expect((await jobs()).find(row => row.customer_id === "changed-address")).toMatchObject({
      state: "review", result_code: "recipient_changed",
    });
  });

  it("deja rastros distintos para rechazos y resultados inciertos sin repetir indefinidamente", async () => {
    await customer("permanent");
    const reject = transport().mockResolvedValue({ ...uncertain, httpStatus: 422 } as typeof uncertain);
    expect(await runInstallmentReminders({ now, transport: reject })).toMatchObject({ failed: 1 });
    expect(reject).toHaveBeenCalledTimes(1);

    await customer("uncertain");
    const unknown = transport().mockResolvedValue(uncertain);
    expect(await runInstallmentReminders({ now, transport: unknown })).toMatchObject({ review: 1 });
    expect(await runInstallmentReminders({ now, transport: unknown })).toMatchObject({ review: 0 });
    expect(unknown).toHaveBeenCalledTimes(2);
    expect((await jobs()).find(row => row.customer_id === "uncertain")).toMatchObject({ state: "review", attempts: 2 });

    await customer("rejected-on-retry");
    const rejectedOnRetry = transport().mockResolvedValueOnce(uncertain).mockResolvedValue({ ...uncertain, httpStatus: 422 } as typeof uncertain);
    expect(await runInstallmentReminders({ now, transport: rejectedOnRetry })).toMatchObject({ review: 1, failed: 0 });
    expect(await previewInstallmentReminders(now)).toMatchObject({ review: 2, failed: 1, pending: 0 });
  });
});
