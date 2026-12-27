"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { certificationCodePattern, findCertificationBySlug, updateCertification } from "../../lib/admin-certifications";
import type { RecoverableCertification } from "../../lib/admin-certifications";

export function CertificationEdit({ slug }: { slug: string }) {
  const [record, setRecord] = useState<RecoverableCertification | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    findCertificationBySlug(slug).then((value) => {
      if (active) setRecord(value);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Impossible de charger la certification.");
    });
    return () => { active = false; };
  }, [slug]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record || busy) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const price = field("price");
    const currency = field("currency");
    if (!field("name")) { setError("Le nom est requis."); return; }
    if (Boolean(price) !== Boolean(currency)) { setError("Renseignez le prix et la devise ensemble."); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateCertification(record.id, {
        code: field("code"), slug: field("slug"), name: field("name"),
        description: field("description") || null, level: field("level") || null,
        freeQuestionQuota: Number(field("quota")), availabilityMode: field("availabilityMode"),
        ...(price ? { completePriceMinor: price, currency } : {}),
      });
      setNotice("Modifications enregistrées. Le statut de publication reste inchangé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la certification.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {!record && !error && <p role="status">Chargement…</p>}
      {record && <form className="certification-form" onSubmit={save}>
        <p>Statut : {record.status}</p>
        <label>Code<input name="code" defaultValue={record.code} pattern={certificationCodePattern} maxLength={64} required /></label>
        <label>Slug<input name="slug" defaultValue={record.slug} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={100} required /></label>
        <label>Nom<input name="name" defaultValue={record.name} maxLength={200} required /></label>
        <label>Description<textarea name="description" defaultValue={record.description ?? ""} maxLength={5000} /></label>
        <label>Niveau<input name="level" defaultValue={record.level ?? ""} maxLength={64} /></label>
        <label>Quota gratuit<input name="quota" type="number" defaultValue={record.freeQuestionQuota} min={0} max={2147483647} required /></label>
        <label>Prix en unités mineures<input name="price" defaultValue={record.completePriceMinor ?? ""} pattern="(0|[1-9][0-9]{0,18})" required={record.completePriceMinor !== null} /></label>
        <label>Devise<input name="currency" defaultValue={record.currency ?? ""} pattern="[A-Z]{3}" required={record.completePriceMinor !== null} /></label>
        <label>Disponibilité<select name="availabilityMode" defaultValue={record.availabilityMode}>
          <option value="FREE_ONLY">Gratuit uniquement</option>
          <option value="COMPLETE_FOR_SALE">Complet à vendre</option>
          <option value="PREORDER">Précommande</option>
          <option value="COMPLETE_AVAILABLE">Complet disponible</option>
        </select></label>
        <button type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
      </form>}
    </>
  );
}
