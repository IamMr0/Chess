"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_DIFFICULTY, levels, type Difficulty } from "@/lib/difficulty";
import { messageFor, readJsonLines, request } from "./game-api";
import { Icon } from "./icons";

type Model = {
  id: string;
  name: string;
  downloadGB: number;
  recommendedRamGB: number;
  description: string;
  installed: boolean;
};
type Catalog = { online: boolean; memoryGB: number | null; models: Model[] };
type PullEvent = { status: string; completed?: number; total?: number; error?: string };

export function ModelDesk({ onPlay, creating }: { onPlay: (model: string, difficulty: Difficulty) => void; creating: boolean }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>(DEFAULT_DIFFICULTY);
  const [selection, setSelection] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pulling, setPulling] = useState(false);
  const [progress, setProgress] = useState<PullEvent | null>(null);
  const activeRequest = useRef<AbortController | null>(null);

  const refreshCatalog = useCallback(async (signal: AbortSignal, downloadError = "") => {
    setLoading(true);
    setError(downloadError);
    try {
      const data = await request<Catalog>("/api/models", undefined, signal);
      if (signal.aborted) return;
      if (typeof data.online !== "boolean" || !Array.isArray(data.models)) {
        throw new Error("The server returned an invalid model catalog. Try again.");
      }
      setCatalog(data);
      setSelection((current) => data.models.some(({ id }) => id === current)
        ? current
        : (data.models.find(({ installed }) => installed) ?? data.models[0])?.id ?? "");
    } catch (error) {
      if (!signal.aborted) {
        setCatalog(null);
        setError([downloadError, messageFor(error)].filter(Boolean).join(" "));
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    await refreshCatalog(controller.signal);
    if (activeRequest.current === controller) activeRequest.current = null;
  }, [refreshCatalog]);

  useEffect(() => {
    void refresh();
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [refresh]);

  async function download(model: Model) {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setPulling(true);
    setProgress({ status: "Starting download" });
    let downloadError = "";
    try {
      const response = await fetch("/api/models/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: model.id }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Could not download this model.");
      }

      let success = false;
      await readJsonLines<PullEvent>(response.body, (event) => {
        if (controller.signal.aborted) return;
        if (event.error || event.status === "error") throw new Error(event.error || "Download failed.");
        if (event.status === "success") success = true;
        setProgress(event);
      });
      if (!success) throw new Error("The download ended before it completed. Try again.");
    } catch (error) {
      downloadError = messageFor(error);
    } finally {
      if (!controller.signal.aborted) {
        setProgress(null);
        await refreshCatalog(controller.signal, downloadError);
        if (!controller.signal.aborted) setPulling(false);
      }
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  const model = catalog?.models.find(({ id }) => id === selection);
  const actionsDisabled = creating || loading || pulling || !catalog?.online;
  const percent = progress?.total && progress.completed !== undefined
    ? Math.round(Math.min(1, progress.completed / progress.total) * 100)
    : undefined;

  return (
    <div className="model-desk">
      <fieldset className="difficulty" disabled={creating} aria-describedby="level-description">
        <legend className="field-label">Difficulty</legend>
        <div className="level-grid">
          {(Object.keys(levels) as Difficulty[]).map((level) => (
            <label key={level}>
              <input type="radio" name="difficulty" value={level} checked={difficulty === level}
                onChange={() => setDifficulty(level)} />
              <span>{levels[level].label}</span>
            </label>
          ))}
        </div>
        <p className="model-description" id="level-description" aria-live="polite">{levels[difficulty].description}</p>
      </fieldset>
      {loading && <p role="status" className="muted">Checking models…</p>}
      {!loading && catalog && (
        <div className="model-availability">
          <span className={catalog.online ? "signal on" : "signal"} />
          <span>{catalog.online ? "Ollama online" : "Ollama offline"}</span>
          {catalog.memoryGB !== null && <span className="model-memory">~{catalog.memoryGB.toFixed(1)} GiB Docker RAM</span>}
        </div>
      )}
      {catalog && catalog.models.length > 0 && (
        <>
          <label className="field-label" htmlFor="model-choice">Opponent model</label>
          <select id="model-choice" value={selection} onChange={(event) => setSelection(event.target.value)} disabled={loading || pulling || creating}>
            {catalog.models.map(({ id, name, installed }) => <option key={id} value={id}>{name}{installed ? " · Installed" : ""}</option>)}
          </select>
        </>
      )}
      {model && (
        <>
          <p className="model-description">{model.description}</p>
          <p className="model-specs">{model.downloadGB} GB download · {model.recommendedRamGB} GiB RAM recommended</p>
          {catalog?.memoryGB != null && catalog.memoryGB < model.recommendedRamGB && (
            <p className="model-warning">Estimated Docker RAM is below this model’s recommendation.</p>
          )}
          {model.installed
            ? <button type="button" className="button primary" disabled={actionsDisabled} onClick={() => onPlay(model.id, difficulty)}>
                {creating ? "Starting game…" : "Play the computer"}<Icon name="arrow" />
              </button>
            : <button type="button" className="button primary" disabled={actionsDisabled} onClick={() => void download(model)}>
                {pulling ? "Downloading model…" : "Download model"}<Icon name="download" />
              </button>}
        </>
      )}
      {progress && (
        <div className="download-progress">
          <div className="progress-label" role="status"><span>{progress.status}</span>{percent !== undefined && <span>{percent}%</span>}</div>
          <progress aria-label="Model download progress" max={100} value={percent} />
        </div>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
      <button className="button secondary" type="button" disabled={loading || pulling || creating} onClick={() => void refresh()}>
        Refresh model catalog
      </button>
    </div>
  );
}
