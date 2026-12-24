import Link from "next/link";
import { RegisterForm } from "../components/AuthForms";

export default function RegisterPage() {
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Créer un compte</h1>
      <p>Un lien de vérification sera envoyé si l’inscription est possible.</p>
      <RegisterForm />
      <p className="auth-back-link"><Link href="/login">Déjà inscrit ? Se connecter</Link></p>
    </section>
  );
}
