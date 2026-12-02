import { customerAdminSession } from "@/lib/clients/admin";
import { CommitmentUploadError } from "@/lib/clients/commitment-uploads";
import { privateJson, sameClientOrigin } from "@/lib/clients/http";
import { attachPaymentReceipt, PaymentReceiptError, paymentReceipt, readPaymentForm, readPaymentReceipt, saveCalendarPayment } from "@/lib/clients/payment-receipts";
import { SaleError } from "@/lib/clients/sales";

export const runtime = "nodejs";

function failure(error: unknown) {
  if (error instanceof PaymentReceiptError || error instanceof CommitmentUploadError) return privateJson({ error: error.message }, error.status);
  if (error instanceof SaleError) return privateJson({ error: error.message }, 400);
  return privateJson({ error: "No se pudo completar la operación. Vuelve a intentarlo con los mismos datos." }, 503);
}

function paymentId(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 100) throw new PaymentReceiptError("Pago no válido.");
  return value;
}

export async function GET(request: Request) {
  if (!await customerAdminSession(true)) return privateJson({ error: "Acceso restringido." }, 401);
  try {
    const bytes = await readPaymentReceipt(paymentId(new URL(request.url).searchParams.get("comprobante")));
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="comprobante-de-pago.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Referrer-Policy": "no-referrer",
    } });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  const staff = await customerAdminSession(true);
  if (!staff) return privateJson({ error: "Acceso restringido." }, 401);
  if (!sameClientOrigin(request)) return privateJson({ error: "Origen no permitido." }, 403);
  try {
    const form = await readPaymentForm(request);
    const action = form.get("action");
    const keys = action === "payment" ? ["action","payment","method","receipt"] : action === "attach" ? ["action","paymentId","receipt"] : [];
    if ([...form.keys()].some(key => !keys.includes(key))) throw new PaymentReceiptError("Solicitud de pago no válida.");
    if (action === "payment") {
      const raw = form.get("payment");
      let payment: Record<string, unknown>;
      try {
        if (typeof raw !== "string" || raw.length > 4096) throw new Error();
        payment = JSON.parse(raw);
        if (!payment || typeof payment !== "object" || Array.isArray(payment)) throw new Error();
      } catch { throw new PaymentReceiptError("Datos del pago no válidos."); }
      return privateJson({ id: await saveCalendarPayment(payment, form.get("method"), await paymentReceipt(form.get("receipt")), staff.u) });
    }
    if (action === "attach") {
      const id = paymentId(form.get("paymentId"));
      const receipt = await paymentReceipt(form.get("receipt"));
      if (!receipt) throw new PaymentReceiptError("Selecciona el comprobante.");
      return privateJson({ id: await attachPaymentReceipt(id, receipt, staff.u) });
    }
    throw new PaymentReceiptError("Solicitud de pago no válida.");
  } catch (error) { return failure(error); }
}
