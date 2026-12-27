"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authRequest, AuthApiError } from "../../lib/auth-api";
import { monitorNavigationSession, NavigationSession, notifySessionChange } from "../../lib/session-navigation";

export function SessionNavigation({ session, message, logout }: {
  session: NavigationSession | null | undefined;
  message: string;
  logout: () => void;
}) {
  if (session === undefined) return null;
  if (session === null) return <Link href="/login">Connexion</Link>;
  return (
    <>
      {session.permissions.includes("content:edit") && <Link href="/admin/certifications">Administration</Link>}
      <span className="session-controls">
        <span>{session.email}</span>
        <button type="button" onClick={logout}>Déconnexion</button>
        {message && <span role="alert">{message}</span>}
      </span>
    </>
  );
}

export function SessionControls() {
  const pathname = usePathname();
  const [session, setSession] = useState<NavigationSession | null | undefined>(undefined);
  const [message, setMessage] = useState("");

  useEffect(() => monitorNavigationSession(setSession), [pathname]);

  async function logout() {
    if (!session) return;
    setMessage("");
    if (!session.csrfToken) {
      setMessage("La déconnexion est indisponible. Actualisez la page et réessayez.");
      return;
    }
    try {
      await authRequest("/api/auth/logout", {}, session.csrfToken);
      setSession(null);
      notifySessionChange();
    } catch (cause) {
      if (cause instanceof AuthApiError && cause.status === 401) notifySessionChange();
      setMessage(cause instanceof AuthApiError
        ? cause.message
        : "La déconnexion a échoué. Réessayez.");
    }
  }

  return <SessionNavigation session={session} message={message} logout={logout} />;
}
