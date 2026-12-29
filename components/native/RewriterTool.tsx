"use client";

import { useMemo, useRef, useState } from "react";
import { rewrite, splitSentences, type Mode, type RewriteResult } from "@/lib/rewriter";
import { ToolFrame, PrimaryAction, Field } from "@/components/Layout";
import type { UiStrings } from "@/lib/ui-strings";
import { formatMessage } from "@/lib/ui-strings";
import { track } from "@/lib/shipsite-events";

const SAMPLE = "Due to the fact that we have not received the signed documents, payment will not be processed until such time as they are received by our office.";

/** The rewriting workbench: type a sentence, pick a register, rewrite it.
 * Everything runs locally in the browser; nothing is uploaded. */
export function RewriterTool({ t, id }: { t: UiStrings; id: string }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("concise");
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const [hint, setHint] = useState("");
  const [copied, setCopied] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  const sentence = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return "";
    const parts = splitSentences(trimmed);
    return parts[0] ?? trimmed;
  }, [text]);
  const multiSentence = splitSentences(text.trim()).length > 1;
  const nonEnglish = text.trim().length > 0 && !/[A-Za-z]/.test(text.trim());
  const tooLong = text.length > 20000;
  const ready = sentence.length > 0 && !tooLong;

  const candidates = useMemo(() => {
    if (!result) return [] as { mode: Mode; output: string }[];
    const out: { mode: Mode; output: string }[] = [];
    for (const other of ["concise", "plain", "formal"] as Mode[]) {
      if (other === result.mode) continue;
      const r = rewrite(sentence, other);
      if (r.changed && r.output !== result.output) out.push({ mode: other, output: r.output });
    }
    return out;
  }, [result, sentence]);

  /** The lead wording with each suggestion applied or reverted. */
  const leadOutput = useMemo(() => {
    if (!result) return "";
    if (applied.size === 0) return result.output;
    const pieces: string[] = [];
    result.diff.forEach((part, i) => {
      if (part.type === "same") pieces.push(part.text);
      else pieces.push(applied.has(i) ? part.new : part.old);
    });
    return pieces.join("").replace(/\s+/g, " ").trim();
  }, [result, applied]);

  const finalState = result ? "success" : hint || tooLong ? "error" : "idle";

  function onChange(value: string) {
    setText(value);
    if (result || hint) {
      setResult(null);
      setHint("");
      setApplied(new Set());
    }
  }

  function run() {
    if (!text.trim()) {
      setHint(formatMessage(t.rewriteNotReadyHint, {}));
      return;
    }
    if (tooLong) return;
    track("task_start", { capability: "sentence-rewriter" });
    try {
      const r = rewrite(sentence, mode);
      setResult(r);
      setApplied(new Set());
      setHint("");
      resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      track("task_complete", { capability: "sentence-rewriter", outcome: r.changed ? "rewritten" : "kept" });
    } catch {
      setHint(t.rewriteNotReadyHint);
      track("task_error", { capability: "sentence-rewriter", reason: "rewrite_failed", retry: true });
    }
  }

  function loadSample() {
    onChange(SAMPLE);
  }

  function reset() {
    setText("");
    setResult(null);
    setApplied(new Set());
    setHint("");
    setCopied(false);
  }

  function undoAll() {
    setApplied(new Set());
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(leadOutput);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    if (!result) return;
    const lines = [
      t.exportHeading,
      "",
      `${t.exportOriginal}: ${sentence}`,
      `${formatMessage(t.exportRewritten, { mode })}: ${leadOutput}`,
      ...candidates.map((c) => `${formatMessage(t.exportAlternative, { mode: c.mode })}: ${c.output}`),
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

  const input = (
    <div className="rw-inputs">
      <Field label={t.inputLabel}>
        <textarea
          data-tool-input="sentence"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t.inputPlaceholder}
          rows={3}
          aria-label={t.inputLabel}
        />
        {text.trim() ? (
          <span className="rw-count">{formatMessage(t.wordCount, { words: String(text.trim().split(/\s+/).length) })}</span>
        ) : (
          <span className="rw-hint">{t.inputHint}</span>
        )}
      </Field>
      <div className="rw-row">
        <label className="rw-mode">
          <span>{t.registerLabel}</span>
          <select data-tool-input="mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label={t.registerLabel}>
            <option value="concise">{t.registerConcise}</option>
            <option value="plain">{t.registerPlain}</option>
            <option value="formal">{t.registerFormal}</option>
          </select>
        </label>
        <div className="rw-actions">
          <button type="button" className="rw-quiet" onClick={loadSample} data-shipsite-sample>{t.sampleAction}</button>
          <button type="button" className="rw-quiet" onClick={reset}>{t.resetAction}</button>
        </div>
      </div>
      {hint ? <p className="rw-hint" role="status">{hint}</p> : null}
      {tooLong ? (
        <p className="rw-error" role="alert">
          {t.charLimitError} <button type="button" className="rw-quiet" onClick={reset}>{t.tooLongAction}</button>
        </p>
      ) : null}
      <PrimaryAction onClick={run} data-jtbd-action="rewrite-sentence" aria-disabled={!ready} className={ready ? "rw-ready" : "rw-notready"}>{ready ? t.rewriteAction : t.notReadyAction}</PrimaryAction>
      <p className="rw-privacy">{t.privacyNote}</p>
    </div>
  );

  const resultPanel = (
    <div ref={resultRef} className="rw-result" data-tool-result>
      {overflow ? (
        <p className="rw-error" role="alert">{t.charLimitError}</p>
      ) : null}
      {!result ? (
        overflow ? null : (
          <p className="rw-empty">{t.resultWaiting}</p>
        )
      ) : (
        <>
          <p className="rw-result-label">{t.resultLabel}</p>
          <p className="rw-output" data-tool-output lang="en">{leadOutput}</p>
          <p className="rw-meta">
            {result.changed
              ? formatMessage(t.wordChange, { before: String(result.wordsBefore), after: String(result.wordsAfter) })
              : t.noRewriteNotice}
          </p>
          {result.changed ? (
            <>
              <p className="rw-why">{result.why}</p>
              <div className="rw-diff" role="group" aria-label={t.diffChangedLabel}>
                {result.diff.map((part, i) =>
                  part.type === "same" ? (
                    <span key={i}>{part.text}</span>
                  ) : (
                    <span key={i} className={applied.has(i) ? "rw-ins" : "rw-del"}>
                      {applied.has(i) ? part.new : part.old}
                    </span>
                  ),
                )}
              </div>
              {result.diff.some((p, i) => p.type === "changed") ? (
                <div className="rw-suggestions">
                  <p className="rw-side-label">{t.suggestionsLabel}</p>
                  <ul>
                    {result.diff.map((part, i) =>
                      part.type === "changed" ? (
                        <li key={i}>
                          <span className="rw-old">{part.old}</span> → <span className="rw-new">{part.new}</span>
                          <button
                            type="button"
                            className="rw-quiet"
                            onClick={() => {
                              const next = new Set(applied);
                              if (next.has(i)) next.delete(i);
                              else next.add(i);
                              setApplied(next);
                            }}
                          >
                            {applied.has(i) ? t.revertAction : t.applyAction}
                          </button>
                        </li>
                      ) : null,
                    )}
                  </ul>
                  {applied.size > 0 ? (
                    <button type="button" className="rw-quiet" onClick={undoAll}>{t.undoAllAction}</button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
          {result.protectedSpans.length > 0 ? (
            <div className="rw-protected">
              <p className="rw-side-label">{t.protectedLegendTitle}</p>
              <div className="rw-chips">
                {result.protectedSpans.map((span, i) => (
                  <code key={i} className="rw-chip" title={t.diffProtectedLabel}>{span}</code>
                ))}
              </div>
            </div>
          ) : null}
          {candidates.length > 0 ? (
            <div className="rw-alternatives">
              <p className="rw-side-label">{t.otherWordingLabel}</p>
              <ul>
                {candidates.map((c) => (
                  <li key={c.mode}>
                    <span className="rw-alt-text">{c.output}</span>
                    <button
                      type="button"
                      className="rw-quiet"
                      onClick={() => {
                        setMode(c.mode);
                        setResult(rewrite(sentence, c.mode));
                        setApplied(new Set());
                      }}
                    >
                      {t.useWordingAction}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="rw-export">
            <button type="button" className="rw-quiet" onClick={copy} data-shipsite-export="copy">{copied ? t.copiedAction : t.copyAction}</button>
            <button type="button" className="rw-quiet" onClick={download} data-shipsite-export="txt">{t.downloadAction}</button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div
      className="rw-root"
      data-capability="sentence-rewriter"
      data-operation="rewrite-sentence"
      data-state={finalState}
      data-shipsite-manual-tasks=""
    >
      <ToolFrame id={id} label={t.toolLabel} input={input} result={result ? resultPanel : null} />
      {multiSentence && text.trim() ? <p className="rw-note">{t.oneSentenceNotice}</p> : null}
      {nonEnglish ? <p className="rw-note">{t.notEnglishNotice}</p> : null}
    </div>
  );
}
