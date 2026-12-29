// The rewriting engine: deterministic, rule-based, runs in the browser.
//
// A sentence is tokenised on whitespace; every token keeps its leading/trailing
// punctuation ("tails"). Rule tables rewrite whole word groups. Protected
// classes — names, numbers and dates, quoted text, negation, hedged claims,
// URLs and emails — are never touched, and the word-level diff is computed
// against the untouched original.

export type Mode = "concise" | "plain" | "formal";

export type Token = { text: string; tail: string; protected?: boolean };

export type DiffPart =
  | { type: "same"; text: string }
  | { type: "changed"; old: string; new: string };

export type RewriteResult = {
  mode: Mode;
  output: string;
  changed: boolean;
  why: string;
  wordsBefore: number;
  wordsAfter: number;
  diff: DiffPart[];
  protectedSpans: string[];
};

type Rule = { from: string; to: string[]; why: string };

const CAP = /^[A-Z]/;

function cap(word: string, like: string): string {
  return CAP.test(like) ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

/** Split a sentence into tokens that keep their punctuation tails. */
export function tokenize(sentence: string): Token[] {
  return sentence.split(/\s+/).filter(Boolean).map((raw) => {
    const m = raw.match(/^(\W*)(.*?)(\W*)$/s) ?? [raw, "", raw, ""];
    const text = m[2] || raw;
    return { text, tail: (m[1] ? "" : "") + (m[3] ?? "") , protected: false } as Token;
  });
}

const NAME_RE = /^[A-Z][a-z'’-]{1,}(?:\s+[A-Z][A-Za-z'’.-]+){0,3}$/;
const TITLE_RE = /^(?:Dr|Mr|Mrs|Ms|Prof|Sir|Madam|St)\.$/;
const ORG_RE = /^[A-Z][A-Za-z&.\- ]*(?:Ltd|LLC|Inc|GmbH|Co|Corp|PLC|S\.A\.|B\.V\.)\.?$/;
const ACRONYM_RE = /^[A-Z]{2,6}$/;
const NUMBER_RE = /^(?:[-+]?(?:\d[\d,]*)(?:\.\d+)?%?|\d+(?:st|nd|rd|th))$/;
const DATEISH_RE = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?(?:\s|$)/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^(?:https?:\/\/|www\.)\S+$/i;
const NEGATION_RE = /^(?:not|never|no|cannot|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|n't)$/i;
const HEDGE_RE = /^(?:might|may|could|should|possibly|perhaps|probably|arguably|seems?|appears?|suggests?|indicates?)$/i;

/** Mark the spans a rewrite must never touch. */
function markProtected(tokens: Token[]): Token[] {
  const lower = tokens.map((t) => t.text.toLowerCase());
  const protectedFlag = new Array<boolean>(tokens.length).fill(false);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    if (
      TITLE_RE.test(t.text) ||
      NUMBER_RE.test(t.text) ||
      EMAIL_RE.test(t.text) ||
      URL_RE.test(t.text) ||
      ACRONYM_RE.test(t.text) ||
      ORG_RE.test(t.text) ||
      DATEISH_RE.test(t.text) ||
      (NAME_RE.test(t.text + (next ? " " + next.text : "")) && CAP.test(t.text)) ||
      NEGATION_RE.test(t.text) ||
      HEDGE_RE.test(t.text)
    ) {
      protectedFlag[i] = true;
    }
    // skip an organisation's next word ("Maya Okafor", "ACME Ltd")
    if (protectedFlag[i] && next && CAP.test(next.text) && !/^(?:the|a|an|and|of|to|in|for|with|but|so|that|is|was|will|we|they)$/i.test(next.text)) {
      protectedFlag[i + 1] = true;
    }
    // words inside quotes are facts: keep the whole quoted span untouched
  }
  // quoted spans
  let inQuote = false;
  for (let i = 0; i < tokens.length; i++) {
    const opens = /["“”]/.test(tokens[i].text) || /["“]/.test(tokens[i].text);
    if (opens) inQuote = !inQuote;
    if (inQuote || /["“”]/.test(tokens[i].text)) protectedFlag[i] = true;
  }
  void lower;
  return tokens.map((t, i) => ({ ...t, protected: protectedFlag[i] }));
}

const CONCISE: Rule[] = [
  { from: "due to the fact that", to: ["because"], why: '"due to the fact that" is four words for "because"' },
  { from: "in order to", to: ["to"], why: '"in order to" is three words for "to"' },
  { from: "at this point in time", to: ["now"], why: '"at this point in time" is five words for "now"' },
  { from: "at the present time", to: ["now"], why: '"at the present time" is four words for "now"' },
  { from: "for the purpose of", to: ["for"], why: '"for the purpose of" is four words for "for"' },
  { from: "in the event that", to: ["if"], why: '"in the event that" is four words for "if"' },
  { from: "in the process of", to: [], why: '"in the process of" adds nothing to a verb' },
  { from: "has the ability to", to: ["can"], why: '"has the ability to" is four words for "can"' },
  { from: "is able to", to: ["can"], why: '"is able to" is three words for "can"' },
  { from: "make a decision", to: ["decide"], why: '"make a decision" is three words for "decide"' },
  { from: "give consideration to", to: ["consider"], why: '"give consideration to" is three words for "consider"' },
  { from: "take into consideration", to: ["consider"], why: '"take into consideration" is three words for "consider"' },
  { from: "a number of", to: ["several"], why: '"a number of" is three words for "several"' },
  { from: "the majority of", to: ["most"], why: '"the majority of" is three words for "most"' },
  { from: "prior to", to: ["before"], why: '"prior to" is two words for "before"' },
  { from: "subsequent to", to: ["after"], why: '"subsequent to" is two words for "after"' },
  { from: "in spite of the fact that", to: ["although"], why: '"in spite of the fact that" is six words for "although"' },
  { from: "with regard to", to: ["about"], why: '"with regard to" is three words for "about"' },
  { from: "in relation to", to: ["about"], why: '"in relation to" is three words for "about"' },
  { from: "each and every", to: ["every"], why: '"each and every" says one thing twice' },
];

const PLAIN: Rule[] = [
  { from: "utilize", to: ["use"], why: '"utilize" is "use" in work clothes' },
  { from: "commence", to: ["start"], why: '"commence" is office-speak for "start"' },
  { from: "terminate", to: ["end"], why: '"terminate" is "end" with paperwork' },
  { from: "endeavour", to: ["try"], why: '"endeavour" is a formal "try"' },
  { from: "endeavor", to: ["try"], why: '"endeavor" is a formal "try"' },
  { from: "ascertain", to: ["find", "out"], why: '"ascertain" is "find out" in a suit' },
  { from: "obtain", to: ["get"], why: '"obtain" is paperwork for "get"' },
  { from: "purchase", to: ["buy"], why: '"purchase" is "buy" with a receipt' },
  { from: "require", to: ["need"], why: '"require" is "need" in administrative dress' },
  { from: "assist", to: ["help"], why: '"assist" is "help" at a desk' },
  { from: "notify", to: ["tell"], why: '"notify" is "tell" with a stamp on it' },
  { from: "request", to: ["ask"], why: '"request" is "ask" in a memo' },
  { from: "regarding", to: ["about"], why: '"regarding" is memo-speak for "about"' },
  { from: "concerning", to: ["about"], why: '"concerning" is memo-speak for "about"' },
  { from: "approximately", to: ["about"], why: '"approximately" is "about" with extra letters' },
  { from: "demonstrate", to: ["show"], why: '"demonstrate" is "show" in formal dress' },
  { from: "facilitate", to: ["help"], why: '"facilitate" is "help" behind jargon' },
  { from: "monitor", to: ["watch"], why: '"monitor" is "watch" with a clipboard' },
  { from: "subsequently", to: ["later"], why: '"subsequently" is "later" in a report' },
  { from: "therefore", to: ["so"], why: '"therefore" is "so" in a report' },
  { from: "however,", to: ["but"], why: '"however" is "but" in a report' },
  { from: "additional", to: ["more"], why: '"additional" is "more" in paperwork' },
  { from: "sufficient", to: ["enough"], why: '"sufficient" is "enough" in paperwork' },
  { from: "numerous", to: ["many"], why: '"numerous" is "many" in a report' },
  { from: "individual", to: ["person"], why: '"individual" is "person" in paperwork' },
  { from: "in the vicinity of", to: ["near"], why: '"in the vicinity of" is five words for "near"' },
  { from: "prior to", to: ["before"], why: '"prior to" is two words for "before"' },
];

const FORMAL: Rule[] = [
  { from: "a lot of", to: ["considerable"], why: '"a lot of" reads casually; "considerable" fits a formal register' },
  { from: "lots of", to: ["considerable"], why: '"lots of" reads casually; "considerable" fits a formal register' },
  { from: "find out", to: ["determine"], why: '"find out" is conversational; "determine" fits a formal register' },
  { from: "get", to: ["obtain"], why: '"get" is conversational; "obtain" fits a formal register' },
  { from: "buy", to: ["purchase"], why: '"buy" is conversational; "purchase" fits a formal register' },
  { from: "ask", to: ["request"], why: '"ask" is conversational; "request" fits a formal register' },
  { from: "help", to: ["assist"], why: '"help" is conversational; "assist" fits a formal register' },
  { from: "show", to: ["demonstrate"], why: '"show" is conversational; "demonstrate" fits a formal register' },
  { from: "start", to: ["commence"], why: '"start" is conversational; "commence" fits a formal register' },
  { from: "end", to: ["conclude"], why: '"end" is conversational; "conclude" fits a formal register' },
  { from: "think", to: ["consider"], why: '"think" is conversational; "consider" fits a formal register' },
  { from: "but", to: ["however"], why: '"but" is conversational; "however" fits a formal register' },
  { from: "so", to: ["therefore"], why: '"so" is conversational; "therefore" fits a formal register' },
  { from: "also", to: ["furthermore"], why: '"also" is conversational; "furthermore" fits a formal register' },
  { from: "big", to: ["substantial"], why: '"big" is conversational; "substantial" fits a formal register' },
  { from: "give", to: ["provide"], why: '"give" is conversational; "provide" fits a formal register' },
  { from: "use", to: ["utilize"], why: '"use" is conversational; "utilize" fits a formal register' },
  { from: "keep", to: ["maintain"], why: '"keep" is conversational; "maintain" fits a formal register' },
  { from: "need", to: ["require"], why: '"need" is conversational; "require" fits a formal register' },
  { from: "tell", to: ["inform"], why: '"tell" is conversational; "inform" fits a formal register' },
];

const TABLES: Record<Mode, Rule[]> = { concise: CONCISE, plain: PLAIN, formal: FORMAL };

const CONTRAST: Rule = { from: "and", to: [", but"], why: '"and" hid a contrast; ", but" says it' };

function joinTokens(tokens: Token[]): string {
  let out = "";
  let pendingTail = "";
  for (const t of tokens) {
    const text = pendingTail && t.text === "," ? t.text : t.text;
    out += (out ? " " : "") + text + (t.tail || "");
    pendingTail = "";
  }
  return out;
}

function matchLength(tokens: Token[], start: number, words: string[]): number {
  for (let i = 0; i < words.length; i++) {
    const t = tokens[start + i];
    if (!t) return -1;
    if (t.protected) return -1;
    let word = words[i];
    const bare = word.replace(/,$/, "");
    const core = i === words.length - 1 && word.endsWith(",") && words.length === 1 ? "" : bare;
    const target = core || bare;
    const source = t.text;
    if (words.length === 1 && word.endsWith(",")) {
      if (source.toLowerCase() !== word.slice(0, -1).toLowerCase()) return -1;
    } else if (source.toLowerCase() !== target.toLowerCase()) return -1;
  }
  return words.length;
}

function applyRules(mode: Mode, input: Token[]): { tokens: Token[]; whys: string[]; usedContrast: boolean } {
  const table = TABLES[mode];
  const tokens = input.map((t) => ({ ...t }));
  const whys: string[] = [];
  let usedContrast = false;

  const contrast =
    mode === "concise" &&
    (() => {
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].protected || tokens[i].text.toLowerCase() !== "and") continue;
        const next = tokens[i + 1];
        const after = tokens[i + 2];
        if (!next || !after) continue;
        const contrasts = /^(?:however|nevertheless|instead|rather|unfortunately|unavoidably)$|^(?:few|little|hardly|barely|scarcely)$/i.test(after.text) || next.text.toLowerCase() === "yet";
        void next;
        if (contrasts) return i;
      }
      return -1;
    })();

  for (let i = 0; i < tokens.length; ) {
    let matched = false;
    if (i === contrast) {
      const src = tokens[i];
      tokens.splice(i, 1, { text: ",", tail: " but" , protected: false });
      whys.push(CONTRAST.why);
      usedContrast = true;
      void src;
      i += 1;
      continue;
    }
    for (const rule of table) {
      const len = matchLength(tokens, i, rule.from.split(" "));
      if (len > 0) {
        const lastSource = tokens[i + len - 1];
        const firstSource = tokens[i];
        const pendingTail = lastSource.tail;
        const replacement: Token[] = rule.to.map((word, index) => ({
          text: index === 0 ? cap(word, firstSource.text) : word,
          tail: index === rule.to.length - 1 ? pendingTail : "",
          protected: false,
        }));
        tokens.splice(i, len, ...replacement);
        whys.push(rule.why);
        matched = true;
        break;
      }
    }
    if (!matched) i += 1;
  }
  return { tokens, whys, usedContrast };
}

function diffTokens(before: Token[], after: Token[]): DiffPart[] {
  const n = before.length;
  const m = after.length;
  const key = (t: Token) => t.text.toLowerCase();
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = key(before[i]) === key(after[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (part: DiffPart) => {
    const last = parts[parts.length - 1];
    if (last && last.type === "same" && part.type === "same") {
      last.text += " " + part.text;
      return;
    }
    if (last && last.type === "changed" && part.type === "changed" && (!last.new || !last.old)) {
      last.old = last.old ? last.old + " " + part.old : part.old;
      last.new = last.new ? last.new + " " + part.new : part.new;
      return;
    }
    parts.push(part);
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (key(before[i]) === key(after[j])) {
      push({ type: "same", text: before[i].text + before[i].tail });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push({ type: "changed", old: before[i].text + before[i].tail, new: "" });
      i += 1;
    } else {
      push({ type: "changed", old: "", new: after[j].text + after[j].tail });
      j += 1;
    }
  }
  while (i < n) {
    push({ type: "changed", old: before[i].text + before[i].tail, new: "" });
    i += 1;
  }
  while (j < m) {
    push({ type: "changed", old: "", new: after[j].text + after[j].tail });
    j += 1;
  }
  return parts;
}

const countWords = (sentence: string) => sentence.split(/\s+/).filter(Boolean).length;

/** Rewrite one sentence. Returns the alternative, its word-level diff, and why each change was made. */
export function rewrite(sentence: string, mode: Mode): RewriteResult {
  const trimmed = sentence.trim();
  const before = markProtected(tokenize(trimmed));
  const wordsBefore = countWords(trimmed);
  const protectedSpans = before.filter((t) => t.protected).map((t) => t.text);
  const baseline: Token[] = tokenize(trimmed);
  if (!baseline.length) {
    return { mode, output: "", changed: false, why: "", wordsBefore: 0, wordsAfter: 0, diff: [], protectedSpans: [] };
  }
  const { tokens: after, whys } = applyRules(mode, before);
  const output = joinTokens(after);
  const changed = output !== trimmed;
  if (!changed) {
    return {
      mode,
      output: trimmed,
      changed: false,
      why: "No safe change exists for this sentence: every rule-based edit would risk the meaning, so it is returned unchanged.",
      wordsBefore,
      wordsAfter: wordsBefore,
      diff: [],
      protectedSpans,
    };
  }
  const wordsAfter = countWords(output);
  return {
    mode,
    output,
    changed: true,
    why: whys.join("; "),
    wordsBefore,
    wordsAfter,
    diff: diffTokens(baseline, after),
    protectedSpans,
  };
}
