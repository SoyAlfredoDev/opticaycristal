import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { clientPool, clientTable } from "@/lib/clients/db";
import { hasConsent, scheduleConversion } from "./server";
import { cookieValue } from "./shared";

// Only the public signup API opens this scope. The Better Auth hook runs after commit.
export const signupRequest = new AsyncLocalStorage<Headers>();
type Step = "CompleteRegistration" | "EmailVerified" | "FirstLogin" | "BenefitsViewed" | "ViewBenefits";
const columns = { EmailVerified: "verified_at", FirstLogin: "first_login_at", BenefitsViewed: "benefits_at" };

export function recordStep(step: Step, headers?: Headers, userId?: string) {
  if (!hasConsent(headers) || process.env.JOURNEY_ENABLED !== "true") return;
  const campaign = cookieValue(headers?.get("cookie") ?? "", "oc_campaign") ?? "";
  try {
    after(async () => {
      try {
        const table = clientTable("oc_client_journey");
        if (step === "ViewBenefits") {
          await clientPool().query(`INSERT INTO ${clientTable("oc_client_benefit_views")} AS daily(day,views)
            VALUES ((now() AT TIME ZONE 'America/Santiago')::date,1)
            ON CONFLICT(day) DO UPDATE SET views=daily.views+1`);
        } else if (userId && step === "CompleteRegistration") {
          await clientPool().query(`INSERT INTO ${table}(user_id,campaign_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
            [userId, /^\d{5,22}$/.test(campaign) ? campaign : null]);
        } else if (userId && step !== "CompleteRegistration") {
          const column = columns[step];
          await clientPool().query(`UPDATE ${table} SET ${column}=now() WHERE user_id=$1 AND ${column} IS NULL`, [userId]);
        }
      } catch { console.warn("No se pudo guardar una métrica interna."); }
    });
  } catch { console.warn("Medición interna no disponible."); }
}

export async function onCustomerCreated(user: { id: string }) {
  const headers = signupRequest.getStore();
  if (!headers) return;
  scheduleConversion(headers, "CompleteRegistration");
  recordStep("CompleteRegistration", headers, user.id);
}
