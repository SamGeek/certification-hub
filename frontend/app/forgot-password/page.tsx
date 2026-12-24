import Link from "next/link";
import { ForgotPasswordForm } from "../components/AuthForms";

export default function ForgotPasswordPage() {
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Sécurité</p>
      <h1>Mot de passe oublié ?</h1>
      <p>Indiquez l’adresse email associée à votre compte. Si celui-ci est éligible, vous recevrez un lien.</p>
      <ForgotPasswordForm />
      <p className="auth-back-link"><Link href="/">Retour au catalogue</Link></p>
    </section>
  );
}
