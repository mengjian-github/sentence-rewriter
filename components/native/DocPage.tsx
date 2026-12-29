import { Section, Points, Faq, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { SiteConfig } from "@/lib/site-config";
import { DocBody, type DocSectionData } from "@/components/native/DocBody";
import { renderCopy } from "@/components/native/renderCopy";

export type DocExtra = { afterSection: string; node: React.ReactNode };

type DocContent = {
  h1: string;
  title?: string;
  description?: string;
  heroText?: string;
  ctas?: { label: string; href: string; primary?: boolean }[];
  sections: DocSectionData[];
  faq?: { question: string; answer: string }[];
};

/** Shared shell for the legal / support pages: hero, sections in copy order, FAQ, closing. */
export function DocPage({
  content,
  config,
  path,
  extra,
  toolVerb,
}: {
  content: DocContent;
  config: SiteConfig;
  path: string;
  extra?: DocExtra;
  toolVerb?: string;
}) {
  const primary = content.ctas?.find((c) => c.primary) ?? content.ctas?.[0];
  const closingLabel = toolVerb ?? primary?.label ?? "Rewrite your sentence";
  const lastSection = content.sections[content.sections.length - 1];
  return (
    <>
      <SiteHeader config={config} currentPath={path} />
      <main id="main">
        <article>
          <div className="ss-container">
            <header className="doc-hero">
              <h1>{content.h1}</h1>
              {content.heroText ? <p className="doc-lede">{renderCopy(content.heroText)}</p> : null}
            </header>
          </div>
          {content.sections.map((section) => (
            <Section
              key={section.id}
              id={section.id}
              title={section.title}
              band={section.id === lastSection.id}
            >
              {extra?.afterSection === section.id ? extra.node : null}
              {section.lead ? <p className="doc-sec-lead">{renderCopy(section.lead)}</p> : null}
              <DocBody section={section} />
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
              line={primary?.label ? undefined : undefined}
              action={
                <a className="ss-primary ss-closing-link" href="/#tool">
                  {closingLabel}
                </a>
              }
            />
          ) : null}
        </article>
      </main>
      <SiteFooter config={config} currentPath={path} />
    </>
  );
}
