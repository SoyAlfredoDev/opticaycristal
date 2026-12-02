// @vitest-environment node
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ pool: null as unknown, role: null as "administrator" | "seller" | null }));
vi.mock("./db", () => ({ clientPool: () => mock.pool, clientTable: (name: string) => `"${name}"` }));
vi.mock("./admin", () => ({
  customerAdminSession: async (allowSeller: boolean) => mock.role === "administrator" || (allowSeller && mock.role === "seller")
    ? { u: mock.role, role: mock.role }
    : null,
}));

import { GET, POST } from "@/app/api/admin/clientes/calendario-pagos/route";
import { saleInterestQuote } from "./commitments";
import { calendarPeriod, getPaymentCalendar } from "./payment-calendar";
import { protectClientValue } from "./privacy";

const database = new PGlite();
const query = async (sql: string, params?: unknown[]) => {
  const result = await database.query(sql, params);
  return { rows: result.rows, rowCount: result.fields.length ? result.rows.length : (result.affectedRows ?? 0) };
};
mock.pool = { query, connect: async () => ({ query, release: () => {} }) };

const origin = "http://localhost:3034";
const url = `${origin}/api/admin/clientes/calendario-pagos`;
const date = "2026-01-20";
const payment = (amount: number, requestKey = randomUUID()) => ({ saleId: "sale", amount, requestKey, paidOn: date, reference: "Registro ficticio QA" });
let pdf: Buffer;

function request(body: FormData, from = origin) {
  return new Request(url, { method: "POST", headers: { Origin: from }, body });
}
function record(data: ReturnType<typeof payment>, method: "cash" | "transfer", bytes?: Buffer) {
  const form = new FormData();
  form.set("action", "payment"); form.set("method", method); form.set("payment", JSON.stringify(data));
  if (bytes) form.set("receipt", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "comprobante.pdf");
  return form;
}
function attach(paymentId: string, bytes = pdf) {
  const form = new FormData();
  form.set("action", "attach"); form.set("paymentId", paymentId);
  form.set("receipt", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "comprobante.pdf");
  return form;
}

beforeAll(async () => {
  vi.stubEnv("CLIENT_APP_URL", origin);
  vi.stubEnv("CLIENT_DATA_KEY", randomBytes(32).toString("base64"));
  for (const filename of ["001-customers.sql", "002-sales.sql", "003-audit.sql", "010-payment-commitments.sql", "030-sale-internal-controls.sql", "034-payment-receipts.sql"]) {
    await database.exec(await readFile(`sql/clients/${filename}`, "utf8"));
  }
  await database.exec(`
    INSERT INTO oc_client_user(id,name,email,"firstName","lastName","rutCipher","rutHash","whatsappCipher")
    VALUES ('customer','Cliente ficticio','qa@example.invalid','Cliente','Ficticio','qa','qa','qa');
    INSERT INTO oc_client_credit_balances(user_id,principal_outstanding) VALUES('customer',20000)
      ON CONFLICT (user_id) DO UPDATE SET principal_outstanding=EXCLUDED.principal_outstanding;
    INSERT INTO oc_client_products VALUES ('frames','Lentes QA',6000,'fixture',now());
    INSERT INTO oc_client_sales(id,user_id,request_key,request_data,product_id,product_name,quantity,protected_cost,
      total,net,vat,deposit,credit,remaining,tier_code,max_percent,max_amount,installment_count,identity_checked,commitment_version,created_by,created_at)
    VALUES ('sale','customer','sale','{}','frames','Lentes QA',1,6000,50000,42017,7983,28000,22000,20000,'start',30,40000,2,true,'fixture','fixture','2025-12-01T16:00:00Z');
    INSERT INTO oc_client_installments(id,sale_id,number,due_date,amount,paid)
    VALUES ('first','sale',1,'2025-12-20',12000,2000),('second','sale',2,'2026-01-18',10000,0);
    INSERT INTO oc_client_payments(id,sale_id,request_key,amount,paid_on,reference,created_by)
    VALUES ('legacy','sale','legacy',2000,'2026-01-10','Pago anterior','fixture');
  `);
  const doc = await PDFDocument.create();
  doc.addPage();
  pdf = Buffer.from(await doc.save());
}, 30000);

afterAll(async () => { await database.close(); vi.unstubAllEnvs(); });

describe.sequential("Calendario administrativo", () => {
  it("distingue vencimientos de otros meses y saldo de una cuota parcialmente pagada", async () => {
    const period = calendarPeriod("2026-01", "2026-01-18", date);
    expect(calendarPeriod("2026-02", "2026-02-29", date).day).toBeNull();
    expect(calendarPeriod("2026-02", "2026-02-99", date).day).toBeNull();
    const data = await getPaymentCalendar(period);
    expect(data.month).toMatchObject([{ id: "second", pending: 10000, customerId: "customer" }]);
    expect(data.overdue).toMatchObject([{ id: "first", pending: 10000 }]);
    expect(data.registered).toMatchObject([{ id: "legacy", hasReceipt: false }]);
  });

  it("protege el acceso y no aplica transferencias sin archivo válido", async () => {
    mock.role = null;
    expect((await POST(request(record(payment(3500), "cash")))).status).toBe(401);
    expect((await GET(new Request(`${url}?comprobante=legacy`))).status).toBe(401);
    mock.role = "administrator";
    expect((await POST(request(record(payment(3500), "cash"), "http://otro.invalid"))).status).toBe(403);
    expect((await POST(request(record(payment(3500), "transfer")))).status).toBe(400);
    expect((await POST(request(record(payment(3500), "transfer", Buffer.from("archivo inválido"))))).status).toBe(400);
    expect((await getPaymentCalendar(calendarPeriod("2026-01", undefined, date))).overdue[0].pending).toBe(10000);
  });

  it("registra efectivo y transferencia, aplica primero a la cuota más antigua y no duplica el reintento", async () => {
    mock.role = "seller";
    const cash = payment(3500);
    expect((await POST(request(record(cash, "cash")))).status).toBe(200);
    const transfer = payment(6500);
    const first = await POST(request(record(transfer, "transfer", pdf)));
    expect(first.status).toBe(200);
    const saved = await first.json();
    expect(await (await POST(request(record(transfer, "transfer", pdf)))).json()).toEqual(saved);
    const data = await getPaymentCalendar(calendarPeriod("2026-01", undefined, date));
    expect(data.overdue).toEqual([]);
    expect(data.month).toMatchObject([{ remaining: 10000, pending: 10000 }]);
    expect(data.registered).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: saved.id, method: "transfer", hasReceipt: true, amount: 6500 }),
      expect.objectContaining({ method: "cash", hasReceipt: false, amount: 3500 }),
    ]));
    const downloaded = await GET(new Request(`${url}?comprobante=${saved.id}`));
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(pdf);
  });

  it("adjunta un comprobante a un pago previo sin alterar el saldo ni sobrescribir el archivo", async () => {
    mock.role = "administrator";
    expect((await POST(request(attach("legacy")))).status).toBe(200);
    expect((await POST(request(attach("legacy")))).status).toBe(200);
    const replacement = await PDFDocument.create();
    replacement.addPage([300, 300]);
    expect((await POST(request(attach("legacy", Buffer.from(await replacement.save()))))).status).toBe(409);
    const data = await getPaymentCalendar(calendarPeriod("2026-01", undefined, date));
    expect(data.month).toMatchObject([{ remaining: 10000 }]);
    expect(data.registered).toHaveLength(3);
    expect(data.registered.find(row => row.id === "legacy")).toMatchObject({ hasReceipt: true, method: null });
  });

  it("acepta abonos a capital antes y después del vencimiento con la firma pendiente", async () => {
    // A pre-existing issued snapshot with a versioned model and no signed acceptance.
    const commitment = JSON.stringify({ model: { version: 1 }, lateAnnualRate: 12, legalAnnualMaximum: 18, lateGraceDays: 60 });
    await query(
      "INSERT INTO oc_client_commitments(sale_id,user_id,version,payload_enc,content_hash,prepared_by) VALUES('sale','customer','fixture',$1,$2,'fixture')",
      [protectClientValue(commitment, "contract-document"), createHash("sha256").update(commitment).digest("hex")],
    );
    await database.exec(await readFile("sql/clients/019-agreement-models.sql", "utf8"));
    const overdue = "2026-03-25";

    expect(await saleInterestQuote("sale", overdue, "customer")).toMatchObject({
      annualRate: 0, due: 0, totalDue: 10000, signaturePending: true,
    });
    mock.role = "seller";
    const interest = { ...payment(0), paidOn: overdue, interestAmount: 500 };
    const waiver = { ...payment(0), paidOn: overdue, interestWaived: 500, waiverReason: "Ficticio QA" };
    for (const data of [interest, waiver]) {
      const response = await POST(request(record(data, "cash")));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringMatching(/firma del compromiso/) });
    }

    const cash = { ...payment(2500), paidOn: "2026-01-17" };
    const response = await POST(request(record(cash, "cash")));
    expect(response.status).toBe(200);
    const saved = await response.json();
    expect(await (await POST(request(record(cash, "cash")))).json()).toEqual(saved);
    const transfer = { ...payment(7500), paidOn: overdue };
    expect((await POST(request(record(transfer, "transfer", pdf)))).status).toBe(200);

    expect(await saleInterestQuote("sale", overdue, "customer")).toMatchObject({
      principalDue: 0, due: 0, totalDue: 0,
    });
    expect((await query(
      "SELECT amount,interest_amount,interest_waived FROM oc_client_payments WHERE request_key IN ($1,$2) ORDER BY paid_on",
      [cash.requestKey, transfer.requestKey],
    )).rows).toEqual([
      { amount: 2500, interest_amount: 0, interest_waived: 0 },
      { amount: 7500, interest_amount: 0, interest_waived: 0 },
    ]);
    expect((await query("SELECT signed_at FROM oc_client_sales WHERE id='sale'")).rows[0]).toEqual({ signed_at: null });
    expect((await query("SELECT sale_id FROM oc_client_agreement_acceptances")).rows).toEqual([]);
  });
});
