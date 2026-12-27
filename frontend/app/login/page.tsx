import Link from "next/link";
import { LoginForm } from "../components/AuthForms";
import { safeLoginDestination } from "../../lib/auth-redirect";

type LoginPageProps = { searchParams: Promise<{ returnTo?: string | string[] }> };

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { returnTo } = await searchParams;

  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Connexion</h1>
      <p>Connectez-vous pour accéder à votre espace.</p>
      <LoginForm returnTo={safeLoginDestination(returnTo)} />
      <p className="auth-back-link"><Link href="/resend-verification">Vous n’avez pas reçu l’email de vérification ?</Link></p>
      <p className="auth-back-link"><Link href="/forgot-password">Mot de passe oublié ?</Link></p>
      <p className="auth-back-link"><Link href="/register">Créer un compte</Link></p>
    </section>
  );
}
