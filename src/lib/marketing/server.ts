import "server-only";
import { isIP } from "node:net";
import { after } from "next/server";
import { cookieValue, preference, registerPath } from "./shared";

export function pixelId() {
  const id = process.env.META_PIXEL_ID?.trim();
  if (!id || !/^\d{5,22}$/.test(id) || !process.env.META_CAPI_ACCESS_TOKEN?.trim()) return null;
  const live = process.env.META_MODE === "production" && process.env.VERCEL_ENV === "production" && !process.env.META_TEST_EVENT_CODE;
  const testing = process.env.META_MODE === "test" && process.env.VERCEL_ENV !== "production" && /^TEST\w+$/.test(process.env.META_TEST_EVENT_CODE ?? "");
  return live || testing ? id : null;
}

export function hasConsent(headers?: Headers) {
  return !!pixelId() && !!headers && cookieValue(headers.get("cookie") ?? "", preference) === "yes";
}

type Conversion = "CompleteRegistration" | "Lead" | "StartRegistration" | "ClickRegister" | "PageView";

// Only accept technical matching data. Never forward a form, customer ID, referrer or raw URL.
export function scheduleConversion(headers: Headers, event: Conversion, eventId: string = crypto.randomUUID()) {
  try {
    if (!hasConsent(headers)) return;
    const origin = new URL(process.env.CLIENT_APP_URL || "https://opticaycristal.cl").origin;
    if (headers.get("origin") !== origin) return;
    const cookies = headers.get("cookie") ?? "";
    const fbp = cookieValue(cookies, "_fbp") ?? "";
    const fbc = cookieValue(cookies, "_fbc") ?? "";
    const ip = headers.get("x-forwarded-for")?.split(",")[0].trim();
    const agent = headers.get("user-agent")?.slice(0, 512);
    const user = {
      client_user_agent: agent,
      client_ip_address: ip && isIP(ip) ? ip : undefined,
      fbp: /^fb\.\d\.\d{13}\.\d{1,20}$/.test(fbp) ? fbp : undefined,
      fbc: /^fb\.\d\.\d{13}\.[a-zA-Z0-9_-]{10,500}$/.test(fbc) ? fbc : undefined,
    };
    if (!agent || !(user.fbp || user.fbc || user.client_ip_address)) return;
    const payload = JSON.stringify({
      data: [{
        event_name: event, event_id: eventId, event_time: Math.floor(Date.now() / 1000),
        action_source: "website", event_source_url: origin + (event === "Lead" ? "/optica" : registerPath),
        user_data: user,
      }],
      test_event_code: process.env.META_MODE === "test" ? process.env.META_TEST_EVENT_CODE : undefined,
    });
    const url = "https://graph.facebook.com/v27.0/" + pixelId() + "/events";
    after(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch(url, {
            method: "POST", body: payload, redirect: "error", cache: "no-store",
            headers: { Authorization: "Bearer " + process.env.META_CAPI_ACCESS_TOKEN?.trim(), "Content-Type": "application/json" },
            signal: AbortSignal.timeout(3500),
          });
          const result = await response.json().catch(() => null);
          if (response.ok && result?.events_received === 1) {
            console.info("Meta CAPI confirmado", event);
            return;
          }
          if (typeof result?.error?.code === "number") console.warn("Meta CAPI error", event, result.error.code);
          if (response.status < 500 && response.status !== 429) break;
        } catch { /* Retry once with the same event ID. */ }
      }
      console.warn("Meta no confirmó el evento", event);
    });
  } catch { console.warn("Medición no disponible."); }
}
