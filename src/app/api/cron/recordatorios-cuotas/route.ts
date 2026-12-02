import { createHash, timingSafeEqual } from "node:crypto";
import { privateJson } from "@/lib/clients/http";
import { previewInstallmentReminders, runInstallmentReminders } from "@/lib/clients/installment-reminders";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !token || !timingSafeEqual(digest(secret), digest(token))) {
    return privateJson({ error: "Acceso restringido." }, 401);
  }
  try {
    const dryRun = new URL(request.url).searchParams.get("dry_run") === "1";
    return privateJson(dryRun ? await previewInstallmentReminders() : await runInstallmentReminders());
  } catch {
    return privateJson({ error: "No se pudo revisar la cola de recordatorios." }, 503);
  }
}
