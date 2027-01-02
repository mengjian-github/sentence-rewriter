import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import { Section } from "@/components/Layout";
import { renderCopy } from "@/components/native/renderCopy";
import checkerContent from "@/content/sentence-checker.json";
import { siteConfig } from "@/lib/site-config";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";

import { HomePage } from "./HomePage";
import { GuidePage } from "./GuidePage";
import { ChatGptPage } from "./ChatGptPage";
import { ContactPage } from "./ContactPage";
import { CookiesPage } from "./CookiesPage";
import { PrivacyPage } from "./PrivacyPage";
import { SupportPage } from "./SupportPage";
import { TermsPage } from "./TermsPage";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

type CheckerSection = {
  id: string;
  title: string;
  body?: string;
};

/**
 * The sentence checker page: explains the free, local, deterministic check in
 * content/sentence-checker.json and hands visitors to the rewriter tool on
 * the hub. No engine is embedded here; the check itself runs on the home
 * page's bench (lib/rewriter.ts, same local deterministic engine).
 */
export function SentenceCheckerPage() {
  const content = checkerContent as {
    h1: string;
    heroText: string;
    ctas?: { label: string; href: string; primary?: boolean }[];
    sections: CheckerSection[];
    faq?: { question: string; answer: string }[];
  };
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/sentence-checker/" />
      <main id="main" className="doc-main">
        <header className="doc-hero">
          <div className="doc-wrap">
            <h1>{content.h1}</h1>
            {content.heroText ? <p>{renderCopy(content.heroText)}</p> : null}
            {content.ctas?.length ? (
              <p>
                {content.ctas.map((cta, index) => (
                  <span key={cta.href + String(index)}>
                    {index > 0 ? " " : null}
                    <a href={cta.href}>{cta.label}</a>
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        </header>
        <div className="doc-band">
          <div className="doc-wrap doc-col doc-col-wide">
            {content.sections.map((s, index) => (
              <Section
                key={s.id}
                id={s.id}
                title={s.title}
                band={index % 3 === 1}
              >
                {s.body
                  ? s.body.split("\n\n").map((para, pIndex) => <p key={pIndex}>{renderCopy(para)}</p>)
                  : null}
              </Section>
            ))}
            {content.faq?.length ? (
              <Section id="checker-faq" title="Questions about this sentence checker" band>
                {content.faq.map((entry) => (
                  <div key={entry.question}>
                    <h3>{entry.question}</h3>
                    <p>{renderCopy(entry.answer)}</p>
                  </div>
                ))}
              </Section>
            ) : null}
          </div>
        </div>
      </main>
      <SiteFooter config={siteConfig} currentPath="/sentence-checker/" />
    </>
  );
}

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/guide/": GuidePage,
  "/sentence-checker/": SentenceCheckerPage,
  "/sentence-checker-chatgpt/": ChatGptPage,
  "/contact/": ContactPage,
  "/cookies/": CookiesPage,
  "/privacy/": PrivacyPage,
  "/support/": SupportPage,
  "/terms/": TermsPage,
};
