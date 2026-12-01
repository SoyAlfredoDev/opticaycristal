import Link from "next/link";
import { webpayAvailable } from "@/lib/webpay/sdk";
import { CustomerSales } from "@/components/clients/CustomerSales";
import shared from "@/components/clients/ClientSpace.module.css";

export default function Page() {
  return (
    <>
      <h1>Mis cuotas</h1>
      <p className={`${shared.muted} ${shared.pageDescription}`}>Cuotas mensuales, pagos y saldo pendiente.</p>
      {webpayAvailable() && <p><Link href="/mi-cuenta/pagos" className={shared.textLink}>Mis pagos Webpay</Link></p>}
      <CustomerSales installmentsOnly />
    </>
  );
}
