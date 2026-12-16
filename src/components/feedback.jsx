/* The Feedback button (Scott, 2026-12-15) - for opening the Weekly to public testers.
 *
 * A small "Feedback" button at the bottom of the HOMEPAGE, for anyone signed in, under
 * Log Out's row. It does NOT float, and it is not inside a league for now (Scott,
 * 2026-12-15, after trying both). It opens a sheet: a topic (Game issue / General), up to 500 characters,
 * and Send. The league, the week, the screen and phone-or-computer go with it, so a
 * short note is enough to find the problem. It lands in the admin console's Feedback
 * tab (server/feedback.js).
 *
 * Wording is Scott's, round 2 of the mockups: no name, no promise that every note is
 * read, and no promise of a reply.
 */

import { useEffect, useRef, useState } from "react";
import { FEEDBACK_MAX, FEEDBACK_TOPICS, cleanFeedback } from "../storage/feedback.js";

const PLACEHOLDER = {
  game: "What happened, and where?",
  general: "What would you like us to know?",
};

/** Phone or computer, as far as the browser can tell. */
export function deviceKind() {
  if (typeof window === "undefined") return null;
  const coarse = window.matchMedia?.("(pointer: coarse)")?.matches;
  return coarse || window.innerWidth < 700 ? "phone" : "computer";
}

/**
 * @param {object} p
 * @param {object} p.store
 * @param {object} p.where  { leagueId, screen, weekLabel } - what goes with the note
 */
export function FeedbackButton({ store, where = {} }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="pp-feedback-foot">
        <button type="button" className="pp-feedback-btn" onClick={() => setOpen(true)}>Feedback</button>
      </div>
      {open ? <FeedbackSheet store={store} where={where} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function FeedbackSheet({ store, where = {}, onClose }) {
  const [topic, setTopic] = useState("game");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const ready = !!body.trim() && !busy;
  const send = async (e) => {
    e.preventDefault();
    const note = { topic, body, screen: where.screen, weekLabel: where.weekLabel, device: deviceKind(), leagueId: where.leagueId ?? null };
    const checked = cleanFeedback(note);
    if (checked.error) { setError(checked.error); return; }
    setBusy(true);
    setError(null);
    const r = await store.sendFeedback?.(note);
    setBusy(false);
    if (r?.ok) setSent(true);
    else setError(r?.message || r?.error || "That did not send - try again.");
  };

  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card pp-feedback" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Send feedback">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        {sent ? (
          <div className="pp-feedback-done">
            <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>
            <h2 className="pp-h2" style={{ margin: 0 }}>Thank you</h2>
            <p className="pp-sub" style={{ margin: 0 }}>Your feedback has been sent.</p>
            <button type="button" className="pp-btn pp-btn-ghost" onClick={onClose}>Back to the game</button>
          </div>
        ) : (
          <form onSubmit={send}>
            <h2 className="pp-h2" style={{ marginBottom: 8 }}>Send feedback</h2>
            <p className="pp-sub" style={{ marginTop: 0 }}>
              Tell us about a problem with the game, or anything else on your mind. It helps us make Pigskin Poker better.
            </p>
            <div className="pp-label">Topic</div>
            <div className="pp-feedback-topics" role="radiogroup" aria-label="Topic">
              {FEEDBACK_TOPICS.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={topic === t.id}
                  className={"pp-feedback-topic" + (topic === t.id ? " active" : "")}
                  onClick={() => setTopic(t.id)}>{t.label}</button>
              ))}
            </div>
            <label className="pp-label" htmlFor="pp-feedback-body">Your feedback</label>
            <textarea id="pp-feedback-body" ref={box} className="pp-textarea pp-feedback-body" rows={6}
              maxLength={FEEDBACK_MAX} value={body} placeholder={PLACEHOLDER[topic]}
              onChange={(e) => { setBody(e.target.value); setError(null); }} />
            <div className="pp-feedback-count" style={{ marginBottom: 14 }}>{body.length} / {FEEDBACK_MAX}</div>
            {error ? <div className="pp-hint-bad" role="alert" style={{ marginBottom: 10 }}>{error}</div> : null}
            <button type="submit" className="pp-btn pp-btn-gold pp-btn-block" disabled={!ready} style={{ minHeight: 48, fontSize: 16 }}>
              {busy ? "Sending..." : "Send feedback"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
