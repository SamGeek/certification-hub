"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { amountToMinorUnits } from "../../lib/money";
import {
  AdminCertificationError, certificationCodePattern, clearPendingAttempt, clearPendingDraft, createCertification, createProvider,
  findCertificationBySlug, listProviders, matchesCertificationAttempt, publishCertification,
  readPendingAttempt, readPendingDraft, savePendingAttempt, savePendingDraft,
} from "../../lib/admin-certifications";
import type { CertificationInput, Provider } from "../../lib/admin-certifications";

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Une erreur inattendue s’est produite.";
}

export function CertificationCreation() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [providerId, setProviderId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [providerOpen, setProviderOpen] = useState(false);
  const [draftId, setDraftId] = useState("");
  const [published, setPublished] = useState(false);
  const [attempt, setAttempt] = useState<CertificationInput | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const pending = useRef(false);

  async function loadProviders() {
    setLoading(true);
    setLoadFailed(false);
    setError("");
    try {
      const records = await listProviders();
      setProviders(records);
      setProviderId((current) => records.some((item) => item.id === current) ? current : records[0]?.id ?? "");
    } catch (cause) {
      setError(message(cause));
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      const saved = readPendingDraft();
      if (saved) {
        if (active) {
          setDraftId(saved);
          setLoading(false);
        }
        return null;
      }
      const savedAttempt = readPendingAttempt();
      if (savedAttempt) {
        if (active) setAttempt(savedAttempt);
        return null;
      }
      return listProviders();
    }).then((records) => {
      if (!active) return;
      if (!records) return;
      setProviders(records);
      setProviderId(records[0]?.id ?? "");
    }).catch((cause) => {
      if (active) {
        setError(message(cause));
        setLoadFailed(true);
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function addProvider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const code = String(data.get("code") ?? "").trim();
    const name = String(data.get("name") ?? "").trim();
    if (!name) { setError("Le nom du provider est requis."); return; }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const created = await createProvider(code, name);
      setProviders((items) => [...items.filter((item) => item.id !== created.id), created]);
      setProviderId(created.id);
      setProviderOpen(false);
      form.reset();
    } catch (cause) {
      setError(`${message(cause)} Si la création a pu aboutir, rechargez la liste avant de réessayer.`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function rememberDraft(id: string) {
    const saved = savePendingDraft(id);
    if (saved) clearPendingAttempt();
    setStorageFailed(!saved);
    setAttempt(null);
    setDraftId(id);
  }

  async function submitDraft(input: CertificationInput, isRetry = false) {
    if (pending.current || draftId) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setCanRetry(false);
    setStorageFailed(!savePendingAttempt(input));
    try {
      const draft = await createCertification(input);
      rememberDraft(draft.id);
    } catch (cause) {
      const ambiguous = !(cause instanceof AdminCertificationError) || cause.status === null || cause.status === 0 || cause.status >= 500;
      const conflict = cause instanceof AdminCertificationError && cause.status === 409;
      if (ambiguous || conflict || isRetry) {
        setAttempt(input);
        setError(`${message(cause)} La création a peut-être abouti ou un conflit existe : vérifiez la certification avant de continuer.`);
      } else {
        clearPendingAttempt();
        setAttempt(null);
        setError(message(cause));
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || draftId || attempt) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const name = field("name");
    const price = field("price");
    const currency = field("currency");
    if (!providerId || !name) { setError("Le provider et le nom sont requis."); return; }
    if (Boolean(price) !== Boolean(currency)) { setError("Renseignez le prix et la devise ensemble, ou laissez les deux vides."); return; }
    const priceMinor = price ? amountToMinorUnits(price, currency) : null;
    if (price && priceMinor === null) { setError("Saisissez un montant valide avec au plus deux décimales."); return; }
    await submitDraft({
      providerId, code: field("code"), slug: field("slug"), name,
      freeQuestionQuota: Number(field("quota")),
      ...(field("description") ? { description: field("description") } : {}),
      ...(field("level") ? { level: field("level") } : {}),
      ...(priceMinor !== null ? { completePriceMinor: priceMinor, currency } : {}),
    });
  }

  async function verifyAttempt() {
    if (pending.current || !attempt) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setCanRetry(false);
    try {
      const record = await findCertificationBySlug(attempt.slug);
      if (!matchesCertificationAttempt(attempt, record)) {
        setError("Une certification avec ce slug existe mais son statut ou ses détails diffèrent. Aucune reprise ni publication automatique n’est possible.");
      } else {
        rememberDraft(record.id);
      }
    } catch (cause) {
      if (cause instanceof AdminCertificationError && cause.status === 404) {
        setCanRetry(true);
        setError("Aucune certification trouvée. Vous pouvez réessayer la création ; une première demande peut toutefois aboutir tardivement. En cas de conflit, vérifiez à nouveau.");
      } else {
        setError(message(cause));
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function publish() {
    if (pending.current || !draftId || published) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await publishCertification(draftId);
      clearPendingDraft();
      clearPendingAttempt();
      setPublished(true);
    } catch (cause) {
      setError(`Publication non confirmée : ${message(cause)} Vous pouvez réessayer sans recréer la certification.`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="certification-creation">
      {error && <div className="notice notice-error" role="alert">{error} {error.includes("reconnectez-vous") && <Link href="/login">Se connecter</Link>}</div>}
      {loading ? <p role="status">Chargement des providers…</p> : loadFailed ? (
        <button type="button" className="button button-secondary" onClick={() => void loadProviders()}>Réessayer le chargement des providers</button>
      ) : attempt ? (
        <section className="notice" aria-labelledby="recovery-heading">
          <h2 id="recovery-heading">Vérifier la création</h2>
          <p>La création de « {attempt.name} » ({attempt.slug}) n’a pas été confirmée. Recherchez un brouillon correspondant avant de continuer.</p>
          {storageFailed && <p>La reprise après rechargement est indisponible dans ce navigateur. Gardez cette page ouverte.</p>}
          <div className="admin-actions">
            <button type="button" className="button" disabled={busy} onClick={() => void verifyAttempt()}>{busy ? "Vérification…" : "Vérifier et reprendre le brouillon"}</button>
            {canRetry && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void submitDraft(attempt, true)}>Réessayer la création</button>}
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => {
              clearPendingAttempt();
              setAttempt(null);
              setError("");
              void loadProviders();
            }}>Abandonner cette tentative</button>
          </div>
        </section>
      ) : !draftId && (
        <>
          <div className="admin-actions">
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => setProviderOpen(!providerOpen)}>
              {providerOpen ? "Fermer la création de provider" : "Créer un provider"}
            </button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => void loadProviders()}>Actualiser les providers</button>
          </div>
          {providerOpen && <form className="certification-form" onSubmit={addProvider}>
            <h2>Nouveau provider</h2>
            <label>Code du provider (minuscules, chiffres et tirets) <input name="code" required maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
            <label>Nom du provider <input name="name" required maxLength={200} /></label>
            <button className="button" disabled={busy} type="submit">{busy ? "Création…" : "Créer le provider"}</button>
          </form>}
          {providers.length === 0 ? <p role="status">Aucun provider disponible. Créez-en un pour continuer.</p> : (
            <form className="certification-form" onSubmit={saveDraft}>
              <h2>Créer un brouillon</h2>
              <label>Provider <select value={providerId} onChange={(event) => setProviderId(event.target.value)} required>
                {providers.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.code})</option>)}
              </select></label>
              <label>Code (majuscules) <input name="code" required maxLength={64} pattern={certificationCodePattern} /></label>
              <label>Slug (minuscules, chiffres et tirets) <input name="slug" required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
              <label>Nom <input name="name" required maxLength={200} /></label>
              <label>Description <textarea name="description" maxLength={5000} /></label>
              <label>Niveau <input name="level" maxLength={64} /></label>
              <label>Quota de questions gratuites <input name="quota" type="number" min="0" max="2147483647" step="1" defaultValue="0" required /></label>
              <label>Prix complet (ex. 10,00 €), facultatif <input name="price" inputMode="decimal" pattern="(?:0|[1-9][0-9]*)(?:[.,][0-9]{1,2})?" /></label>
              <label>Devise (code à trois lettres, facultatif) <input name="currency" maxLength={3} pattern="[A-Z]{3}" /></label>
              <p>La certification sera enregistrée en brouillon. Sa publication est une étape distincte.</p>
              <button className="button" type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer le brouillon"}</button>
            </form>
          )}
        </>
      )}
      {draftId && <section className="notice" aria-live="polite">
        {published ? <><h2>Certification publiée</h2><p>Elle est maintenant disponible dans le catalogue.</p></> : <>
          <h2>Brouillon enregistré</h2>
          <p>La certification n’est pas encore publiée. La publication la rend visible dans le catalogue public.</p>
          {storageFailed && <p>La reprise après rechargement est indisponible dans ce navigateur. Conservez cet identifiant et publiez avant de quitter cette page.</p>}
          <button type="button" className="button" disabled={busy} onClick={() => void publish()}>{busy ? "Publication…" : "Publier cette certification"}</button>
        </>}
        <p>Identifiant : {draftId}</p>
      </section>}
    </div>
  );
}
