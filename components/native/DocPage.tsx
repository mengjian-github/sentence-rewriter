import { Section, Points, Faq, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { SiteConfig } from "@/lib/site-config";
import type { ReactNode } from "react";

export type DocSection = {
  id: string;
  title: string;
  lead?: string;
  body?: string;
  items?: { title?: string; text?: string }[];
};

export type DocContent = {
  h1: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: DocSection[];
  faq?: { question: string; answer: string }[];
};

/**
 * An inner page's body: the page's own h1 and lead, then its approved sections in the copy's
 * order, its FAQ, and one closing action back to the tool. The look is the site's system; the
 * page itself carries no invented copy.
 */
export function DocPage({
  path,
  config,
  content,
  extra,
  toolVerb,
}: {
  path: string;
  config: SiteConfig;
  content: DocContent;
  /** A page-specific block rendered inside the named section (the contact form, a tool link). */
  extra?: { afterSection?: string; node: ReactNode };
  /** The closing action's words, when the page's ctas do not already name them. */
  toolVerb?: string;
}) {
  const primary = content.ctas?.find((c) => c.primary) ?? content.ctas?.[0];
  const closingLabel = toolVerb ?? primary?.label ?? "Rewrite your sentence";
  const sections = content.sections;
  const lastSection = sections[sections.length - 1];
  return (
    <>
      <SiteHeader config={config} currentPath={path} />
      <main id="main">
        <div className="ss-container">
          <header className="doc-hero">
            <h1>{content.h1}</h1>
            {content.heroText ? <p className="doc-lede">{content.heroText}</p> : null}
          </header>
        </div>
        {sections.map((section, index) => (
          <Section
            key={section.id}
            id={section.id}
            title={section.title}
            lead={section.lead}
            band={index % 2 === 1}
          >
            {extra?.afterSection === section.id ? extra.node : null}
            {section.body ? <p>{section.body}</p> : null}
            {section.items?.length ? <Points items={section.items} /> : null}
          </Section>
        ))}
        {content.faq?.length ? (
          <Section id="faq" title="Questions">
            <Faq items={content.faq} />
          </Section>
        ) : null}
        {lastSection?.id !== "closing" ? (
          <Closing
            id="closing"
            title={closingLabel}
            line={content.heroText}
            action={
              <a className="ss-primary ss-closing-link" href="/#rewrite">
                {closingLabel}
              </a>
            }
          />
        ) : null}
      </main>
      <SiteFooter config={config} currentPath={path} />
    </>
  );
}
