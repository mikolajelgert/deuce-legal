import crypto from "node:crypto";
import { roundsForDrawSize } from "./schema.js";

const CATEGORY_WEIGHT = {
  GRAND_SLAM: 0,
  FINALS: 1,
  MASTERS_1000: 2,
  TOUR_500: 3,
  TEAM: 4,
  TOUR_250: 5,
  OTHER: 6
};

const STATUS_WEIGHT = {
  LIVE: 0,
  UPCOMING: 1,
  DELAYED: 2,
  COMPLETED: 3
};

function sortMatchesChronologically(matches) {
  return [...matches].sort((a, b) => Date.parse(a.scheduledAt || 0) - Date.parse(b.scheduledAt || 0));
}

function isRecentOrActiveTournament(match, nowMs) {
  if (match.status === "LIVE" || match.status === "UPCOMING") return true;
  const refDateStr = match.tournamentEndDate || match.scheduledAt;
  const refMs = Date.parse(refDateStr || "");
  if (Number.isNaN(refMs)) return false;
  const daysSinceEnd = (nowMs - refMs) / 86400_000;
  return daysSinceEnd <= 7;
}

function mergeTournamentPath(previousPath, playerMatches, nowMs) {
  const eligible = (playerMatches || []).filter((m) => isRecentOrActiveTournament(m, nowMs));
  if (eligible.length === 0) {
    if (previousPath?.tournamentEndDate) {
      const daysAgo = (nowMs - Date.parse(previousPath.tournamentEndDate)) / 86400_000;
      if (!Number.isNaN(daysAgo) && daysAgo <= 7) return previousPath;
    }
    return null;
  }

  const ordered = sortMatchesChronologically(eligible);
  const latest = ordered[ordered.length - 1];
  const tournamentId = latest.tournamentId;
  const sameTournamentMatches = ordered.filter((m) => m.tournamentId === tournamentId);
  const rounds = roundsForDrawSize(latest.drawSize || 32);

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

function buildFeaturedMatches(atpCandidates, wtaCandidates, rankById) {
  const combined = [...(atpCandidates || []), ...(wtaCandidates || [])];
  const seen = new Set();
  const deduped = [];

  for (const item of combined) {
    if (!item?.matchId || seen.has(item.matchId)) continue;
    seen.add(item.matchId);
    const r1 = rankById.get(item.player1Id) ?? item.player1Rank ?? null;
    const r2 = rankById.get(item.player2Id) ?? item.player2Rank ?? null;
    const rankScore = (r1 ?? 120) + (r2 ?? 120);
    const catWeight = CATEGORY_WEIGHT[item.tournamentCategory] ?? 6;
    const statusWeight = STATUS_WEIGHT[item.status] ?? 3;

    deduped.push({
      sortKey: statusWeight * 10000 + catWeight * 1000 + rankScore,
      entry: {
        matchId: item.matchId,
        tour: item.tour,
        tournamentName: item.tournamentName,
        surface: item.surface,
        round: item.round,
        player1Name: item.player1Name,
        player1Iso2: item.player1Iso2 || "",
        player1Rank: r1,
        player2Name: item.player2Name,
        player2Iso2: item.player2Iso2 || "",
        player2Rank: r2,
        scheduledAt: item.scheduledAt,
        timeConfirmed: Boolean(item.timeConfirmed),
        status: item.status,
        score: item.score || ""
      }
    });
  }

  deduped.sort((a, b) => a.sortKey - b.sortKey);
  const atpTop = deduped.filter((x) => x.entry.tour === "ATP").slice(0, 6);
  const wtaTop = deduped.filter((x) => x.entry.tour === "WTA").slice(0, 6);
  return [...atpTop, ...wtaTop]
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((x) => x.entry);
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
  const nowMs = Date.parse(nowIso);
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

  const effectiveAtp = atpRankings.length >= minPlayersPerTour ? atpRankings : prevAtp;
  const effectiveWta = wtaRankings.length >= minPlayersPerTour ? wtaRankings : prevWta;
  const combinedRankings = [...effectiveAtp, ...effectiveWta];

  const rankByShortName = new Map();
  const rankById = new Map();
  for (const p of combinedRankings) {
    rankByShortName.set(`${p.tour}:${p.shortName.toLowerCase()}`, p.rank);
    rankById.set(p.id, p.rank);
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

    const tournamentPath = mergeTournamentPath(prev?.tournamentPath || null, freshMatches, nowMs);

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

  const featuredMatches = buildFeaturedMatches(
    atpScoreboard.featuredCandidates,
    wtaScoreboard.featuredCandidates,
    rankById
  );

  return {
    schemaVersion: 1,
    source,
    generatedAt: nowIso,
    ttlMinutes: 30,
    season: calendar.season,
    rankingsUpdatedAt: nowIso.slice(0, 10),
    grandSlams: calendar.grandSlams,
    activeTournaments,
    featuredMatches,
    players: mergedPlayers
  };
}

export function computeContentHash(payload) {
  const clone = { ...payload, generatedAt: "" };
  return crypto.createHash("sha256").update(JSON.stringify(clone)).digest("hex");
}
