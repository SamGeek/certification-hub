import Link from "next/link";
import { LoginForm } from "../components/AuthForms";

export default function LoginPage() {
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Connexion</h1>
      <p>Connectez-vous pour accéder à votre espace.</p>
      <LoginForm />
      <p className="auth-back-link"><Link href="/resend-verification">Vous n’avez pas reçu l’email de vérification ?</Link></p>
      <p className="auth-back-link"><Link href="/forgot-password">Mot de passe oublié ?</Link></p>
      <p className="auth-back-link"><Link href="/register">Créer un compte</Link></p>
    </section>
  );
}
