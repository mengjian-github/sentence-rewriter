import type { ReactNode } from "react";

/**
 * Renders approved copy as inline React: markdown links [text](href) and bold
 * **text** become elements, so no raw markdown leaks into the page. Approved
 * copy only — never parse untrusted input.
 */
export function renderCopy(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<a key={key++} href={m[2]}>{m[1]}</a>);
    else if (m[3]) parts.push(<strong key={key++}>{m[3]}</strong>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length === 1 && typeof parts[0] === "string" ? parts[0] : parts;
}

/** A visible "Last updated" marker bound to a real date in the page's content file. */
export function DocUpdated({ date }: { date?: string }) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <p className="doc-updated">
      Last updated: <time dateTime={date}>{label}</time>
    </p>
  );
}
