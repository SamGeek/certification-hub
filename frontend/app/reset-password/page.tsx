import { ResetPasswordForm } from "../components/AuthForms";

type SearchParams = Promise<{ token?: string | string[] }>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  return (
    <section className="auth-page">
      <p className="eyebrow">Certification Hub · Sécurité</p>
      <h1>Réinitialiser votre mot de passe</h1>
      <p>Choisissez un nouveau mot de passe pour votre compte.</p>
      <ResetPasswordForm token={token} />
    </section>
  );
}
