// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedLegacyContractSettings } from "../../../tests/fixtures/legacy-contract-settings";
import { POST as register } from "@/app/api/clientes/registro/route";
import { createClientAuth } from "./auth";
import { getReferralSummary } from "./referrals";
import { changeSaleState, createSale, parseSale, quoteSale, recordSalePayment, reverseSalePayment, saveSaleProduct, todayChile } from "./sales";

const state = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock("./db", async original => ({ ...await original<typeof import("./db")>(), clientPool: () => pool }));
vi.mock("@/lib/clients/auth", async original => ({ ...await original<typeof import("./auth")>(), clientAuth: () => state.auth }));

const db = new PGlite();
const connection = {
  async query(sql: string, values?: unknown[]) {
    const r = await db.query(sql, values);
    return { ...r, rowCount: r.affectedRows ?? r.rows.length };
  },
  release() {},
};
const pool = { connect: async () => connection, query: connection.query } as unknown as Pool;
const origin = "http://localhost:3097";
const actor = "qa-referrals";
let productId: string;
let code: string;
let invitedId: string;

async function applyMigration(name: string) {
  await db.exec(await readFile(`sql/clients/${name}.sql`, "utf8"));
}

function signUp(referralCode: string, email: string, rut: string) {
  return register(new Request(origin + "/api/clientes/registro", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: "Cliente", lastName: "Sintético", rut, whatsapp: "+56900000001",
      email, referralCode, password: "Clave ficticia para pruebas 2026", privacyAccepted: true,
    }),
  }));
}

function saleInput(customerId: string, total: number, credit = 0, redemption = 0) {
  return parseSale({
    customerId, productId, quantity: 1, total, credit, installmentCount: credit ? 1 : 0,
    firstDueDate: credit ? "2099-01-08" : "", identityChecked: true, depositReceived: true,
    conditionsReviewed: true, pricingPolicy: "category", referralRedemption: redemption, requestKey: randomUUID(),
  });
}

function pay(saleId: string, amount: number, requestKey = randomUUID()) {
  return recordSalePayment({ saleId, amount, requestKey, paidOn: todayChile(), reference: "Pago sintético" }, actor);
}

async function cancel(saleId: string) {
  return changeSaleState({ saleId, action: "cancel", reason: "Anulación de prueba" }, actor);
}

async function ownerSummary() {
  return (await getReferralSummary("referrer"))!;
}

beforeAll(async () => {
  vi.stubEnv("CLIENT_DATABASE_SCHEMA", "public");
  vi.stubEnv("CLIENT_AUTH_SECRET", randomBytes(32).toString("base64"));
  vi.stubEnv("CLIENT_DATA_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("CLIENT_APP_URL", origin);
  for (const name of ["001-customers", "002-sales", "003-audit", "010-payment-commitments", "014-category-sale-pricing", "030-sale-internal-controls", "031-automatic-sale-controls"])
    await applyMigration(name);
  await db.exec(`INSERT INTO oc_client_user(id,name,email,"firstName","lastName","rutCipher","rutHash","whatsappCipher")
    VALUES('referrer','Cuenta sintética','referrer@example.com','Cuenta','Sintética','fixture','fixture','fixture')`);
  await applyMigration("033-referrals");
  code = (await ownerSummary()).code;
  await applyMigration("033-referrals");
  await seedLegacyContractSettings(db);
  state.auth = createClientAuth(pool, async () => {});
  productId = await saveSaleProduct({ name: "Lentes de prueba", protectedCost: 20_000 }, actor);
}, 30_000);

afterAll(async () => {
  await db.close();
  vi.unstubAllEnvs();
});

describe.sequential("Referidos con registro real y ventas en una base aislada", () => {
  it("conserva el código al migrar y atribuye los registros nuevos por enlace o código manual", async () => {
    expect(code).toMatch(/^[A-F0-9]{12}$/);
    expect(await ownerSummary()).toMatchObject({ code, pending: 0, available: 0 });
    const path = new URL(`/mi-cuenta/registro?referido=${code}`, origin);
    expect((await signUp(path.searchParams.get("referido")!, "link@example.com", "12.345.678-5")).status).toBe(200);
    expect((await signUp(` ${code.toLowerCase()} `, "manual@example.com", "7.654.321-6")).status).toBe(200);
    const result = await db.query<{ id: string; referredBy: string; referral_code: string }>(
      `SELECT id,"referredBy",referral_code FROM oc_client_user WHERE email IN ('link@example.com','manual@example.com') ORDER BY email`,
    );
    expect(result.rows.map(r => r.referredBy)).toEqual(["referrer","referrer"]);
    expect(new Set([code, ...result.rows.map(r => r.referral_code)]).size).toBe(3);
    invitedId = result.rows[0].id;
    await db.query(`UPDATE oc_client_user SET "emailVerified"=true WHERE id=$1`, [invitedId]);
    const session = await (state.auth as ReturnType<typeof createClientAuth>).api.signInEmail({
      body: { email: "link@example.com", password: "Clave ficticia para pruebas 2026" },
    });
    expect(session.user).not.toHaveProperty("referredBy");
  }, 20_000);

  it("mantiene el registro neutro ante cuenta existente o RUT duplicado", async () => {
    expect((await signUp(code, "referrer@example.com", "7.654.321-6")).status).toBe(200);
    expect((await signUp(code, "duplicate@example.com", "12.345.678-5")).status).toBe(200);
    expect((await signUp("FFFFFFFFFFFF", "invalid@example.com", "12.345.678-5")).status).toBe(400);
    const { rows } = await db.query(`SELECT "referredBy" FROM oc_client_user WHERE id='referrer'`);
    expect(rows[0]).toEqual({ referredBy: null });
    expect((await db.query("SELECT count(*)::int AS n FROM oc_client_user")).rows[0]).toEqual({ n: 3 });
  }, 20_000);

  it("libera el 15 % al completar el pago y evita un segundo abono ante reintentos", async () => {
    const input = saleInput(invitedId, 100_000, 30_000);
    const saleId = await createSale(input, actor);
    expect(await createSale(input, actor)).toBe(saleId);
    expect(await ownerSummary()).toMatchObject({ pending: 15_000, available: 0 });
    const partial = await pay(saleId, 10_000);
    expect(await ownerSummary()).toMatchObject({ pending: 15_000, available: 0 });
    const paymentKey = randomUUID();
    const final = await pay(saleId, 20_000, paymentKey);
    expect(await pay(saleId, 20_000, paymentKey)).toBe(final);
    expect(await ownerSummary()).toMatchObject({ pending: 0, available: 15_000, movements: [
      { kind: "available", amount: 15_000 }, { kind: "pending", amount: 15_000 },
    ] });
    const staff = await getReferralSummary("referrer", true);
    expect(staff?.movements[0].saleControl).toMatch(/^CR-/);
    expect((await ownerSummary()).movements[0]).not.toHaveProperty("saleControl");

    await expect(cancel(saleId)).rejects.toThrow("Revierte los pagos");
    await reverseSalePayment({ paymentId: final, reason: "Rectificación de prueba" }, actor);
    expect(await ownerSummary()).toMatchObject({ pending: 15_000, available: 0 });
    await reverseSalePayment({ paymentId: partial, reason: "Rectificación de prueba" }, actor);
    await cancel(saleId);
    await cancel(saleId);
    expect(await ownerSummary()).toMatchObject({ pending: 0, available: 0 });
    expect((await ownerSummary()).movements.map(m => m.kind)).toEqual(["reversed","reopened","available","pending"]);
  }, 20_000);

  it("abona solo la primera compra válida y revierte el contado incluso si el saldo ya fue usado", async () => {
    const first = await createSale(saleInput(invitedId, 100_000), actor);
    const second = await createSale(saleInput(invitedId, 20_000), actor);
    expect(await ownerSummary()).toMatchObject({ available: 15_000, pending: 0 });

    const redemption = saleInput("referrer", 12_000, 0, 12_000);
    expect(await quoteSale({ ...redemption, showReferralBalance: true })).toMatchObject({
      total: 0, maximumCredit: 0, minimumDeposit: 0, referralBalance: 15_000, referralRedemption: 12_000,
    });
    const spentSale = await createSale(redemption, actor);
    expect(await createSale(redemption, actor)).toBe(spentSale);
    await expect(createSale(saleInput("referrer", 12_000, 0, 4_000), actor)).rejects.toThrow("saldo disponible");
    expect(await ownerSummary()).toMatchObject({ available: 3_000 });

    await cancel(first);
    expect(await ownerSummary()).toMatchObject({ available: 0, toOffset: 9_000, pending: 0 });
    expect((await ownerSummary()).movements.slice(0, 3).map(m => m.kind)).toEqual(["available","reversed","spent"]);
    await cancel(spentSale);
    expect(await ownerSummary()).toMatchObject({ available: 3_000, toOffset: 0 });
    await cancel(second);
    expect(await ownerSummary()).toMatchObject({ available: 0, pending: 0 });
  }, 20_000);
});
