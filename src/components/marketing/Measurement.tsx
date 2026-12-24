"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { choose, decision, followLink, notifyStep, rememberAttribution, setupMeasurement, startPixel, stopPixel, track } from "@/lib/marketing/browser";
import { optInPaths, publicPaths, registerPath } from "@/lib/marketing/shared";
import styles from "./Measurement.module.css";

function subscribe(listener: () => void) {
  const events = ["oc-preference", "focus", "pageshow"];
  for (const event of events) window.addEventListener(event, listener);
  return () => { for (const event of events) window.removeEventListener(event, listener); };
}

export function Measurement({ id }: { id: string }) {
  const path = usePathname();
  const choice = useSyncExternalStore(subscribe, () => decision() ?? "pending", () => "");
  const last = useRef("");
  const portal = path.startsWith("/mi-cuenta/");
  const preferences = path === "/privacidad" || path === "/mi-cuenta/privacidad";
  const eligible = optInPaths.includes(path);
  useEffect(() => {
    setupMeasurement(true);
    return () => setupMeasurement(false);
  }, []);
  useEffect(() => {
    if (!eligible || choice !== "yes") {
      stopPixel();
      last.current = "";
      return;
    }
    rememberAttribution();
    if (publicPaths.includes(path)) startPixel(id);
    else stopPixel();
    if (last.current !== path) {
      last.current = path;
      if (publicPaths.includes(path)) track("PageView");
      if (path === "/credito-directo") notifyStep("ViewBenefits");
      if (path === registerPath) {
        try {
          const clicked = Number(sessionStorage.getItem("oc_register_click"));
          sessionStorage.removeItem("oc_register_click");
          if (Date.now() - clicked < 30000) notifyStep("ClickRegister");
        } catch {}
        notifyStep("PageView");
      }
    }
    let started = false;
    function onInput(e: Event) {
      if (!started && path === registerPath && e.target instanceof HTMLInputElement && e.target.form?.elements.namedItem("rut")) {
        started = true;
        notifyStep("StartRegistration");
      }
    }
    document.addEventListener("input", onInput, true);
    document.addEventListener("click", followLink, true);
    return () => {
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("click", followLink, true);
    };
  }, [choice, eligible, id, path]);

  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = panel.current;
    if (!element || preferences || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      document.body.style.setProperty("--oc-consent-height", (element.offsetHeight + 32) + "px");
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.body.style.removeProperty("--oc-consent-height");
    };
  }, [choice, preferences, eligible]);

  if (!choice || (!preferences && (!eligible || choice !== "pending"))) return null;
  return <section ref={panel} aria-label="Preferencias de medición" className={[styles.panel, portal ? styles.portal : "", preferences ? styles.inline : ""].join(" ")}>
    <div>
      <h2>{preferences ? "Preferencias de medición" : "¿Aceptas la medición de anuncios?"}</h2>
      <p>Usamos cookies para medir visitas, registros y solicitudes con Meta. El uso de beneficios se mide solo en la óptica. Es opcional. Puedes cambiarlo en <a href={portal ? "/mi-cuenta/privacidad" : "/privacidad"}>Privacidad</a>.</p>
      {preferences && <p role="status">{choice === "yes" ? "Medición activada." : "Medición desactivada."}</p>}
    </div>
    <div className={styles.actions}>
      <button type="button" onClick={() => choose(false)}>{choice === "yes" ? "Desactivar" : "Rechazar"}</button>
      <button type="button" onClick={() => choose(true)}>Aceptar</button>
    </div>
  </section>;
}
