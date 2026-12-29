"use client";

import { usePathname } from "next/navigation";
import { Header, Footer } from "@/components/Layout";
import type { SiteConfig } from "@/lib/site-config";

/** The skip link sits before the header and lands on the page's one <main id="main">. */
function SkipLink() {
  return (
    <a className="ss-skip" href="#main">
      Skip to content
    </a>
  );
}

/** The site's header row: brand mark left, the nav grouped next to it, account area at the right end. */
export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const pathname = usePathname();
  const path = currentPath ?? pathname;
  const brand = (
    <a className="ss-brand" href="/" aria-label={(config.brandName || config.title) + " home"}>
      {config.brandLogo ? (
        <img className="brand-logo" src={config.brandLogo} alt="" width={32} height={32} />
      ) : null}
      <span className="ss-brand-name">{config.brandName || config.title}</span>
    </a>
  );
  const links = config.nav.map((item) => (
    <a key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined}>
      {item.label}
    </a>
  ));
  return (
    <>
      <SkipLink />
      <Header brand={brand} links={links} />
    </>
  );
}

/** The footer: one column per group from config.footerGroups, then the small print. */
export function SiteFooter({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const pathname = usePathname();
  const path = currentPath ?? pathname;
  const name = config.brandName || config.title;
  return (
    <Footer
      smallprint={
        <>
          {config.footerNote ? <p>{config.footerNote}</p> : null}
          <p className="ss-footer-fine">
            © {new Date().getFullYear()} {name} ·{" "}
            <a href="https://shipsite.ai" target="_blank" rel="noopener noreferrer">Made with ShipSite</a>
          </p>
        </>
      }
    >
      {(config.footerGroups ?? []).map((group) => (
        <nav key={group.title} className="ss-footer-group" aria-label={group.title}>
          <h2 className="ss-footer-title">{group.title}</h2>
          <ul>
            {group.links.map((link) => (
              <li key={link.href}>
                <a href={link.href} aria-current={path === link.href ? "page" : undefined}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </Footer>
  );
}
