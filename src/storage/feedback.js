/* The Feedback button (Scott, 2026-12-15) - the rules both sides share.
 *
 * Pure, so the sheet's counter and the server's check can never disagree about what
 * fits. The server is the one that matters; the sheet only saves a pointless trip.
 */

export const FEEDBACK_MAX = 500;
export const FEEDBACK_TOPICS = [
  { id: "game", label: "Game issue" },
  { id: "general", label: "General" },
];
/* No more than this many from one person in an hour - plenty for a real tester, and a
 * ceiling on a stuck button or a script. */
export const FEEDBACK_PER_HOUR = 10;

const LABEL_MAX = 40;
const label = (v) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, LABEL_MAX);
  return s || null;
};

/**
 * Check a note before it is saved.
 * @returns {{row: object} | {error: string}}
 */
export function cleanFeedback({ topic, body, screen, weekLabel, device } = {}) {
  if (!FEEDBACK_TOPICS.some((t) => t.id === topic)) return { error: "Pick a topic." };
  const text = String(body ?? "").trim();
  if (!text) return { error: "Write something first." };
  if (text.length > FEEDBACK_MAX) return { error: "That is over " + FEEDBACK_MAX + " characters." };
  return {
    row: {
      topic,
      body: text,
      screen: label(screen),
      week_label: label(weekLabel),
      device: device === "phone" || device === "computer" ? device : null,
    },
  };
}

/** The topic's words for a screen: "Game issue". */
export const topicLabel = (id) => FEEDBACK_TOPICS.find((t) => t.id === id)?.label ?? "General";
