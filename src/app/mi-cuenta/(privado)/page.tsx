"use client";
import Image from "next/image";
import Link from "next/link";
import { useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { CustomerFinancingCard } from "@/components/clients/CustomerFinancingCard";
import { CategoryModalProvider } from "@/components/clients/CategoryModal";
import { CustomerPromotions } from "@/components/clients/CustomerPromotions";
import { ArrowRight, Gift, ShoppingBag, Sparkles, Wallet } from "lucide-react";
import { useCustomerData } from "@/components/clients/CustomerDataProvider";
import { CustomerDataState } from "@/components/clients/CustomerDataState";
import dashboard from "@/components/clients/CustomerDashboard.module.css";
import styles from "@/components/clients/ClientSpace.module.css";

const sections = [
  { id: "credito", label: "Crédito" },
  { id: "actividad", label: "Actividad" },
  { id: "novedades", label: "Novedades" },
] as const;
const mobileQuery = "(max-width: 650px)";

function subscribeMobile(change: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

const mobileSnapshot = () => window.matchMedia(mobileQuery).matches;
const desktopSnapshot = () => false;

export default function CustomerHome() {
  const { customer: c, tiers, viewer } = useCustomerData();
  const mobile = useSyncExternalStore(subscribeMobile, mobileSnapshot, desktopSnapshot);
  const [selected, setSelected] = useState(0);
  const intro = <>
    <div className={`${styles.pageIntro} ${dashboard.desktopIntro}`}><h1>Hola, {c?.firstName ?? viewer.firstName}</h1></div>
    <header className={dashboard.mobileIntro}>
      <Image className={dashboard.logo} src="/images/home/oc-logo-oficial.png" alt="Óptica & Cristal" width={150} height={76} unoptimized />
      <div className={dashboard.titleRow}>
        <h1>Mi cuenta</h1>
        <Link href="/mi-cuenta/ayuda" className={dashboard.help}>Ayuda</Link>
      </div>
    </header>
  </>;
  const advisor = viewer.frameAdvisor && <section className={`${styles.panel} ${styles.section} ${c ? dashboard.desktopIntro : ""}`} aria-labelledby="frame-advisor-title">
    <h2 id="frame-advisor-title">Asesor de monturas</h2>
    <p className={styles.muted}>Prueba tres formas y colores según tu estilo.</p>
    <Link href="/mi-cuenta/asesor-de-monturas" className={`${styles.button} ${styles.primary}`}><Sparkles size={19} aria-hidden="true" /> Probar monturas</Link>
  </section>;
  if (!c) return <>{intro}{advisor}<CustomerDataState /></>;

  function moveTabs(event: KeyboardEvent<HTMLDivElement>) {
    const destinations: Partial<Record<string, number>> = {
      ArrowLeft: (selected + sections.length - 1) % sections.length,
      ArrowRight: (selected + 1) % sections.length,
      Home: 0,
      End: sections.length - 1,
    };
    const next = destinations[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  function panelProps(position: number) {
    const { id } = sections[position];
    return {
      id: `resumen-${id}`,
      "data-selected": selected === position,
      role: mobile ? "tabpanel" : undefined,
      "aria-labelledby": mobile ? `pestana-${id}` : undefined,
      tabIndex: mobile ? 0 : undefined,
    };
  }

  return <CategoryModalProvider tiers={tiers} currentCategory={c.tier.code}>
    {intro}
    {advisor}

    <div className={dashboard.tabs} role="tablist" aria-label="Resumen de tu cuenta" onKeyDown={moveTabs}>
      {sections.map(({ id, label }, position) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`pestana-${id}`}
          aria-controls={`resumen-${id}`}
          aria-selected={selected === position}
          tabIndex={selected === position ? 0 : -1}
          onClick={() => setSelected(position)}
        >
          {label}
        </button>
      ))}
    </div>
    <div className={dashboard.cards} role="region" aria-label="Resumen de tu cuenta">
      <div className={dashboard.panel} {...panelProps(0)}><CustomerFinancingCard customer={c} /></div>

      <div className={dashboard.panel} {...panelProps(1)}>
        <section className={`${styles.panel} ${styles.activity}`} aria-labelledby="activity-title">
          <h2 id="activity-title">Tu actividad</h2>
          <p className={`${styles.small} ${styles.muted}`}>{c.activity.purchaseCount ? `${c.activity.purchaseCount} compra(s) registrada(s)` : "Sin movimientos registrados"}</p>
          <div className={styles.activityGrid}>
            <Link className={styles.activityItem} href="/mi-cuenta/compras"><span className={styles.iconTile}><ShoppingBag size={21} aria-hidden="true" /></span><span><strong>Mis compras</strong><span>{c.activity.purchaseCount ? "Consulta tus compras registradas." : "Tu historial comenzará con tu primera compra."}</span></span><ArrowRight size={18} aria-hidden="true" /></Link>
            <Link className={styles.activityItem} href="/mi-cuenta/cuotas"><span className={styles.iconTile}><Wallet size={21} aria-hidden="true" /></span><span><strong>Mis cuotas</strong><span>{c.activity.creditCount > 0 ? "Consulta tus cuotas y pagos." : "No tienes créditos activos."}</span></span><ArrowRight size={18} aria-hidden="true" /></Link>
            <Link className={styles.activityItem} href="/mi-cuenta/referidos"><span className={styles.iconTile}><Gift size={21} aria-hidden="true" /></span><span><strong>Recomienda y gana saldo</strong><span>Comparte tu código y revisa tus abonos.</span></span><ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
          <p className={styles.activityNote}>Compra a crédito con interés 0 % pagando al día y sin consulta a DICOM. Siempre con pie y según las condiciones de tu nivel.</p>
        </section>
      </div>
      <div className={`${dashboard.panel} ${dashboard.promotion}`} {...panelProps(2)}>
        {(!mobile || selected === 2) && <CustomerPromotions advisorAvailable={viewer.frameAdvisor} stacked={mobile} />}
      </div>
    </div>
  </CategoryModalProvider>;
}
