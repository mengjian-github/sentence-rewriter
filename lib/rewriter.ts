// Deterministic, in-browser sentence rewriting.
//
// Tokens keep their leading punctuation (`prefix`, e.g. `"`, `$`) and trailing
// punctuation (`tail`, e.g. `.`, `,`). Protected spans — names, numbers and
// currencies, dates, quoted phrases, negations, hedges, URLs and emails — are
// never touched, and rule replacements inherit the span's punctuation.

export type Mode = "concise" | "plain" | "formal";

export type Token = { prefix: string; text: string; tail: string; protected?: boolean };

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

/** Split text into whitespace-separated tokens keeping prefix and tail punctuation. */
export function tokenize(text: string): Token[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^(\W*)([\s\S]*?)(\W*)$/);
      if (!m) return { prefix: "", text: raw, tail: "" };
      const prefix = m[1] || "";
      const textPart = m[2] || raw;
      const tail = m[2] ? m[3] || "" : "";
      return { prefix, text: textPart, tail };
    });
}

const TOKEN_LABEL: Record<string, string> = { tokenize: "tokenize" };
void TOKEN_LABEL;

const MONTHS = /^(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\.?$/i;
const TITLE_RE = /^(?:dr|mr|mrs|ms|prof|st)\.?$/i;
const ACRONYM_RE = /^[A-Z]{2,6}$/;
const NUMBER_RE = /^\d[\d,.]*(?:st|nd|rd|th|%)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^(?:https?:\/\/|www\.)\S+$/i;
const NEGATION_RE = /^(?:not|never|no|cannot|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|wouldn't|couldn't|shouldn't|mustn't|needn't|neither|nor)$/i;
const HEDGE_RE = /^(?:might|may|could|possibly|perhaps|probably|arguably|seems?|appears?|suggests?|likely|unlikely)$/i;
const NON_NAME_CAP = new Set([
  "the", "a", "an", "and", "but", "or", "so", "if", "when", "while", "because", "although", "though",
  "due", "in", "on", "at", "for", "with", "without", "from", "to", "of", "by", "as", "after", "before",
  "we", "i", "you", "he", "she", "it", "they", "this", "these", "those", "there", "here", "our", "your",
  "each", "every", "some", "many", "most", "all", "no", "not", "please", "thanks", "thank",
]);

/** Mark tokens a rule may never rewrite. */
function markProtected(tokens: Token[]): Token[] {
  const flags = new Array<boolean>(tokens.length).fill(false);
  let inQuote = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    const raw = t.prefix + t.text + t.tail;
    const hasQuote = /["“”]/.test(raw);
    if (inQuote || hasQuote) flags[i] = true;
    const quotes = (raw.match(/"/g) || []).length;
    if (quotes % 2 === 1) inQuote = !inQuote;
    if (/[“]/.test(raw) && !/[”]/.test(raw)) {
      for (let j = i; j < tokens.length; j++) flags[j] = true;
    }

    const lower = t.text.toLowerCase();
    if (
      NUMBER_RE.test(t.text) ||
      /[$€£¥]/.test(t.prefix) ||
      MONTHS.test(t.text) ||
      TITLE_RE.test(lower) ||
      EMAIL_RE.test(t.text) ||
      URL_RE.test(raw) ||
      ACRONYM_RE.test(t.text) ||
      NEGATION_RE.test(lower) ||
      HEDGE_RE.test(lower) ||
      (CAP.test(t.text) && (i > 0 || (next && CAP.test(next.text))) && !NON_NAME_CAP.has(lower))
    ) {
      flags[i] = true;
    }
    // "Maya Okafor", "May 12": keep a capitalised continuation with its protected neighbour
    if (flags[i] && next && CAP.test(next.text) && (MONTHS.test(lower) || /[A-Z]/.test(t.text[0]) && !NON_NAME_CAP.has(lower) && !MONTHS.test(lower) && NUMBER_RE.test(next.text))) {
      if (MONTHS.test(lower) || TITLE_RE.test(lower)) flags[i + 1] = true;
    }
  }
  // Titles protect the surname right after them.
  for (let i = 0; i < tokens.length - 1; i++) {
    if (TITLE_RE.test(tokens[i].text.toLowerCase())) flags[i + 1] = true;
  }
  return tokens.map((t, i) => ({ ...t, protected: flags[i] }));
}

const CONCISE: Rule[] = [
  { from: "in spite of the fact that", to: ["although"], why: '"in spite of the fact that" is six words for "although"' },
  { from: "due to the fact that", to: ["because"], why: '"due to the fact that" is five words for "because"' },
  { from: "despite the fact that", to: ["although"], why: '"despite the fact that" is four words for "although"' },
  { from: "at this point in time", to: ["now"], why: '"at this point in time" is five words for "now"' },
  { from: "for the purpose of", to: ["for"], why: '"for the purpose of" is four words for "for"' },
  { from: "take into consideration", to: ["consider"], why: '"take into consideration" is three words for "consider"' },
  { from: "in the event that", to: ["if"], why: '"in the event that" is four words for "if"' },
  { from: "in the process of", to: [], why: '"in the process of" adds no meaning to the verb after it' },
  { from: "has the ability to", to: ["can"], why: '"has the ability to" is four words for "can"' },
  { from: "have the ability to", to: ["can"], why: '"have the ability to" is four words for "can"' },
  { from: "had the ability to", to: ["could"], why: '"had the ability to" is four words for "could"' },
  { from: "give consideration to", to: ["consider"], why: '"give consideration to" is three words for "consider"' },
  { from: "at the present time", to: ["now"], why: '"at the present time" is four words for "now"' },
  { from: "during the course of", to: ["during"], why: '"during the course of" is four words for "during"' },
  { from: "make a decision", to: ["decide"], why: '"make a decision" is three words for "decide"' },
  { from: "makes a decision", to: ["decides"], why: '"makes a decision" is three words for "decides"' },
  { from: "made a decision", to: ["decided"], why: '"made a decision" is three words for "decided"' },
  { from: "a number of", to: ["several"], why: '"a number of" is three words for "several"' },
  { from: "the majority of", to: ["most"], why: '"the majority of" is three words for "most"' },
  { from: "in order to", to: ["to"], why: '"in order to" is three words for "to"' },
  { from: "in relation to", to: ["about"], why: '"in relation to" is three words for "about"' },
  { from: "with regard to", to: ["about"], why: '"with regard to" is three words for "about"' },
  { from: "in reference to", to: ["about"], why: '"in reference to" is three words for "about"' },
  { from: "each and every", to: ["every"], why: '"each and every" says one thing twice' },
  { from: "first and foremost", to: ["first"], why: '"first and foremost" repeats "first"' },
  { from: "for the time being", to: ["for now"], why: '"for the time being" is four words for "for now"' },
  { from: "in the near future", to: ["soon"], why: '"in the near future" is four words for "soon"' },
  { from: "in close proximity to", to: ["near"], why: '"in close proximity to" is four words for "near"' },
  { from: "on a daily basis", to: ["daily"], why: '"on a daily basis" is four words for "daily"' },
  { from: "is able to", to: ["can"], why: '"is able to" is three words for "can"' },
  { from: "are able to", to: ["can"], why: '"are able to" is three words for "can"' },
  { from: "prior to", to: ["before"], why: '"prior to" is two words for "before"' },
  { from: "subsequent to", to: ["after"], why: '"subsequent to" is two words for "after"' },
  { from: "utilize", to: ["use"], why: '"utilize" is a longer word for "use"' },
  { from: "utilizes", to: ["uses"], why: '"utilizes" is a longer word for "uses"' },
];

const PLAIN: Rule[] = [
  { from: "we are in receipt of", to: ["we received"], why: '"in receipt of" is bookkeeping phrasing for "received"' },
  { from: "are in receipt of", to: ["received"], why: '"are in receipt of" is four words for "received"' },
  { from: "am in receipt of", to: ["received"], why: '"am in receipt of" is three words for "received"' },
  { from: "in receipt of", to: ["received"], why: '"in receipt of" stands in for "received"' },
  { from: "due to the fact that", to: ["because"], why: '"due to the fact that" is five words for "because"' },
  { from: "at this point in time", to: ["now"], why: '"at this point in time" is five words for "now"' },
  { from: "in the event that", to: ["if"], why: '"in the event that" is four words for "if"' },
  { from: "in the vicinity of", to: ["near"], why: '"in the vicinity of" is four words for "near"' },
  { from: "in order to", to: ["to"], why: '"in order to" is three words for "to"' },
  { from: "prior to", to: ["before"], why: '"prior to" is two words for "before"' },
  { from: "with regard to", to: ["about"], why: '"with regard to" is three words for "about"' },
  { from: "a number of", to: ["several"], why: '"a number of" is three words for "several"' },
  { from: "ascertain", to: ["find", "out"], why: '"ascertain" is a stiff word for "find out"' },
  { from: "utilize", to: ["use"], why: '"utilize" is a formal word for "use"' },
  { from: "utilizes", to: ["uses"], why: '"utilizes" is a formal word for "uses"' },
  { from: "commence", to: ["start"], why: '"commence" is office-speak for "start"' },
  { from: "terminate", to: ["end"], why: '"terminate" is a heavy word for "end"' },
  { from: "endeavour", to: ["try"], why: '"endeavour" is a formal word for "try"' },
  { from: "endeavor", to: ["try"], why: '"endeavor" is a formal word for "try"' },
  { from: "obtain", to: ["get"], why: '"obtain" is paperwork for "get"' },
  { from: "purchase", to: ["buy"], why: '"purchase" is a formal word for "buy"' },
  { from: "require", to: ["need"], why: '"require" is administrative dress for "need"' },
  { from: "assist", to: ["help"], why: '"assist" is a formal word for "help"' },
  { from: "notify", to: ["tell"], why: '"notify" is a formal word for "tell"' },
  { from: "regarding", to: ["about"], why: '"regarding" is memo-speak for "about"' },
  { from: "concerning", to: ["about"], why: '"concerning" is memo-speak for "about"' },
  { from: "approximately", to: ["about"], why: '"approximately" is a long word for "about"' },
  { from: "demonstrate", to: ["show"], why: '"demonstrate" is a formal word for "show"' },
  { from: "facilitate", to: ["help"], why: '"facilitate" is jargon for "help"' },
  { from: "sufficient", to: ["enough"], why: '"sufficient" is a stiff word for "enough"' },
  { from: "numerous", to: ["many"], why: '"numerous" is a formal word for "many"' },
  { from: "additional", to: ["more"], why: '"additional" is paperwork for "more"' },
  { from: "therefore", to: ["so"], why: '"therefore" is report-speak for "so"' },
  { from: "however", to: ["but"], why: '"however" is a formal word for "but"' },
  { from: "subsequently", to: ["later"], why: '"subsequently" is a formal word for "later"' },
];

const FORMAL: Rule[] = [
  { from: "i want to ask for", to: ["i would like to ask for"], why: '"I want to ask for" reads abruptly; "I would like to ask for" softens the request' },
  { from: "want to ask for", to: ["would like to ask for"], why: '"want to ask for" reads abruptly; "would like to ask for" softens it' },
  { from: "i want to", to: ["i would like to"], why: '"I want to" reads blunt in formal writing' },
  { from: "want to", to: ["would like to"], why: '"want to" reads conversational; "would like to" fits a formal register' },
  { from: "a lot of", to: ["considerable"], why: '"a lot of" reads casual; "considerable" fits a formal register' },
  { from: "lots of", to: ["considerable"], why: '"lots of" reads casual; "considerable" fits a formal register' },
  { from: "find out", to: ["determine"], why: '"find out" is conversational; "determine" fits a formal register' },
  { from: "get", to: ["obtain"], why: '"get" is conversational; "obtain" fits a formal register' },
  { from: "buy", to: ["purchase"], why: '"buy" is conversational; "purchase" fits a formal register' },
  { from: "ask", to: ["request"], why: '"ask" is conversational; "request" fits a formal register' },
  { from: "help", to: ["assist"], why: '"help" is conversational; "assist" fits a formal register' },
  { from: "show", to: ["demonstrate"], why: '"show" is conversational; "demonstrate" fits a formal register' },
  { from: "start", to: ["commence"], why: '"start" is conversational; "commence" fits a formal register' },
  { from: "end", to: ["conclude"], why: '"end" is conversational; "conclude" fits a formal register' },
  { from: "think", to: ["consider"], why: '"think" is conversational; "consider" fits a formal register' },
  { from: "also", to: ["furthermore"], why: '"also" is conversational; "furthermore" fits a formal register' },
  { from: "big", to: ["substantial"], why: '"big" is conversational; "substantial" fits a formal register' },
  { from: "give", to: ["provide"], why: '"give" is conversational; "provide" fits a formal register' },
  { from: "use", to: ["utilize"], why: '"use" is conversational; "utilize" fits a formal register' },
  { from: "keep", to: ["maintain"], why: '"keep" is conversational; "maintain" fits a formal register' },
  { from: "need", to: ["require"], why: '"need" is conversational; "require" fits a formal register' },
  { from: "tell", to: ["inform"], why: '"tell" is conversational; "inform" fits a formal register' },
];

const byLength = (a: Rule, b: Rule) => b.from.split(" ").length - a.from.split(" ").length;
const TABLES: Record<Mode, Rule[]> = {
  concise: [...CONCISE].sort(byLength),
  plain: [...PLAIN].sort(byLength),
  formal: [...FORMAL].sort(byLength),
};

function bareWord(w: string): string {
  return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function matchLength(tokens: Token[], start: number, words: string[]): number {
  for (let i = 0; i < words.length; i++) {
    const t = tokens[start + i];
    if (!t || t.protected) return -1;
    if (t.text.toLowerCase() !== bareWord(words[i]).toLowerCase()) return -1;
  }
  return words.length;
}

function applyRules(mode: Mode, input: Token[]): { tokens: Token[]; whys: string[] } {
  const table = TABLES[mode];
  const tokens = input.map((t) => ({ ...t }));
  const whys: string[] = [];

  for (let i = 0; i < tokens.length; ) {
    let matched = false;
    for (const rule of table) {
      const words = rule.from.split(/\s+/);
      const len = matchLength(tokens, i, words);
      if (len <= 0) continue;
      const firstSource = tokens[i];
      const lastSource = tokens[i + len - 1];
      const replacement: Token[] =
        rule.to.length === 0
          ? []
          : rule.to.map((word, index) => ({
              prefix: index === 0 ? firstSource.prefix : "",
              text: index === 0 ? cap(word, firstSource.text) : word,
              tail: index === rule.to.length - 1 ? lastSource.tail : "",
              protected: false,
            }));
      if (replacement.length === 0 && firstSource.prefix) {
        // Keep an opening quote if a whole phrase inside quotes were ever removed.
        tokens[i].text = "";
        i += 1;
      }
      tokens.splice(i, len, ...replacement);
      whys.push(rule.why);
      i += Math.max(1, replacement.length);
      matched = true;
      break;
    }
    if (!matched) i += 1;
  }
  return { tokens: tokens.filter((t) => t.text !== ""), whys };
}

export function joinTokens(tokens: Token[]): string {
  return tokens
    .map((t) => t.prefix + t.text + t.tail)
    .join(" ")
    .replace(/\s+([,.;:!?])/g, "$1");
}

function diffTokens(before: Token[], after: Token[]): DiffPart[] {
  const n = before.length;
  const m = after.length;
  const key = (t: Token) => (t.prefix + t.text + t.tail).toLowerCase();
  const parts: DiffPart[] = [];
  const push = (part: DiffPart) => {
    const last = parts[parts.length - 1];
    if (last && last.type === "same" && part.type === "same") {
      last.text += " " + part.text;
      return;
    }
    if (last && last.type === "changed" && part.type === "changed") {
      last.old = [last.old, part.old].filter(Boolean).join(" ");
      last.new = [last.new, part.new].filter(Boolean).join(" ");
      return;
    }
    parts.push({ ...part });
  };

  if (n * m > 200_000) {
    // Linear prefix/suffix trim for very long passages so we never allocate an n*m matrix.
    let start = 0;
    while (start < n && start < m && key(before[start]) === key(after[start])) {
      push({ type: "same", text: before[start].prefix + before[start].text + before[start].tail });
      start++;
    }
    let endB = n - 1;
    let endA = m - 1;
    const tailParts: DiffPart[] = [];
    while (endB >= start && endA >= start && key(before[endB]) === key(after[endA])) {
      tailParts.unshift({ type: "same", text: before[endB].prefix + before[endB].text + before[endB].tail });
      endB--;
      endA--;
    }
    if (endB >= start || endA >= start) {
      push({
        type: "changed",
        old: before.slice(start, endB + 1).map((t) => t.prefix + t.text + t.tail).join(" "),
        new: after.slice(start, endA + 1).map((t) => t.prefix + t.text + t.tail).join(" "),
      });
    }
    for (const p of tailParts) push(p);
    return parts;
  }

  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = key(before[i]) === key(after[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (key(before[i]) === key(after[j])) {
      push({ type: "same", text: before[i].prefix + before[i].text + before[i].tail });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push({ type: "changed", old: before[i].prefix + before[i].text + before[i].tail, new: "" });
      i++;
    } else {
      push({ type: "changed", old: "", new: after[j].prefix + after[j].text + after[j].tail });
      j++;
    }
  }
  while (i < n) {
    push({ type: "changed", old: before[i].prefix + before[i].text + before[i].tail, new: "" });
    i++;
  }
  while (j < m) {
    push({ type: "changed", old: "", new: after[j].prefix + after[j].text + after[j].tail });
    j++;
  }
  return parts;
}

const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Split pasted text into sentences (handles quotes, decimals and common abbreviations). */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const protectedText = clean
    .replace(/(\d)\.(\d)/g, "$1\u0000$2")
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr)\.(?=\s)/g, "$1\u0000")
    .replace(/\b(e\.g|i\.e)\.(?=\s)/gi, (m) => m.replace(/\./g, "\u0000"));
  const matches = protectedText.match(/[^.!?]+[.!?]+(?:["”’)\]]+)?|[^.!?]+$/g);
  return (matches ?? [protectedText]).map((s) => s.trim().replace(/\u0000/g, ".")).filter(Boolean);
}

/** Rewrite one English sentence in the given register. */
export function rewrite(sentence: string, mode: Mode): RewriteResult {
  const trimmed = sentence.trim();
  const baseline = tokenize(trimmed);
  const wordsBefore = countWords(trimmed);
  if (!baseline.length) {
    return { mode, output: "", changed: false, why: "", wordsBefore: 0, wordsAfter: 0, diff: [], protectedSpans: [] };
  }
  const before = markProtected(baseline);
  // Merge consecutive protected tokens into readable spans for the "kept as written" chips.
  const protectedSpans: string[] = [];
  let span = "";
  for (const t of before) {
    if (t.protected) {
      span = span ? span + " " + (t.prefix + t.text + t.tail) : t.prefix + t.text + t.tail;
    } else if (span) {
      protectedSpans.push(span.replace(/[.,;:!?]+$/, ""));
      span = "";
    }
  }
  if (span) protectedSpans.push(span.replace(/[.,;:!?]+$/, ""));

  const { tokens: after, whys } = applyRules(mode, before);
  const output = joinTokens(after);
  const changed = output !== trimmed && output.trim().length > 0;
  if (!changed) {
    return {
      mode,
      output: trimmed,
      changed: false,
      why: "",
      wordsBefore,
      wordsAfter: wordsBefore,
      diff: [],
      protectedSpans: protectedSpans.filter(Boolean),
    };
  }
  return {
    mode,
    output,
    changed: true,
    why: whys.join("; "),
    wordsBefore,
    wordsAfter: countWords(output),
    diff: diffTokens(baseline, after),
    protectedSpans: protectedSpans.filter(Boolean),
  };
}
