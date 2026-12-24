// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { createClientAuth } from "@/lib/clients/auth";
import { POST } from "@/app/api/clientes/registro/route";
import { recordStep } from "./journey";

const jobs = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("next/server", async original => ({ ...await original<typeof import("next/server")>(), after: (job: () => Promise<void>) => jobs.push(job) }));
vi.mock("@/lib/clients/db", async original => ({ ...await original<typeof import("@/lib/clients/db")>(), clientPool: () => pool }));
vi.mock("@/lib/clients/auth", async original => ({ ...await original<typeof import("@/lib/clients/auth")>(), clientAuth: () => auth }));
const db = new PGlite();
const connection = { query: async (sql: string, args?: unknown[]) => {
  const r = await db.query(sql, args);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
}, release() {} };
const pool = { connect: async () => connection, query: connection.query, end: async () => {} } as unknown as Pool;
const origin = "http://localhost:3097";
const headers = new Headers({ origin, "content-type":"application/json","user-agent":"Test","x-forwarded-for":"192.0.2.5",
  cookie:"oc_medicion_v1=yes; oc_campaign=12345678; _fbp=fb.1.1798222000000.12345" });
const data = { firstName:"Prueba",lastName:"Local",rut:"12.345.678-5",email:"registro@example.org",whatsapp:"+56912345678",password:"Prueba local 2026",privacyAccepted:true };
let auth: ReturnType<typeof createClientAuth>;
let link = "";
const send = vi.fn(async () => Response.json({events_received:1}));
const signup = () => POST(new Request(origin + "/api/clientes/registro", {method:"POST",headers,body:JSON.stringify(data)}));
async function flush() { for (const job of jobs.splice(0)) await job(); }
beforeAll(async () => {
  vi.stubEnv("CLIENT_DATABASE_SCHEMA","public"); vi.stubEnv("CLIENT_AUTH_SECRET",randomBytes(32).toString("base64"));
  vi.stubEnv("CLIENT_DATA_KEY",randomBytes(32).toString("base64")); vi.stubEnv("CLIENT_APP_URL",origin);
  vi.stubEnv("META_MODE","test"); vi.stubEnv("META_PIXEL_ID","123456789"); vi.stubEnv("META_TEST_EVENT_CODE","TEST001");
  vi.stubEnv("META_CAPI_ACCESS_TOKEN","test-only"); vi.stubEnv("VERCEL_ENV","preview"); vi.stubEnv("JOURNEY_ENABLED","true");
  for (const file of ["001-customers","012-customer-profile-edits","037-journey","037-journey"]) {
    await db.exec(await readFile("sql/clients/" + file + ".sql","utf8"));
  }
  auth = createClientAuth(pool, async message => { link = message.url; });
  vi.stubGlobal("fetch", send);
},30000);
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await db.close(); });
it("conserva la respuesta neutra, cuenta un alta y registra solo internamente los pasos privados", async () => {
  const first = await signup(); await flush();
  const repeat = await signup(); await flush();
  expect(first.status).toBe(200);expect(await repeat.json()).toEqual(await first.json());
  expect(send).toHaveBeenCalledTimes(1);
  const users = await db.query<{id:string}>("SELECT id FROM oc_client_user");
  const user = users.rows[0].id;
  for(let i=0;i<2;i++) {
    const login = await auth.handler(new Request(origin+"/api/clientes/auth/sign-in/email",{ method:"POST", headers,
      body:JSON.stringify({email:data.email,password:data.password}) }));
    expect(login.status).toBe(200);await flush();
    recordStep("BenefitsViewed",headers,user);await flush();
  }
  const verified = await auth.handler(new Request(link,{ headers }));
  expect(verified.status).toBeLessThan(400);await flush();
  const rows = (await db.query("SELECT campaign_id,verified_at,first_login_at,benefits_at FROM oc_client_journey")).rows;
  expect(rows).toEqual([{campaign_id:"12345678",verified_at:expect.any(Date),first_login_at:expect.any(Date),benefits_at:expect.any(Date)}]);
  expect(send).toHaveBeenCalledTimes(1);
},30000);
