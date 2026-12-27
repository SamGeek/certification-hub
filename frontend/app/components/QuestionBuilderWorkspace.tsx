"use client";

import { useEffect, useState } from "react";
import {
  addBuilderQuestion,
  createBuilderPackage,
  deleteBuilderQuestion,
  extractBuilderImage,
  extractBuilderText,
  getBuilderPackage,
  listBuilderCertifications,
  listBuilderPackages,
  publishBuilderPackage,
  reorderBuilderQuestions,
  updateBuilderQuestion,
  validateBuilderPackage,
  type BuilderCertification,
  type BuilderOption,
  type BuilderPackage,
  type BuilderQuestion,
  type ExtractedQuestion,
} from "../../lib/admin-question-builder";

function emptyOptions(): BuilderOption[] {
  return [
    { optionKey: "A", optionText: "", isCorrect: false },
    { optionKey: "B", optionText: "", isCorrect: false },
  ];
}

export function QuestionBuilderWorkspace() {
  const [certifications, setCertifications] = useState<BuilderCertification[]>([]);
  const [packages, setPackages] = useState<Array<{ id: string; versionLabel: string; status: string }>>([]);
  const [certificationId, setCertificationId] = useState("");
  const [packageId, setPackageId] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [current, setCurrent] = useState<BuilderPackage | null>(null);
  const [questionText, setQuestionText] = useState("");
  const [options, setOptions] = useState<BuilderOption[]>(emptyOptions());
  const [explanationText, setExplanationText] = useState("");
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [draggedId, setDraggedId] = useState("");

  useEffect(() => {
    listBuilderCertifications().then((records) => {
      setCertifications(records);
      if (records[0]) setCertificationId(records[0].id);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "Chargement impossible."));
  }, []);

  useEffect(() => {
    if (!certificationId) return;
    listBuilderPackages(certificationId).then(setPackages).catch((cause) => setError(cause instanceof Error ? cause.message : "Chargement impossible."));
  }, [certificationId]);

  async function openPackage(id: string) {
    if (!id) {
      setPackageId("");
      setCurrent(null);
      resetEditor();
      return;
    }
    setPackageId(id);
    setCurrent(await getBuilderPackage(id));
  }

  async function createPackage(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await createBuilderPackage(certificationId, versionLabel);
      setPackageId(created.id);
      setPackages((records) => [created, ...records]);
      setCurrent(await getBuilderPackage(created.id));
      setNotice("Questionnaire créé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création impossible.");
    } finally {
      setBusy(false);
    }
  }

  function resetEditor() {
    setEditingId("");
    setQuestionText("");
    setOptions(emptyOptions());
    setExplanationText("");
  }

  function applyExtracted(extracted: ExtractedQuestion) {
    setQuestionText(extracted.questionText);
    setOptions(extracted.answerOptions.length
      ? extracted.answerOptions.map((option, index) => ({
          optionKey: option.optionKey || String.fromCharCode(65 + index),
          optionText: option.optionText,
          isCorrect: option.isCorrect,
        }))
      : emptyOptions());
    setExplanationText(extracted.explanationText ?? "");
    setNotice(extracted.uncertain ? "Extraction incertaine : corrigez tous les champs avant validation." : "Extrait dans les champs éditables.");
  }

  async function handlePaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(event.clipboardData.items);
    const image = items.find((item) => item.type.startsWith("image/"));
    if (image) {
      event.preventDefault();
      const file = image.getAsFile();
      if (!file) return;
      setBusy(true);
      setError("");
      try {
        applyExtracted(await extractBuilderImage(file));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Impossible d’extraire l’image.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const text = event.clipboardData.getData("text/plain");
    if (text.trim()) {
      event.preventDefault();
      setBusy(true);
      setError("");
      try {
        applyExtracted(await extractBuilderText(text));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Impossible d’extraire le texte.");
      } finally {
        setBusy(false);
      }
    }
  }

  async function saveQuestion(event: React.FormEvent) {
    event.preventDefault();
    if (!packageId) return;
    setBusy(true);
    setError("");
    try {
      const input = { questionText, answerOptions: options, explanationText: explanationText || null };
      if (editingId) await updateBuilderQuestion(packageId, editingId, input);
      else await addBuilderQuestion(packageId, input);
      setCurrent(await getBuilderPackage(packageId));
      resetEditor();
      setNotice("Question validée et ajoutée au questionnaire.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Validation de la question impossible.");
    } finally {
      setBusy(false);
    }
  }

  function editQuestion(question: BuilderQuestion) {
    setEditingId(question.id);
    setQuestionText(question.questionText);
    setOptions(question.answerOptions.map((option) => ({ ...option })));
    setExplanationText(question.explanationText ?? "");
  }

  async function removeQuestion(questionId: string) {
    setBusy(true);
    try {
      await deleteBuilderQuestion(packageId, questionId);
      setCurrent(await getBuilderPackage(packageId));
      if (editingId === questionId) resetEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function dropQuestion(targetId: string) {
    if (!draggedId || draggedId === targetId || !current) return;
    const ids = current.questions.map((question) => question.id);
    const from = ids.indexOf(draggedId);
    const to = ids.indexOf(targetId);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setDraggedId("");
    try {
      await reorderBuilderQuestions(packageId, ids);
      setCurrent(await getBuilderPackage(packageId));
      setNotice("Ordre enregistré.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Réorganisation impossible.");
    }
  }

  async function validatePackage() {
    setBusy(true);
    setError("");
    try {
      await validateBuilderPackage(packageId);
      setCurrent(await getBuilderPackage(packageId));
      setNotice("Questionnaire validé. La publication est maintenant autorisée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Validation impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function publishPackage() {
    setBusy(true);
    setError("");
    try {
      await publishBuilderPackage(packageId);
      setCurrent(await getBuilderPackage(packageId));
      setNotice("Questionnaire publié.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Publication impossible.");
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = current?.questions.filter((question) => question.reviewStatus !== "APPROVED").length ?? 0;

  return (
    <div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}
      <section className="admin-actions">
        <label>Certification
          <select value={certificationId} onChange={(event) => setCertificationId(event.target.value)}>
            {certifications.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
          </select>
        </label>
        <label>Version existante
          <select value={packageId} onChange={(event) => openPackage(event.target.value)}>
            <option value="">Nouvelle version</option>
            {packages.map((item) => <option key={item.id} value={item.id}>{item.versionLabel} ({item.status})</option>)}
          </select>
        </label>
      </section>
      {!packageId && (
        <form onSubmit={createPackage} className="admin-actions">
          <label>Identifiant de version
            <input value={versionLabel} onChange={(event) => setVersionLabel(event.target.value)} required />
          </label>
          <button className="button" type="submit" disabled={busy || !certificationId}>Créer le questionnaire</button>
        </form>
      )}
      {current && (
        <section>
          <h2>{current.certification.code} · {current.versionLabel}</h2>
          <p><strong>{current.questions.length}</strong> question(s) validée(s) · <strong>{pendingCount}</strong> restant à vérifier</p>
          <form onSubmit={saveQuestion}>
            <label>Collage ou énoncé
              <textarea
                value={questionText}
                onChange={(event) => setQuestionText(event.target.value)}
                onPaste={handlePaste}
                rows={5}
                placeholder="Collez du texte ou une capture avec Ctrl + V"
              />
            </label>
            <fieldset>
              <legend>Propositions</legend>
              {options.map((option, index) => (
                <div className="admin-actions" key={index}>
                  <input aria-label={`Clé ${index + 1}`} value={option.optionKey ?? ""} onChange={(event) => setOptions((items) => items.map((item, i) => i === index ? { ...item, optionKey: event.target.value } : item))} />
                  <input aria-label={`Réponse ${index + 1}`} value={option.optionText} onChange={(event) => setOptions((items) => items.map((item, i) => i === index ? { ...item, optionText: event.target.value } : item))} />
                  <label><input type="checkbox" checked={option.isCorrect} onChange={(event) => setOptions((items) => items.map((item, i) => i === index ? { ...item, isCorrect: event.target.checked } : item))} /> Bonne réponse</label>
                  {options.length > 2 && <button type="button" onClick={() => setOptions((items) => items.filter((_, i) => i !== index))}>Supprimer</button>}
                </div>
              ))}
              {options.length < 20 && <button type="button" onClick={() => setOptions((items) => [...items, { optionKey: String.fromCharCode(65 + items.length), optionText: "", isCorrect: false }])}>Ajouter une proposition</button>}
            </fieldset>
            <label>Explication
              <textarea value={explanationText} onChange={(event) => setExplanationText(event.target.value)} rows={3} />
            </label>
            <div className="admin-actions">
              <button className="button" type="submit" disabled={busy}>{editingId ? "Mettre à jour et valider" : "Valider et ajouter"}</button>
              {editingId && <button type="button" onClick={resetEditor}>Annuler</button>}
            </div>
          </form>
          <h3>Questions du questionnaire</h3>
          <ol>
            {current.questions.map((question) => (
              <li key={question.id} draggable onDragStart={() => setDraggedId(question.id)} onDragOver={(event) => event.preventDefault()} onDrop={() => void dropQuestion(question.id)}>
                <strong>{question.questionText}</strong>
                <div className="admin-actions">
                  <button type="button" onClick={() => editQuestion(question)}>Modifier</button>
                  <button type="button" onClick={() => void removeQuestion(question.id)}>Supprimer</button>
                </div>
              </li>
            ))}
          </ol>
          <div className="admin-actions">
            <button className="button" type="button" onClick={() => void validatePackage()} disabled={busy || current.status === "PUBLISHED"}>Valider le questionnaire</button>
            <button className="button" type="button" onClick={() => void publishPackage()} disabled={busy || current.status !== "APPROVED"}>Publier</button>
          </div>
        </section>
      )}
    </div>
  );
}
