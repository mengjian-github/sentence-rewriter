"use client";

import { useMemo, useRef, useState } from "react";
import { ToolFrame } from "@/components/Layout";
import { rewrite, type Mode, type RewriteResult } from "@/lib/rewriter";
import type { UiStrings } from "@/lib/ui-strings";

const SAMPLE = "Due to the fact that Maya cannot attend on May 12, we will postpone the call until further notice.";
const MODES: Mode[] = ["concise", "plain", "formal"];
const MAX_CHARS = 300;

export function RewriterTool({ id, t }: { id: string; t: UiStrings }) {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("concise");
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showSampleNote, setShowSampleNote] = useState(false);
  const [showOriginal, setShowOriginal] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const tooLong = input.trim().length > MAX_CHARS;
  const ready = input.trim().length > 0 && !tooLong;
  const words = useMemo(() => input.trim() ? input.trim().split(/\s+/).length : 0, [input]);

  function run() {
    if (!input.trim()) {
      setError(t.rewriteNotReadyHint);
      inputRef.current?.focus();
      return;
    }
    if (tooLong) {
      setError(t.charLimitError);
      return;
    }
    setError(null);
    setCopied(false);
    const next = rewrite(input.trim(), mode);
    setResult(next);
    setShowOriginal(false);
  }

  // Changing the register re-renders the same sentence in place: the setting sits beside the result it changes.
  function chooseMode(next: Mode) {
    setMode(next);
    if (result && input.trim() && !tooLong) {
      const updated = rewrite(input.trim(), next);
      setResult(updated);
      setShowOriginal(false);
    }
  }

  function loadSample() {
    setError(null);
    setInput(SAMPLE);
    setShowSampleNote(true);
    setShowOriginal(false);
    inputRef.current?.focus();
  }

  function reset() {
    setInput("");
    setResult(null);
    setError(null);
    setCopied(false);
    setShowSampleNote(false);
    setShowOriginal(false);
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t.copyAction + " — clipboard unavailable, select the text instead.");
    }
  }

  function download() {
    if (!result) return;
    const lines = [
      t.exportHeading,
      "",
      t.exportOriginal,
      input.trim(),
      "",
      t.exportRewritten.replace("{mode}", t["register" + mode.charAt(0).toUpperCase() + mode.slice(1) as "registerConcise" | "registerPlain" | "registerFormal"]),
      result.output,
      "",
      t.exportProtected,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rewritten-sentence.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  const modeName = (m: Mode) => t["register" + m.charAt(0).toUpperCase() + m.slice(1) as "registerConcise" | "registerPlain" | "registerFormal"];

  return (
    <ToolFrame
      id={id}
      label={t.toolLabel}
      state={result ? "success" : "idle"}
      input={
        <div className="rw-input">
          <label className="rw-label" htmlFor={id + "-text"}>{t.inputLabel}</label>
          <textarea
            id={id + "-text"}
            ref={inputRef}
            className="rw-text"
            value={input}
            placeholder={t.inputPlaceholder}
            onChange={(e) => { setInput(e.target.value); setShowSampleNote(false); if (error && e.target.value.trim() && e.target.value.trim().length <= MAX_CHARS) setError(null); }}
            rows={3}
            maxLength={1200}
            aria-describedby={tooLong ? id + "-limit" : undefined}
          />
          <p className="rw-count" aria-live="polite">
            {words} {words === 1 ? "word" : "words"}
            {input.trim().length ? ` · ${input.trim().length}/${MAX_CHARS}` : ""}
            {tooLong ? <span className="rw-limit" id={id + "-limit"}> — {t.charLimitError}</span> : null}
          </p>
          <div className="rw-actions">
            <button
              type="button"
              className="ss-primary rw-primary"
              aria-disabled={!ready}
              onClick={(e) => { if (!ready) { e.preventDefault(); run(); } else run(); }}
            >
              {ready ? t.rewriteAction : t.inputPlaceholder.split("…")[0]}
            </button>
            <button type="button" className="ss-secondary" onClick={loadSample} data-shipsite-sample="">{t.sampleAction}</button>
            <button type="button" className="rw-quiet" onClick={reset}>{t.resetAction}</button>
          </div>
          <div className="rw-register" role="group" aria-label={t.registerLabel}>
            {MODES.map((m) => (
              <button key={m} type="button" className="rw-mode" aria-pressed={mode === m} onClick={() => chooseMode(m)}>
                {modeName(m)}
              </button>
            ))}
          </div>
          {showSampleNote ? <p className="rw-sample-note">{t.sampleNote}</p> : null}
          {error ? <p className="rw-error" role="alert">{error}</p> : null}
        </div>
      }
      result={
        result ? (
          <div className="rw-result" aria-label={t.resultAria}>
            <p className="rw-result-label">{t.resultLabel}</p>
            <p className="rw-output">{result.output}</p>
            {result.why ? <p className="rw-why">{result.why}</p> : null}
            <p className="rw-meta">
              {result.changed
                ? `${result.wordsBefore} → ${result.wordsAfter} words`
                : t.noRewriteNotice}
            </p>
            {result.protectedSpans.length ? (
              <p className="rw-protected">{t.diffProtectedLabel}: {result.protectedSpans.map((span, i) => (
                <span key={i} className="rw-chip">{span}</span>
              ))}</p>
            ) : null}
            <div className="rw-detail">
              <button type="button" className="rw-quiet" aria-expanded={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>
                {t.exportOriginal}
              </button>
              {showOriginal ? <blockquote className="rw-original">{input.trim()}</blockquote> : null}
            </div>
            <div className="rw-export">
              <button type="button" className="ss-secondary" onClick={copy}>{copied ? t.copiedAction : t.copyAction}</button>
              <button type="button" className="ss-secondary" onClick={download}>{t.downloadAction}</button>
            </div>
          </div>
        ) : null
      }
    />
  );
}
