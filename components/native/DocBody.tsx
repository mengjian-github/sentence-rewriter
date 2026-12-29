import type { ReactNode } from "react";
import { renderCopy } from "@/components/native/renderCopy";

export type DocItem = string | { title?: string; text?: string; body?: string; label?: string; href?: string };
export type DocStep = string | { title?: string; text?: string; body?: string };
export type DocTable = { columns?: string[]; headers?: string[]; rows?: (string | string[])[]; caption?: string };
export type DocLink = { label?: string; text?: string; href?: string; url?: string };
export type DocSectionData = {
  id: string;
  title?: string;
  body?: string | string[];
  lead?: string;
  items?: DocItem[];
  steps?: DocStep[];
  table?: DocTable;
  note?: string;
  links?: DocLink[];
  [k: string]: unknown;
};

function asParagraphs(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  return value.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}

function itemText(item: DocItem): { title?: string; text?: string } {
  if (typeof item === "string") return { text: item };
  return { title: item.title ?? item.label ?? undefined, text: item.text ?? item.body ?? undefined };
}

/** Renders the approved copy fields of one content section: body, items, steps, table, note, links. */
export function DocBody({ section }: { section: DocSectionData }) {
  const nodes: ReactNode[] = [];
  const paragraphs = asParagraphs(section.body);
  paragraphs.forEach((p, i) => nodes.push(<p key={`p${i}`}>{renderCopy(p)}</p>));
  if (section.note) nodes.push(<p key="note" className="doc-note">{renderCopy(section.note)}</p>);
  if (section.items?.length) {
    nodes.push(
      <ul key="items" className="doc-list">
        {section.items.map((item, i) => {
          const { title, text } = itemText(item);
          return (
            <li key={i}>
              {title ? <strong>{renderCopy(title)}</strong> : null}
              {title && text ? ": " : null}
              {text ? <span>{renderCopy(text)}</span> : null}
            </li>
          );
        })}
      </ul>,
    );
  }
  if (section.steps?.length) {
    nodes.push(
      <ol key="steps" className="doc-steps">
        {section.steps.map((step, i) => {
          const { title, text } = typeof step === "string" ? { text: step } : { title: step.title, text: step.text ?? step.body };
          return (
            <li key={i}>
              {title ? <strong>{renderCopy(title)}</strong> : null}
              {title && text ? ": " : null}
              {text ? <span>{renderCopy(text)}</span> : null}
            </li>
          );
        })}
      </ol>,
    );
  }
  if (section.table) {
    const cols = section.table.columns ?? section.table.headers ?? [];
    const rows = Array.isArray(section.table.rows) ? section.table.rows : [];
    nodes.push(
      <div key="table" className="ss-scroll doc-table-wrap">
        <table className="doc-table">
          {section.table.caption ? <caption>{section.table.caption}</caption> : null}
          {cols.length ? (
            <thead>
              <tr>{cols.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
            </thead>
          ) : null}
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {(Array.isArray(row) ? row : [row]).map((cell, c) => <td key={c}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  }
  if (section.links?.length) {
    nodes.push(
      <ul key="links" className="doc-links">
        {section.links.map((link, i) => {
          const href = link.href ?? link.url ?? "#";
            return (
              <li key={i}>
                <a href={href}>{link.label ?? link.text ?? href}</a>
              </li>
            );
        })}
      </ul>,
    );
  }
  return <div className="doc-body">{nodes}</div>;
}
