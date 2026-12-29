"use client";

import { useState } from "react";

/**
 * The contact form: posts to the site's own Worker, which stores the message in D1 and
 * answers whether it was kept. The status line is the contract's <p data-shipsite-status>.
 */
export function ContactForm({ formTitle = "Write to us" }: { formTitle?: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [status, setStatus] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (state === "sending") return;
    setState("sending");
    setStatus("Sending your message…");
    const data = new FormData(form);
    const body = {
      name: String(data.get("name") ?? ""),
      email: String(data.get("email") ?? ""),
      subject: String(data.get("subject") ?? ""),
      message: String(data.get("message") ?? ""),
    };
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const answer = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.ok && answer.ok) {
        setState("sent");
        setStatus("Your message was stored. We read every message and reply by email.");
        form.reset();
      } else {
        setState("error");
        setStatus(
          answer.error === "rate_limited"
            ? "Too many messages from this visit just now. Please try again later."
            : "Your message could not be stored. Please try again in a moment."
        );
      }
    } catch {
      setState("error");
      setStatus("Your message could not be sent. Check your connection and try again.");
    }
  }

  return (
    <form className="contact-form" data-shipsite-contact onSubmit={onSubmit}>
      <h2>{formTitle}</h2>
      <div className="contact-field">
        <label htmlFor="contact-name">Name (optional)</label>
        <input id="contact-name" name="name" type="text" autoComplete="name" />
      </div>
      <div className="contact-field">
        <label htmlFor="contact-email">Your email</label>
        <input id="contact-email" name="email" type="email" required autoComplete="email" />
      </div>
      <div className="contact-field">
        <label htmlFor="contact-subject">Subject (optional)</label>
        <input id="contact-subject" name="subject" type="text" />
      </div>
      <div className="contact-field">
        <label htmlFor="contact-message">Message</label>
        <textarea id="contact-message" name="message" rows={6} required />
      </div>
      <button className="ss-primary contact-submit" type="submit" disabled={state === "sending"} aria-busy={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send message"}
      </button>
      <p className="contact-status" data-shipsite-status role="status" aria-live="polite">
        {status}
      </p>
    </form>
  );
}
