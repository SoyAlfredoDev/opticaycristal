// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";
vi.mock("@/lib/clients/auth",()=>({customerSession: async()=>null}));
vi.mock("@/lib/marketing/server",()=>({ hasConsent:(headers:Headers)=>headers.get("cookie")==="oc_medicion_v1=yes", scheduleConversion:vi.fn() }));
afterEach(() => vi.unstubAllEnvs());
it("rechaza altas y ventas falsas, accesos privados sin sesión y orígenes ajenos",async()=>{
  vi.stubEnv("CLIENT_APP_URL","https://opticaycristal.cl");
  async function status(event:string,origin="https://opticaycristal.cl",cookie="oc_medicion_v1=yes"){
    return (await POST(new Request("https://opticaycristal.cl/api/medicion",{method:"POST",headers:{origin,cookie,"x-oc-event":event}}))).status;
  }
  for (const event of ["CompleteRegistration","Lead","Purchase","FirstLogin","EmailVerified"]) expect(await status(event)).toBe(400);
  expect(await status("BenefitsViewed")).toBe(401);
  expect(await status("StartRegistration","https://otro.example")).toBe(403);
  expect(await status("StartRegistration",undefined,"")).toBe(403);
  expect(await status("StartRegistration")).toBe(204);
});
