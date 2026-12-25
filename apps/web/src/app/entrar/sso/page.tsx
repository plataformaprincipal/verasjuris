import type { Metadata } from "next";
import { CorporateLogin } from "../../../components/auth-forms";
import { AuthPageChrome } from "../../../components/auth-page-chrome";

export const metadata: Metadata = { title: "Entrar com a conta da empresa" };

export default function CorporateLoginPage() {
  return (
    <AuthPageChrome
      titleKey="auth.corporate"
      titleFallback="Entrar com a conta da empresa"
      leadKey="auth.corporateLead"
      leadFallback="Você usa a mesma senha do trabalho. Ela não passa por aqui."
    >
      <CorporateLogin />
    </AuthPageChrome>
  );
}
