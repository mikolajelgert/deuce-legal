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

function formatEspnDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function extractCountryRaw(athlete) {
  if (!athlete) return "";
  if (typeof athlete.citizenshipCountry === "string" && athlete.citizenshipCountry.trim()) {
    return athlete.citizenshipCountry.trim();
  }
  if (athlete.citizenshipCountry?.abbreviation) {
    return athlete.citizenshipCountry.abbreviation;
  }
  if (typeof athlete.flagAltText === "string" && athlete.flagAltText.trim()) {
    return athlete.flagAltText.trim();
  }
  if (athlete.flag?.alt) {
    return athlete.flag.alt;
  }
  if (typeof athlete.flag === "string") {
    const match = athlete.flag.match(/\/([a-z]{2,3})\.png$/i);
    if (match) return match[1].toUpperCase();
  }
  if (athlete.country?.abbreviation) {
    return athlete.country.abbreviation;
  }
  return "";
}

function isPlaceholderName(name) {
  const cleaned = String(name || "").trim().toLowerCase();
  return !cleaned || cleaned === "tbd" || cleaned === "bye" || cleaned === "unknown" || cleaned.includes("qualifier");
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
      const { countryCode, countryIso2 } = normalizeCountry(extractCountryRaw(athlete));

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
    const now = new Date();
    const startWindow = new Date(now.getTime() - 14 * 86400 * 1000);
    const endWindow = new Date(now.getTime() + 21 * 86400 * 1000);
    const dateRange = `${formatEspnDate(startWindow)}-${formatEspnDate(endWindow)}`;

    const data = await fetchJson(`${BASE_URL}/${slug}/scoreboard?dates=${dateRange}`);
    const events = data?.events || [];

    const activeTournaments = [];
    const matchesByPlayerId = new Map();

    for (const event of events) {
      const tournamentName = event?.name || event?.shortName || "Tour Event";
      const meta = resolveTournamentMetadata(tournamentName, this.calendarMeta);
      const surface = normalizeSurface(event?.surface || meta.surface, tournamentName, this.calendarMeta);
      const tournamentStartDate = String(event?.date || "").slice(0, 10);
      const tournamentEndDate = String(event?.endDate || event?.date || "").slice(0, 10);
      const tournamentId = `${slug}-${event.id || slugifyPlayerId(slug, tournamentName)}`;

      const groupings = event?.groupings || [{ competitions: event?.competitions || [] }];
      const singlesGrouping = groupings.find((g) => {
        const gSlug = String(g?.grouping?.slug || "").toLowerCase();
        return gSlug.includes("singles") && !gSlug.includes("doubles");
      });
      const targetGroupings = singlesGrouping
        ? [singlesGrouping]
        : groupings.filter((g) => !String(g?.grouping?.slug || "").toLowerCase().includes("doubles"));

      const singlesCompCount = targetGroupings.reduce(
        (acc, g) => acc + (g?.competitions?.length || 0),
        0
      );
      const inferredDrawSize = singlesCompCount >= 90
        ? 128
        : singlesCompCount >= 45
          ? 64
          : singlesCompCount >= 20
            ? 32
            : meta.drawSize || 32;
      const drawSize = meta.category === "GRAND_SLAM" ? 128 : inferredDrawSize;

      let latestRound = roundsForDrawSize(drawSize)[0];

      for (const group of targetGroupings) {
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
          const timeConfirmed = Boolean(
            comp?.date && !String(statusType.description || "").toLowerCase().includes("tbd")
          );

          for (let i = 0; i < 2; i++) {
            const selfComp = competitors[i];
            const oppComp = competitors[1 - i];
            const selfAthlete = selfComp?.athlete || {};
            const oppAthlete = oppComp?.athlete || {};
            const selfName = selfAthlete.displayName || selfAthlete.fullName || "";
            const oppName = oppAthlete.displayName || oppAthlete.fullName || "TBD";

            // Never create match entries for TBD/Bye placeholders
            if (isPlaceholderName(selfName)) continue;
            // Skip unscheduled TBD-vs-TBD pairings unless at least opponent is known or match completed
            if (isPlaceholderName(oppName) && matchStatus === "UPCOMING") continue;

            const playerId = slugifyPlayerId(tour, selfName);
            const oppCountry = normalizeCountry(extractCountryRaw(oppAthlete));
            const seedRaw = selfComp?.curatedRank?.current ?? selfComp?.seed;
            const seed = Number.isInteger(Number(seedRaw)) && Number(seedRaw) > 0 && Number(seedRaw) <= 32
              ? Number(seedRaw)
              : null;

            const record = {
              matchId: String(comp.id || `${tournamentId}-${roundCode}-${playerId}`),
              tournamentId,
              tournamentName,
              tournamentCategory: meta.category,
              tournamentStartDate,
              tournamentEndDate,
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
          roundLabel: event?.status?.type?.state === "pre" ? "Upcoming" : latestRound,
          startDate: tournamentStartDate || now.toISOString().slice(0, 10),
          endDate: tournamentEndDate || tournamentStartDate || now.toISOString().slice(0, 10)
        });
      }
    }

    return { activeTournaments, matchesByPlayerId };
  }
}
