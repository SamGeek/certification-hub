"use client";

import { useEffect, useState } from "react";
import { amountToMinorUnits, minorUnitsToAmount } from "../../lib/money";
import { getCatalogueSettings, updateCatalogueSettings } from "../../lib/admin-certifications";

export function GlobalPricingSettings() {
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    getCatalogueSettings().then((settings) => {
      if (!active) return;
      setAmount(minorUnitsToAmount(settings.defaultPriceMinor, settings.defaultCurrency || "EUR"));
      setCurrency(settings.defaultCurrency || "EUR");
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Impossible de charger le tarif par défaut.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const priceMinor = amount.trim() ? amountToMinorUnits(amount, currency) : null;
    if (amount.trim() && priceMinor === null) {
      setError("Saisissez un montant valide avec au plus deux décimales.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateCatalogueSettings(priceMinor, priceMinor === null ? null : currency);
      setNotice(priceMinor === null
        ? "Le prix global par défaut a été supprimé."
        : "Le prix global par défaut a été enregistré.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le tarif par défaut.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-panel" aria-labelledby="global-pricing-heading">
      <h2 id="global-pricing-heading">Tarif global par défaut</h2>
      <p>Utilisé pour les certifications sans prix spécifique.</p>
      {loading ? <p role="status">Chargement…</p> : (
        <form className="certification-form" onSubmit={save}>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          {notice && <p className="notice" role="status">{notice}</p>}
          <label>Prix par défaut (€), vide pour désactiver
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" pattern="(?:0|[1-9][0-9]*)(?:[.,][0-9]{1,2})?" />
          </label>
          <label>Devise
            <input value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} maxLength={3} pattern="[A-Z]{3}" disabled={!amount} />
          </label>
          <button type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer le tarif global"}</button>
        </form>
      )}
    </section>
  );
}
