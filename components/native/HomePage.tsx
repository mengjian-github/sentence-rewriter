import { HeroTool, Section, Points, Closing, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { RewriterTool } from "@/components/native/RewriterTool";
import { rewrite, type Mode } from "@/lib/rewriter";
import { renderCopy, DocUpdated } from "@/components/native/renderCopy";
import { uiStringsFor } from "@/lib/ui-strings";
import { imageDerivatives } from "@/lib/images";
import home from "@/content/home.json";

type SectionCopy = {
  id: string;
  title: string;
  lead?: string;
  body?: string;
  items?: { title?: string; text?: string }[];
  steps?: { title?: string; text?: string; body?: string }[];
};

function stripMd(text: string) {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");
}

const DIFF_SAMPLE = "Due to the fact that we have not received the signed documents, payment will not be processed until such time as they are received by our office.";
const REGISTERS: { key: Mode; label: string }[] = [
  { key: "concise", label: "Concise" },
  { key: "plain", label: "Plain" },
  { key: "formal", label: "Formal" },
];

/** The tool's own output for one sentence, rendered at build time: a table visitors can check against the live tool. */
function HowFigure() {
  const spans = [...new Set(REGISTERS.flatMap((r) => rewrite(DIFF_SAMPLE, r.key).protectedSpans))];
  return (
    <figure className="how-figure">
      <figcaption>One sentence in, three registers out — the same rewrite every time</figcaption>
      <table>
        <thead>
          <tr>
            <th scope="col">Register</th>
            <th scope="col">Output for the sample sentence</th>
          </tr>
        </thead>
        <tbody>
          {REGISTERS.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td>{rewrite(DIFF_SAMPLE, r.key).output.trim()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {spans.length ? (
        <div className="how-figure-protected">
          <p className="how-figure-label">Kept as written in every register:</p>
          <div className="rw-chips">
            {spans.map((span, i) => (
              <code key={i} className="rw-chip">{span}</code>
            ))}
          </div>
        </div>
      ) : null}
    </figure>
  );
}

/** The planned protected-anchors figure, rendered with its responsive variants. */
function AnchorsFigure() {
  const d = imageDerivatives("/images/protected-anchors.png");
  return (
    <figure className="how-figure">
      <picture>
        {(d?.sources ?? []).map((src) => (
          <source key={src.type} type={src.type} srcSet={src.srcSet} />
        ))}
        <img
          src="/images/protected-anchors.png"
          width={d?.width ?? 1200}
          height={d?.height ?? 420}
          alt="A sentence with names, dates, numbers and quoted text highlighted — the parts the rewriter keeps exactly as written"
          loading="lazy"
        />
      </picture>
      <figcaption>Highlighted: what the rewriter never touches — names, dates, numbers and quoted text stay exactly as written.</figcaption>
    </figure>
  );
}

function sectionChildren(s: SectionCopy) {
  const children: React.ReactNode[] = [];
  if (s.body) children.push(<p key="body">{renderCopy(s.body)}</p>);
  if (s.items?.length) children.push(<Points key="items" items={s.items.map((it: { title?: string; text?: string; body?: string }) => ({ ...it, title: it.title ? stripMd(it.title) : it.title, text: it.body ?? it.text }))} />);
  if (s.id === "protected-text") children.push(<AnchorsFigure key="anchors" />);
  return children;
}

export function HomePage() {
  const t = uiStringsFor("en");
  const sections = (home.sections as SectionCopy[]).filter((s) => s.id !== "tool");
  const tool = (home.sections as SectionCopy[]).find((s) => s.id === "tool");
  const closing = sections.find((s) => s.id === "closing");
  const rest = sections.filter((s) => s.id !== "closing");
  const faq = (home.faq as { question: string; answer: string }[]) ?? [];
  const cta = home.ctas?.find((c: { primary?: boolean }) => c.primary) ?? home.ctas?.[0];
  const examples = tool?.steps?.length ? (
    <ul className="rw-steps">
      {tool.steps.map((step, index) => (
        <li key={index}>
          {step.title ? <strong>{step.title}</strong> : null}
          {(step.body ?? step.text) ? <span>{step.body ?? step.text}</span> : null}
        </li>
      ))}
    </ul>
  ) : undefined;

  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/" />
      <main id="main">
        <HeroTool id="tool" title={home.h1 ?? home.title} intro={home.heroText} examples={examples}>
          <RewriterTool id="rewrite-tool" t={t} />
        </HeroTool>

        {rest.map((s, index) => (
          <Section
            key={s.id}
            id={s.id}
            title={s.title}
            lead={s.lead ? stripMd(s.lead) : undefined}
            band={index % 3 === 1}
          >
            {sectionChildren(s)}
            {s.id === "how-it-works-summary" ? <HowFigure /> : null}
          </Section>
        ))}

        <Section id="guide-link" title="How it decides" lead="Rules, modes, limits and fixes for odd results — the full detail in one guide.">
          <p>
            Read the <a href="/guide/">guide to how the rewriter works</a> — what it protects, how each mode differs
            and what to do when a result reads wrong — or send the sentence to the <a href="/support/">support page</a>.
            For tighter writing, see <a href="/guide/">how to shorten a sentence</a>. Looking for a sentence checker
            ChatGPT can stand in for? See{" "}
            <a href="/sentence-checker-chatgpt/">what this sentence checker does and where ChatGPT differs</a>.
          </p>
        </Section>

        {faq.length ? (
          <Section id="faq" title={faqHeading(faq)}>
            <Faq items={faq.map((f) => ({ question: stripMd(f.question), answer: stripMd(f.answer) }))} />
          </Section>
        ) : null}

        <DocUpdated date={(home as { lastUpdated?: string }).lastUpdated} />

        <Closing
          id={closing?.id ?? "closing"}
          title={closing?.title ?? "Try your own sentence"}
          line={closing?.body ?? closing?.lead}
          action={
            <a className="ss-primary ss-closing-link" href="#tool">
              {cta?.label ?? "Rewrite your sentence"}
            </a>
          }
        />
      </main>
      <SiteFooter config={siteConfig} currentPath="/" />
    </>
  );
}

function faqHeading(faq: { question: string }[]) {
  return "Questions about rewriting";
}
