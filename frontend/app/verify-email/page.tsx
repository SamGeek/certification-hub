import { ResendVerificationForm, VerifyEmailForm } from "../components/AuthForms";

type SearchParams = Promise<{ token?: string | string[] }>;

export default async function VerifyEmailPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Compte</p>
      <h1>Vérifier votre adresse email</h1>
      <p>Cette étape permet d’activer votre compte.</p>
      <VerifyEmailForm token={token} />
      <h2>Besoin d’un nouveau lien ?</h2>
      <ResendVerificationForm />
    </section>
  );
}
