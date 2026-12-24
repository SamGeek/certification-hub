"use client";

import { useEffect, useState } from "react";
import { authRequest, AuthApiError } from "../../lib/auth-api";

type Session = { email: string; csrfToken: string };

export function SessionControls() {
  const [session, setSession] = useState<Session | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
    if (!baseUrl) return;
    let active = true;
    const loadSession = async () => {
      try {
        const response = await fetch(new URL("/api/auth/me", baseUrl), {
          credentials: "include",
          cache: "no-store",
        });
        const identity = response.ok ? await response.json() as Session : null;
        if (active) {
          setSession(identity && typeof identity.email === "string" && typeof identity.csrfToken === "string"
            ? identity
            : null);
        }
      } catch {
        if (active) setSession(null);
      }
    };
    const handleAuthChange = () => { void loadSession(); };
    void loadSession();
    window.addEventListener("certification-hub:auth-changed", handleAuthChange);
    return () => {
      active = false;
      window.removeEventListener("certification-hub:auth-changed", handleAuthChange);
    };
  }, []);

  async function logout() {
    if (!session) return;
    setMessage("");
    try {
      await authRequest("/api/auth/logout", {}, session.csrfToken);
      setSession(null);
    } catch (cause) {
      setMessage(cause instanceof AuthApiError
        ? cause.message
        : "La déconnexion a échoué. Réessayez.");
    }
  }

  if (!session) return null;
  return (
    <span className="session-controls">
      <span>{session.email}</span>
      <button type="button" onClick={logout}>Déconnexion</button>
      {message && <span role="alert">{message}</span>}
    </span>
  );
}
