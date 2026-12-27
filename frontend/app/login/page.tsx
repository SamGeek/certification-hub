import Link from "next/link";
import { LoginForm, ResendVerificationForm } from "../components/AuthForms";

export default function LoginPage() {
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Connexion</h1>
      <p>Connectez-vous pour accéder à votre espace.</p>
      <LoginForm />
      <h2>Renvoyer l’email de vérification</h2>
      <p>Demandez un nouveau lien si vous n’avez pas reçu l’email de vérification.</p>
      <ResendVerificationForm />
      <p className="auth-back-link"><Link href="/forgot-password">Mot de passe oublié ?</Link></p>
      <p className="auth-back-link"><Link href="/register">Créer un compte</Link></p>
    </section>
  );
}
