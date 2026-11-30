"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import styles from "./ClientSpace.module.css";

export function ReferralInvite({ code }: { code: string }) {
  const [status, setStatus] = useState("");
  const registrationPath = `/mi-cuenta/registro?referido=${encodeURIComponent(code)}`;
  async function copyInvite() {
    const url = new URL(registrationPath, window.location.origin);
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus("Enlace copiado.");
    } catch {
      setStatus("Copia el código que aparece arriba para compartirlo.");
    }
  }
  return <section className={`${styles.panel} ${styles.section}`} aria-labelledby="referral-invite-title">
    <h2 id="referral-invite-title">Comparte tu código</h2>
    <p>Gana el 15 % de la primera compra de quien se registre con tu código. El saldo se abona cuando complete el pago y puedes usarlo en futuras compras sin vencimiento.</p>
    <label className={styles.field}>Tu código de referido
      <input className={styles.input} value={code} readOnly onFocus={event => event.currentTarget.select()} />
    </label>
    <button className={`${styles.button} ${styles.primary} ${styles.section}`} type="button" onClick={copyInvite}>
      <Copy size={16} aria-hidden="true" /> Copiar enlace de registro
    </button>
    {status && <p className={styles.small} role="status">{status}</p>}
  </section>;
}
