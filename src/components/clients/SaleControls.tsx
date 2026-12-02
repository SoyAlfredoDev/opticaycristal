"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CustomerSale } from "@/lib/clients/sales-types";
import { salesAction } from "./sales-client";
import styles from "./ClientSpace.module.css";

export function SaleControls({ sale, openSigning = false }: { sale: CustomerSale; openSigning?: boolean }) {
  const router = useRouter();
  const canSign = sale.status === "active" && sale.credit > 0 && !sale.signedAt;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(openSigning && canSign ? "sign" : "");
  const [target, setTarget] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      if (mode === "sign") {
        const file = data.get("signedPdf");
        let signedPdf: string | undefined;
        if (file instanceof File && file.size) {
          if (file.size > 2_000_000) throw new Error("El PDF firmado admite hasta 2 MB.");
          signedPdf = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("No se pudo leer el respaldo."));
            reader.readAsDataURL(file.slice(0, file.size, "application/pdf"));
          });
        }
        await salesAction({
          signedPdf,
          signedOn: data.get("signedOn"),
          copyDeliveredOn: data.get("copyDeliveredOn"),
          deliveryMethod: data.get("deliveryMethod"),
          deliveryReference: data.get("deliveryReference"),
          originalReference: data.get("originalReference"),
          legalAnnualLimit: Number(data.get("legalAnnualLimit")),
          legalLimitReference: data.get("legalLimitReference"),
          legalLimitChecked: data.has("legalLimitChecked"),
          acceptanceChecked: data.has("acceptanceChecked"),
        }, `/api/admin/clientes/ventas/${encodeURIComponent(sale.id)}/firma-presencial`);
      } else {
        await salesAction({ action: mode, saleId: sale.id, paymentId: target, reason: data.get("reason") });
      }
      setMode("");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos guardar la operación.");
    } finally {
      setBusy(false);
    }
  }

  if (sale.status === "cancelled") return null;

  return (
    <details className={`${styles.panel} ${styles.section}`} open={openSigning && canSign ? true : undefined}>
      <summary>Firma y correcciones</summary>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <a href={`/api/admin/clientes/compromisos/respaldo?sale=${encodeURIComponent(sale.id)}`}>Consultar respaldo firmado</a>
      <div className={`${styles.actions} ${styles.section}`}>
        {canSign && <button className={styles.button} onClick={() => setMode("sign")}>Confirmar firma presencial</button>}
        <button className={styles.button} onClick={() => setMode("cancel")}>Anular venta</button>
        {sale.payments.filter(p => !p.reversed).map(payment => (
          <button key={payment.id} className={styles.button} onClick={() => { setMode("reverse"); setTarget(payment.id); }}>
            Revertir pago del {payment.paidOn.split("-").reverse().join("/")}
          </button>
        ))}
      </div>
      {mode && <form className={`${styles.form} ${styles.section}`} onSubmit={submit}>
        {mode === "sign" ? <>
          <label className={styles.check}>
            <input type="checkbox" name="acceptanceChecked" required />
            Confirmo que el cliente firmó el documento íntegro presencialmente.
          </label>
          {!sale.commitmentVersion.startsWith("2026-") && <>
            <label className={styles.field}>Fecha efectiva de firma
              <input className={styles.input} type="date" name="signedOn" required />
            </label>
            <label className={styles.field}>Entrega de copia íntegra firmada
              <input className={styles.input} type="date" name="copyDeliveredOn" required />
            </label>
            <label className={styles.field}>Medio de entrega
              <select className={styles.input} name="deliveryMethod">
                <option value="paper">En papel</option><option value="email">Correo</option><option value="portal">Portal</option>
              </select>
            </label>
            <label className={styles.field}>Constancia de entrega
              <input className={styles.input} name="deliveryReference" required minLength={3} maxLength={500} />
            </label>
            <label className={styles.field}>Ubicación del original aceptado
              <input className={styles.input} name="originalReference" required minLength={3} maxLength={500} />
            </label>
            <label className={styles.field}>Respaldo íntegro firmado (PDF, hasta 2 MB)
              <input className={styles.input} type="file" name="signedPdf" accept="application/pdf" required />
            </label>
            <label className={styles.field}>Máximo legal anual al suscribir (%)
              <input className={styles.input} type="number" name="legalAnnualLimit" min="0.01" max="100" step="0.01" required />
            </label>
            <label className={styles.field}>Fuente y fecha de verificación del límite legal
              <input className={styles.input} name="legalLimitReference" minLength={3} maxLength={500} required />
            </label>
            <label className={styles.check}>
              <input type="checkbox" name="legalLimitChecked" required />
              Verifiqué el límite legal aplicable a esta operación.
            </label>
          </>}
        </> : <label className={styles.field}>Motivo
          <input className={styles.input} name="reason" required maxLength={240} />
        </label>}
        {mode === "cancel" && <p className={styles.small}>Se conserva la venta. La devolución del pie se coordina por separado.</p>}
        <div className={styles.actions}>
          <button className={styles.button} disabled={busy}>{busy ? "Guardando…" : "Confirmar"}</button>
          <button className={styles.button} type="button" disabled={busy} onClick={() => setMode("")}>Volver</button>
        </div>
      </form>}
    </details>
  );
}
