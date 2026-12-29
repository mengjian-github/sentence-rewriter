import "@/app/pages.css";
import { renderCopy } from "@/components/native/renderCopy";
import content from "@/content/cookies.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocBody, type DocSectionData } from "@/components/native/DocBody";
import { DocUpdated } from "@/components/native/renderCopy";

const sections = content.sections as DocSectionData[];

/** Cookie Policy: a short policy page set on a centered narrow column with its two statements side by side on desktop. */
export function CookiesPage() {
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="doc-main">
        <header className="doc-plain-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
          </div>
        </header>
        <div className="doc-band">
          <div className="doc-wrap">
            <div className="doc-col cookies-col">
              <DocUpdated date={(content as { lastUpdated?: string }).lastUpdated} />
              {sections.map((s) => (
                <section key={s.id} id={s.id} className="doc-sec" aria-labelledby={`${s.id}-title`}>
                  <h2 id={`${s.id}-title`}>{s.title}</h2>
                  <DocBody section={s} />
                </section>
              ))}
              <div className="doc-cta-row">
                <a className="doc-btn" href="/#tool">Open the sentence rewriter</a>
                <a className="doc-btn doc-btn-quiet" href="/privacy/">Read the privacy policy</a>
              </div>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
