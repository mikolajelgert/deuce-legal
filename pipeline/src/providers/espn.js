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

function parseSetScore(competitor, opponent, statusType) {
  const lines = competitor?.linescores || [];
  const oppLines = opponent?.linescores || [];
  if (lines.length && oppLines.length) {
    const sets = [];
    for (let i = 0; i < Math.min(lines.length, oppLines.length); i++) {
      const a = lines[i]?.value;
      const b = oppLines[i]?.value;
      if (a != null && b != null) {
        sets.push(`${Math.round(a)}-${Math.round(b)}`);
      }
    }
    if (sets.length > 0) return sets.join(", ");
  }
  const desc = String(statusType?.detail || statusType?.shortDetail || statusType?.description || "").toLowerCase();
  if (desc.includes("walkover") || desc.includes("w/o")) return "W/O";
  if (desc.includes("ret")) return "Ret.";
  return statusType?.completed ? "W/O" : "";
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
    // 95-day lookback captures real lastMatch even during off-season (Paris Masters, ATP/WTA Finals, Wuhan)
    const startWindow = new Date(now.getTime() - 95 * 86400 * 1000);
    const endWindow = new Date(now.getTime() + 21 * 86400 * 1000);
    const dateRange = `${formatEspnDate(startWindow)}-${formatEspnDate(endWindow)}`;

    const data = await fetchJson(`${BASE_URL}/${slug}/scoreboard?dates=${dateRange}`);
    const events = data?.events || [];

    const activeTournaments = [];
    const matchesByPlayerId = new Map();
    const rawFeaturedCandidates = [];

    for (const event of events) {
      const tournamentName = event?.name || event?.shortName || "Tour Event";
      const meta = resolveTournamentMetadata(tournamentName, this.calendarMeta);
      const surface = normalizeSurface(event?.surface || meta.surface, tournamentName, this.calendarMeta);
      const tournamentStartDate = String(event?.date || "").slice(0, 10);
      const tournamentEndDate = String(event?.endDate || event?.date || "").slice(0, 10);
      const tournamentId = `${slug}-${event.id || slugifyPlayerId(slug, tournamentName)}`;

      const groupings = event?.groupings || [{ competitions: event?.competitions || [] }];
      const expectedGenderPrefix = tour === "ATP" ? "men" : "women";
      const wrongGenderPrefix = tour === "ATP" ? "women" : "men";
      const singlesGrouping = groupings.find((g) => {
        const gSlug = String(g?.grouping?.slug || "").toLowerCase();
        return gSlug.includes("singles") && !gSlug.includes("doubles") && gSlug.startsWith(expectedGenderPrefix);
      });
      const targetGroupings = singlesGrouping
        ? [singlesGrouping]
        : groupings.filter((g) => {
            const gSlug = String(g?.grouping?.slug || "").toLowerCase();
            if (!gSlug) return true;
            if (gSlug.includes("doubles")) return false;
            if (gSlug.startsWith(wrongGenderPrefix)) return false;
            return true;
          });
      if (targetGroupings.length === 0) continue;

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
      const eventState = event?.status?.type?.state;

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

          const scheduledAt = comp?.date || event?.date || now.toISOString();
          const timeConfirmed = Boolean(
            comp?.date && !String(statusType.description || "").toLowerCase().includes("tbd")
          );

          const p1Athlete = competitors[0]?.athlete || {};
          const p2Athlete = competitors[1]?.athlete || {};
          const p1Name = p1Athlete.displayName || p1Athlete.fullName || "";
          const p2Name = p2Athlete.displayName || p2Athlete.fullName || "";

          // Collect active/upcoming (or very recent <= 24h) main-draw real matches for Matchday Top 3 widget
          const matchAgeHours = (now.getTime() - Date.parse(scheduledAt)) / 3600_000;
          const isQualifying = String(roundRaw || "").toLowerCase().includes("qualif") || roundCode.startsWith("QUAL");
          if (
            !isQualifying &&
            !isPlaceholderName(p1Name) &&
            !isPlaceholderName(p2Name) &&
            (matchStatus === "LIVE" || matchStatus === "UPCOMING" || (matchStatus === "COMPLETED" && matchAgeHours <= 24))
          ) {
            const p1Country = normalizeCountry(extractCountryRaw(p1Athlete));
            const p2Country = normalizeCountry(extractCountryRaw(p2Athlete));
            rawFeaturedCandidates.push({
              matchId: String(comp.id || `${tournamentId}-${roundCode}-${slugifyPlayerId(tour, p1Name)}`),
              tour,
              tournamentName,
              tournamentCategory: meta.category,
              surface,
              round: roundCode,
              player1Id: slugifyPlayerId(tour, p1Name),
              player1Name: toShortPlayerName(p1Name),
              player1Iso2: p1Country.countryIso2,
              player2Id: slugifyPlayerId(tour, p2Name),
              player2Name: toShortPlayerName(p2Name),
              player2Iso2: p2Country.countryIso2,
              scheduledAt,
              timeConfirmed,
              status: matchStatus,
              score: parseSetScore(competitors[0], competitors[1], statusType)
            });
          }

          for (let i = 0; i < 2; i++) {
            const selfComp = competitors[i];
            const oppComp = competitors[1 - i];
            const selfAthlete = selfComp?.athlete || {};
            const oppAthlete = oppComp?.athlete || {};
            const selfName = selfAthlete.displayName || selfAthlete.fullName || "";
            const oppName = oppAthlete.displayName || oppAthlete.fullName || "TBD";

            if (isPlaceholderName(selfName)) continue;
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
              score: parseSetScore(selfComp, oppComp, statusType)
            };

            if (!matchesByPlayerId.has(playerId)) {
              matchesByPlayerId.set(playerId, []);
            }
            matchesByPlayerId.get(playerId).push(record);
          }
        }
      }

      const todayIso = now.toISOString().slice(0, 10);
      const effectiveEnd = tournamentEndDate || tournamentStartDate || todayIso;
      if (eventState !== "post" && effectiveEnd >= todayIso) {
        activeTournaments.push({
          id: tournamentId,
          name: tournamentName,
          tour,
          category: meta.category,
          surface,
          city: meta.city || event?.venue?.address?.city || "",
          drawSize,
          roundLabel: eventState === "pre" ? "Upcoming" : latestRound,
          startDate: tournamentStartDate || todayIso,
          endDate: effectiveEnd
        });
      }
    }

    return { activeTournaments, matchesByPlayerId, featuredCandidates: rawFeaturedCandidates };
  }
}
