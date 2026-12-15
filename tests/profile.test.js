/* Player profiles (Scott, 2026-12-15): the name rules, and the admin console's counting.
 * Pure - the database half is in rls.test.js and server.test.js. */
import { describe, it, expect } from "vitest";
import { cleanProfile, hasName, profileFromRow, shortName } from "../src/storage/profile.js";
import { peopleSummary } from "../server/adminConsole.js";
import { cleanFeedback, FEEDBACK_MAX, topicLabel } from "../src/storage/feedback.js";
import { matchesPerson, peopleCsv, personLabel } from "../src/admin/console.js";

describe("how a person is shown to the table", () => {
  it("is first name and last initial", () => {
    expect(shortName("Mike", "Dawson")).toBe("Mike D.");
    expect(shortName("  mary  ann ", " o'neil")).toBe("mary ann O.");
    expect(shortName("Mike", "")).toBe("Mike");
    expect(shortName("", "Dawson")).toBeNull();
  });

  it("asks until both names are given", () => {
    expect(hasName(null)).toBe(false);
    expect(hasName(profileFromRow({ first_name: "Mike" }))).toBe(false);
    expect(hasName(profileFromRow({ first_name: "Mike", last_name: "Dawson" }))).toBe(true);
  });
});

describe("checking a profile save", () => {
  it("returns only the fields sent, in the database's names", () => {
    expect(cleanProfile({ firstName: " Mike ", lastName: "Dawson" })).toEqual({ row: { first_name: "Mike", last_name: "Dawson" } });
    expect(cleanProfile({ colorSchemes: { weekly: "midnight", lastdigit: "x" } })).toEqual({ row: { color_schemes: { weekly: "midnight" } } });
    expect(cleanProfile({ favoriteTeam: "det" })).toEqual({ row: { favorite_team: "DET" } });
    expect(cleanProfile({ favoriteTeam: "" })).toEqual({ row: { favorite_team: null } });
    expect(cleanProfile({ bio: "  " })).toEqual({ row: { bio: null } });
  });

  it("refuses blanks, long names, a team that isn't one, and junk colours", () => {
    expect(cleanProfile({ firstName: "" }).error).toMatch(/blank/);
    expect(cleanProfile({ lastName: "x".repeat(31) }).error).toMatch(/30/);
    expect(cleanProfile({ firstName: "<b>" }).error).toBeTruthy();
    expect(cleanProfile({ favoriteTeam: "XYZ" }).error).toBeTruthy();
    expect(cleanProfile({ bio: "x".repeat(141) }).error).toBeTruthy();
    expect(cleanProfile({ colorSchemes: { weekly: "Not A Scheme!" } }).error).toBeTruthy();
    expect(cleanProfile({ colorSchemes: ["felt"] }).error).toBeTruthy();
  });
});

describe("the admin console's people counts", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const iso = (msAgo) => new Date(now - msAgo).toISOString();
  const input = {
    now,
    users: [
      { id: "u1", email: "mike@example.test", created_at: iso(2 * day), last_sign_in_at: iso(2 * day) },
      { id: "u2", email: "dana@example.test", created_at: iso(60 * day), last_sign_in_at: iso(30 * day) },
      { id: "u3", email: "lurker@example.test", created_at: iso(90 * day), last_sign_in_at: iso(90 * day) },
    ],
    profiles: [
      { user_id: "u1", first_name: "Mike", last_name: "Dawson", last_seen_at: iso(1000) },
      { user_id: "u2", first_name: "Dana", last_name: "Kim", last_seen_at: iso(20 * day) },
    ],
    members: [
      { league_id: "L1", user_id: "u1", role: "manager", team_id: "t1" },
      { league_id: "L2", user_id: "u2", role: "commissioner", team_id: "t2" },
    ],
    leagues: [
      { id: "L1", name: "Sunday Night Felt", mode: "table", created_at: iso(day) },
      { id: "L2", name: "Office League", mode: "season", created_at: iso(100 * day) },
    ],
    seasons: [{ league_id: "L1", status: "active", playoff_completed: false }, { league_id: "L2", status: "active", playoff_completed: true }],
    teams: [{ id: "t1", name: "Blitz Brothers" }, { id: "t2", name: "Turf Toe Truckers" }],
  };

  it("counts playing, active, new and running", () => {
    const { totals } = peopleSummary(input);
    expect(totals).toMatchObject({
      accounts: 3,
      playing: 1, // Dana's only league has crowned its champion
      activeThisWeek: 1,
      newPeopleThisWeek: 1,
      leaguesRunning: 1,
      leaguesFinished: 1,
      leaguesByMode: { season: 0, table: 1, lastdigit: 0 },
      newLeaguesThisWeek: 1,
      noNameYet: 1,
    });
  });

  it("lists each person with their leagues and teams, most recently seen first", () => {
    const { people } = peopleSummary(input);
    expect(people.map((p) => p.userId)).toEqual(["u1", "u2", "u3"]);
    expect(people[0].leagues).toEqual([{ leagueId: "L1", name: "Sunday Night Felt", mode: "table", role: "manager", team: "Blitz Brothers", finished: false }]);
    expect(people[2]).toMatchObject({ firstName: "", leagues: [] });
  });

  it("searches, labels and exports", () => {
    const { people } = peopleSummary(input);
    expect(people.filter((p) => matchesPerson(p, "blitz")).map((p) => p.userId)).toEqual(["u1"]);
    expect(people.filter((p) => matchesPerson(p, "dana k")).map((p) => p.userId)).toEqual(["u2"]);
    expect(personLabel(people[2])).toBe("No name yet");
    const csv = peopleCsv(people).split("\n");
    expect(csv[0]).toMatch(/^First name,Last name,Email/);
    expect(csv[1]).toMatch(/^Mike,Dawson,mike@example.test/);
  });
});

describe("which teams get a name under them", () => {
  it("skips a team already called by its owner's name - Last Digit's usual case", async () => {
    const { ownerNamesValue } = await import("../src/components/profile.jsx");
    const v = ownerNamesValue(
      { t1: "Dana K.", t2: "Pat Q." },
      [{ id: "t1", name: "dana k." }, { id: "t2", name: "Quinn Dynasty" }],
    );
    expect(v.byId).toEqual({ t2: "Pat Q." });
    expect(v.byName).toEqual({ "Quinn Dynasty": "Pat Q." });
  });
});

describe("checking a feedback note", () => {
  it("keeps two topics, 500 characters, and short labels", () => {
    expect(cleanFeedback({ topic: "game", body: " hi ", screen: "My Team", weekLabel: "Week 15", device: "phone" }))
      .toEqual({ row: { topic: "game", body: "hi", screen: "My Team", week_label: "Week 15", device: "phone" } });
    expect(cleanFeedback({ topic: "idea", body: "hi" }).error).toBeTruthy();
    expect(cleanFeedback({ topic: "general", body: "   " }).error).toBeTruthy();
    expect(cleanFeedback({ topic: "general", body: "x".repeat(FEEDBACK_MAX) }).row).toBeTruthy();
    expect(cleanFeedback({ topic: "general", body: "x".repeat(FEEDBACK_MAX + 1) }).error).toBeTruthy();
    expect(cleanFeedback({ topic: "general", body: "a", device: "tablet", screen: "x".repeat(99) }).row)
      .toMatchObject({ device: null, screen: "x".repeat(40) });
    expect(topicLabel("game")).toBe("Game issue");
  });
});
