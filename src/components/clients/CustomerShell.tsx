"use client";
import { BRAND_SLOGAN } from "@/lib/brand";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { House, Wallet, ShoppingBag, UserRound, LogOut, CircleHelp, Glasses, MapPin, Megaphone } from "lucide-react";
import type { CustomerProfile } from "@/lib/clients/types";
import { useOptionalCustomerData } from "./CustomerDataProvider";
import { CustomerNavigationHint } from "./CustomerNavigationHint";
import { CustomerSyncStatus } from "./CustomerDataState";
import { clientLogo } from "./client-logo";
import { CustomerNotice } from "./CustomerNotice";
import { CustomerHelpChat } from "./CustomerHelpChat";
import styles from "./ClientSpace.module.css";
const links = [{ href: "/mi-cuenta", label: "Inicio", icon: House }, { href: "/mi-cuenta/cuotas", label: "Cuotas", icon: Wallet }, { href: "/mi-cuenta/compras", label: "Compras", icon: ShoppingBag }, { href: "/mi-cuenta/la-optica", label: "La óptica", icon: MapPin }, { href: "/mi-cuenta/perfil", label: "Perfil", icon: UserRound }];
export function CustomerShell({ children }: { customer: Pick<CustomerProfile,"firstName" | "lastName">; children: ReactNode }) {
  const data = useOptionalCustomerData();
  const path = usePathname(), router = useRouter();const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function logout() { setBusy(true);try { const response = await fetch("/api/clientes/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });if (!response.ok) throw new Error();data?.clear();router.replace("/mi-cuenta/ingresar");router.refresh(); } catch { setError("No pudimos cerrar la sesión. Inténtalo nuevamente.");setBusy(false); } }
  const activePath = path === "/mi-cuenta/soporte" ? "/mi-cuenta/perfil" : ["/mi-cuenta/categorias", "/mi-cuenta/referidos"].includes(path) ? "/mi-cuenta" : path;
  const primaryPage = links.some(link => link.href === path);
  if (path.endsWith("/compromiso")) return <>{children}</>;

  return (
    <div className={primaryPage ? `${styles.customerLayout} ${styles.mobilePortal}` : styles.customerLayout}>
      <CustomerNotice className={primaryPage ? styles.desktopNotice : undefined} />
      <div className={styles.workspace}>
        <nav className={styles.side} aria-label="Mi espacio">
          <Link className={styles.sideBrand} href="/mi-cuenta" aria-label="Ir al inicio de mi cuenta">
            <Image src={clientLogo} unoptimized alt="Óptica & Cristal" width={196} height={100} loading="eager" />
          </Link>
          {links.map(link => (
            <Link key={link.href} href={link.href} prefetch={true} aria-current={activePath === link.href ? "page" : undefined} className={`${styles.navLink} ${activePath === link.href ? styles.active : ""}`}>
              <link.icon size={19} aria-hidden="true" />{link.label}<CustomerNavigationHint />
            </Link>
          ))}
          <Link className={`${styles.navLink} ${path === "/mi-cuenta/ayuda" ? styles.active : ""}`} aria-current={path === "/mi-cuenta/ayuda" ? "page" : undefined} prefetch={true} href="/mi-cuenta/ayuda">
            <CircleHelp size={19} aria-hidden="true" />Ayuda<CustomerNavigationHint />
          </Link>
          <div className={styles.sideNote}>Óptica &amp; Cristal<br />{BRAND_SLOGAN}</div>
        </nav>
        <main className={styles.main} id="contenido-principal">
          {primaryPage && <header className={styles.mobileHeader}>
            {path !== "/mi-cuenta" && <div className={styles.mobileBrand}>
              <span><Glasses size={22} aria-hidden="true" />Óptica &amp; Cristal</span>
              <Link href="/mi-cuenta/ayuda"><CircleHelp size={16} aria-hidden="true" />Ayuda</Link>
            </div>}
            <div className={styles.mobileNotice}><Megaphone size={16} aria-hidden="true" />Crédito disponible en la óptica</div>
          </header>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <CustomerSyncStatus />
          {children}
          {path === "/mi-cuenta/perfil" && <div className={styles.section}>
            <button className={styles.button} onClick={logout} disabled={busy}>
              <LogOut size={17} aria-hidden="true" />{busy ? "Saliendo…" : "Cerrar sesión"}
            </button>
          </div>}
        </main>
      </div>
      <nav className={styles.bottom} aria-label="Navegación móvil">
        {links.map(link => (
          <Link key={link.href} href={link.href} prefetch={true} aria-current={activePath === link.href ? "page" : undefined} className={activePath === link.href ? styles.active : ""}>
            <link.icon size={21} aria-hidden="true" />{link.label}<CustomerNavigationHint />
          </Link>
        ))}
      </nav>
      {!["/mi-cuenta/soporte", "/mi-cuenta/la-optica"].includes(path) &&
        <div className={primaryPage ? styles.hideHelpOnMobile : undefined}><CustomerHelpChat /></div>}
    </div>
  );
}
