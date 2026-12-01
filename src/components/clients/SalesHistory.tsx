import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import { CreditInvitation, type CreditSummary } from "./CreditInvitation";
import type { CustomerSale } from "@/lib/clients/sales-types";
import { LoanDebtSummary } from "./LoanDebtSummary";
import { clp } from "@/lib/clients/types";
import styles from "./ClientSpace.module.css";
const day=(value:string)=>value.split("-").reverse().join("/");
const dateFormat=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",dateStyle:"medium"});
const todayFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"});
export function SalesHistory({sales,admin=false,installmentsOnly=false,customer,overview=true,renderPayments}:{sales:CustomerSale[];admin?:boolean;installmentsOnly?:boolean;customer?:CreditSummary;overview?:boolean;renderPayments?:(sale:CustomerSale)=>ReactNode}){
 const visible=installmentsOnly?sales.filter(s=>s.credit>0):sales;
 const invite=overview&&!admin&&customer&&customer.credit.principalOutstanding===0&&(
  installmentsOnly?visible.every(s=>s.status==="cancelled"||s.remaining===0):sales.length===0
 )?<CreditInvitation customer={customer} installmentsOnly={installmentsOnly}/>:null;
 if(!visible.length&&invite)return invite;
 if(!visible.length)return <section className={`${styles.panel} ${styles.section}`}><p>{installmentsOnly?"Aún no tienes cuotas.":"Aún no hay compras."}</p></section>;
 const today=todayFormat.format(new Date());
 const upcoming=overview&&installmentsOnly?visible.filter(s=>s.status!=="cancelled").flatMap(s=>s.installments.filter(i=>i.paid<i.amount)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate))[0]:undefined;
 return <>
  {invite}
  {upcoming && <NextPayment installment={upcoming} />}
  {visible.map(sale => {
    const cancelled = sale.status === "cancelled";
    const signature = !cancelled && sale.credit > 0 && (
      <span className={`${styles.pill} ${sale.signedAt ? styles.verified : styles.pending}`}>
        {sale.signedAt ? "Firma confirmada" : "Pendiente de firma"}
      </span>
    );

    return (
      <section id={`venta-${sale.id}`} key={sale.id} className={`${styles.panel} ${styles.section} ${styles.saleCard}`}>
        <div className={styles.saleSummary}>
          <div className={styles.line}>
            <h2>{sale.productName}</h2>
            <span className={cancelled ? `${styles.pill} ${styles.cancelled}` : styles.pill}>{cancelled ? "Anulada" : sale.remaining ? "En curso" : "Pagada"}</span>
          </div>
          {!cancelled && sale.credit > 0 && <div className={styles.line}><span>Saldo de capital</span><strong>{clp(sale.remaining)}</strong></div>}
        </div>
        {cancelled ? <p>Devolución de {clp(sale.deposit)} a coordinar con la óptica.</p> : sale.credit > 0 && <>
          <InstallmentRows sale={sale} today={today} />
          {!admin && sale.remaining > 0 && <div className={styles.saleDebt}><LoanDebtSummary saleId={sale.id} /></div>}
        </>}
        {!admin && sale.credit > 0 ? (
          <div className={styles.saleCommitment}>
            {signature}
            <p><Link className={`${styles.textLink} ${styles.saleCommitmentLink}`} href={`/mi-cuenta/compras/${sale.id}/compromiso`}>
              <FileText className={styles.saleCommitmentIcon} size={20} aria-hidden="true" />
              Ver compromiso de pago
              <ChevronRight className={styles.saleCommitmentIcon} size={16} aria-hidden="true" />
            </Link></p>
          </div>
        ) : signature}
        <SaleDetails sale={sale} admin={admin} renderPayments={renderPayments} className={`${styles.section} ${styles.saleDetails}`} />
      </section>
    );
  })}
 </>;
}

export function InstallmentRows({ sale, today = todayFormat.format(new Date()) }: { sale: CustomerSale; today?: string }) {
  return sale.installments.map(installment => (
    <div className={styles.line} key={installment.id}>
      <span>
        {day(installment.dueDate)}<br />
        <small>{installment.paid === installment.amount ? "Pagada" : installment.dueDate < today ? "Vencida" : installment.paid ? "Pago parcial" : "Pendiente"}</small>
      </span>
      <strong>{clp(installment.amount - installment.paid)}</strong>
    </div>
  ));
}

export function SaleDetails({ sale, admin = false, renderPayments, children, className = styles.section }: {
  sale: CustomerSale;
  admin?: boolean;
  renderPayments?: (sale: CustomerSale) => ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <details className={className}>
      <summary>Detalle de la compra</summary>
      {children}
      <p className={`${styles.small} ${styles.section}`}>{sale.quantity} unidad{sale.quantity > 1 ? "es" : ""} · {dateFormat.format(new Date(sale.createdAt))}</p>
      <div className={styles.line}><span>Total con IVA</span><strong>{clp(sale.total)}</strong></div>
      <p className={styles.small}>Neto {clp(sale.net)} · IVA {clp(sale.vat)}</p>
      <p>Recibido {sale.credit ? "de pie" : "al contado"}: {clp(sale.deposit)}</p>
      {sale.credit > 0 && <>
        <p>Crédito original: {clp(sale.credit)}</p>
        {admin && <Link className={styles.textLink} href={`/admin/clientes/ventas/${sale.id}/compromiso`}>Compromiso de pago</Link>}
        {sale.signedAt && !sale.commitmentVersion.startsWith("2026-") && <p><a className={styles.textLink} href={admin ? `/api/admin/clientes/compromisos/respaldo?sale=${encodeURIComponent(sale.id)}` : `/api/clientes/compras/${sale.id}/compromiso/firmado`}>Descargar copia firmada</a></p>}
      </>}
      {renderPayments ? renderPayments(sale) : sale.payments.length > 0 && <>
        <h3>Pagos</h3>
        {sale.payments.map(payment => (
          <p className={styles.small} key={payment.id}>
            {day(payment.paidOn)} · {clp(payment.totalAmount ?? payment.amount)}
            {(payment.interestAmount ?? 0) > 0 && <> · Mora recibida {clp(payment.interestAmount ?? 0)}</>}
            {(payment.interestWaived ?? 0) > 0 && <> · Mora condonada {clp(payment.interestWaived ?? 0)}</>}
            {payment.reversed ? " · Revertido" : ""}<br />{payment.reference}
          </p>
        ))}
      </>}
    </details>
  );
}

export function installmentLabel(dueDate: string) {
  return dueDate < todayFormat.format(new Date()) ? "Cuota vencida" : "Próxima cuota";
}

export function NextPayment({installment:i}:{installment:{dueDate:string;amount:number;paid:number}}) {
 return <section className={`${styles.panel} ${styles.nextPayment}`}><span className={styles.pill}>{installmentLabel(i.dueDate)}</span><div className={styles.money}>{clp(i.amount-i.paid)}</div><p>{day(i.dueDate)}</p><p className={styles.small}>Puedes solicitar otro crédito al terminar el actual.</p></section>;
}
