import { HeroTool, Section, Points, Closing, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { RewriterTool } from "@/components/native/RewriterTool";
import { uiStringsFor } from "@/lib/ui-strings";
import home from "@/content/home.json";

type SectionCopy = {
  id: string;
  title: string;
  lead?: string;
  body?: string;
  items?: { title?: string; text?: string }[];
  steps?: { title?: string; text?: string }[];
};

function sectionChildren(s: SectionCopy) {
  const children = [];
  if (s.body) children.push(<p key="body">{s.body}</p>);
  if (s.items?.length) children.push(<Points key="items" items={s.items} />);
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
          {step.text ? <span>{step.text}</span> : null}
        </li>
      ))}
    </ul>
  ) : undefined;

  return (
    <>
      <SiteHeader path="/" />
      <main id="main">
        <HeroTool id="rewrite" title={home.h1 ?? home.title} intro={home.heroText} examples={examples}>
          <RewriterTool id="rewrite-tool" t={t} />
        </HeroTool>

        {rest.map((s, index) => (
          <Section
            key={s.id}
            id={s.id}
            title={s.title}
            lead={s.lead}
            band={index % 3 === 1}
          >
            {sectionChildren(s)}
          </Section>
        ))}

        {faq.length ? (
          <Section id="faq" title={faqHeading(faq)}>
            <Faq items={faq.map((f) => ({ question: f.question, answer: f.answer }))} />
          </Section>
        ) : null}

        <Closing
          id={closing?.id ?? "closing"}
          title={closing?.title ?? "Try your own sentence"}
          line={closing?.body ?? closing?.lead}
          action={
            <a className="ss-primary ss-closing-link" href="#rewrite">
              {cta?.label ?? "Rewrite your sentence"}
            </a>
          }
        />
      </main>
      <SiteFooter path="/" />
    </>
  );
}

function faqHeading(faq: { question: string }[]) {
  return "Questions about rewriting";
}
