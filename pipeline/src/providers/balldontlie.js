import {
  normalizeCountry,
  normalizeRoundCode,
  normalizeSurface,
  resolveTournamentMetadata,
  roundsForDrawSize,
  slugifyPlayerId,
  toShortPlayerName
} from "../schema.js";

const API_BASE = "https://api.balldontlie.io";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class BalldontlieProvider {
  constructor(apiKey, calendarMeta = []) {
    this.name = "balldontlie";
    this.apiKey = apiKey;
    this.calendarMeta = calendarMeta;
  }

  async request(path) {
    if (!this.apiKey) {
      throw new Error("BDL_API_KEY is required for BalldontlieProvider");
    }
    const res = await fetch(`${API_BASE}${path}`, {
      headers: {
        Authorization: this.apiKey,
        Accept: "application/json"
      }
    });
    if (!res.ok) {
      throw new Error(`BALLDONTLIE HTTP ${res.status} for ${path}`);
    }
    return await res.json();
  }

  async fetchRankings(tour) {
    const slug = tour.toLowerCase();
    const body = await this.request(`/${slug}/v1/rankings?per_page=100`);
    const rows = body?.data || [];

    return rows.slice(0, 100).map((item, idx) => {
      const player = item.player || item;
      const fullName = player.full_name
        || [player.first_name, player.last_name].filter(Boolean).join(" ")
        || "Unknown";
      const rank = Number(item.ranking ?? item.rank ?? idx + 1);
      const prevRank = Number(item.previous_ranking ?? item.previous_rank ?? rank);
      const { countryCode, countryIso2 } = normalizeCountry(player.country_code || player.country || "");

      return {
        id: slugifyPlayerId(tour, fullName),
        name: fullName,
        shortName: toShortPlayerName(fullName),
        tour,
        countryCode,
        countryIso2,
        rank,
        rankDelta: prevRank > 0 ? prevRank - rank : 0,
        points: Math.round(Number(item.points ?? 0))
      };
    });
  }

  async fetchScoreboard(tour) {
    const slug = tour.toLowerCase();
    // Respect free tier 5 req/min limit politely
    await sleep(1200);
    const today = new Date().toISOString().slice(0, 10);
    const body = await this.request(`/${slug}/v1/matches?dates[]=${today}&per_page=100`);
    const matches = body?.data || [];

    const activeTournamentsMap = new Map();
    const matchesByPlayerId = new Map();

    for (const m of matches) {
      const tournamentName = m.tournament?.name || "Tour Event";
      const meta = resolveTournamentMetadata(tournamentName, this.calendarMeta);
      const surface = normalizeSurface(m.tournament?.surface || meta.surface, tournamentName, this.calendarMeta);
      const drawSize = meta.drawSize || 32;
      const tournamentId = `${slug}-${m.tournament?.id || slugifyPlayerId(slug, tournamentName)}`;
      const roundCode = normalizeRoundCode(m.round, drawSize);

      if (!activeTournamentsMap.has(tournamentId)) {
        activeTournamentsMap.set(tournamentId, {
          id: tournamentId,
          name: tournamentName,
          tour,
          category: meta.category,
          surface,
          city: m.tournament?.city || meta.city || "",
          drawSize,
          roundLabel: roundCode || roundsForDrawSize(drawSize)[0],
          startDate: String(m.tournament?.start_date || today).slice(0, 10),
          endDate: String(m.tournament?.end_date || today).slice(0, 10)
        });
      }

      const p1Name = m.player1?.full_name || [m.player1?.first_name, m.player1?.last_name].filter(Boolean).join(" ");
      const p2Name = m.player2?.full_name || [m.player2?.first_name, m.player2?.last_name].filter(Boolean).join(" ");
      if (!p1Name || !p2Name) continue;

      const rawStatus = String(m.status || "").toLowerCase();
      const status = rawStatus.includes("final") || rawStatus.includes("complete")
        ? "COMPLETED"
        : rawStatus.includes("live") || rawStatus.includes("progress")
          ? "LIVE"
          : "UPCOMING";

      const participants = [
        { self: m.player1, selfName: p1Name, opp: m.player2, oppName: p2Name, won: m.winner_id === m.player1?.id },
        { self: m.player2, selfName: p2Name, opp: m.player1, oppName: p1Name, won: m.winner_id === m.player2?.id }
      ];

      for (const side of participants) {
        const playerId = slugifyPlayerId(tour, side.selfName);
        const oppCountry = normalizeCountry(side.opp?.country_code || side.opp?.country || "");
        const rec = {
          matchId: String(m.id || `${tournamentId}-${roundCode}-${playerId}`),
          tournamentId,
          tournamentName,
          tournamentCategory: meta.category,
          surface,
          drawSize,
          round: roundCode,
          seed: Number.isInteger(side.self?.seed) ? side.self.seed : null,
          opponentName: toShortPlayerName(side.oppName),
          opponentCountryIso2: oppCountry.countryIso2,
          opponentRank: Number.isInteger(side.opp?.ranking) ? side.opp.ranking : null,
          scheduledAt: m.scheduled_at || m.match_date || new Date().toISOString(),
          timeConfirmed: Boolean(m.scheduled_at),
          status,
          won: Boolean(side.won),
          score: String(m.score || "")
        };
        if (!matchesByPlayerId.has(playerId)) matchesByPlayerId.set(playerId, []);
        matchesByPlayerId.get(playerId).push(rec);
      }
    }

    return {
      activeTournaments: Array.from(activeTournamentsMap.values()),
      matchesByPlayerId
    };
  }
}
