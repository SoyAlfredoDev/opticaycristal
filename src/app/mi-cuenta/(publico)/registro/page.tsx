import { AuthForm } from "@/components/clients/AuthForm";
import { normalizeReferralCode } from "@/lib/clients/validation";

export default async function CustomerRegister({ searchParams }: { searchParams: Promise<{ destino?: string; referido?: string }> }) {
  const query = await searchParams;
  return <AuthForm mode="register" openAdvisor={query.destino === "asesor"} referralCode={normalizeReferralCode(query.referido)} />;
}
