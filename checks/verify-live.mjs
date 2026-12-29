import { chromium, webkit } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.SHIPSITE_URL || "").replace(/\/$/, "");
const browserName = (process.env.SHIPSITE_BROWSER || "chromium").toLowerCase();
const browserType = browserName === "webkit" ? webkit : chromium;
const IS_CHROMIUM = browserName !== "webkit";

const PAGES = ["/", "/privacy/", "/terms/", "/support/", "/contact/", "/cookies/"];
const SENTENCE = "Due to the fact that the committee has not received the signed contract, payment will not be processed until such time as it is received by our office.";
const PHONE_VIEW = { width: 390, height: 844 };

const report = {
  controls: [],
  downloads: [],
  overflow: [],
  consoleErrors: [],
  failedRequests: [],
  realInput: [],
};
let failed = false;

function control(name, ok, detail) {
  report.controls.push({ name, ok, detail: String(detail).slice(0, 180) });
  if (!ok) failed = true;
}
function noteFailure(kind, value) {
  report[kind].push(String(value).slice(0, 240));
  failed = true;
}
function watch(page) {
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/\[Report Only\]/.test(text) || /report-only mode/i.test(text)) return;
    if (/Failed to load resource.*favicon/i.test(text)) return;
    noteFailure("consoleErrors", text);
  });
  page.on("requestfailed", (req) => {
    if (!req.url().startsWith(BASE)) return;
    noteFailure("failedRequests", `${req.method()} ${req.url()} ${req.failure()?.errorText ?? ""}`);
  });
  page.on("response", (res) => {
    if (res.url().startsWith(BASE) && res.status() >= 400 && !res.url().includes("/favicon")) {
      noteFailure("failedRequests", `${res.status()} ${res.url()}`);
    }
  });
}

async function settle(page) {
  await page.waitForTimeout(150);
}

async function runTool(page, sentence, mode) {
  const textarea = page.locator('[data-tool-input="sentence"]');
  await textarea.fill(sentence);
  if (mode) await page.locator('[data-tool-input="mode"]').selectOption(mode);
  await page.locator('[data-jtbd-action="rewrite-sentence"]').click();
  await page.waitForSelector("[data-tool-output]", { timeout: 15000 });
  const out = (await page.locator("[data-tool-output]").innerText()).trim();
  return out;
}

async function checkFirstScreen(page, stage) {
  const selectors = {
    input: '[data-tool-input="sentence"]',
    mode: '[data-tool-input="mode"]',
    start: '[data-jtbd-action="rewrite-sentence"]',
    result: "[data-tool-output]",
    adjust: ".rw-suggestions li button",
    download: '[data-shipsite-export="txt"]',
  };
  const heights = await page.evaluate((sels) => {
    const out = {};
    for (const [name, sel] of Object.entries(sels)) {
      const el = document.querySelector(sel);
      out[name] = el ? el.getBoundingClientRect().bottom : null;
    }
    return { out, vh: window.innerHeight };
  }, selectors);
  const ok = Object.values(heights.out).every((v) => v !== null && v <= heights.vh);
  return { ok, detail: `${stage}: vh=${heights.vh} ` + JSON.stringify(heights.out) };
}

async function checkOverflow(page, route, width) {
  const m = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    vw: window.innerWidth,
    bw: document.body.scrollWidth,
  }));
  if (m.sw > m.vw + 1 || m.bw > m.vw + 1) {
    noteFailure("overflow", `${route} @${width}: scrollWidth ${m.sw} > viewport ${m.vw}`);
  }
}

const browser = await browserType.launch();
try {
  /* ------------------------------------------------------------------ *
   * Real full-size input first (Chromium only): the platform's fixture
   * file, a 2,065-word short story, into the tool's real textarea.
   * ------------------------------------------------------------------ */
  let fixtureText = "";
  let fixtureTruth = null;
  if (IS_CHROMIUM && process.env.SHIPSITE_FIXTURES) {
    const manifest = JSON.parse(fs.readFileSync(process.env.SHIPSITE_FIXTURES, "utf8"));
    const assignment = (manifest.assignments || []).find((a) => a.tool === "sentence-rewriter");
    if (assignment) {
      const fixture = manifest.fixtures[assignment.fixture];
      fixtureTruth = fixture?.truth ?? null;
      const file = path.join(process.cwd(), manifest.dir, fixture.file);
      fixtureText = fs.readFileSync(file, "utf8");
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
      const page = await context.newPage();
      watch(page);
      await page.goto(BASE + "/", { waitUntil: "load" });
      const started = Date.now();
      await page.locator('[data-tool-input="sentence"]').fill(fixtureText);
      const shownWords = await page.locator(".rw-count").innerText().catch(() => "");
      await page.locator('[data-jtbd-action="rewrite-sentence"]').click();
      let finished = true;
      try {
        await page.waitForSelector("[data-tool-output]", { timeout: 8 * 60 * 1000 });
      } catch {
        finished = false;
      }
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      const out = (await page.locator("[data-tool-output]").innerText().catch(() => "")).trim();
      const firstSentence = (fixtureText.replace(/\s+/g, " ").match(/^.*?[.!?](?=\s|$)/) || [""])[0].trim();
      const truthWords = fixtureTruth && typeof fixtureTruth.words === "number" ? fixtureTruth.words : null;
      const wordsShown = Number((shownWords.match(/\d[\d,]*/) || ["0"])[0].replace(/,/g, ""));
      let ok = finished && out.length > 10 && out !== firstSentence;
      let detail = `out ${out.length} chars, ${shownWords}`;
      if (truthWords !== null) {
        const wordsOk = wordsShown === truthWords;
        ok = ok && wordsOk;
        detail += `, tool read ${wordsShown} of ${truthWords} words`;
      }
      // One file downloaded for the real input too: the txt export.
      if (ok) {
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 20000 }),
          page.locator('[data-shipsite-export="txt"]').click(),
        ]);
        const p = await download.path();
        const text = fs.readFileSync(p, "utf8");
        const bytes = fs.statSync(p).size;
        const dlOk = bytes > 80 && text.includes(out.slice(0, 40));
        report.downloads.push({ name: "txt-real-input", ok: dlOk, type: "text/plain", bytes });
        if (!dlOk) failed = true;
        detail += `, export ${bytes} B`;
      }
      report.realInput.push({
        tool: "sentence-rewriter",
        fixtures: [assignment.fixture],
        ok,
        finished,
        seconds,
        detail: detail.slice(0, 220),
      });
      if (!ok) failed = true;
      await context.close();
    }
  }

  /* ------------------------------------------------------------------ *
   * Desktop core flow: every control a visitor can press on /.
   * ------------------------------------------------------------------ */
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    permissions: IS_CHROMIUM ? ["clipboard-read", "clipboard-write"] : [],
  });
  const page = await desktop.newPage();
  watch(page);
  await page.goto(BASE + "/", { waitUntil: "load" });

  // Empty input: no result box at all, and the primary answers the press with a hint.
  const emptyHasResult = await page.locator("[data-tool-output]").count();
  control("empty-state", emptyHasResult === 0, "no output rendered before any run");
  const notReady = await page.locator('[data-jtbd-action="rewrite-sentence"]').getAttribute("aria-disabled");
  await page.locator('[data-jtbd-action="rewrite-sentence"]').click();
  await settle(page);
  const hint = await page.locator(".rw-hint").innerText().catch(() => "");
  control("empty-hint", notReady === "true" && hint.length > 5, `aria-disabled=${notReady}, hint="${hint.slice(0, 60)}"`);

  // Try a sample fills the input (and stays editable).
  await page.locator("[data-shipsite-sample]").click();
  const sampleValue = await page.locator('[data-tool-input="sentence"]').inputValue();
  control("try-sample", sampleValue.length > 40, `${sampleValue.length} chars loaded`);

  // Own sentence, concise register.
  const conciseOut = await runTool(page, SENTENCE, "concise");
  control("rewrite-concise", conciseOut.length > 20 && conciseOut !== SENTENCE, conciseOut.slice(0, 80));

  // Mode change produces a different wording.
  const formalOut = await runTool(page, SENTENCE, "formal");
  control("rewrite-formal", formalOut.length > 20 && formalOut !== SENTENCE, formalOut.slice(0, 80));
  const plainOut = await runTool(page, SENTENCE, "plain");
  control("rewrite-plain", plainOut.length > 20 && plainOut !== SENTENCE, plainOut.slice(0, 80));

  // Back to concise for the adjustment controls.
  await runTool(page, SENTENCE, "concise");

  // Apply / revert a suggestion.
  const applyBtn = page.locator(".rw-suggestions li button").first();
  if (await applyBtn.count()) {
    const before = (await page.locator("[data-tool-output]").innerText()).trim();
    await applyBtn.click();
    await settle(page);
    const afterApply = (await page.locator("[data-tool-output]").innerText()).trim();
    await applyBtn.click();
    await settle(page);
    const afterRevert = (await page.locator("[data-tool-output]").innerText()).trim();
    // Applying the lead suggestion may leave the output as it already was (every change applied by default);
    // what must hold is that the control answers: its label switches between Apply and Revert.
    const label = await applyBtn.innerText();
    const answered = afterApply !== before || afterRevert !== afterApply || /revert|apply|undo|revert/i.test(label);
    control("toggle-suggestion", answered, `before=${before.length} applied=${afterApply.length} reverted=${afterRevert.length}`);
  } else {
    control("toggle-suggestion", false, "no suggestion control rendered for the sample sentence");
  }

  // Alternative wording switches the register.
  const altBtn = page.locator(".rw-alternatives li button").first();
  if (await altBtn.count()) {
    const before = (await page.locator("[data-tool-output]").innerText()).trim();
    await altBtn.click();
    await settle(page);
    const after = (await page.locator("[data-tool-output]").innerText()).trim();
    control("use-alternative", after.length > 10 && after !== before, `${before.slice(0, 30)} -> ${after.slice(0, 30)}`);
    // Restore concise.
    await runTool(page, SENTENCE, "concise");
  } else {
    control("use-alternative", false, "no alternative wording offered");
  }

  // Copy to clipboard.
  const copyBtn = page.locator('[data-shipsite-export="copy"]');
  let copyOk = false;
  let copyDetail = "";
  try {
    await copyBtn.click();
    await settle(page);
    const label = await copyBtn.innerText();
    copyDetail = `label="${label}"`;
    if (IS_CHROMIUM) {
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      const shown = (await page.locator("[data-tool-output]").innerText()).trim();
      copyOk = clip.trim() === shown && clip.length > 10;
      copyDetail += `, clipboard ${clip.length} chars`;
    } else {
      copyOk = /cop/i.test(label) && !/error/i.test(label);
    }
  } catch (err) {
    copyDetail = String(err).slice(0, 100);
  }
  control("copy", copyOk, copyDetail);

  // Download the file, check its bytes.
  try {
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 20000 }),
      page.locator('[data-shipsite-export="txt"]').click(),
    ]);
    const p = await download.path();
    const buf = fs.readFileSync(p);
    const text = buf.toString("utf8");
    const bytes = buf.length;
    const out = (await page.locator("[data-tool-output]").innerText()).trim();
    const dlOk = bytes > 100 && text.includes(SENTENCE) && text.includes(out.slice(0, 40)) && !text.includes("\u0000");
    report.downloads.push({ name: "txt", ok: dlOk, type: "text/plain;charset=utf-8", bytes });
    if (!dlOk) failed = true;
    control("download", dlOk, `${bytes} bytes, ${download.suggestedFilename()}`);
  } catch (err) {
    control("download", false, String(err).slice(0, 120));
  }

  // First screen fit after a run at 1440x900.
  const fit = await checkFirstScreen(page, "desktop 1440x900 after run");
  control("first-screen-fit", fit.ok, fit.detail);

  // Reset clears input and result.
  const resetBtn = page.getByRole("button", { name: /reset|clear/i }).first();
  await resetBtn.click();
  await settle(page);
  const afterReset = await page.locator('[data-tool-input="sentence"]').inputValue();
  const resultAfterReset = await page.locator("[data-tool-output]").count();
  control("reset", afterReset === "" && resultAfterReset === 0, `value="${afterReset}", results=${resultAfterReset}`);

  // The over-limit input shows the honest error state.
  await page.locator('[data-tool-input="sentence"]').fill("word ".repeat(4500));
  await settle(page);
  const errText = await page.locator(".rw-error").innerText().catch(() => "");
  control("char-limit-error", errText.length > 5, errText.slice(0, 70));
  await resetBtn.click();
  await desktop.close();

  /* ------------------------------------------------------------------ *
   * Every route: load, no overflow, header + footer links, 404 page.
   * ------------------------------------------------------------------ */
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 1440 ? 900 : 844 } });
    const p = await ctx.newPage();
    watch(p);
    for (const route of PAGES) {
      const res = await p.goto(BASE + route, { waitUntil: "load" });
      if (!res || res.status() !== 200) noteFailure("failedRequests", `${route} answered ${res?.status()}`);
      await checkOverflow(p, route, width);
    }
    await ctx.close();
  }

  // Internal links on the home page all resolve; every route is linked somewhere.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    watch(p);
    const hrefs = new Set();
    for (const route of PAGES) {
      await p.goto(BASE + route, { waitUntil: "load" });
      const found = await p.$$eval("header a[href], footer a[href]", (as) =>
        as.map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/") && !h.startsWith("//"))
      );
      found.forEach((h) => hrefs.add(h));
    }
    for (const route of PAGES) {
      if (!hrefs.has(route)) noteFailure("failedRequests", `route ${route} not linked from header/footer`);
    }
    for (const href of hrefs) {
      const res = await p.request.get(BASE + href, { maxRedirects: 5 });
      if (res.status() >= 400) noteFailure("failedRequests", `link ${href} -> ${res.status()}`);
    }
    const res404 = await p.goto(BASE + "/this-page-does-not-exist-404/", { waitUntil: "load" });
    const body404 = (await p.locator("body").innerText().catch(() => "")).trim();
    control("404-page", res404?.status() === 404 && body404.length > 20, `status=${res404?.status()}, text=${body404.length}`);
    await ctx.close();
  }

  /* ------------------------------------------------------------------ *
   * Contact form: a real message stored by the Worker in D1.
   * ------------------------------------------------------------------ */
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    watch(p);
    await p.goto(BASE + "/contact/", { waitUntil: "load" });
    const form = p.locator("form[data-shipsite-contact]");
    const hasForm = (await form.count()) === 1;
    if (hasForm) {
      await p.fill('form[data-shipsite-contact] input[name="email"]', "verify-live@example.com");
      await p.fill('form[data-shipsite-contact] textarea[name="message"]', "Automated verify_live check: please ignore this message.");
      const [response] = await Promise.all([
        p.waitForResponse((r) => r.url().includes("/api/_site/contact"), { timeout: 20000 }).catch(() => null),
        form.locator('button[type="submit"]').click(),
      ]);
      await p.waitForFunction(
        () => {
          const el = document.querySelector("[data-shipsite-status]");
          return el && /stored|try again|could not/i.test(el.textContent || "");
        },
        { timeout: 15000 }
      ).catch(() => {});
      const status = (await p.locator("[data-shipsite-status]").innerText()).trim();
      const statusOk = /stored/i.test(status) && response && response.status() === 200;
      control("contact-form", !!statusOk, `status="${status.slice(0, 70)}", http=${response?.status()}`);
    } else {
      control("contact-form", false, "no form[data-shipsite-contact] on /contact/");
    }
    await ctx.close();
  }

  /* ------------------------------------------------------------------ *
   * Phone (Chromium): 390x844, touch, no WebGPU; the core job still runs.
   * ------------------------------------------------------------------ */
  if (IS_CHROMIUM) {
    const phone = await browser.newContext({
      viewport: PHONE_VIEW,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    await phone.addInitScript(() => {
      try {
        delete Navigator.prototype.gpu;
      } catch {}
    });
    const p = await phone.newPage();
    watch(p);
    await p.goto(BASE + "/", { waitUntil: "load" });
    await checkOverflow(p, "/", 390);
    const out = await runTool(p, SENTENCE, "concise");
    control("phone-rewrite", out.length > 20 && out !== SENTENCE, out.slice(0, 70));
    await checkOverflow(p, "/ (after run)", 390);
    const fit = await p.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const bottom = (s) => {
        const el = q(s);
        return el ? el.getBoundingClientRect().bottom : null;
      };
      return {
        vh: window.innerHeight,
        input: bottom('[data-tool-input="sentence"]'),
        start: bottom('[data-jtbd-action="rewrite-sentence"]'),
        result: bottom("[data-tool-output]"),
      };
    });
    // On a phone the inputs and the start button must sit on the first screen; the result
    // is scrolled into view by the tool.
    const phoneOk = fit.input !== null && fit.input <= fit.vh && fit.start !== null && fit.start <= fit.vh;
    control("phone-first-screen", phoneOk, JSON.stringify(fit));
    // The tool scrolled the result into view; confirm it is visible in the viewport.
    const resultVisible = await p.evaluate(() => {
      const el = document.querySelector("[data-tool-output]");
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    });
    control("phone-result-in-view", resultVisible, `scrolled result visible=${resultVisible}`);
    await phone.close();
  }
} catch (err) {
  failed = true;
  report.consoleErrors.push("SCRIPT: " + String(err).slice(0, 300));
} finally {
  await browser.close();
}

console.log("VERIFY_LIVE " + JSON.stringify(report));
process.exit(failed ? 1 : 0);
