/*
 * "Tuesday, Sep 22" for a start week's deal, in the league's own time zone, from the
 * dealsAt map seasonStartOptions returns (Scott, 2026-12-20: a date reads plainer than
 * "6am that Tuesday"). Null when the date is not known - the screens then say less.
 */
export function dealDay(dealsAt, week, tz, { short = false } = {}) {
  const iso = dealsAt && week != null ? dealsAt[week] : null;
  if (!iso) return null;
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return null;
  const opts = { weekday: short ? "short" : "long", month: "short", day: "numeric" };
  try {
    return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: tz || undefined }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-US", opts).format(at);
  }
}
