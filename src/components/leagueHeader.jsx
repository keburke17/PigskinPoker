/* Pigskin Poker UI - the top of a league's screen (Scott, 2026-12-20).
 *
 * WHY IT LOOKS LIKE THIS. On a phone the old header was eight rows and close to half the
 * screen before the week began: the app's name, the league's name and badge, "COMMISSIONER
 * - TEAM NAME" with a Settings pill, a Home button, the week tracker, "Saved at", a
 * "Signed in as" bar holding the league dropdown, and two rows of tabs (OQ-8's finding).
 * Scott picked this shape from the mockup canvas "League header cleanup mockups" (board A3,
 * with A1's menu):
 *
 *   row 1  the crest and the league's name - tap it to change league - and your initials
 *   row 2  SEASON / WEEKLY and the week tracker
 *   row 3  every tab across the phone at once, an icon over each name, no sliding
 *
 * Everything that used to say who you are lives behind the initials: your name, team and
 * role, then My Profile, Settings (team name and colours), Home and Log Out - in that order,
 * his. Nothing is lost, it is one tap further away:
 *
 *   - "Saved at" is gone. A failed save still raises its red banner in App.jsx; a save that
 *     works needs no announcement.
 *   - The Admin tab rides in the menu for the two site admins, with its red count, and a red
 *     dot on the initials says there is something to look at. Eight tabs would not fit a
 *     phone, and it was never a league tab: it leaves the league for /admin.
 *
 * Colours are the scheme's variables only, so every colour scheme and Last Digit's cream
 * look carry it. The menus are buttons in plain sight, and Escape or a tap outside closes
 * them. */
import { useEffect, useState } from "react";
import { CP } from "../engine/index.js";

/* Each tab's icon, 20x20, drawn in currentColor. A key a tab does not list draws none. */
const TAB_ICONS = {
  week: "M4 5h12v11H4z M4 8.5h12 M7.5 3v3.5 M12.5 3v3.5",
  myteam: "M10 3l6 2.2v5c0 4-2.8 6.6-6 7.8-3.2-1.2-6-3.8-6-7.8v-5z",
  league: "M6 4h8v3a4 4 0 0 1-8 0z M10 11v3 M7 17h6 M6 5H3.5c0 2 1 3 2.7 3.3 M14 5h2.5c0 2-1 3-2.7 3.3",
  rosters: "M4 5h12 M4 10h12 M4 15h12",
  chat: "M4 5h12v8H9l-3.5 3v-3H4z",
  rules: "M5 3h8l3 3v11H5z M8 9h6 M8 12h6 M8 15h4",
  commish: "M3 8l3.5 2.5L10 5l3.5 5.5L17 8l-1.5 8h-11z",
  board: "M4 4h5v5H4z M11 4h5v5h-5z M4 11h5v5H4z M11 11h5v5h-5z",
  schedule: "M4 5h12v11H4z M4 8.5h12 M7 11.5h2 M11 11.5h2 M7 14h2",
};

function Icon({ d, size = 20 }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const MENU_ICONS = {
  profile: "M10 3.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4z M3.8 17c.8-3.2 3.3-5 6.2-5s5.4 1.8 6.2 5",
  settings: "M10 7.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 1 0 0-5.2z M10 2.5v2.2 M10 15.3v2.2 M2.5 10h2.2 M15.3 10h2.2 M4.7 4.7l1.6 1.6 M13.7 13.7l1.6 1.6 M4.7 15.3l1.6-1.6 M13.7 6.3l1.6-1.6",
  home: "M3 9.5L10 4l7 5.5V16a1 1 0 0 1-1 1h-3.5v-4.5h-5V17H4a1 1 0 0 1-1-1z",
  admin: "M10 2.5l6 2.3v4.6c0 3.8-2.6 6.6-6 8.1-3.4-1.5-6-4.3-6-8.1V4.8z M7.5 10l1.8 1.8 3.4-3.6",
  logout: "M8 4H4.5v12H8 M12 6.5L15.5 10 12 13.5 M15.5 10H8",
};

/**
 * Every league you are in, by name, the current one ticked, then Home. Drawn for one
 * league too: Home is still somewhere to go. Exported for tests.
 */
export function LeagueMenu({ leagues = [], currentLeagueId = null, onSwitchLeague, onHome, onClose = null }) {
  return (
    <div className="pp-hdr-menu pp-hdr-menu-left" role="menu" aria-label="Your leagues">
      <div className="pp-hdr-menu-label">Your leagues</div>
      {leagues.map((l) => {
        const here = l.id === currentLeagueId;
        return (
          <button
            key={l.id}
            type="button"
            role="menuitem"
            className="pp-hdr-menu-item"
            aria-current={here ? "true" : undefined}
            onClick={() => (here ? onClose && onClose() : onSwitchLeague(l.id))}
          >
            <span className="pp-hdr-menu-text">
              {l.name}
              <small>{l.teamName || (l.role === "commissioner" ? "Commissioner" : "Manager")}</small>
            </span>
            {here ? <span className="pp-hdr-menu-tick" aria-label="You are here">{CP(0x2713)}</span> : null}
          </button>
        );
      })}
      <div className="pp-hdr-menu-rule" />
      <button type="button" role="menuitem" className="pp-hdr-menu-item pp-hdr-menu-accent" onClick={onHome}>
        All leagues on Home
      </button>
    </div>
  );
}

/** Behind the initials: who you are, then My Profile, Settings, Home, (Admin), Log Out. */
export function AccountMenu({ me, onProfile, onSettings, onHome, onLogout, adminCount = null, onAdmin = null }) {
  const item = (key, label, sub, onClick, extra = null) => (
    <button type="button" role="menuitem" className={"pp-hdr-menu-item" + (key === "logout" ? " pp-hdr-menu-quiet" : "")} onClick={onClick}>
      <span className="pp-hdr-menu-icon"><Icon d={MENU_ICONS[key]} /></span>
      <span className="pp-hdr-menu-text">{label}{sub ? <small>{sub}</small> : null}</span>
      {extra}
    </button>
  );
  return (
    <div className="pp-hdr-menu pp-hdr-menu-right" role="menu" aria-label="Your account">
      <div className="pp-hdr-me">
        <span className="pp-avatar" aria-hidden="true">{me.initials}</span>
        <span className="pp-hdr-me-lines">
          <strong>{me.name}</strong>
          {me.roleLine ? <span className="pp-hdr-me-role">{me.roleLine}</span> : null}
          {me.email ? <span className="pp-hdr-me-email">{me.email}</span> : null}
        </span>
      </div>
      {onProfile ? item("profile", "My Profile", "Name, favorite team, trophies", onProfile) : null}
      {item("settings", "Settings", "Team name and your colors", onSettings)}
      {item("home", "Home", "Back to all your leagues", onHome)}
      {onAdmin ? item("admin", "Admin Console", null, onAdmin, adminCount ? <span className="pp-admin-count">{adminCount}</span> : null) : null}
      {onLogout ? item("logout", "Log Out", null, onLogout) : null}
    </div>
  );
}

/** Every tab at once, an icon over each name, sharing the width equally. */
export function LeagueTabs({ tabs, active, onPick }) {
  return (
    <nav className="pp-tabs" style={{ gridTemplateColumns: "repeat(" + tabs.length + ", minmax(0, 1fr))" }}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          className={"pp-tab" + (active === t.key ? " active" : "")}
          aria-current={active === t.key ? "page" : undefined}
          onClick={() => onPick(t)}
        >
          <span className="pp-tab-icon">
            {TAB_ICONS[t.icon] ? <Icon d={TAB_ICONS[t.icon]} size={18} /> : null}
            {t.count ? <span className="pp-tab-count">{t.count}</span> : null}
          </span>
          <span className="pp-tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * The top of the screen. `crest` is the logo node, `badgeRow` the SEASON / WEEKLY line with
 * the tracker, `tabs` the nav entries ({ key, label, icon, count }).
 */
export function LeagueHeader({
  leagueName, crest, badgeRow = null, below = null,
  leagues, currentLeagueId, onSwitchLeague, onHome,
  me, onProfile, onSettings, onLogout, adminCount = 0, onAdmin = null,
  tabs, activeTab, onPickTab,
}) {
  const [open, setOpen] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const then = (fn) => (...args) => { setOpen(null); if (fn) fn(...args); };
  return (
    <div className="pp-hdr">
      <div className="pp-hdr-top">
        <button
          type="button"
          className="pp-hdr-league"
          aria-haspopup="menu"
          aria-expanded={open === "leagues"}
          aria-label={"Change league - you are in " + leagueName}
          onClick={() => setOpen(open === "leagues" ? null : "leagues")}
        >
          {crest}
          <span className="pp-hdr-league-name">{leagueName}</span>
          <svg className="pp-hdr-chevron" viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false">
            <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          className="pp-hdr-avatar"
          aria-haspopup="menu"
          aria-expanded={open === "account"}
          aria-label={"Your account: profile, settings, home" + (adminCount ? " - " + adminCount + " admin items waiting" : "")}
          onClick={() => setOpen(open === "account" ? null : "account")}
        >
          {me.initials}
          {onAdmin && adminCount ? <span className="pp-hdr-avatar-dot" aria-hidden="true" /> : null}
        </button>
      </div>
      {badgeRow}
      {below}
      {tabs && tabs.length ? <LeagueTabs tabs={tabs} active={activeTab} onPick={then(onPickTab)} /> : null}
      {open ? <button type="button" className="pp-hdr-scrim" aria-label="Close menu" onClick={() => setOpen(null)} /> : null}
      {open === "leagues" ? (
        <LeagueMenu leagues={leagues} currentLeagueId={currentLeagueId} onSwitchLeague={then(onSwitchLeague)} onHome={then(onHome)} onClose={() => setOpen(null)} />
      ) : null}
      {open === "account" ? (
        <AccountMenu
          me={me}
          onProfile={onProfile ? then(onProfile) : null}
          onSettings={then(onSettings)}
          onHome={then(onHome)}
          onLogout={onLogout ? then(onLogout) : null}
          adminCount={adminCount}
          onAdmin={onAdmin ? then(onAdmin) : null}
        />
      ) : null}
    </div>
  );
}
