import {
  normalizeCountry,
  normalizeRoundCode,
  normalizeSurface,
  resolveTournamentMetadata,
  roundsForDrawSize,
  slugifyPlayerId,
  toShortPlayerName
} from "../schema.js";

const BASE_URL = "https://site.api.espn.com/apis/site/v2/sports/tennis";
const DEFAULT_HEADERS = {
  "User-Agent": "DeuceTennisWidgetsPipeline/1.0 (+https://github.com)",
  Accept: "application/json"
};

async function fetchJson(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: DEFAULT_HEADERS, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`ESPN HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function parseSetScore(competitor, opponent) {
  const lines = competitor?.linescores || [];
  const oppLines = opponent?.linescores || [];
  if (!lines.length || !oppLines.length) return "";
  const sets = [];
  for (let i = 0; i < Math.min(lines.length, oppLines.length); i++) {
    const a = lines[i]?.value;
    const b = oppLines[i]?.value;
    if (a != null && b != null) {
      sets.push(`${Math.round(a)}-${Math.round(b)}`);
    }
  }
  return sets.join(", ");
}

function mapMatchStatus(state, completed) {
  if (completed || state === "post") return "COMPLETED";
  if (state === "in") return "LIVE";
  return "UPCOMING";
}

export class EspnProvider {
  constructor(calendarMeta = []) {
    this.name = "espn";
    this.calendarMeta = calendarMeta;
  }

  async fetchRankings(tour) {
    const slug = tour.toLowerCase();
    const data = await fetchJson(`${BASE_URL}/${slug}/rankings`);
    const rankingGroup = data?.rankings?.[0];
    const ranks = rankingGroup?.ranks || [];

    return ranks.slice(0, 100).map((entry) => {
      const athlete = entry?.athlete || {};
      const fullName = athlete.displayName || athlete.fullName || athlete.shortName || "Unknown";
      const currentRank = Number(entry.current || 999);
      const previousRank = Number(entry.previous || currentRank);
      const delta = previousRank > 0 ? previousRank - currentRank : 0;
      const countryRaw = athlete.citizenshipCountry?.abbreviation
        || athlete.flag?.alt
        || athlete.country?.abbreviation
        || "";
      const { countryCode, countryIso2 } = normalizeCountry(countryRaw);

      return {
        id: slugifyPlayerId(tour, fullName),
        name: fullName,
        shortName: toShortPlayerName(fullName),
        tour,
        countryCode,
        countryIso2,
        rank: currentRank,
        rankDelta: delta,
        points: Math.round(Number(entry.points || 0))
      };
    });
  }

  async fetchScoreboard(tour) {
    const slug = tour.toLowerCase();
    const data = await fetchJson(`${BASE_URL}/${slug}/scoreboard`);
    const events = data?.events || [];

    const activeTournaments = [];
    const matchesByPlayerId = new Map();

    for (const event of events) {
      const tournamentName = event?.name || event?.shortName || "Tour Event";
      const meta = resolveTournamentMetadata(tournamentName, this.calendarMeta);
      const surface = normalizeSurface(event?.surface || meta.surface, tournamentName, this.calendarMeta);
      const drawSize = meta.drawSize || 32;
      const tournamentId = `${slug}-${event.id || slugifyPlayerId(slug, tournamentName)}`;

      const groupings = event?.groupings || [{ competitions: event?.competitions || [] }];
      let latestRound = roundsForDrawSize(drawSize)[0];

      for (const group of groupings) {
        const groupSlug = String(group?.grouping?.slug || "").toLowerCase();
        // Focus on singles matches only
        if (groupSlug && groupSlug.includes("doubles")) continue;

        const competitions = group?.competitions || [];
        for (const comp of competitions) {
          const competitors = comp?.competitors || [];
          if (competitors.length !== 2) continue;

          const statusType = comp?.status?.type || {};
          const matchStatus = mapMatchStatus(statusType.state, statusType.completed);
          const roundRaw = comp?.round?.displayName || comp?.notes?.[0]?.headline || "";
          const roundCode = normalizeRoundCode(roundRaw, drawSize);
          latestRound = roundCode;

          const scheduledAt = comp?.date || event?.date || new Date().toISOString();
          const timeConfirmed = Boolean(comp?.date && !statusType.description?.toLowerCase().includes("tbd"));

          for (let i = 0; i < 2; i++) {
            const selfComp = competitors[i];
            const oppComp = competitors[1 - i];
            const selfAthlete = selfComp?.athlete || {};
            const oppAthlete = oppComp?.athlete || {};
            const selfName = selfAthlete.displayName || selfAthlete.fullName;
            const oppName = oppAthlete.displayName || oppAthlete.fullName || "TBD";
            if (!selfName) continue;

            const playerId = slugifyPlayerId(tour, selfName);
            const oppCountry = normalizeCountry(
              oppAthlete.flag?.alt || oppAthlete.citizenshipCountry?.abbreviation || ""
            );
            const seedRaw = selfComp?.curatedRank?.current ?? selfComp?.seed;
            const seed = Number.isInteger(Number(seedRaw)) && Number(seedRaw) > 0 && Number(seedRaw) <= 32
              ? Number(seedRaw)
              : null;

            const record = {
              matchId: String(comp.id || `${tournamentId}-${roundCode}-${playerId}`),
              tournamentId,
              tournamentName,
              tournamentCategory: meta.category,
              surface,
              drawSize,
              round: roundCode,
              seed,
              opponentName: toShortPlayerName(oppName),
              opponentCountryIso2: oppCountry.countryIso2,
              opponentRank: null,
              scheduledAt,
              timeConfirmed,
              status: matchStatus,
              won: Boolean(selfComp?.winner),
              score: parseSetScore(selfComp, oppComp)
            };

            if (!matchesByPlayerId.has(playerId)) {
              matchesByPlayerId.set(playerId, []);
            }
            matchesByPlayerId.get(playerId).push(record);
          }
        }
      }

      if (event?.status?.type?.state !== "post") {
        activeTournaments.push({
          id: tournamentId,
          name: tournamentName,
          tour,
          category: meta.category,
          surface,
          city: meta.city || event?.venue?.address?.city || "",
          drawSize,
          roundLabel: latestRound,
          startDate: String(event?.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10),
          endDate: String(event?.endDate || event?.date || "").slice(0, 10) || new Date().toISOString().slice(0, 10)
        });
      }
    }

    return { activeTournaments, matchesByPlayerId };
  }
}
