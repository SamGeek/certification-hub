import Link from "next/link";
import { ResendVerificationForm } from "../components/AuthForms";

export default function ResendVerificationPage() {
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Renvoyer l’email de vérification</h1>
      <p>Demandez un nouveau lien si vous n’avez pas reçu l’email de vérification.</p>
      <ResendVerificationForm />
      <p className="auth-back-link"><Link href="/login">Retour à la connexion</Link></p>
    </section>
  );
}
