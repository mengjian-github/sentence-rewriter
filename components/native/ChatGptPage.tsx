import "@/app/pages.css";
import { Section, Points, Faq } from "@/components/Layout";
import { renderCopy, DocUpdated } from "@/components/native/renderCopy";
import { RewriterTool } from "@/components/native/RewriterTool";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/sentence-checker-chatgpt.json";
import { siteConfig, type Route } from "@/lib/site-config";

type NativeRouteProps = { route?: Route };

type SectionCopy = {
  id: string;
  title: string;
  lead?: string;
  body?: string;
  items?: { title?: string; text?: string; body?: string }[];
};

function stripMd(text: string) {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");
}

function sectionChildren(s: SectionCopy, children: React.ReactNode[]) {
  const nodes: React.ReactNode[] = [];
  if (s.body) nodes.push(<p key="body">{renderCopy(s.body)}</p>);
  if (s.id === "worked-example") {
    nodes.push(
      <div key="tool" className="doc-tool">
        <RewriterTool id="chatgpt-check" t={uiStringsFor("en")} />
      </div>,
    );
  }
  if (s.items?.length) {
    nodes.push(
      <Points
        key="items"
        items={s.items.map((it) => ({
          title: it.title ? stripMd(it.title) : it.title,
          text: it.body ?? it.text,
        }))}
      />,
    );
  }
  if (s.id === "check-now") nodes.push(...children);
  return nodes;
}

/** Tool-adjacent content page: the local rule check, its limits, and where ChatGPT differs. */
export function ChatGptPage({ route }: NativeRouteProps) {
  const sections = content.sections as SectionCopy[];
  const faq = ((content as { faq?: { question: string; answer: string }[] }).faq ?? []).map((f) => ({
    question: stripMd(f.question),
    answer: stripMd(f.answer),
  }));
  const updated =
    route?.lastModified ?? (content as { lastUpdated?: string }).lastUpdated;
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/sentence-checker-chatgpt/" />
      <main id="main" className="doc-main">
        <header className="doc-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
            <DocUpdated date={updated} />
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
                {sectionChildren(s, [
                  <p key="related">
                    For the full rule set and mode details, read the{" "}
                    <a href="/guide/">guide to how the rewriter works</a>. If a rewrite changed your meaning, send
                    the sentence to the <a href="/support/">support page</a>. For tighter writing, see{" "}
                    <a href="/guide/">how to shorten a sentence</a>.
                  </p>,
                ])}
              </Section>
            ))}
            {faq.length ? (
              <Section id="faq" title="Questions about checking a sentence here">
                <Faq items={faq} />
              </Section>
            ) : null}
            <p>
              Ready to check your own sentence? <a href="/#tool">Open the sentence rewriter</a> — it runs in your
              browser and nothing is uploaded. More detail on the rules is in the <a href="/guide/">guide</a>, and a
              person can help on the <a href="/support/">support page</a>.
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} currentPath="/sentence-checker-chatgpt/" />
    </>
  );
}
