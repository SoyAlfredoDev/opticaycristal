"use client";
import { clickPattern, cookieValue, preference, publicPaths, registerPath } from "./shared";

type Pixel = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  disablePushState: boolean;
};
type PixelWindow = Window & { fbq?: Pixel; _fbq?: Pixel };
type BrowserEvent = "PageView" | "ViewContent" | "AddToCart" | "ViewCart" | "FindLocation" | "Search" | "WhatsAppClick" | "Lead";
type FirstPartyEvent = "ClickRegister" | "StartRegistration" | "PageView" | "BenefitsViewed" | "ViewBenefits";
let active = false;
let installed = false;
let configured = false;

export function decision() {
  return cookieValue(document.cookie, preference);
}

function write(name: string, value: string, days: number, domain = "") {
  document.cookie = name + "=" + value + "; Path=/; SameSite=Lax; Max-Age=" + days * 86400 +
    (location.protocol === "https:" ? "; Secure" : "") + domain;
}

export function choose(allowed: boolean) {
  write(preference, allowed ? "yes" : "no", 180);
  if (!allowed) {
    stopPixel();
    for (const name of ["_fbp", "_fbc", "oc_campaign"]) {
      write(name, "", 0);
      if (location.hostname.endsWith("opticaycristal.cl")) write(name, "", 0, "; Domain=opticaycristal.cl");
    }
    try { sessionStorage.removeItem("oc_register_click"); } catch {}
  }
  window.dispatchEvent(new Event("oc-preference"));
}

export function setupMeasurement(enabled: boolean) {
  configured = enabled;
}

export function rememberAttribution() {
  if (!configured || decision() !== "yes") return;
  const query = new URLSearchParams(location.search);
  const click = query.get("fbclid");
  const campaign = query.get("utm_id");
  if (campaign && /^\d{5,22}$/.test(campaign)) write("oc_campaign", campaign, 90);
  if (click && clickPattern.test(click) && !cookieValue(document.cookie, "_fbc")?.endsWith("." + click)) {
    write("_fbc", "fb.1." + Date.now() + "." + click, 90);
  }
  if (!cookieValue(document.cookie, "_fbp")) {
    write("_fbp", "fb.1." + Date.now() + "." + crypto.getRandomValues(new Uint32Array(1))[0], 90);
  }
}

function safeUrl(url: URL) {
  if (!publicPaths.includes(url.pathname) || (url.hash && !/^#(visita|coleccion|contenido-principal)$/.test(url.hash))) return false;
  return Array.from(url.searchParams).every(([key, value]) =>
    (key === "fbclid" && clickPattern.test(value)) ||
    (/^utm_(id|campaign|content|term)$/.test(key) && /^\d{5,22}$/.test(value)) ||
    (key === "utm_source" && /^(meta|fb|facebook|ig|instagram|an|msg)$/.test(value)) ||
    (key === "utm_medium" && /^(cpc|social|paid|paid_social)$/.test(value)));
}

function safePage() {
  if (!safeUrl(new URL(location.href))) return false;
  if (!document.referrer) return true;
  const ref = new URL(document.referrer);
  return ref.origin === location.origin ? safeUrl(ref) : ref.pathname === "/" && !ref.search && !ref.hash;
}

export function startPixel(id: string) {
  if (!configured || decision() !== "yes" || !safePage()) return;
  const target = window as PixelWindow;
  if (!installed) {
    if (target.fbq) return; // Never forward to a pixel initialized by another integration.
    const fbq: Pixel = Object.assign(function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    }, { queue: [] as unknown[][], loaded: true, version: "2.0", disablePushState: true });
    Object.assign(fbq, { push: fbq });
    target.fbq = target._fbq = fbq;
    fbq("set", "autoConfig", false, id);
    fbq("init", id);
    const script = document.createElement("script");
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
    installed = true;
  } else if (!active) target.fbq?.("consent", "grant");
  active = true;
}

export function stopPixel() {
  if (!active) return;
  active = false;
  const fbq = (window as PixelWindow).fbq;
  if (fbq && !fbq.callMethod) fbq.queue = fbq.queue.filter(args => args[0] !== "track" && args[0] !== "trackCustom");
  fbq?.("consent", "revoke");
}

export function track(event: BrowserEvent, id?: string) {
  if (!active || decision() !== "yes" || !safePage()) return;
  if (event === "Lead" && !id) return;
  const method = event === "ViewCart" || event === "WhatsAppClick" ? "trackCustom" : "track";
  try {
    const fbq = (window as PixelWindow).fbq;
    if (id) fbq?.(method, event, {}, { eventID: id });
    else fbq?.(method, event);
  } catch { /* Public interactions must still work if the script is blocked. */ }
}

export function notifyStep(event: FirstPartyEvent) {
  if (!configured || decision() !== "yes") return;
  if ((event === "ClickRegister" || event === "PageView" || event === "StartRegistration") && location.pathname !== registerPath) return;
  void fetch("/api/medicion", {
    method: "POST", headers: { "X-OC-Event": event }, referrerPolicy: "origin",
    mode: "same-origin", keepalive: true, cache: "no-store",
  }).catch(() => {});
}

export function followLink(e: MouseEvent) {
  const a = e.target instanceof Element ? e.target.closest("a") : null;
  if (!a || !a.href || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const url = new URL(a.href);
  if (url.origin === location.origin) {
    if (url.pathname === registerPath && decision() === "yes") {
      try { sessionStorage.setItem("oc_register_click", String(Date.now())); } catch {}
    }
    // A full navigation discards the entire third-party runtime before leaving the catalog.
    if (installed && !safeUrl(url) && (!a.target || a.target === "_self")) {
      e.preventDefault();
      stopPixel();
      location.assign(url.href);
    }
  } else if (url.hostname === "wa.me") track("WhatsAppClick");
  else if (url.hostname === "www.google.com" && url.pathname.startsWith("/maps/")) track("FindLocation");
}
