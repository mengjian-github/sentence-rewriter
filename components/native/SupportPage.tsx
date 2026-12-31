import "@/app/pages.css";
import { renderCopy, DocUpdated } from "@/components/native/renderCopy";
import content from "@/content/support.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocBody, type DocSectionData } from "@/components/native/DocBody";

const sections = content.sections as DocSectionData[];
const faq = ((content as { faq?: unknown }).faq ?? []) as { question: string; answer: string }[];

/** Support: help sections on the left with a contact card that stays in view on the right. */
export function SupportPage() {
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="doc-main">
        <header className="doc-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
            <DocUpdated date={(content as { lastUpdated?: string }).lastUpdated} />
          </div>
        </header>
        <div className="doc-band">
          <div className="doc-wrap support-grid">
            <div className="doc-col doc-col-wide">
              {sections.map((s) => (
                <section key={s.id} id={s.id} className="doc-sec" aria-labelledby={`${s.id}-title`}>
                  <h2 id={`${s.id}-title`}>{s.title}</h2>
                  <DocBody section={s} />
                </section>
              ))}
              {faq.length ? (
                <div className="doc-faq">
                  <h2>Common questions</h2>
                  <div className="doc-faq-list">
                    {faq.map((q, i) => (
                      <details key={i} className="doc-faq-item">
                        <summary>{q.question}</summary>
                        <p>{q.answer}</p>
                      </details>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <aside className="support-aside" aria-labelledby="support-contact-title">
              <h2 id="support-contact-title">Still stuck?</h2>
              <p>Send the sentence you are working on and what you expected to see. A person reads every message.</p>
              <a className="doc-btn" href="/contact/">Contact support</a>
              <a className="doc-btn doc-btn-quiet" href="/#tool">Open the sentence rewriter</a>
              <a className="doc-btn doc-btn-quiet" href="/sentence-checker-chatgpt/">
                ChatGPT-style sentence check
              </a>
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
