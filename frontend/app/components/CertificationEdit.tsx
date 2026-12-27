"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { amountToMinorUnits, minorUnitsToAmount } from "../../lib/money";
import { certificationCodePattern, findCertificationBySlug, updateCertification } from "../../lib/admin-certifications";
import type { RecoverableCertification } from "../../lib/admin-certifications";
import { deleteOrphanPackage, listOrphanPackages } from "../../lib/admin-imports";
import type { AdminPackage } from "../../lib/admin-imports";

export function CertificationEdit({ slug }: { slug: string }) {
  const [record, setRecord] = useState<RecoverableCertification | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [orphanPackages, setOrphanPackages] = useState<AdminPackage[]>([]);
  const [orphanError, setOrphanError] = useState("");
  const [orphanNotice, setOrphanNotice] = useState("");

  useEffect(() => {
    let active = true;
    findCertificationBySlug(slug).then((value) => {
      if (active) setRecord(value);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Impossible de charger la certification.");
    });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!record) return;
    let active = true;
    listOrphanPackages(record.id).then((packages) => {
      if (active) setOrphanPackages(packages);
    }).catch((cause: unknown) => {
      if (active) setOrphanError(cause instanceof Error ? cause.message : "Impossible de charger les versions orphelines.");
    });
    return () => { active = false; };
  }, [record]);

  async function removeOrphan(id: string, versionLabel: string) {
    if (!record || busy || !window.confirm(`Supprimer définitivement la version orpheline ${versionLabel} et toutes ses données ?`)) return;
    setBusy(true);
    setOrphanError("");
    setOrphanNotice("");
    try {
      await deleteOrphanPackage(id);
      setOrphanPackages((packages) => packages.filter((item) => item.id !== id));
      setOrphanNotice(`La version ${versionLabel} a été supprimée.`);
    } catch (cause) {
      setOrphanError(cause instanceof Error ? cause.message : "Impossible de supprimer cette version.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record || busy) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const price = field("price");
    const currency = field("currency");
    if (!field("name")) { setError("Le nom est requis."); return; }
    if (Boolean(price) !== Boolean(currency)) { setError("Renseignez le prix et la devise ensemble."); return; }
    const priceMinor = price ? amountToMinorUnits(price, currency) : null;
    if (price && priceMinor === null) { setError("Saisissez un montant valide avec au plus deux décimales."); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateCertification(record.id, {
        code: field("code"), slug: field("slug"), name: field("name"),
        description: field("description") || null, level: field("level") || null,
        freeQuestionQuota: Number(field("quota")), availabilityMode: field("availabilityMode"),
        completePriceMinor: priceMinor,
        currency: priceMinor === null ? null : currency,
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
        <label>Prix complet (ex. 10,00 €)<input name="price" defaultValue={minorUnitsToAmount(record.completePriceMinor, record.currency || "EUR")} inputMode="decimal" pattern="(?:0|[1-9][0-9]*)(?:[.,][0-9]{1,2})?" required={record.completePriceMinor !== null} /></label>
        <label>Devise<input name="currency" defaultValue={record.currency ?? ""} pattern="[A-Z]{3}" required={record.completePriceMinor !== null} /></label>
        <label>Disponibilité<select name="availabilityMode" defaultValue={record.availabilityMode}>
          <option value="FREE_ONLY">Gratuit uniquement</option>
          <option value="COMPLETE_FOR_SALE">Complet à vendre</option>
          <option value="PREORDER">Précommande</option>
          <option value="COMPLETE_AVAILABLE">Complet disponible</option>
        </select></label>
        <button type="submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
      </form>}
      {record && <section className="admin-panel" aria-labelledby="orphan-packages-heading">
        <h2 id="orphan-packages-heading">Versions sans lot d’importation</h2>
        <p>Ces versions n’ont aucun lot associé et peuvent indiquer une incohérence historique.</p>
        {orphanError && <p className="notice notice-error" role="alert">{orphanError}</p>}
        {orphanNotice && <p className="notice" role="status">{orphanNotice}</p>}
        {orphanPackages.length === 0 ? <p>Aucune version orpheline.</p> : (
          <ul>
            {orphanPackages.map((item) => (
              <li key={item.id}>
                {item.versionLabel} · {item.status} · {item._count?.questions ?? 0} questions
                {" "}<button type="button" className="button-secondary" disabled={busy} onClick={() => void removeOrphan(item.id, item.versionLabel)}>Supprimer</button>
              </li>
            ))}
          </ul>
        )}
      </section>}
    </>
  );
}
