import { allowAttempt, clientIp } from "@/lib/auth";
import { customerSession } from "@/lib/clients/auth";
import { sameClientOrigin } from "@/lib/clients/http";
import { hasConsent, scheduleConversion } from "@/lib/marketing/server";
import { recordStep } from "@/lib/marketing/journey";

export async function POST(request: Request) {
  if (!sameClientOrigin(request) || !hasConsent(request.headers)) return new Response(null, { status: 403 });
  if (!allowAttempt("medicion:" + clientIp(request), 60, 60_000)) return new Response(null, { status: 429 });
  // No arbitrary payloads, customer IDs or business conversions from the browser.
  const event = request.headers.get("x-oc-event");
  switch (event) {
    case "PageView":
    case "StartRegistration":
    case "ClickRegister":
      scheduleConversion(request.headers, event);
      break;
    case "ViewBenefits":
      recordStep(event, request.headers);
      break;
    case "BenefitsViewed": {
      const session = await customerSession();
      if (!session) return new Response(null, { status: 401 });
      recordStep(event, request.headers, session.user.id);
      break;
    }
    default: return new Response(null, { status: 400 });
  }
  return new Response(null, { status: 204 });
}
