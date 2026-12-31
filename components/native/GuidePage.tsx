import "@/app/pages.css";
import { Section, Points } from "@/components/Layout";
import { renderCopy, DocUpdated } from "@/components/native/renderCopy";
import content from "@/content/guide.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";

type SectionCopy = {
  id: string;
  title: string;
  lead?: string;
  body?: string;
  items?: { title?: string; text?: string }[];
};

function stripMd(text: string) {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");
}

function sectionChildren(s: SectionCopy) {
  const children: React.ReactNode[] = [];
  if (s.body) children.push(<p key="body">{renderCopy(s.body)}</p>);
  if (s.items?.length)
    children.push(
      <Points
        key="items"
        items={s.items.map((it: { title?: string; text?: string; body?: string }) => ({
          ...it,
          title: it.title ? stripMd(it.title) : it.title,
          text: it.body ?? it.text,
        }))}
      />,
    );
  return children;
}

/** The guide: the depth the home page moved here — rules, modes, limits, fixes. */
export function GuidePage() {
  const sections = content.sections as SectionCopy[];
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/guide/" />
      <main id="main" className="doc-main">
        <header className="doc-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
            <DocUpdated date={(content as { lastUpdated?: string }).lastUpdated} />
          </div>
        </header>
        <div className="doc-band">
          <div className="doc-wrap doc-col doc-col-wide">
            {sections.map((s, index) => (
              <Section
                key={s.id}
                id={s.id}
                title={s.title}
                lead={s.lead ? stripMd(s.lead) : undefined}
                band={index % 3 === 1}
              >
                {sectionChildren(s)}
              </Section>
            ))}
            <p>
              Ready to try it? <a href="/#tool">Open the sentence rewriter</a> — it runs in your browser and nothing is
              uploaded. A rewrite that changed your meaning goes to the <a href="/support/">support page</a>. Looking for a
              ChatGPT-style check? See <a href="/sentence-checker-chatgpt/">what this sentence checker does and where ChatGPT differs</a>.
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} currentPath="/guide/" />
    </>
  );
}
