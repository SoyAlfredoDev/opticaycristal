import { notFound } from "next/navigation";
import { requireCustomerSession } from "@/lib/clients/current";
import { getReferralSummary } from "@/lib/clients/referrals";
import { ReferralActivity } from "@/components/clients/ReferralActivity";
import { ReferralInvite } from "@/components/clients/ReferralInvite";

export default async function CustomerReferralsPage() {
  const { user } = await requireCustomerSession();
  const summary = await getReferralSummary(user.id);
  if (!summary) notFound();
  return <>
    <h1>Recomienda y gana saldo</h1>
    <ReferralInvite code={summary.code} />
    <ReferralActivity summary={summary} />
  </>;
}
