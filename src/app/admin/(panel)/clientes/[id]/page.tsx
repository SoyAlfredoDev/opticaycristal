import { ReminderHistory } from "@/components/clients/ReminderHistory";
import { formatCustomerDocument } from "@/lib/clients/customer-document";
import {AdminCustomerContacts} from "@/components/clients/AdminCustomerContacts";
import { DigitalAgreementApproval } from "@/components/clients/DigitalAgreementApproval";
import { canAuthorizeDigitalAgreement, listDigitalAgreementStatuses } from "@/lib/clients/digital-agreement";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { notFound } from "next/navigation";
import Link from "next/link";
import { AdminCustomerCategory } from "@/components/clients/AdminCustomerCategory";
import { getCategorySettings } from "@/lib/clients/categories";
import { customerAdminSession,canManageCustomerCategories } from "@/lib/clients/admin";
import { getCustomerProfile } from "@/lib/clients/store";
import { OperationRecovery } from "@/components/clients/OperationRecovery";
import { SaleControls } from "@/components/clients/SaleControls";
import { SalesHistory } from "@/components/clients/SalesHistory";
import { todayChile } from "@/lib/clients/sales";
import { RecordPayment } from "@/components/clients/RecordPayment";
import { ReferralActivity } from "@/components/clients/ReferralActivity";
import { getReferralSummary } from "@/lib/clients/referrals";
import { clp } from "@/lib/clients/types";
import styles from "@/components/clients/ClientSpace.module.css";
export const dynamic = "force-dynamic";
export default async function AdminCustomerDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cobro?: string; firma?: string; gestion?: string }> }) {
  const staff=await customerAdminSession(true);
  if (!staff) return <AdminAccessDenied/>;
  const { id } = await params;
  if (id.length > 100) notFound();
  const c = await getCustomerProfile(id);if (!c) notFound();
  const identity = formatCustomerDocument(c);
  const { cobro, firma, gestion } = await searchParams;
  const sale = c.purchases.find(purchase => purchase.id === cobro && purchase.status === "active");
  const nextDue = sale?.installments.find(installment => installment.paid < installment.amount);
  const collection = sale && (
    <section className={`${styles.panel} ${styles.section}`} id="cobro">
      <h2>Cobro de la compra</h2>
      <p>{sale.productName} · Saldo de capital: <strong>{clp(sale.remaining)}</strong></p>
      {sale.credit > 0 && !sale.signedAt && <p className={styles.small}>Firma del compromiso pendiente de confirmar.</p>}
      {sale.remaining > 0
        ? <RecordPayment key={sale.id} saleId={sale.id} remaining={sale.remaining}
            collection={{ date: todayChile(), amount: nextDue ? nextDue.amount - nextDue.paid : sale.remaining }} />
        : <p>La compra está pagada.</p>}
      <Link href="/admin/clientes/calendario-pagos" className={styles.textLink}>Volver al calendario de pagos</Link>
    </section>
  );
  if(staff.role==="seller")return <div className={styles.space}><main className={styles.main} id="contenido-principal"><Link href="/admin/clientes">Volver a clientes</Link><h1>{c.firstName} {c.lastName}</h1><AdminCustomerContacts customer={c}/>{collection}</main></div>;

  const [categorySettings, digitalStatuses, referralSummary] = await Promise.all([
    getCategorySettings(id), listDigitalAgreementStatuses(id), getReferralSummary(id, true),
  ]);
  return <div className={styles.space}><main className={styles.main} id="contenido-principal"><Link className={`${styles.textLink} ${styles.back}`} href="/admin/clientes">← Volver a clientes</Link><div className={styles.adminHead}><div><h1>{c.firstName} {c.lastName}</h1><span className={styles.muted}>Cuenta de cliente particular</span></div><span className={styles.pill}>{c.tier.name}</span></div><div className={styles.grid}><section className={styles.panel}><h2>Ficha del cliente</h2><dl className={styles.details}>{[["Nombre",c.firstName],["Apellido",c.lastName],[identity.label,identity.value],["Correo",c.email],["WhatsApp",c.whatsapp],["Fecha de registro",new Intl.DateTimeFormat("es-CL",{dateStyle:"medium",timeZone:"America/Santiago"}).format(new Date(c.createdAt))]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className={`${styles.statusStack} ${styles.section}`}><span className={`${styles.pill} ${c.emailVerified?styles.verified:styles.pending}`}>Correo {c.emailVerified?"verificado":"pendiente"}</span><span className={`${styles.pill} ${c.whatsappVerified?styles.verified:styles.pending}`}>WhatsApp {c.whatsappVerified?"verificado":"pendiente"}</span></div><p className={`${styles.small} ${styles.muted} ${styles.section}`}>El cliente puede verificar WhatsApp desde Perfil cuando la conexión esté habilitada; sigue siendo opcional para el crédito. No se guardan copias de los documentos de identidad.</p></section><section className={`${styles.panel} ${styles.finance}`}><p className={styles.small}>MÁXIMO ASIGNADO · {c.tier.name.toUpperCase()}</p><div className={styles.money}>{clp(c.tier.maxAmount)}</div><div className={styles.line}><span>Capital pendiente</span><strong>{clp(c.credit.principalOutstanding)}</strong></div><div className={styles.line}><span>Capacidad por saldo</span><strong>{clp(c.credit.capacity)}</strong></div><div className={styles.line}><span>Disponible para utilizar</span><strong>{clp(c.credit.available)}</strong></div>{c.credit.principalOutstanding>0&&<p className={styles.small}>Financiamiento en curso. No se habilita otro hasta liquidar el saldo.</p>}<p className={styles.small}>Hasta {c.tier.maxPercent}% · {c.tier.maxInstallments} cuota{c.tier.maxInstallments>1?"s":""} · Siempre con pie.</p>{!c.credit.enabled&&<p className={styles.small}>La cuenta tiene cupo asignado. Su uso está pendiente hasta verificar el correo.</p>}</section></div><AdminCustomerCategory customerId={id} initial={categorySettings} canEdit={canManageCustomerCategories(staff.u)}/>{referralSummary && <ReferralActivity summary={referralSummary} staffView />}{collection}<ReminderHistory user={id} failed={gestion==="error"}/><section className={`${styles.panel} ${styles.section}`}><h2>Historial de compras</h2><Link href="/admin/clientes/ventas/nueva" className={styles.button}>Registrar venta</Link><OperationRecovery kind="payment"/><SalesHistory sales={c.purchases} admin />{digitalStatuses.map(s=><p key={s.sale_id}><a href={`#venta-${s.sale_id}`}>Firma digital de la compra</a> · {s.mail_accepted_at?"Aviso enviado":s.signed_at?"Firmado · aviso pendiente":"Pendiente de firma"}</p>)}{staff.role==="administrator"&&canAuthorizeDigitalAgreement(staff.staffId)&&c.purchases.filter(s=>s.status==="active"&&s.credit>0&&!s.signedAt).map(s=><DigitalAgreementApproval key={s.id} saleId={s.id}/>)}{c.purchases.map(purchase => (
    <div key={purchase.id} id={purchase.id === sale?.id ? "firma" : undefined}>
      <SaleControls key={firma === "1" && purchase.id === sale?.id ? "open-signing" : "default"}
        sale={purchase} openSigning={firma === "1" && purchase.id === sale?.id} />
    </div>
  ))}{c.purchases.filter(s=>s.remaining>0&&s.id!==sale?.id).map(s=><RecordPayment key={`${s.id}:${s.remaining}`} saleId={s.id} remaining={s.remaining}/>)}</section></main></div>;
}
