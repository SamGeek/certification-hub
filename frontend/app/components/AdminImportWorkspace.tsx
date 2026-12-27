"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteImportGroup,
  getImportGroup,
  listImportCertifications,
  listImportGroups,
  listImportPackages,
  publishImportPackage,
  proposeVersionLabel,
  retryImportGroup,
  saveImportReview,
  validateImportGroup,
  uploadToVersion,
} from "../../lib/admin-imports";
import type {
  AdminCertification,
  AdminPackage,
  ImportGroupDetails,
  ImportGroupSummary,
  ImportQuestion,
  ReviewQuestionInput,
} from "../../lib/admin-imports";
import { QuestionCopyButton } from "./QuestionCopyButton";

type EditableQuestion = ImportQuestion & {
  localKey: string;
  sourcePageNumber: number;
  sourcePageId?: string;
  idempotencyKey?: string;
};

type ReviewFilter = "all" | "valid" | "warning" | "error" | "pending";

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    QUEUED: "En attente",
    PROCESSING: "Traitement en cours",
    IN_REVIEW: "À relire",
    APPROVED: "Validé",
    PUBLISHED: "Publié",
    FAILED: "Échec",
    SUPERSEDED: "Remplacé",
    NEEDS_REVIEW: "À vérifier",
    REJECTED: "Rejeté",
  };
  return labels[status] ?? status;
}

function toEditableQuestions(batch: ImportGroupDetails): EditableQuestion[] {
  return batch.files.flatMap((file) => file.questions ?? []).map((question, index) => ({
    ...question,
    localKey: question.id ?? `question-${index}`,
    sourcePageNumber: question.sourcePageStart ?? 1,
  }));
}

export function AdminImportWorkspace() {
  const [certifications, setCertifications] = useState<AdminCertification[]>([]);
  const [packages, setPackages] = useState<AdminPackage[]>([]);
  const [groups, setGroups] = useState<ImportGroupSummary[]>([]);
  const [selectedCertificationId, setSelectedCertificationId] = useState("");
  const [importFilterCertificationId, setImportFilterCertificationId] = useState("");
  const [selectedPackageId, setSelectedPackageId] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [batch, setBatch] = useState<ImportGroupDetails | null>(null);
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [resolvedWarningIds, setResolvedWarningIds] = useState<string[]>([]);
  const [reviewedPageIds, setReviewedPageIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const uploading = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const confirmedDeletedGroupIds = useRef(new Set<string>());
  const groupRequestId = useRef(0);

  const refreshGroups = useCallback(async () => {
    const requestId = ++groupRequestId.current;
    const records = await listImportGroups(importFilterCertificationId || undefined);
    if (requestId === groupRequestId.current) {
      setGroups(records.filter((group) => !confirmedDeletedGroupIds.current.has(group.id)));
    }
  }, [importFilterCertificationId]);

  async function filterImportGroups(certificationId: string) {
    setImportFilterCertificationId(certificationId);
    setSelectedGroupId("");
    setBatch(null);
    setQuestions([]);
    const requestId = ++groupRequestId.current;
    setError("");
    try {
      const records = await listImportGroups(certificationId || undefined);
      if (requestId === groupRequestId.current) {
        setGroups(records.filter((group) => !confirmedDeletedGroupIds.current.has(group.id)));
      }
    } catch (cause) {
      if (requestId === groupRequestId.current) {
        setError(cause instanceof Error ? cause.message : "Impossible de filtrer les lots.");
      }
    }
  }

  const openGroup = useCallback(async (groupId: string) => {
    setSelectedGroupId(groupId);
    setError("");
    try {
      const result = await getImportGroup(groupId);
      setBatch(result);
      setQuestions(toEditableQuestions(result));
      setResolvedWarningIds(result.files.flatMap((file) => file.warnings ?? [])
        .filter((warning) => warning.resolvedAt)
        .map((warning) => warning.id));
      setReviewedPageIds(result.files.flatMap((file) => file.pages ?? [])
        .filter((page) => page.status !== "NEEDS_REVIEW" && page.status !== "FAILED")
        .map((page) => page.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de charger ce lot.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    const requestId = ++groupRequestId.current;
    Promise.all([listImportCertifications(), listImportGroups()])
      .then(([records, batches]) => {
        if (!active || requestId !== groupRequestId.current) return;
        setVersionLabel((current) => current || proposeVersionLabel());
        setCertifications(records);
        setGroups(batches.filter((group) => !confirmedDeletedGroupIds.current.has(group.id)));
        if (records[0]) setSelectedCertificationId(records[0].id);
      })
      .catch((cause: unknown) => {
        if (active && requestId === groupRequestId.current) {
          setError(cause instanceof Error ? cause.message : "Impossible de charger les lots.");
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedCertificationId) return;
    let active = true;
    listImportPackages(selectedCertificationId)
      .then((records) => {
        if (!active) return;
        setPackages(records);
        setSelectedPackageId((current) =>
          records.some((item) => item.id === current && ["DRAFT", "IMPORTING", "IN_REVIEW"].includes(item.status))
            ? current
            : "",
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Impossible de charger les versions.");
      });
    return () => { active = false; };
  }, [selectedCertificationId]);

  useEffect(() => {
    if (!groups.some((item) => item.status === "PROCESSING")) return;
    const timer = setInterval(() => {
      void refreshGroups().catch(() => undefined);
      if (selectedGroupId) {
        void getImportGroup(selectedGroupId).then((result) => {
          setBatch(result);
          if (result.status !== "PROCESSING") setQuestions(toEditableQuestions(result));
        }).catch(() => undefined);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [groups, refreshGroups, selectedGroupId]);

  const allWarnings = batch?.files.flatMap((file) => file.warnings ?? []) ?? [];
  const allPages = batch?.files.flatMap((file) => file.pages ?? []) ?? [];
  const visibleQuestions = useMemo(() => questions.filter((question) => {
    if (filter === "valid") return question.reviewStatus === "APPROVED";
    if (filter === "warning") return question.warnings.some((warning) => warning.severity === "WARNING");
    if (filter === "error") return question.warnings.some((warning) => warning.severity === "ERROR");
    if (filter === "pending") return question.reviewStatus === "NEEDS_REVIEW";
    return true;
  }), [filter, questions]);

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCertificationId || selectedFiles.length < 1 || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await uploadToVersion(selectedCertificationId, selectedPackageId, versionLabel, selectedFiles, (version) => {
        setPackages((current) => [version, ...current]);
        setSelectedPackageId(version.id);
      });
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await refreshGroups();
      await openGroup(created.id);
      setNotice(`${created.files.length} fichier(s) ajouté(s); le traitement asynchrone a démarré.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L’envoi des PDF a échoué.");
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }

  function updateQuestion(localKey: string, update: (question: EditableQuestion) => EditableQuestion) {
    setQuestions((current) => current.map((question) =>
      question.localKey === localKey ? update(question) : question,
    ));
  }

  function serializeQuestions(): ReviewQuestionInput[] {
    return questions.map((question) => ({
      ...(question.id
        ? { id: question.id }
        : { sourcePageId: question.sourcePageId, idempotencyKey: question.idempotencyKey }),
      reviewStatus: question.reviewStatus,
      questionText: question.questionText,
      answerOptions: question.answerOptions.map(({ optionKey, optionText, isCorrect }) => ({
        optionKey,
        optionText,
        isCorrect,
      })),
      explanationText: question.explanationText,
    }));
  }

  async function handleSaveReview(): Promise<ImportGroupDetails | null> {
    if (!batch) return null;
    setBusy(true);
    setError("");
    try {
      const updated = await saveImportReview(batch.id, {
        questions: serializeQuestions(),
        resolvedWarningIds,
        reviewedPageResultIds: reviewedPageIds,
      });
      setBatch(updated);
      setQuestions(toEditableQuestions(updated));
      setNotice("Les corrections et validations de pages ont été enregistrées.");
      await refreshGroups();
      return updated;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la revue.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleValidate() {
    if (!batch) return;
    const saved = await handleSaveReview();
    if (!saved) return;
    setBusy(true);
    setError("");
    try {
      const validated = await validateImportGroup(saved.id);
      setBatch(validated);
      await refreshGroups();
      setNotice("Le lot est explicitement validé. La publication reste une étape séparée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La validation a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry(groupId: string) {
    setBusy(true);
    setError("");
    try {
      const result = await retryImportGroup(groupId);
      await refreshGroups();
      await openGroup(groupId);
      setNotice(result.queuedFiles ? "Les fichiers en échec ont été remis en file d’attente." : "Aucun fichier en échec à relancer.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La nouvelle tentative a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(group: ImportGroupSummary) {
    const action = group.deletionPending ? "Reprendre le nettoyage" : "Supprimer définitivement";
    if (!window.confirm(`${action} la version ${group.contentPackage.versionLabel} de ${group.certification.name}, avec tous ses lots, questions et fichiers ? La suppression sera refusée si cette version est publiée ou référencée.`)) return;
    setBusy(true);
    setError("");
    try {
      await deleteImportGroup(group.id);
      confirmedDeletedGroupIds.current.add(group.id);
      setGroups((current) => current.filter((item) => item.id !== group.id));
      if (selectedGroupId === group.id) {
        setSelectedGroupId("");
        setBatch(null);
        setQuestions([]);
      }
      setNotice("La version, ses lots, questions et fichiers privés ont été supprimés.");
      await refreshGroups().catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error
        ? `Suppression refusée ou incomplète : ${cause.message}`
        : "La suppression a échoué. Vous pouvez réessayer.");
      await refreshGroups().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!batch || !window.confirm("Publier cette version validée ? Elle remplacera la banque actuellement publiée.")) return;
    setBusy(true);
    setError("");
    try {
      await publishImportPackage(batch.contentPackage.id);
      await openGroup(batch.id);
      await refreshGroups();
      setNotice("La version validée a été publiée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La publication a échoué.");
    } finally {
      setBusy(false);
    }
  }

  function addQuestion() {
    const firstPage = allPages[0];
    if (!firstPage) return;
    setQuestions((current) => [...current, {
      localKey: `new-${Date.now()}-${current.length}`,
      sourcePageStart: firstPage.pageNumber,
      sourcePageEnd: firstPage.pageNumber,
      sourcePageNumber: firstPage.pageNumber,
      sourcePageId: firstPage.id,
      idempotencyKey: crypto.randomUUID(),
      type: "SINGLE_CHOICE",
      questionText: "",
      reviewStatus: "NEEDS_REVIEW",
      answerOptions: [],
      explanationText: null,
      warnings: [],
    }]);
  }

  function setPageReviewed(pageId: string, checked: boolean) {
    setReviewedPageIds((current) => checked
      ? [...new Set([...current, pageId])]
      : current.filter((id) => id !== pageId));
  }

  const processingFiles = batch?.files.filter((file) => file.status === "PROCESSING" || file.status === "QUEUED").length ?? 0;
  const completedFiles = (batch?.files.length ?? 0) - processingFiles;
  const canReview = Boolean(batch && batch.files.every((file) => file.status === "IN_REVIEW"));
  const canPublish = batch?.contentPackage.status === "APPROVED";

  return (
    <div className="import-workspace">
      <p className="notice" role="note">Mode local uniquement. Les corrections doivent transcrire fidèlement le PDF; aucun contenu ne sera généré ni complété.</p>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <p className="notice" role="status">{notice}</p>}

      <section className="import-panel" aria-labelledby="upload-heading">
        <h2 id="upload-heading">Nouvel import</h2>
        <div className="import-form-grid">
          <label>
            Certification
            <select value={selectedCertificationId} onChange={(event) => {
              setPackages([]);
              setSelectedPackageId("");
              setSelectedCertificationId(event.target.value);
            }}>
              <option value="">Choisir une certification</option>
              {certifications.map((certification) => (
                <option key={certification.id} value={certification.id}>
                  {certification.name} · {certification.code} ({certification.status})
                </option>
              ))}
            </select>
          </label>
          <label>
            Version existante
            <select value={selectedPackageId} onChange={(event) => {
              if (!event.target.value) setVersionLabel(proposeVersionLabel());
              setSelectedPackageId(event.target.value);
            }}>
              <option value="">Choisir ou créer une version</option>
              {packages.filter((item) => ["DRAFT", "IMPORTING", "IN_REVIEW"].includes(item.status)).map((item) => (
                <option key={item.id} value={item.id}>{item.versionLabel} · {statusLabel(item.status)}</option>
              ))}
            </select>
          </label>
        </div>
        <form className="upload-form" onSubmit={handleUpload}>
          {!selectedPackageId && <label>
            Identifiant de la nouvelle version
            <input
              value={versionLabel}
              onChange={(event) => setVersionLabel(event.target.value)}
              maxLength={40}
              required
              disabled={busy}
            />
          </label>}
          <label>
            Fichiers PDF (1 à 5; 50 Mio et 1 000 pages maximum par fichier)
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))}
              disabled={busy}
            />
          </label>
          <button type="submit" disabled={!selectedCertificationId || (!selectedPackageId && !versionLabel.trim()) || selectedFiles.length === 0 || busy}>
            {busy ? "Veuillez patienter…" : "Envoyer et traiter"}
          </button>
        </form>
      </section>

      <section className="import-panel" aria-labelledby="batches-heading">
        <div className="section-heading">
          <h2 id="batches-heading">Lots d’importation</h2>
          <div className="admin-actions">
            <label>
              Certification
              <select value={importFilterCertificationId} onChange={(event) => void filterImportGroups(event.target.value)}>
                <option value="">Toutes les certifications</option>
                {certifications.map((certification) => (
                  <option key={certification.id} value={certification.id}>{certification.name} · {certification.code}</option>
                ))}
              </select>
            </label>
            <button className="button-secondary" type="button" onClick={() => void refreshGroups().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Échec du rafraîchissement."))}>
              Actualiser
            </button>
          </div>
        </div>
        {groups.length === 0 ? <p>Aucun lot pour le moment.</p> : (
          <ul className="batch-list">
            {groups.map((item) => {
              const total = item.files.length;
              const finished = item.files.filter((file) => !["QUEUED", "PROCESSING"].includes(file.status)).length;
              const pagesDone = item.files.reduce((sum, file) => sum + (file.pagesProcessed ?? 0), 0);
              const pageTotal = item.files.reduce((sum, file) => sum + (file.pagesTotal ?? 0), 0);
              return (
                <li key={item.id} className={selectedGroupId === item.id ? "batch-list-item selected" : "batch-list-item"}>
                  <button className="batch-select" type="button" onClick={() => void openGroup(item.id)}>
                    <strong>{item.certification.name} · {item.contentPackage.versionLabel}</strong>
                    <span>{item.files.map((file) => file.filename).join(", ")}</span>
                    <span>{item.deletionPending ? "Nettoyage à reprendre" : statusLabel(item.status)} · {total} PDF · {item.files.reduce((sum, file) => sum + file.questionsDetected, 0)} questions</span>
                  </button>
                  {item.status === "FAILED" && (
                    <button className="button-secondary" type="button" disabled={busy} onClick={() => void handleRetry(item.id)}>Réessayer les échecs</button>
                  )}
                  {item.status === "PROCESSING" && (
                    <span className="progress-summary">
                      <progress value={pageTotal ? pagesDone : finished} max={pageTotal || Math.max(total, 1)} aria-label={pageTotal ? `Traitement ${pagesDone} sur ${pageTotal} pages` : `Traitement ${finished} sur ${total} fichiers`} />
                      {pageTotal ? `${pagesDone}/${pageTotal} pages` : `${finished}/${total} PDF`}
                    </span>
                  )}
                  <button className="button-secondary" type="button" disabled={busy} onClick={() => void handleDelete(item)}>
                    {item.deletionPending ? "Réessayer la suppression" : "Supprimer"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {batch && (
        <section className="import-panel" aria-labelledby="review-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{batch.certification.name} · version {batch.contentPackage.versionLabel}</p>
              <h2 id="review-heading">Revue du lot · {statusLabel(batch.status)}</h2>
            </div>
            {processingFiles > 0 && (
              <p role="status">
                Traitement {completedFiles}/{batch.files.length} PDF · {batch.files.reduce((sum, file) => sum + (file.pages?.length ?? 0), 0)}/{batch.files.reduce((sum, file) => sum + (file.pagesTotal ?? 0), 0)} pages
              </p>
            )}
          </div>
          {batch.files.map((file) => (
            <article className="file-status" key={file.id ?? file.batchId ?? file.filename}>
              <h3>{file.filename} <span className="tag">{statusLabel(file.status)}</span></h3>
              <p>{file.pagesTotal ?? "—"} pages · {file.questionsDetected} questions · {file.warningsCount} avertissements</p>
              {file.errorSummary && <p className="notice-error" role="alert">{file.errorSummary}</p>}
              {file.retryCount ? <p>Nouvelle(s) tentative(s) : {file.retryCount}</p> : null}
            </article>
          ))}
          {batch.files.some((file) => file.status === "FAILED") && (
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void handleRetry(batch.id)}>
              Réessayer les fichiers en échec
            </button>
          )}

          {allPages.length > 0 && (
            <section aria-labelledby="source-pages-heading">
              <h3 id="source-pages-heading">Pages sources et provenance</h3>
              {batch.files.flatMap((file) => (file.pages ?? []).map((page) => (
                <details className="source-page" key={page.id}>
                  <summary>
                    {file.filename}, page {page.pageNumber} · {page.method} · {statusLabel(page.status)}
                    {page.warningCodes.length > 0 ? ` · ${page.warningCodes.join(", ")}` : ""}
                  </summary>
                  <pre>{page.text || "Aucun texte extrait de cette page."}</pre>
                  {page.status === "NEEDS_REVIEW" && (
                    <label className="check-line">
                      <input
                        type="checkbox"
                        checked={reviewedPageIds.includes(page.id)}
                        onChange={(event) => setPageReviewed(page.id, event.target.checked)}
                      />
                      J’ai vérifié la transcription de cette page contre le PDF.
                    </label>
                  )}
                </details>
              )))}
            </section>
          )}

          {allWarnings.length > 0 && (
            <section aria-labelledby="warnings-heading">
              <h3 id="warnings-heading">Avertissements et erreurs</h3>
              <ul className="warning-list">
                {batch.files.flatMap((file) => (file.warnings ?? []).map((warning) => (
                  <li key={warning.id}>
                    <label className="check-line">
                      <input
                        type="checkbox"
                        checked={warning.resolvedAt !== null || resolvedWarningIds.includes(warning.id)}
                        disabled={warning.resolvedAt !== null}
                        onChange={(event) => setResolvedWarningIds((current) => event.target.checked
                          ? [...new Set([...current, warning.id])]
                          : current.filter((id) => id !== warning.id))}
                      />
                      <span><strong>{warning.severity} · {warning.code}</strong> — {warning.message}</span>
                    </label>
                  </li>
                )))}
              </ul>
            </section>
          )}

          {(questions.length > 0 || canReview) && (
            <section aria-labelledby="questions-heading">
              <div className="section-heading">
                <h3 id="questions-heading">Questions extraites · {questions.length}</h3>
                <label>
                  Filtrer
                  <select value={filter} onChange={(event) => setFilter(event.target.value as ReviewFilter)}>
                    <option value="all">Toutes</option>
                    <option value="valid">Validées</option>
                    <option value="warning">Avertissements</option>
                    <option value="error">Erreurs</option>
                    <option value="pending">À vérifier</option>
                  </select>
                </label>
              </div>
              <div className="admin-actions">
                <button type="button" className="button-secondary" disabled={!canReview || busy} onClick={() => setQuestions((current) => current.map((question) => {
                  const hasAnswer = question.answerOptions.some((option) => option.isCorrect);
                  return question.questionText.trim() && question.answerOptions.length > 0 && hasAnswer
                    ? { ...question, reviewStatus: "APPROVED" }
                    : question;
                }))}>
                  Valider les questions complètes
                </button>
                <button type="button" className="button-secondary" disabled={!canReview || busy} onClick={addQuestion}>
                  Ajouter une question depuis une page source
                </button>
              </div>
              {visibleQuestions.map((question) => (
                <article className="question-review" key={question.localKey}>
                  <div className="section-heading">
                    <h4>
                      Question · {question.sourceFilename ?? "nouvelle question"} · page {question.sourcePageNumber}
                    </h4>
                    <QuestionCopyButton question={question} />
                    <label>
                      Décision
                      <select
                        value={question.reviewStatus}
                        disabled={!canReview || busy}
                        onChange={(event) => updateQuestion(question.localKey, (item) => ({
                          ...item,
                          reviewStatus: event.target.value as EditableQuestion["reviewStatus"],
                        }))}
                      >
                        <option value="NEEDS_REVIEW">À vérifier</option>
                        <option value="APPROVED">Accepter</option>
                        <option value="REJECTED">Rejeter</option>
                      </select>
                    </label>
                  </div>
                  {!question.id && (
                    <label>
                      Page source exacte (PDF et page)
                      <select
                        value={question.sourcePageId ?? ""}
                        disabled={!canReview || busy}
                        onChange={(event) => {
                          const source = batch.files.flatMap((file) => (file.pages ?? [])
                            .map((page) => ({ page, filename: file.filename })))
                            .find((item) => item.page.id === event.target.value);
                          if (!source) return;
                          updateQuestion(question.localKey, (item) => ({
                            ...item,
                            sourcePageId: source.page.id,
                            sourcePageNumber: source.page.pageNumber,
                            sourcePageStart: source.page.pageNumber,
                            sourcePageEnd: source.page.pageNumber,
                          }));
                        }}
                      >
                        {batch.files.flatMap((file) => (file.pages ?? []).map((page) => (
                          <option key={page.id} value={page.id}>{file.filename} · page {page.pageNumber}</option>
                        )))}
                      </select>
                    </label>
                  )}
                  <label>
                    Énoncé — recopier/corriger uniquement selon le PDF
                    <textarea
                      value={question.questionText}
                      disabled={!canReview || busy}
                      onChange={(event) => updateQuestion(question.localKey, (item) => ({ ...item, questionText: event.target.value }))}
                    />
                  </label>
                  <div className="choice-editor">
                    {question.answerOptions.map((option, index) => (
                      <div className="choice-row" key={option.id ?? `${question.localKey}-option-${index}`}>
                        <label>
                          Choix {option.optionKey ?? String.fromCharCode(65 + index)}
                          <input
                            value={option.optionText}
                            disabled={!canReview || busy}
                            onChange={(event) => updateQuestion(question.localKey, (item) => ({
                              ...item,
                              answerOptions: item.answerOptions.map((current, optionIndex) =>
                                optionIndex === index ? { ...current, optionText: event.target.value } : current,
                              ),
                            }))}
                          />
                        </label>
                        <label className="check-line">
                          <input
                            type="checkbox"
                            checked={option.isCorrect === true}
                            disabled={!canReview || busy}
                            onChange={(event) => updateQuestion(question.localKey, (item) => ({
                              ...item,
                              answerOptions: item.answerOptions.map((current, optionIndex) =>
                                optionIndex === index ? { ...current, isCorrect: event.target.checked } : current,
                              ),
                            }))}
                          />
                          Réponse fournie
                        </label>
                        <button
                          type="button"
                          className="button-secondary"
                          aria-label={`Supprimer le choix ${option.optionKey ?? index + 1}`}
                          disabled={!canReview || busy}
                          onClick={() => updateQuestion(question.localKey, (item) => ({
                            ...item,
                            answerOptions: item.answerOptions.filter((_, optionIndex) => optionIndex !== index),
                          }))}
                        >
                          Supprimer
                        </button>
                      </div>
                    ))}
                    <button type="button" className="button-secondary" disabled={!canReview || busy || question.answerOptions.length >= 20} onClick={() => updateQuestion(question.localKey, (item) => ({
                      ...item,
                      answerOptions: [...item.answerOptions, {
                        optionKey: String.fromCharCode(65 + item.answerOptions.length),
                        optionText: "",
                        isCorrect: false,
                      }],
                    }))}>
                      Ajouter un choix fourni
                    </button>
                  </div>
                  <label>
                    Explication fournie
                    <textarea
                      value={question.explanationText ?? ""}
                      disabled={!canReview || busy}
                      onChange={(event) => updateQuestion(question.localKey, (item) => ({ ...item, explanationText: event.target.value || null }))}
                    />
                  </label>
                  {question.warnings.length > 0 && (
                    <ul className="inline-warning">
                      {question.warnings.map((warning) => <li key={warning.id}>{warning.code}: {warning.message}</li>)}
                    </ul>
                  )}
                </article>
              ))}
            </section>
          )}

          {!canReview && batch.status !== "PROCESSING" && batch.status !== "FAILED" && (
            <p className="notice" role="status">Attendez la fin du traitement de tous les PDF avant la revue.</p>
          )}
          <div className="admin-actions">
            <button type="button" className="button-secondary" disabled={!canReview || busy} onClick={() => void handleSaveReview()}>
              Enregistrer la revue
            </button>
            <button type="button" disabled={!canReview || busy} onClick={() => void handleValidate()}>
              Confirmer la validation du lot
            </button>
            {canPublish && (
              <button type="button" disabled={busy} onClick={() => void handlePublish()}>
                Publier cette version…
              </button>
            )}
          </div>
        </section>
      )}
      <p className="muted-copy">
        Les PDF originaux restent privés. Les réponses publiques ne comprennent que les questions explicitement validées et publiées.
      </p>
    </div>
  );
}
