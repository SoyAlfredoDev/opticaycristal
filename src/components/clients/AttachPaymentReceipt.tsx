"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { postCalendarPayment } from "./payment-calendar-client";
import styles from "./ClientSpace.module.css";

export function AttachPaymentReceipt({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    form.set("action", "attach");
    form.set("paymentId", paymentId);
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await postCalendarPayment(form);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos adjuntar el comprobante.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return <details>
    <summary>Adjuntar comprobante</summary>
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>Archivo del pago
        <input className={styles.input} type="file" name="receipt" accept=".pdf,.jpg,.jpeg,.png" required disabled={busy} />
        <span className={styles.small}>PDF, JPG o PNG. Máximo 3 MB.</span>
      </label>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <button className={styles.button} disabled={busy}>{busy ? "Adjuntando…" : "Guardar comprobante"}</button>
    </form>
  </details>;
}
