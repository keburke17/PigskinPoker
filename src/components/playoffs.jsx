/* The playoffs on screen (Scott, mockup rounds of 2026-12-14): the banner under the league
 * name, the pop-up that says the playoffs have started, League -> Playoffs with who is
 * still alive and who is playing for what place, the champion on the Week tab, and the
 * final standings with every team's season write-up.
 *
 * ALL OF IT READS. The groups, totals and places come from `playoffPicture`
 * (src/engine/playoffStandings.js), which works them out from the saved scores; the
 * write-ups from `seasonWriteUps` (src/recap/season.js). Nothing here decides who moves on.
 *
 * NEVER "SEED" ON SCREEN (Scott, 2026-12-14): once the playoffs start, where a team
 * finished only got it in. The screens say "finished 3rd in the regular season".
 */

import {
  ARROW,
  ICON,
  periodScoreRows,
  placeWord,
  playoffLadder,
  playoffPicture,
  playoffPreview,
  playoffWeekSpan,
  rankPlayoffRound,
  roundPoints,
  seasonOrder,
} from "../engine/index.js";
import { seasonWriteUps } from "../recap/season.js";
import { EmptyState } from "./atoms.jsx";
import { OwnerName } from "./profile.jsx";

export function TrophyIcon({ size = 18, stroke = 1.8 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3M7 6H4v2a3 3 0 0 0 3 3" />
    </svg>
  );
}

const nameOf = (state, id) => ((state.teams || []).find((t) => t.id === id) || {}).name || "";

/** The NFL week a playoff round plays, when the league set a start week. */
export function roundNflWeek(state, n) {
  const start = Number(state.playoffConfig && state.playoffConfig.startNflWeek);
  return Number.isFinite(start) && start > 0 ? start + n - 1 : null;
}

const roundName = (state, n) => {
  const wk = roundNflWeek(state, n);
  return "Round " + n + (wk ? " - Week " + wk : "");
};

/* "top 4 move on", or for the last round "top score wins it all". */
const cutWords = (nextSize) => (nextSize <= 1 ? "Top score wins it all" : "Top " + nextSize + " move on");

/* ------------------------------------------------------------------------ */
/*  The banner, under the league name on every tab                           */
/* ------------------------------------------------------------------------ */

/** From the first playoff week until the league starts next season (Scott, 2026-12-14). */
export function PlayoffBanner({ state }) {
  const cfg = state.playoffConfig;
  if (!cfg || !cfg.started) return null;
  if (cfg.completed) {
    const year = (state._meta && state._meta.seasonYear) || "";
    return (
      <div className="pp-po-banner pp-po-banner-champ">
        <TrophyIcon />
        <b>{year ? year + " " : ""}Champion</b>
        <span>{nameOf(state, cfg.champion) || "Crowned"}</span>
      </div>
    );
  }
  const alive = (cfg.activeTeamIds || []).length;
  const rounds = Math.max(1, playoffLadder(state).length - 1);
  return (
    <div className="pp-po-banner">
      <TrophyIcon />
      <b>Playoffs</b>
      <span>Round {(cfg.currentRoundIndex || 0) + 1} of {rounds} - {alive} team{alive === 1 ? "" : "s"} alive</span>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  The pop-up, once, when a league's playoffs start                         */
/* ------------------------------------------------------------------------ */

/** Pop-up A, the one Scott picked: the playoffs at a glance. */
export function PlayoffIntro({ state, team, onClose, onRules }) {
  const cfg = state.playoffConfig || {};
  const ladder = playoffLadder(state);
  const pic = playoffPicture(state, { live: false });
  const size = ladder[0];
  const span = playoffWeekSpan(cfg.startNflWeek, ladder);
  const order = seasonOrder(state);
  const mine = team && pic ? pic.byTeam[team.id] : null;
  const finished = team ? order.indexOf(team.id) + 1 : 0;
  const wk = roundNflWeek(state, (cfg.currentRoundIndex || 0) + 1);
  const steps = ladder.slice(0, -1).join(" " + ARROW + " ") + " " + ARROW + " Champion";

  let status = null;
  if (mine && finished) {
    if (cfg.activeTeamIds && cfg.activeTeamIds.includes(team.id)) {
      status = <>You&apos;re in - you finished <b>{placeWord(finished)}</b> in the regular season.</>;
    } else {
      const group = pic.groups.find((g) => g.teams.some((x) => x.teamId === team.id));
      status = <>You finished <b>{placeWord(finished)}</b> - you&apos;re playing for {group ? placeWord(group.from) + " - " + placeWord(group.to) : "final place"}.</>;
    }
  }

  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card pp-po-intro" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="The playoffs start now">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        <div className="pp-po-intro-trophy"><TrophyIcon size={44} stroke={1.5} /></div>
        {wk ? <div className="pp-eyebrow pp-po-intro-week">Week {wk}</div> : null}
        <h2 className="pp-po-intro-title">The Playoffs Start Now</h2>
        {status ? <p className="pp-po-intro-status">{status}</p> : null}
        <ul className="pp-po-intro-list">
          <li>The top <b>{size}</b> made it. From here only your <b>fantasy score</b> counts.</li>
          <li>The top scores move on each week: <b>{steps}</b>{span ? <> over Weeks {span.firstWeek} - {span.lastWeek}</> : null}.</li>
          <li><b>Everyone still gets a roster</b> every week and plays for final place.</li>
          <li><b>One-way steals:</b> playoff teams can steal from anyone; everyone else only from each other.</li>
          <li>A stat correction before <b>Thursday 3am</b> can still change who moves on.</li>
        </ul>
        <div className="pp-overlay-actions">
          <button type="button" className="pp-btn" onClick={() => { onClose(); if (onRules) onRules(); }}>Playoff rules</button>
          <button type="button" className="pp-btn pp-btn-gold" onClick={onClose}>Got it</button>
        </div>
        <p className="pp-po-intro-foot">Shown once. The rules stay under Rules - Playoffs.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  League -> Playoffs                                                        */
/* ------------------------------------------------------------------------ */

function TeamRow({ x, myTeam, score, sub, dim }) {
  const me = myTeam && myTeam.id === x.teamId;
  return (
    <div className={"pp-po-row" + (me ? " pp-po-row-me" : "") + (dim ? " pp-po-row-dim" : "")}>
      <span className="pp-po-seed" title={"Finished " + placeWord(x.seasonPlace) + " in the regular season"}>{x.seasonPlace}</span>
      <span className="pp-po-name">
        {x.name}{me ? <span className="pp-po-you">YOU</span> : null}
        <OwnerName teamId={x.teamId} />
        {sub ? <small>{sub}</small> : null}
      </span>
      <span className="pp-po-score">{score == null ? "-" : roundPoints(score)}</span>
    </div>
  );
}

function groupTitle(g) {
  const range = placeWord(g.from) + (g.to > g.from ? " - " + placeWord(g.to) : "");
  if (g.kind === "missed") return "Missed the cut - playing for " + range;
  if (g.kind === "out") return "Out in Round " + g.round + " - playing for " + range;
  return range;
}

/** Earlier rounds, newest first: who moved on and on what score. */
function EarlierRounds({ state, upTo }) {
  const rounds = [];
  for (let n = upTo; n >= 1; n--) {
    const rows = (state.weeklyResults || [])
      .filter((r) => r.period && r.period.type === "playoff" && r.period.number === n)
      .sort((a, b) => a.rank - b.rank);
    if (rows.length) rounds.push({ n, rows });
  }
  if (!rounds.length) return null;
  const ladder = playoffLadder(state);
  return (
    <div className="pp-po-earlier">
      <div className="pp-eyebrow" style={{ margin: "14px 0 6px" }}>Earlier rounds</div>
      {rounds.map(({ n, rows }) => {
        const size = Math.min(ladder[n - 1] || 1, rows.length);
        const moved = ladder[n] || 1;
        const bracket = rows.filter((r) => r.rank <= size);
        return (
          <div key={n} className="pp-po-earlier-round">
            <b>{roundName(state, n)}</b>
            <span>
              {bracket.map((r, i) => (
                <span key={r.teamId} className={i < moved ? "pp-po-moved" : "pp-po-out"}>
                  {r.teamName} {roundPoints(r.rawScore)}{i < bracket.length - 1 ? ", " : ""}
                </span>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const pts = (n) => (n === 1 ? "1 point" : roundPoints(n) + " points");

/* ------------------------------------------------------------------------ */
/*  The preview, and the pieces it shares with the live screen (Scott, mockups D and F,  */
/*  2026-12-20): the green card at the top, and the 8 > 4 > 2 > 1 ladder.               */
/* ------------------------------------------------------------------------ */

function HeroCard({ title, sub, children }) {
  return (
    <div className="pp-pop-hero">
      <div className="pp-pop-hero-top">
        <TrophyIcon size={30} stroke={1.8} />
        <div>
          <div className="pp-pop-title">{title}</div>
          <div className="pp-pop-sub">{sub}</div>
        </div>
      </div>
      {children ? <div className="pp-pop-me">{children}</div> : null}
    </div>
  );
}

/** The ladder: each round's teams and week, then the champion. `current` lights a round. */
function RoundLadder({ ladder, startWeek, current = 0 }) {
  const rounds = Math.max(1, ladder.length - 1);
  const steps = [];
  for (let i = 0; i < rounds; i++) {
    const last = i === rounds - 1;
    const words = current
      ? i + 1 === current ? "now" : last ? "the final" : ""
      : last ? "the final" : "top " + ladder[i + 1] + " move on";
    const cls = "pp-pop-step" + (current ? (i + 1 === current ? " pp-pop-step-now" : " pp-pop-step-off") : "");
    steps.push(
      <div key={i} className={cls}>
        <b>{ladder[i]}</b>
        <span>{startWeek ? "Week " + (startWeek + i) : "Round " + (i + 1)}{words ? <><br />{words}</> : null}</span>
      </div>,
      <span key={"a" + i} className="pp-pop-arrow" aria-hidden="true">{ICON.caretRight}</span>
    );
  }
  steps.push(
    <div key="champ" className={"pp-pop-step" + (current ? " pp-pop-step-off" : "")}>
      <b>1</b>
      <span>Champion</span>
    </div>
  );
  return (
    <div>
      <div className="pp-po-label"><span>How it plays out</span></div>
      <div className="pp-pop-ladder">{steps}</div>
    </div>
  );
}

function previewStatus(p, me) {
  if (!me) return null;
  const place = placeWord(me.place);
  const nth = placeWord(p.bracketSize);
  if (me.clinched) return <><b>You&apos;re {place} - you&apos;ve clinched a playoff spot.</b></>;
  if (me.inNow) {
    return (
      <>
        <b>You&apos;re {place} - in, for now.</b>
        {me.toClinch ? <> {pts(me.toClinch).replace("point", "more standings point")} and you&apos;re in no matter what.</> : null}
      </>
    );
  }
  if (me.eliminated) {
    return <><b>You&apos;re {place} - out of the playoff race.</b> You&apos;ll still play every playoff week, for final place.</>;
  }
  if (me.back === 0) return <><b>You&apos;re {place} - level on points with {nth}.</b> The tiebreakers have you out for now.</>;
  return <><b>You&apos;re {place} - {pts(me.back)} behind {nth}.</b> The top {p.bracketSize} make it.</>;
}

function PreviewRow({ t, myTeam, sub }) {
  const me = myTeam && myTeam.id === t.teamId;
  const out = !t.inNow;
  return (
    <div className={"pp-po-row" + (me ? " pp-po-row-me" : "") + (out ? " pp-po-row-dim" : "")}>
      <span className="pp-po-seed">{t.place}</span>
      <span className="pp-po-name">
        {t.name}
        {me ? <span className="pp-po-you">YOU</span> : null}
        {t.clinched ? <span className="pp-pop-tag">CLINCHED</span> : null}
        {t.eliminated ? <span className="pp-pop-tag pp-pop-tag-out">ELIMINATED</span> : null}
        <OwnerName teamId={t.teamId} />
        {sub ? <small>{sub}</small> : null}
      </span>
      <span className="pp-po-score">{roundPoints(t.points)}</span>
    </div>
  );
}

/** League -> Playoffs before the bracket is filled in: mockup D. */
function PlayoffPreview({ state, myTeam, onRules, p }) {
  const me = myTeam ? p.teams.find((t) => t.teamId === myTeam.id) : null;
  const title =
    p.weeksLeft > 1 ? "Playoffs in " + p.weeksLeft + " weeks" : p.weeksLeft === 1 ? "Playoffs next week" : "The playoffs are next";
  const hot = p.hottest ? p.teams.find((t) => t.teamId === p.hottest.teamId) : null;
  const climb = p.climb ? p.teams.find((t) => t.teamId === p.climb.teamId) : null;
  return (
    <div>
      <HeroCard title={title} sub={"Week " + p.startNflWeek + " " + ICON.dot + " top " + p.bracketSize + " make it"}>
        {previewStatus(p, me)}
      </HeroCard>
      <RoundLadder ladder={p.ladder} startWeek={p.startNflWeek} />
      <div className="pp-po-label"><span>If it started today</span><span>Pts</span></div>
      {p.teams.map((t, i) => (
        <div key={t.teamId}>
          {i === p.bracketSize && i < p.teams.length ? <div className="pp-po-cut"><span>Playoff line</span></div> : null}
          <PreviewRow t={t} myTeam={myTeam} sub={t.back != null && !t.eliminated ? (t.back === 0 ? "level, out on tiebreakers" : roundPoints(t.back) + " back") : null} />
        </div>
      ))}
      {hot || climb ? (
        <div className="pp-pop-cards">
          {hot ? (
            <div className="pp-pop-card">
              <small>Hottest team</small>
              <b>{hot.name}</b>
              <span>{p.hottest.wins >= 2 ? "Won " + p.hottest.wins + " of the last 3 weeks" : pts(p.hottest.points).replace("point", "standings point") + " in the last 3 weeks"}</span>
            </div>
          ) : null}
          {climb ? (
            <div className="pp-pop-card">
              <small>Biggest climb</small>
              <b>{climb.name}</b>
              <span>{placeWord(p.climb.from)} to {placeWord(p.climb.to)} in three weeks</span>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="pp-po-note">
        Standings points decide who gets in. <b>Clinched</b> means in whatever happens in the weeks left;{" "}
        <b>eliminated</b> means {placeWord(p.bracketSize)} is out of reach. Once the playoffs start, only fantasy
        points count.
      </p>
      {onRules ? <button type="button" className="pp-linkbtn" onClick={onRules}>How the playoffs work {ICON.caretRight}</button> : null}
    </div>
  );
}

/** The line about you on the live screen: mockup F. */
function liveStatus(pic, alive, cut, myTeam) {
  const mine = myTeam ? pic.byTeam[myTeam.id] : null;
  if (!mine) return null;
  if (mine.kind !== "alive") {
    const g = pic.groups.find((x) => x.teams.some((t) => t.teamId === myTeam.id));
    const range = g ? placeWord(g.from) + " - " + placeWord(g.to) : "final place";
    return mine.kind === "missed"
      ? <><b>You missed the cut</b> - you&apos;re playing for {range}.</>
      : <><b>You&apos;re out of the title race</b> - playing for {range}.</>;
  }
  const list = alive ? alive.teams : [];
  const idx = list.findIndex((t) => t.teamId === myTeam.id);
  const score = (i) => (list[i] && list[i].weekScore != null ? list[i].weekScore : 0);
  if (!pic.roundDealt) {
    return <><b>You&apos;re in the playoffs.</b> Rosters aren&apos;t dealt yet - {cutWords(pic.nextSize).toLowerCase()}.</>;
  }
  if (pic.nextSize <= 1) {
    return idx === 0
      ? <><b>You&apos;re leading the final</b> by {pts(score(0) - score(1))}.</>
      : <><b>You&apos;re {pts(score(0) - score(idx))} behind</b> in the final.</>;
  }
  if (idx < cut) {
    return <><b>You&apos;re {placeWord(idx + 1)} this week - moving on, for now.</b> {pts(score(idx) - score(cut))} clear of {placeWord(cut + 1)}.</>;
  }
  return <><b>You&apos;re {placeWord(idx + 1)} this week</b> - {pts(score(cut - 1) - score(idx))} short of the top {cut}.</>;
}

export function PlayoffsPanel({ state, myTeam, onRules }) {
  const cfg = state.playoffConfig || {};
  if (!cfg.started) {
    const preview = playoffPreview(state);
    if (preview) return <PlayoffPreview state={state} myTeam={myTeam} onRules={onRules} p={preview} />;
    const ladder = playoffLadder(state);
    return cfg.startNflWeek != null ? (
      <EmptyState>
        The playoffs start in NFL Week {cfg.startNflWeek}: the top {ladder[0]} after the regular season make it.
      </EmptyState>
    ) : (
      <EmptyState>No playoff start week is set yet, so there are no playoffs.</EmptyState>
    );
  }
  const pic = playoffPicture(state);
  if (cfg.completed) {
    return (
      <div>
        <div className="pp-po-champline"><TrophyIcon /> Champion: <b>{nameOf(state, cfg.champion)}</b></div>
        <EarlierRounds state={state} upTo={pic.rounds} />
        {onRules ? <button type="button" className="pp-linkbtn" style={{ marginTop: 12 }} onClick={onRules}>How the playoffs work {ICON.caretRight}</button> : null}
      </div>
    );
  }
  const alive = pic.groups.find((g) => g.kind === "alive");
  const others = pic.groups.filter((g) => g.kind !== "alive");
  /* The dashed line where the top teams move on. None in the final round: the pill says
   * the top score wins it all. */
  const cut = pic.nextSize > 1 ? Math.min(pic.nextSize, alive ? alive.teams.length : 0) : 0;
  const status = !pic.roundDealt ? "Not dealt yet" : "In progress";
  const wk = roundNflWeek(state, pic.round);
  /* The score to beat: the last team above the line. "4.3 short" under each team below it. */
  const lineScore = pic.roundDealt && cut > 0 && alive && alive.teams[cut - 1] ? alive.teams[cut - 1].weekScore : null;
  const shortOf = (x, i) =>
    lineScore != null && i >= cut && x.weekScore != null ? roundPoints(Math.max(0, lineScore - x.weekScore)) + " short" : null;
  return (
    <div>
      <HeroCard
        title={"Round " + pic.round + (wk ? " " + ICON.dot + " Week " + wk : "")}
        sub={status + " " + ICON.dot + " " + (pic.nextSize <= 1 ? "top score wins it all" : "top " + pic.nextSize + " fantasy scores move on")}
      >
        {liveStatus(pic, alive, cut, myTeam)}
      </HeroCard>
      <RoundLadder ladder={playoffLadder(state)} startWeek={Number(cfg.startNflWeek) || 0} current={pic.round} />
      <div className="pp-po-label"><span>In the playoffs</span>{pic.roundDealt ? <span>This week</span> : null}</div>
      {alive
        ? alive.teams.map((x, i) => (
            <div key={x.teamId}>
              {i === cut && cut > 0 ? <div className="pp-po-cut"><span>{cutWords(pic.nextSize)}</span></div> : null}
              <TeamRow x={x} myTeam={myTeam} score={pic.roundDealt ? x.weekScore : null} sub={shortOf(x, i)} />
            </div>
          ))
        : null}
      {others.map((g) => (
        <div key={g.kind + g.round} className="pp-po-group">
          <div className="pp-po-label pp-po-label-dim">
            <span>{groupTitle(g)}</span>
            <span>Total</span>
          </div>
          {g.teams.map((x) => (
            <TeamRow key={x.teamId} x={x} myTeam={myTeam} score={x.total} dim />
          ))}
        </div>
      ))}
      <EarlierRounds state={state} upTo={pic.round - 1} />
      <p className="pp-po-note">
        The small number is where each team finished in the regular season. Only fantasy points count now: the
        playoff teams with the top scores move on, and everyone else plays for final place on their points
        added up. A group can&apos;t pass the one above it.
      </p>
      {onRules ? <button type="button" className="pp-linkbtn" onClick={onRules}>How the playoffs work {ICON.caretRight}</button> : null}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  The season over: the champion, and the final standings                   */
/* ------------------------------------------------------------------------ */

const KIND_WORDS = { final: "", out: "Out in Round ", missed: "Missed the cut" };

function finishWords(x) {
  if (x.kind === "final") return x.place === 1 ? "Champion" : x.place === 2 ? "Runner-up" : "Final round";
  if (x.kind === "out") return KIND_WORDS.out + x.outRound;
  return KIND_WORDS.missed;
}

/** League -> Final Standings, first once the champion is crowned. */
export function FinalStandingsPanel({ state, myTeam }) {
  const pic = playoffPicture(state);
  if (!pic || !pic.completed) return <EmptyState>The final standings appear here once the champion is crowned.</EmptyState>;
  const notes = seasonWriteUps(state) || {};
  const year = (state._meta && state._meta.seasonYear) || "";
  return (
    <div>
      <h3 className="pp-po-final-title">{year ? year + " " : ""}Final Standings</h3>
      <p className="pp-sub">How every team&apos;s season ended.</p>
      {pic.places.map((x) => {
        const me = myTeam && myTeam.id === x.teamId;
        const n = notes[x.teamId];
        return (
          <div key={x.teamId} className={"pp-po-final-row pp-po-final-" + (x.place <= 3 ? "p" + x.place : x.kind) + (me ? " pp-po-row-me" : "")}>
            <div className="pp-po-final-head">
              <span className="pp-po-final-place">{placeWord(x.place)}</span>
              <span className="pp-po-final-name">{x.name}{me ? <span className="pp-po-you">YOU</span> : null}<OwnerName teamId={x.teamId} /></span>
              <span className="pp-po-final-how">{finishWords(x)}</span>
            </div>
            {n ? <p className="pp-po-final-note"><b>{n.headline}</b> {n.text}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

/** The Week tab once the champion is crowned: the trophy, the podium, and your season. */
export function ChampionCard({ state, myTeam, onFinalStandings }) {
  const pic = playoffPicture(state);
  if (!pic || !pic.completed || !pic.places.length) return null;
  const year = (state._meta && state._meta.seasonYear) || "";
  const [first, second, third] = pic.places;
  const finalRows = (state.weeklyResults || [])
    .filter((r) => r.period && r.period.type === "playoff" && r.period.number === pic.round)
    .sort((a, b) => a.rank - b.rank);
  const wk = roundNflWeek(state, pic.round);
  return (
    <div>
      <div className="pp-card pp-po-champ">
        <div className="pp-po-champ-trophy"><TrophyIcon size={56} stroke={1.4} /></div>
        <div className="pp-eyebrow">{year ? year + " " : ""}Week to Week Champion</div>
        <h2 className="pp-po-champ-name">{first.name}</h2>
        <OwnerName teamId={first.teamId} />
        {finalRows.length >= 2 ? (
          <div className="pp-sub">
            {roundPoints(finalRows[0].rawScore)} to {roundPoints(finalRows[1].rawScore)} in the {wk ? "Week " + wk + " " : ""}championship
          </div>
        ) : null}
        <div className="pp-po-podium">
          {second ? <div className="pp-po-step pp-po-step-2"><b>2nd</b><span>{second.name}<OwnerName teamId={second.teamId} /></span></div> : <div />}
          <div className="pp-po-step pp-po-step-1"><b>1st</b><span>{first.name}<OwnerName teamId={first.teamId} /></span></div>
          {third ? <div className="pp-po-step pp-po-step-3"><b>3rd</b><span>{third.name}<OwnerName teamId={third.teamId} /></span></div> : <div />}
        </div>
      </div>
      <YourSeasonCard state={state} myTeam={myTeam} onFinalStandings={onFinalStandings} />
    </div>
  );
}

/** Your own season's write-up and numbers, once the champion is crowned. Week tab and My Team. */
export function YourSeasonCard({ state, myTeam, onFinalStandings }) {
  const pic = playoffPicture(state);
  if (!pic || !pic.completed) return null;
  const notes = seasonWriteUps(state) || {};
  const mine = myTeam ? notes[myTeam.id] : null;
  return (
    <>
      {mine ? (
        <div className="pp-card pp-po-mine">
          <div className="pp-eyebrow">Your season - {placeWord(mine.place)} of {pic.places.length}</div>
          <h3 className="pp-po-mine-head">{mine.headline}</h3>
          <p className="pp-po-mine-text">{mine.text}</p>
          <div className="pp-po-mine-stats">
            <div><b>{mine.weekWins}</b><span>week wins</span></div>
            <div><b>{mine.steals}</b><span>steals</span></div>
            <div><b>{mine.best ? roundPoints(mine.best.points) : "-"}</b><span>{mine.best ? "best player, " + String(mine.best.periodLabel || "").replace("Week ", "wk ") : "best player"}</span></div>
          </div>
          {onFinalStandings ? (
            <button type="button" className="pp-btn pp-btn-block" style={{ marginTop: 12, minHeight: 44 }} onClick={onFinalStandings}>Final standings - every team&apos;s season</button>
          ) : null}
        </div>
      ) : onFinalStandings ? (
        <button type="button" className="pp-btn pp-btn-block" style={{ marginBottom: 12, minHeight: 44 }} onClick={onFinalStandings}>Final standings - every team&apos;s season</button>
      ) : null}
    </>
  );
}

/** For the Week tab's own team card in a playoff round: which group, and where in it. */
export function myPlayoffStanding(state, teamId) {
  const cfg = state.playoffConfig || {};
  if (!cfg.started || cfg.completed || state.currentPeriod.type !== "playoff") return null;
  const alive = cfg.activeTeamIds || [];
  const rows = rankPlayoffRound(state, periodScoreRows(state), alive);
  const row = rows.find((r) => r.teamId === teamId);
  if (!row) return null;
  const n = alive.length;
  return row.inPlayoffs
    ? { inBracket: true, place: row.rank, of: n, nextSize: playoffLadder(state)[cfg.currentRoundIndex + 1] || 1 }
    : { inBracket: false, place: row.rank - n, of: rows.length - n, nextSize: null };
}
