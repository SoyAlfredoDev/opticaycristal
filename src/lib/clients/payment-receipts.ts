import "server-only";
import { createHash } from "node:crypto";
import { COMMITMENT_UPLOAD_BYTES } from "./commitment-upload-types";
import { normalizeDocumentUpload } from "./commitment-uploads";
import { clientPool, clientTable as t } from "./db";
import { protectClientValue, revealClientValue } from "./privacy";
import { recordSalePayment, transaction } from "./sales";

export class PaymentReceiptError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type Receipt = { hash: string; encrypted: string };
type PaymentMethod = "cash" | "transfer";

export async function readPaymentForm(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const limit = COMMITMENT_UPLOAD_BYTES + 8192;
  const reader = request.body?.getReader();
  if (!reader || !/^multipart\/form-data;\s*boundary=/i.test(contentType)) {
    throw new PaymentReceiptError("Formato de pago no válido.");
  }
  if (Number(request.headers.get("content-length")) > limit) {
    throw new PaymentReceiptError("El comprobante no puede superar 3 MB.", 413);
  }
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new PaymentReceiptError("El comprobante no puede superar 3 MB.", 413);
    }
    chunks.push(value);
  }
  try {
    const parsed = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
    if ([...parsed.keys()].some(key => parsed.getAll(key).length > 1)) throw new Error();
    return parsed;
  } catch {
    throw new PaymentReceiptError("No pudimos leer la solicitud de pago.");
  }
}

export async function paymentReceipt(file: FormDataEntryValue | null): Promise<Receipt | null> {
  if (file === null) return null;
  if (typeof file === "string" || !file.size) throw new PaymentReceiptError("Selecciona un comprobante válido.");
  if (file.size > COMMITMENT_UPLOAD_BYTES) throw new PaymentReceiptError("El comprobante no puede superar 3 MB.", 413);
  const original = Buffer.from(await file.arrayBuffer());
  const { bytes } = await normalizeDocumentUpload([{ bytes: original, type: file.type }]);
  if (bytes.length > COMMITMENT_UPLOAD_BYTES) throw new PaymentReceiptError("El comprobante procesado supera 3 MB.", 413);
  return {
    hash: createHash("sha256").update(original).digest("hex"),
    encrypted: protectClientValue(bytes.toString("base64"), "payment-receipt"),
  };
}

export async function saveCalendarPayment(payment: Record<string, unknown>, method: unknown, receipt: Receipt | null, actor: string) {
  if (method !== "cash" && method !== "transfer") throw new PaymentReceiptError("Selecciona el medio de pago.");
  if (method === "transfer" && !receipt) throw new PaymentReceiptError("Adjunta el comprobante de la transferencia.");
  return transaction(async db => {
    const id = await recordSalePayment(payment, actor, db);
    const { rows: [stored] } = await db.query<{ created_by: string; method: PaymentMethod | null; initial_receipt_hash: string | null }>(`
      SELECT p.created_by, r.method, r.initial_receipt_hash FROM ${t("oc_client_payments")} p
      LEFT JOIN ${t("oc_client_payment_receipts")} r ON r.payment_id=p.id WHERE p.id=$1
    `, [id]);
    if (stored.created_by !== actor || (stored.method && (stored.method !== method || stored.initial_receipt_hash !== (receipt?.hash ?? null)))) {
      throw new PaymentReceiptError("El identificador del pago ya se utilizó para otro registro.", 409);
    }
    if (stored.method) return id;
    const saved = await db.query(`
      INSERT INTO ${t("oc_client_payment_receipts")}
        (payment_id, method, initial_receipt_hash, receipt_hash, payload_enc, uploaded_by, uploaded_at)
      VALUES ($1,$2,$3,$3,$4,CASE WHEN $3::text IS NOT NULL THEN $5::text END,CASE WHEN $3::text IS NOT NULL THEN now() END)
      ON CONFLICT (payment_id) DO NOTHING
    `, [id, method, receipt?.hash ?? null, receipt?.encrypted ?? null, actor]);
    if (saved.rowCount !== 1) throw new PaymentReceiptError("El pago ya tiene otro registro asociado.", 409);
    return id;
  });
}

export async function attachPaymentReceipt(paymentId: string, receipt: Receipt, actor: string) {
  return transaction(async db => {
    const payment = await db.query(`
      SELECT id FROM ${t("oc_client_payments")} WHERE id=$1 AND reversed_at IS NULL FOR UPDATE
    `, [paymentId]);
    if (!payment.rowCount) throw new PaymentReceiptError("Pago registrado no encontrado.", 404);
    const result = await db.query(`
      INSERT INTO ${t("oc_client_payment_receipts")} AS existing (payment_id,receipt_hash,payload_enc,uploaded_by,uploaded_at)
      VALUES ($1,$2,$3,$4,now())
      ON CONFLICT (payment_id) DO UPDATE SET receipt_hash=EXCLUDED.receipt_hash, payload_enc=EXCLUDED.payload_enc,
        uploaded_by=EXCLUDED.uploaded_by, uploaded_at=EXCLUDED.uploaded_at
      WHERE existing.receipt_hash IS NULL
      RETURNING payment_id
    `, [paymentId, receipt.hash, receipt.encrypted, actor]);
    if (result.rowCount) return paymentId;
    const current = await db.query(`SELECT receipt_hash FROM ${t("oc_client_payment_receipts")} WHERE payment_id=$1`, [paymentId]);
    if (current.rows[0]?.receipt_hash !== receipt.hash) {
      throw new PaymentReceiptError("Este pago ya tiene un comprobante guardado.", 409);
    }
    return paymentId;
  });
}

export async function readPaymentReceipt(paymentId: string) {
  const result = await clientPool().query(`SELECT payload_enc FROM ${t("oc_client_payment_receipts")} WHERE payment_id=$1`, [paymentId]);
  const value = result.rows[0]?.payload_enc;
  if (!value) throw new PaymentReceiptError("Comprobante no encontrado.", 404);
  return Buffer.from(revealClientValue(value, "payment-receipt"), "base64");
}
