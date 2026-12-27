"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { authRequest, AuthApiError } from "../../lib/auth-api";
import { notifySessionChange } from "../../lib/session-navigation";
import { safeLoginDestination } from "../../lib/auth-redirect";

type AuthFormProps = { token?: string };

function ErrorMessage({ children }: { children: string }) {
  return <p className="auth-feedback auth-feedback-error" role="alert">{children}</p>;
}

export async function requestVerificationEmail(email: string): Promise<string> {
  await authRequest("/api/auth/resend-verification", { email });
  return "Si un compte peut recevoir un email de vérification, un message sera envoyé.";
}

export function VerifyEmailForm({ token }: AuthFormProps) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      await authRequest("/api/auth/verify-email", { token: token ?? "" });
      setMessage("Votre adresse email est vérifiée. Vous pouvez maintenant vous connecter.");
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "La vérification a échoué.");
    } finally {
      setLoading(false);
    }
  }

  if (!token) return <ErrorMessage>Le lien de vérification est incomplet. Vérifiez le lien reçu par email.</ErrorMessage>;

  return (
    <form className="auth-form" onSubmit={submit}>
      <p>Confirmez votre adresse email pour activer votre compte.</p>
      <button type="submit" disabled={loading}>{loading ? "Vérification…" : "Vérifier mon adresse email"}</button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <p className="auth-feedback auth-feedback-success" role="status">{message}</p>}
    </form>
  );
}

export function ResetPasswordForm({ token }: AuthFormProps) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password !== confirmation) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    setLoading(true);
    try {
      await authRequest("/api/auth/reset-password", { token: token ?? "", password });
      setMessage("Votre mot de passe a été modifié. Vous pouvez vous reconnecter.");
      setPassword("");
      setConfirmation("");
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "La réinitialisation a échoué.");
    } finally {
      setLoading(false);
    }
  }

  if (!token) return <ErrorMessage>Le lien de réinitialisation est incomplet. Demandez un nouveau lien.</ErrorMessage>;

  return (
    <form className="auth-form" onSubmit={submit}>
      <label>Nouveau mot de passe
        <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <label>Confirmer le mot de passe
        <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      </label>
      <p className="muted-copy">12 caractères minimum.</p>
      <button type="submit" disabled={loading}>{loading ? "Enregistrement…" : "Modifier le mot de passe"}</button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <p className="auth-feedback auth-feedback-success" role="status">{message}</p>}
    </form>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const result = await authRequest("/api/auth/forgot-password", { email });
      setMessage(result.message ?? "Si un compte est éligible, un email sera envoyé.");
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "La demande a échoué.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label>Adresse email
        <input type="email" autoComplete="email" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <button type="submit" disabled={loading}>{loading ? "Envoi…" : "Recevoir un lien de réinitialisation"}</button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <p className="auth-feedback" role="status">{message}</p>}
    </form>
  );
}

export function RegisterForm() {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const result = await authRequest("/api/auth/register", { email, displayName, password });
      setMessage(result.message ?? "Si l’inscription est possible, un email de vérification sera envoyé.");
      setPassword("");
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "L’inscription a échoué.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label>Nom affiché
        <input type="text" autoComplete="name" minLength={1} maxLength={100} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
      </label>
      <label>Adresse email
        <input type="email" autoComplete="email" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>Mot de passe
        <input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <button type="submit" disabled={loading}>{loading ? "Création…" : "Créer mon compte"}</button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <p className="auth-feedback" role="status">{message}</p>}
    </form>
  );
}

export function ResendVerificationForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      setMessage(await requestVerificationEmail(email));
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "La demande a échoué.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit} aria-busy={loading}>
      <label>Adresse email
        <input type="email" autoComplete="email" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <button type="submit" disabled={loading}>{loading ? "Envoi…" : "Renvoyer l’email de vérification"}</button>
      {loading && <p className="auth-feedback" role="status">Envoi de la demande…</p>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {message && <p className="auth-feedback" role="status">{message}</p>}
    </form>
  );
}

export function LoginForm({ returnTo = "/" }: { returnTo?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await authRequest("/api/auth/login", { email, password });
      notifySessionChange();
      router.push(safeLoginDestination(returnTo));
    } catch (cause) {
      setError(cause instanceof AuthApiError ? cause.message : "La connexion a échoué.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label>Adresse email
        <input type="email" autoComplete="email" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>Mot de passe
        <input type="password" autoComplete="current-password" maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <button type="submit" disabled={loading}>{loading ? "Connexion…" : "Se connecter"}</button>
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </form>
  );
}
