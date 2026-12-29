import "@/app/pages.css";
import { renderCopy, DocUpdated } from "@/components/native/renderCopy";
import content from "@/content/privacy.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { DocBody, type DocSectionData } from "@/components/native/DocBody";

const sections = content.sections as DocSectionData[];

/** Privacy Policy: a scannable legal page with a sticky section index beside the reading column. */
export function PrivacyPage() {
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
          <div className="doc-wrap doc-layout">
            <nav className="doc-toc" aria-label="Sections">
              <p className="doc-toc-title">On this page</p>
              <ul>
                {sections.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.title}</a>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="doc-col">
              {sections.map((s) => (
                <section key={s.id} id={s.id} className="doc-sec" aria-labelledby={`${s.id}-title`}>
                  <h2 id={`${s.id}-title`}>{s.title}</h2>
                  <DocBody section={s} />
                </section>
              ))}
              {(content.ctas ?? []).length ? (
                <div className="doc-cta-row">
                  {(content.ctas as { label: string; href: string; primary?: boolean }[]).map((cta) => (
                    <a key={cta.href} className={cta.primary ? "doc-btn" : "doc-btn doc-btn-quiet"} href={cta.href}>
                      {cta.label}
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <section className="doc-back" aria-labelledby="back-to-tool">
          <div className="doc-wrap doc-back-inner">
            <div>
              <h2 id="back-to-tool">Rewrite a sentence</h2>
              <p>Nothing you type leaves your browser. Open the rewriter and check the wording.</p>
            </div>
            <a className="doc-btn" href="/#tool">Open the sentence rewriter</a>
          </div>
        </section>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
