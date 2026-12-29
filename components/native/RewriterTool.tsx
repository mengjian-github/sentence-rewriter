"use client";

import { useMemo, useRef, useState } from "react";
import { rewrite, splitSentences, type DiffPart, type Mode, type RewriteResult } from "@/lib/rewriter";
import { ToolFrame, PrimaryAction, Field } from "@/components/Layout";
import type { UiStrings } from "@/lib/ui-strings";
import { formatMessage } from "@/lib/ui-strings";
import { track } from "@/lib/shipsite-events";

const SAMPLE = "Due to the fact that we have not received the signed documents, payment will not be processed until such time as they are received by our office.";
const CHAR_LIMIT = 20000;

/** One run over the pasted text: every sentence is rewritten in the chosen register. */
type Run = {
  mode: Mode;
  output: string;
  changed: boolean;
  wordsBefore: number;
  wordsAfter: number;
  /** Word-level changes of the lead sentence (single-sentence input only). */
  diff: DiffPart[];
  protectedSpans: string[];
  why: string;
  multi: boolean;
  sentence: string;
};

function words(s: string): number {
  const t = s.trim();
  return t ? t.split(/\s+/).length : 0;
}

function runRewrite(text: string, mode: Mode): Run {
  const sentences = splitSentences(text);
  const results: RewriteResult[] = sentences.map((s) => rewrite(s, mode));
  const output = results
    .map((r) => r.output.trim())
    .filter(Boolean)
    .join(" ")
    .trim();
  const multi = results.length > 1;
  const lead = results[0];
  const seen = new Set<string>();
  const protectedSpans: string[] = [];
  for (const r of results) {
    for (const span of r.protectedSpans) {
      if (!seen.has(span)) {
        seen.add(span);
        protectedSpans.push(span);
      }
    }
  }
  return {
    mode,
    output,
    changed: results.some((r) => r.changed),
    wordsBefore: words(text),
    wordsAfter: words(output),
    diff: multi || !lead ? [] : lead.diff,
    protectedSpans,
    why: multi || !lead ? "" : lead.why,
    multi,
    sentence: sentences[0] ?? text.trim(),
  };
}

/** The rewriting workbench: paste a sentence (or a whole paragraph), pick a register, rewrite it.
 * Everything runs locally in the browser; nothing is uploaded. */
export function RewriterTool({ t, id }: { t: UiStrings; id: string }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("concise");
  const [result, setResult] = useState<Run | null>(null);
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const [hint, setHint] = useState("");
  const [copied, setCopied] = useState(false);
  const [feedbackHidden, setFeedbackHidden] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  const typed = text.trim().length > 0;
  const nonEnglish = typed && !/[A-Za-z]/.test(text);
  const tooLong = text.length > CHAR_LIMIT;
  const ready = typed && !tooLong;

  const candidates = useMemo(() => {
    if (!result || result.multi) return [] as { mode: Mode; output: string }[];
    const out: { mode: Mode; output: string }[] = [];
    for (const other of ["concise", "plain", "formal"] as Mode[]) {
      if (other === result.mode) continue;
      const r = rewrite(result.sentence, other);
      if (r.changed && r.output !== result.output) out.push({ mode: other, output: r.output });
    }
    return out;
  }, [result]);

  /** The lead wording with each suggestion applied or reverted. */
  const leadOutput = useMemo(() => {
    if (!result) return "";
    if (result.multi || applied.size === 0) return result.output;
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
    if (!typed) {
      setHint(formatMessage(t.rewriteNotReadyHint, {}));
      return;
    }
    if (tooLong) return;
    track("task_start", { capability: "sentence-rewriter" });
    try {
      const r = runRewrite(text, mode);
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
    setText(SAMPLE);
    setHint("");
    setApplied(new Set());
    try {
      const r = runRewrite(SAMPLE, mode);
      setResult(r);
      resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      track("task_start", { capability: "sentence-rewriter", sample: true });
      track("task_complete", { capability: "sentence-rewriter", outcome: r.changed ? "rewritten" : "kept", sample: true });
    } catch {
      /* the sample input stays; the visitor can press Rewrite */
    }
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
    const original = text.replace(/\s*[\r\n]+\s*/g, " ").replace(/\s+/g, " ").trim();
    const lines = [
      t.exportHeading,
      "",
      `${t.exportOriginal}: ${original}`,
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
        {typed ? (
          <span className="rw-count">{formatMessage(t.wordCount, { words: String(words(text)) })}</span>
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
      {!result ? null : (
        <>
          <p className="rw-result-label">{t.resultLabel}</p>
          <p className="rw-output" data-tool-output lang="en">{leadOutput}</p>
          <p className="rw-meta">
            {result.changed
              ? formatMessage(t.wordChange, { before: String(result.wordsBefore), after: String(result.wordsAfter) })
              : t.noRewriteNotice}
          </p>
          {result.changed && !result.multi ? (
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
              {result.diff.some((p) => p.type === "changed") ? (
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
                        setResult(runRewrite(text, c.mode));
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
          {feedbackHidden ? null : (
            <p className="rw-feedback">
              {t.feedbackInvite}{" "}
              <a href="/support/">Tell us</a>
              <button type="button" className="rw-quiet" aria-label={t.feedbackDismiss} onClick={() => setFeedbackHidden(true)}>×</button>
            </p>
          )}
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
      {nonEnglish ? <p className="rw-note">{t.notEnglishNotice}</p> : null}
    </div>
  );
}
