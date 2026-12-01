"use client";

import { useState } from "react";
import { ChevronRight, Coins } from "lucide-react";
import { clp } from "@/lib/clients/types";
import shared from "./ClientSpace.module.css";
import styles from "./CustomerInstallmentSummary.module.css";

type Balance = { principalDue: number; due: number; totalDue: number; asOf: string };

export function LoanDebtSummary({ saleId, compact = false }: { saleId: string; compact?: boolean }) {
  const [data, setData] = useState<Balance | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function consult() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/clientes/compras/${encodeURIComponent(saleId)}/saldo`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch {
      setError("No pudimos consultar el saldo. Inténtalo nuevamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={compact ? undefined : shared.section}>
      <button type="button" className={compact ? styles.action : shared.textLink} onClick={consult} disabled={busy}>
        {compact && <Coins size={20} aria-hidden="true" />}
        <span>{busy ? "Consultando…" : data ? "Actualizar saldo total" : "Consultar saldo total"}</span>
        {compact && <ChevronRight size={16} aria-hidden="true" />}
      </button>
      {error && <p role="alert">{error}</p>}
      {data && (
        <div className={compact ? `${shared.reviewBox} ${styles.balanceResult}` : shared.reviewBox} role="status">
          <div className={shared.line}><span>Capital pendiente</span><strong>{clp(data.principalDue)}</strong></div>
          <div className={shared.line}><span>Mora al {data.asOf.split("-").reverse().join("/")}</span><strong>{clp(data.due)}</strong></div>
          <div className={shared.line}><span>Total a esa fecha</span><strong>{clp(data.totalDue)}</strong></div>
        </div>
      )}
    </div>
  );
}
