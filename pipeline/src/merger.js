import crypto from "node:crypto";
import { roundsForDrawSize } from "./schema.js";

function sortMatchesChronologically(matches) {
  return [...matches].sort((a, b) => Date.parse(a.scheduledAt || 0) - Date.parse(b.scheduledAt || 0));
}

function mergeTournamentPath(previousPath, playerMatches) {
  if (!playerMatches || playerMatches.length === 0) {
    return previousPath || null;
  }

  const ordered = sortMatchesChronologically(playerMatches);
  const latest = ordered[ordered.length - 1];
  const tournamentId = latest.tournamentId;
  const sameTournamentMatches = ordered.filter((m) => m.tournamentId === tournamentId);
  const rounds = roundsForDrawSize(latest.drawSize || 32);

  // Preserve earlier completed rounds from previous real snapshot if same tournament
  const completedMap = new Map();
  if (previousPath && previousPath.tournamentId === tournamentId && Array.isArray(previousPath.completedRounds)) {
    for (const r of previousPath.completedRounds) {
      completedMap.set(r.round, r);
    }
  }

  for (const m of sameTournamentMatches) {
    if (m.status === "COMPLETED") {
      completedMap.set(m.round, {
        round: m.round,
        opponentName: m.opponentName,
        opponentCountryIso2: m.opponentCountryIso2 || "",
        won: Boolean(m.won),
        score: m.score || "",
        completedAt: m.scheduledAt || ""
      });
    }
  }

  const completedRounds = Array.from(completedMap.values()).sort(
    (a, b) => rounds.indexOf(a.round) - rounds.indexOf(b.round)
  );

  const upcomingOrLive = sameTournamentMatches.find((m) => m.status === "LIVE" || m.status === "UPCOMING");
  const currentRoundCode = upcomingOrLive ? upcomingOrLive.round : latest.round;
  let currentRoundIndex = rounds.indexOf(currentRoundCode);
  if (currentRoundIndex < 0) currentRoundIndex = Math.max(0, completedRounds.length - 1);

  let status = "ACTIVE";
  if (!upcomingOrLive && latest.status === "COMPLETED") {
    if (!latest.won) {
      status = "ELIMINATED";
    } else if (latest.round === "F") {
      status = "CHAMPION";
    }
  }

  return {
    tournamentId,
    tournamentName: latest.tournamentName,
    tournamentStartDate: latest.tournamentStartDate || previousPath?.tournamentStartDate || "",
    tournamentEndDate: latest.tournamentEndDate || previousPath?.tournamentEndDate || "",
    surface: latest.surface,
    seed: latest.seed ?? previousPath?.seed ?? null,
    drawSize: latest.drawSize || 32,
    drawSection: latest.drawSection || previousPath?.drawSection || null,
    rounds,
    currentRoundIndex,
    status,
    potentialNextOpponent: upcomingOrLive?.potentialNextOpponent || null,
    completedRounds
  };
}

export function mergeTennisData({
  calendar,
  atpRankings,
  wtaRankings,
  atpScoreboard,
  wtaScoreboard,
  previousPayload = null,
  source = "espn",
  minPlayersPerTour = 15,
  nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
}) {
  // Never inherit synthetic mock matches/paths into a real live snapshot!
  const safePrevious = previousPayload && previousPayload.source && previousPayload.source !== "mock"
    ? previousPayload
    : (source === "mock" ? previousPayload : null);

  const prevPlayersMap = new Map();
  if (safePrevious?.players) {
    for (const p of safePrevious.players) {
      prevPlayersMap.set(p.id, p);
    }
  }

  const prevAtp = (safePrevious?.players || []).filter((p) => p.tour === "ATP");
  const prevWta = (safePrevious?.players || []).filter((p) => p.tour === "WTA");

  // Sanity guard: never wipe valid rankings if an upstream provider returns empty/broken list
  const effectiveAtp = atpRankings.length >= minPlayersPerTour ? atpRankings : prevAtp;
  const effectiveWta = wtaRankings.length >= minPlayersPerTour ? wtaRankings : prevWta;
  const combinedRankings = [...effectiveAtp, ...effectiveWta];

  const rankByShortName = new Map();
  for (const p of combinedRankings) {
    rankByShortName.set(`${p.tour}:${p.shortName.toLowerCase()}`, p.rank);
  }

  const allMatchesByPlayer = new Map();
  for (const [id, list] of atpScoreboard.matchesByPlayerId.entries()) {
    allMatchesByPlayer.set(id, list);
  }
  for (const [id, list] of wtaScoreboard.matchesByPlayerId.entries()) {
    allMatchesByPlayer.set(id, list);
  }

  const mergedPlayers = combinedRankings.map((player) => {
    const prev = prevPlayersMap.get(player.id);
    const freshMatches = allMatchesByPlayer.get(player.id) || [];
    const ordered = sortMatchesChronologically(freshMatches);

    const liveOrNext = ordered.find((m) => m.status === "LIVE")
      || ordered.find((m) => m.status === "UPCOMING")
      || null;

    const completedList = ordered.filter((m) => m.status === "COMPLETED");
    const latestCompleted = completedList.length > 0 ? completedList[completedList.length - 1] : null;

    const nextMatch = liveOrNext
      ? {
          matchId: liveOrNext.matchId,
          tournamentName: liveOrNext.tournamentName,
          tournamentCategory: liveOrNext.tournamentCategory,
          tournamentStartDate: liveOrNext.tournamentStartDate || "",
          tournamentEndDate: liveOrNext.tournamentEndDate || "",
          surface: liveOrNext.surface,
          round: liveOrNext.round,
          opponentName: liveOrNext.opponentName,
          opponentCountryIso2: liveOrNext.opponentCountryIso2 || "",
          opponentRank:
            liveOrNext.opponentRank
            ?? rankByShortName.get(`${player.tour}:${liveOrNext.opponentName.toLowerCase()}`)
            ?? null,
          scheduledAt: liveOrNext.scheduledAt,
          timeConfirmed: Boolean(liveOrNext.timeConfirmed),
          status: liveOrNext.status
        }
      : null;

    const lastMatch = latestCompleted
      ? {
          matchId: latestCompleted.matchId,
          tournamentName: latestCompleted.tournamentName,
          tournamentCategory: latestCompleted.tournamentCategory,
          tournamentStartDate: latestCompleted.tournamentStartDate || "",
          tournamentEndDate: latestCompleted.tournamentEndDate || "",
          surface: latestCompleted.surface,
          round: latestCompleted.round,
          opponentName: latestCompleted.opponentName,
          opponentCountryIso2: latestCompleted.opponentCountryIso2 || "",
          opponentRank:
            latestCompleted.opponentRank
            ?? rankByShortName.get(`${player.tour}:${latestCompleted.opponentName.toLowerCase()}`)
            ?? null,
          completedAt: latestCompleted.scheduledAt,
          won: Boolean(latestCompleted.won),
          score: latestCompleted.score || ""
        }
      : prev?.lastMatch || null;

    const tournamentPath = mergeTournamentPath(prev?.tournamentPath || null, freshMatches);

    return {
      id: player.id,
      name: player.name,
      shortName: player.shortName,
      tour: player.tour,
      countryCode: player.countryCode,
      countryIso2: player.countryIso2,
      rank: player.rank,
      rankDelta: player.rankDelta,
      points: player.points,
      tournamentPath,
      nextMatch,
      lastMatch
    };
  });

  const activeTournaments = [
    ...(atpScoreboard.activeTournaments || []),
    ...(wtaScoreboard.activeTournaments || [])
  ].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));

  return {
    schemaVersion: 1,
    source,
    generatedAt: nowIso,
    ttlMinutes: 30,
    season: calendar.season,
    rankingsUpdatedAt: nowIso.slice(0, 10),
    grandSlams: calendar.grandSlams,
    activeTournaments,
    players: mergedPlayers
  };
}

export function computeContentHash(payload) {
  const clone = { ...payload, generatedAt: "" };
  return crypto.createHash("sha256").update(JSON.stringify(clone)).digest("hex");
}
