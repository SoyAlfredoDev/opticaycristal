import { clp } from "@/lib/clients/types";
import type { ReferralMovement, getReferralSummary } from "@/lib/clients/referrals";
import styles from "./ClientSpace.module.css";

const dateFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
const movementNames: Record<ReferralMovement["kind"], string> = {
  pending: "Saldo pendiente",
  available: "Saldo abonado",
  reopened: "Saldo devuelto a pendiente",
  reversed: "Recomendación revertida",
  spent: "Saldo usado en una compra",
  restored: "Saldo devuelto por anulación de compra",
};

export function ReferralActivity({ summary, staffView = false }: {
  summary: NonNullable<Awaited<ReturnType<typeof getReferralSummary>>>;
  staffView?: boolean;
}) {
  return <section className={`${styles.panel} ${styles.section}`} aria-labelledby="referral-activity-title">
    <h2 id="referral-activity-title">{staffView ? "Saldo de referidos" : "Tu saldo de referidos"}</h2>
    <dl className={styles.details}>
      <div><dt>Disponible</dt><dd>{clp(summary.available)}</dd></div>
      <div><dt>Pendiente</dt><dd>{clp(summary.pending)}</dd></div>
    </dl>
    {summary.pending > 0 && <p className={styles.muted}>El saldo pendiente se liberará cuando se complete el pago de la compra del referido.</p>}
    {summary.toOffset > 0 && <p className={styles.muted}>Se descontarán {clp(summary.toOffset)} de futuros abonos por una compra revertida cuyo saldo ya se usó.</p>}
    <h3>Últimos movimientos</h3>
    {summary.movements.length ? <dl className={styles.details}>
      {summary.movements.map(movement => <div key={movement.id}>
        <dt>
          {movementNames[movement.kind]}
          {" · "}
          <time dateTime={movement.createdAt}>{dateFormat.format(new Date(movement.createdAt))}</time>
          {staffView && movement.saleControl && <> · {movement.saleControl}</>}
        </dt>
        <dd>{clp(movement.amount)}</dd>
      </div>)}
    </dl> : <p className={styles.muted}>Aún no hay movimientos.</p>}
  </section>;
}
