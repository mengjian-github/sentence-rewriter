import "@/app/pages.css";
import { renderCopy } from "@/components/native/renderCopy";
import content from "@/content/contact.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocBody, type DocSectionData } from "@/components/native/DocBody";
import { ContactForm } from "@/components/native/ContactForm";
import { DocUpdated } from "@/components/native/renderCopy";

const sections = content.sections as DocSectionData[];
const faq = ((content as { faq?: unknown }).faq ?? []) as { question: string; answer: string }[];

/** Contact: the message form is the first screen's protagonist, with the site's reply terms beside it. */
export function ContactPage() {
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="doc-main">
        <header className="doc-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
          </div>
        </header>
        <div className="doc-band">
          <div className="doc-wrap">
            <DocUpdated date={(content as { lastUpdated?: string }).lastUpdated} />
            <div className="contact-grid">
              <div className="contact-card">
                <h2>Send a message</h2>
                <p>Tell us what happened, the sentence you were rewriting, and what you expected instead.</p>
                <ContactForm formTitle="Your message" />
              </div>
              <div className="contact-side">
                {sections.map((s) => (
                  <section key={s.id} id={s.id} className="doc-sec" aria-labelledby={`${s.id}-title`}>
                    <h2 id={`${s.id}-title`}>{s.title}</h2>
                    <DocBody section={s} />
                  </section>
                ))}
              </div>
            </div>
            {faq.length ? (
              <div className="doc-faq">
                <h2>Common questions</h2>
                <div className="doc-faq-list">
                  {faq.map((q, i) => (
                    <details key={i} className="doc-faq-item">
                      <summary>{q.question}</summary>
                      <p>{renderCopy(q.answer)}</p>
                    </details>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="doc-cta-row">
              <a className="doc-btn" href="/#tool">Open the sentence rewriter</a>
              <a className="doc-btn doc-btn-quiet" href="/support/">Visit support</a>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
