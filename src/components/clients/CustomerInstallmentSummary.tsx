import Link from "next/link";
import { CalendarDays, ChevronRight, FileText } from "lucide-react";
import type { HistorySale } from "@/lib/clients/history-types";
import { clp } from "@/lib/clients/types";
import { CustomerPayments } from "./CustomerPayments";
import { LoanDebtSummary } from "./LoanDebtSummary";
import { InstallmentRows, SaleDetails, installmentLabel } from "./SalesHistory";
import styles from "./CustomerInstallmentSummary.module.css";

const dueDateFormat = new Intl.DateTimeFormat("es-CL", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function CustomerInstallmentSummary({ sale }: { sale: HistorySale }) {
  const next = sale.installments
    .filter(installment => installment.paid < installment.amount)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number - b.number)[0];

  return (
    <section id={`venta-${sale.id}`} className={styles.installment} aria-labelledby={`compra-${sale.id}`}>
      <div className={styles.summaryCard}>
        {next && (
          <div className={styles.next}>
            <div>
              <span>{installmentLabel(next.dueDate)}</span>
              <strong className={styles.amount}>{clp(next.amount - next.paid)}</strong>
            </div>
            <time dateTime={next.dueDate}>
              <CalendarDays size={17} aria-hidden="true" />
              {dueDateFormat.format(new Date(`${next.dueDate}T00:00:00Z`))}
            </time>
          </div>
        )}
        <div className={styles.saleMetrics}>
          <dl>
            <dt>Saldo de capital</dt>
            <dd>{clp(sale.remaining)}</dd>
          </dl>
          <div>
            <h2 id={`compra-${sale.id}`}>{sale.productName}</h2>
            <span className={styles.inProgress}>En curso</span>
          </div>
        </div>
      </div>

      <LoanDebtSummary saleId={sale.id} compact />
      <Link className={styles.action} href={`/mi-cuenta/compras/${sale.id}/compromiso`}>
        <FileText size={20} aria-hidden="true" />
        <span>
          Ver compromiso de pago
          <span className={sale.signedAt ? styles.inProgress : styles.signature}>
            {sale.signedAt ? "Firma confirmada" : "Pendiente de firma"}
          </span>
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </Link>

      <SaleDetails sale={sale} className={styles.disclosure} renderPayments={() => <CustomerPayments sale={sale} />}>
        {sale.installments.length > 0 && <div className={styles.disclosureSection}>
          <h3>Cuotas de esta compra</h3>
          <InstallmentRows sale={sale} />
        </div>}
      </SaleDetails>
    </section>
  );
}
