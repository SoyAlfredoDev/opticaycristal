// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pixelId, scheduleConversion } from "./server";
import { onCustomerCreated, signupRequest } from "./journey";

const jobs = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("next/server", async original => ({ ...await original<typeof import("next/server")>(), after: (job: () => Promise<void>) => jobs.push(job) }));
const send = vi.fn();
const headers = new Headers({ origin: "https://opticaycristal.cl", "user-agent": "Test", "x-forwarded-for": "192.0.2.45",
  cookie: "oc_medicion_v1=yes; _fbp=fb.1.1798222000000.12345; _fbc=fb.1.1798222000000.test_click_123; private=secret",
  referer: "https://opticaycristal.cl/mi-cuenta/perfil?token=secret" });
beforeEach(() => {
  vi.stubEnv("META_MODE","test"); vi.stubEnv("META_PIXEL_ID","123456789"); vi.stubEnv("META_TEST_EVENT_CODE","TEST001");
  vi.stubEnv("META_CAPI_ACCESS_TOKEN","test-only"); vi.stubEnv("VERCEL_ENV","preview"); vi.stubEnv("JOURNEY_ENABLED","false");
  vi.stubEnv("CLIENT_APP_URL","https://opticaycristal.cl");
  send.mockImplementation(async () => Response.json({events_received:1}));
  vi.stubGlobal("fetch",send);
});
afterEach(() => { jobs.length = 0; vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("no activa un pixel sin configurar ni mezcla test y producción", () => {
  expect(pixelId()).toBe("123456789");
  vi.stubEnv("VERCEL_ENV","production"); expect(pixelId()).toBeNull();
  vi.stubEnv("META_MODE","production"); expect(pixelId()).toBeNull();
  vi.stubEnv("META_TEST_EVENT_CODE",""); expect(pixelId()).toBe("123456789");
  vi.stubEnv("META_CAPI_ACCESS_TOKEN",""); expect(pixelId()).toBeNull();
});
it("no envía sin consentimiento, con origen externo ni fuera del alta pública", async () => {
  for (const cookie of ["", "oc_medicion_v1=no","oc_medicion_v1=yesplease"]) {
    const h = new Headers(headers); h.set("cookie",cookie);
    scheduleConversion(h,"Lead");
  }
  const h = new Headers(headers); h.set("origin","https://example.org"); scheduleConversion(h,"Lead");
  await onCustomerCreated({id:"private"});
  expect(jobs).toHaveLength(0);
});
it("envía un alta sin los datos del formulario, cookies de sesión ni URL de origen privada", async () => {
  await signupRequest.run(headers, () => onCustomerCreated({id:"customer-secret"}));
  expect(jobs).toHaveLength(1); expect(send).not.toHaveBeenCalled();
  await jobs[0]();
  const [url, options] = send.mock.calls[0];
  expect(url).toBe("https://graph.facebook.com/v27.0/123456789/events");
  expect(options.body).not.toMatch(/secret|test-only|customer|perfil/);
  const body = JSON.parse(options.body);
  expect(body.test_event_code).toBe("TEST001");
  expect(body.data[0]).toMatchObject({event_name:"CompleteRegistration",event_source_url:"https://opticaycristal.cl/mi-cuenta/registro",
    user_data:{fbp:"fb.1.1798222000000.12345", fbc:"fb.1.1798222000000.test_click_123"}});
});
it("reintenta con el mismo identificador de la solicitud del navegador",async () => {
  send.mockRejectedValueOnce(new Error("timeout"));
  scheduleConversion(headers,"Lead","order-id");await jobs[0]();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][1].body).toEqual(send.mock.calls[0][1].body);
  expect(JSON.parse(send.mock.calls[1][1].body).data[0]).toMatchObject({event_id:"order-id", event_name:"Lead"});
});
