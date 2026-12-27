import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  normalizeCountry,
  normalizeRoundCode,
  roundsForDrawSize,
  validatePayload
} from "../src/schema.js";
import { computeContentHash, mergeTennisData } from "../src/merger.js";
import { MockProvider } from "../src/providers/mock.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CALENDAR = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../data/calendar_2027.json"), "utf8")
);

test("normalizeCountry maps IOC codes, ISO2 codes, and full names", () => {
  assert.deepEqual(normalizeCountry("POL"), { countryCode: "POL", countryIso2: "PL" });
  assert.deepEqual(normalizeCountry("es"), { countryCode: "ESP", countryIso2: "ES" });
  assert.deepEqual(normalizeCountry("Italy"), { countryCode: "ITA", countryIso2: "IT" });
});

test("normalizeRoundCode maps ESPN-style round names to draw-appropriate codes", () => {
  assert.equal(normalizeRoundCode("Round 1", 128), "R128");
  assert.equal(normalizeRoundCode("Round 3", 128), "R32");
  assert.equal(normalizeRoundCode("Quarterfinal", 32), "QF");
  assert.equal(normalizeRoundCode("Semifinals", 64), "SF");
  assert.equal(normalizeRoundCode("Final", 128), "F");
  assert.deepEqual(roundsForDrawSize(32), ["R32", "R16", "QF", "SF", "F"]);
});

test("mock pipeline generates valid compact payload with tournamentPath bracket runs", async () => {
  const provider = new MockProvider();
  const [atpRankings, wtaRankings, atpScoreboard, wtaScoreboard] = await Promise.all([
    provider.fetchRankings("ATP"),
    provider.fetchRankings("WTA"),
    provider.fetchScoreboard("ATP"),
    provider.fetchScoreboard("WTA")
  ]);

  const payload = mergeTennisData({
    calendar: CALENDAR,
    atpRankings,
    wtaRankings,
    atpScoreboard,
    wtaScoreboard
  });

  const result = validatePayload(payload);
  assert.equal(result.valid, true, `Validation errors: ${result.errors.join(", ")}`);
  assert.equal(payload.grandSlams.length, 4);
  assert.equal(payload.players.length, 50);

  const swiatek = payload.players.find((p) => p.id === "wta-iga-swiatek");
  assert.ok(swiatek);
  assert.equal(swiatek.tournamentPath?.drawSection, "Q4");
  assert.equal(swiatek.tournamentPath?.currentRoundIndex, 2); // QF in 32-draw
  assert.equal(swiatek.tournamentPath?.completedRounds.length, 2);
  assert.ok(swiatek.tournamentPath?.potentialNextOpponent);

  const gzipBytes = zlib.gzipSync(JSON.stringify(payload)).length;
  assert.ok(gzipBytes < 25 * 1024, `Expected gzipped payload < 25 KB, got ${gzipBytes} bytes`);
});

test("stateful merger preserves lastMatch for live runs and strips mock bleed", async () => {
  const provider = new MockProvider();
  const initialLive = mergeTennisData({
    calendar: CALENDAR,
    atpRankings: await provider.fetchRankings("ATP"),
    wtaRankings: await provider.fetchRankings("WTA"),
    atpScoreboard: await provider.fetchScoreboard("ATP"),
    wtaScoreboard: await provider.fetchScoreboard("WTA"),
    source: "espn",
    nowIso: "2027-01-04T10:00:00Z"
  });

  // Simulate an off-week + broken empty ATP rankings response from live provider
  const nextLive = mergeTennisData({
    calendar: CALENDAR,
    atpRankings: [],
    wtaRankings: await provider.fetchRankings("WTA"),
    atpScoreboard: { activeTournaments: [], matchesByPlayerId: new Map() },
    wtaScoreboard: { activeTournaments: [], matchesByPlayerId: new Map() },
    previousPayload: initialLive,
    source: "espn",
    minPlayersPerTour: 15,
    nowIso: "2027-01-05T10:00:00Z"
  });

  assert.equal(nextLive.players.filter((p) => p.tour === "ATP").length, 25);
  const sinner = nextLive.players.find((p) => p.id === "atp-jannik-sinner");
  assert.ok(sinner?.lastMatch, "Expected previous live lastMatch to be preserved during off-week");
  assert.equal(sinner?.lastMatch?.score, "6-4, 7-6(4)");
  assert.equal(sinner?.nextMatch, null);

  // Verify mock previousPayload is NEVER carried over into a live run
  const initialMock = { ...initialLive, source: "mock" };
  const cleanLive = mergeTennisData({
    calendar: CALENDAR,
    atpRankings: await provider.fetchRankings("ATP"),
    wtaRankings: await provider.fetchRankings("WTA"),
    atpScoreboard: { activeTournaments: [], matchesByPlayerId: new Map() },
    wtaScoreboard: { activeTournaments: [], matchesByPlayerId: new Map() },
    previousPayload: initialMock,
    source: "espn",
    minPlayersPerTour: 15
  });
  const swiatekClean = cleanLive.players.find((p) => p.id === "wta-iga-swiatek");
  assert.equal(swiatekClean?.lastMatch, null, "Mock matches must not bleed into live snapshots");
  assert.equal(swiatekClean?.tournamentPath, null, "Mock paths must not bleed into live snapshots");
});

test("old completed match (>7d) populates lastMatch without attaching stale tournamentPath", async () => {
  const provider = new MockProvider();
  const oldMatches = new Map();
  oldMatches.set("wta-iga-swiatek", [
    {
      matchId: "wuhan-2026-f",
      tournamentId: "wta-wuhan-2026",
      tournamentName: "Wuhan Open",
      tournamentCategory: "MASTERS_1000",
      tournamentStartDate: "2026-10-10",
      tournamentEndDate: "2026-10-18",
      surface: "HARD",
      drawSize: 64,
      round: "QF",
      opponentName: "M. Chwalinska",
      opponentCountryIso2: "PL",
      scheduledAt: "2026-10-17T12:00:00Z",
      timeConfirmed: true,
      status: "COMPLETED",
      won: false,
      score: "5-7, 1-6"
    }
  ]);

  const result = mergeTennisData({
    calendar: CALENDAR,
    atpRankings: await provider.fetchRankings("ATP"),
    wtaRankings: await provider.fetchRankings("WTA"),
    atpScoreboard: { activeTournaments: [], matchesByPlayerId: new Map(), featuredCandidates: [] },
    wtaScoreboard: { activeTournaments: [], matchesByPlayerId: oldMatches, featuredCandidates: [] },
    source: "espn",
    nowIso: "2026-12-27T12:00:00Z"
  });

  const swiatek = result.players.find((p) => p.id === "wta-iga-swiatek");
  assert.equal(swiatek?.lastMatch?.tournamentName, "Wuhan Open");
  assert.equal(swiatek?.lastMatch?.score, "5-7, 1-6");
  assert.equal(swiatek?.tournamentPath, null, "Stale >7d tournament must not populate active bracket path");
});

test("computeContentHash ignores generatedAt so ETag stays stable when data is unchanged", async () => {
  const provider = new MockProvider();
  const baseArgs = {
    calendar: CALENDAR,
    atpRankings: await provider.fetchRankings("ATP"),
    wtaRankings: await provider.fetchRankings("WTA"),
    atpScoreboard: await provider.fetchScoreboard("ATP"),
    wtaScoreboard: await provider.fetchScoreboard("WTA")
  };

  const a = mergeTennisData({ ...baseArgs, nowIso: "2027-01-04T10:00:00Z" });
  const b = mergeTennisData({ ...baseArgs, nowIso: "2027-01-04T10:30:00Z" });
  assert.equal(computeContentHash(a), computeContentHash(b));
});
