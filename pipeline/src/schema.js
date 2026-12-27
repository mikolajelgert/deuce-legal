export const VALID_SURFACES = new Set(["HARD", "CLAY", "GRASS", "INDOOR_HARD"]);
export const VALID_TOURS = new Set(["ATP", "WTA"]);
export const VALID_CATEGORIES = new Set([
  "GRAND_SLAM",
  "MASTERS_1000",
  "TOUR_500",
  "TOUR_250",
  "FINALS",
  "TEAM",
  "OTHER"
]);
export const VALID_MATCH_STATUSES = new Set(["UPCOMING", "LIVE", "DELAYED", "COMPLETED"]);
export const VALID_PATH_STATUSES = new Set(["ACTIVE", "ELIMINATED", "CHAMPION"]);

const IOC_TO_ISO2 = {
  ARG: "AR", AUS: "AU", AUT: "AT", BEL: "BE", BIH: "BA", BLR: "BY", BOL: "BO",
  BRA: "BR", BUL: "BG", CAN: "CA", CHI: "CL", CHN: "CN", COL: "CO", CRO: "HR",
  CYP: "CY", CZE: "CZ", DEN: "DK", ECU: "EC", EGY: "EG", ESP: "ES", EST: "EE",
  FIN: "FI", FRA: "FR", GBR: "GB", GEO: "GE", GER: "DE", GRE: "GR", HKG: "HK",
  HUN: "HU", IND: "IN", INA: "ID", IRL: "IE", ISR: "IL", ITA: "IT", JPN: "JP",
  KAZ: "KZ", KOR: "KR", LAT: "LV", LBN: "LB", LTU: "LT", LUX: "LU", MAR: "MA",
  MDA: "MD", MEX: "MX", MNE: "ME", NED: "NL", NOR: "NO", NZL: "NZ", PAR: "PY",
  PER: "PE", PHI: "PH", POL: "PL", POR: "PT", PUR: "PR", ROU: "RO", RSA: "ZA",
  RUS: "RU", SGP: "SG", SLO: "SI", SRB: "RS", SUI: "CH", SVK: "SK", SWE: "SE",
  THA: "TH", TPE: "TW", TUN: "TN", TUR: "TR", UKR: "UA", URU: "UY", USA: "US",
  UZB: "UZ", VEN: "VE", ZIM: "ZW"
};

const COUNTRY_NAME_TO_IOC = {
  "argentina": "ARG", "australia": "AUS", "austria": "AUT", "belarus": "BLR",
  "belgium": "BEL", "brazil": "BRA", "bulgaria": "BUL", "canada": "CAN",
  "chile": "CHI", "china": "CHN", "colombia": "COL", "croatia": "CRO",
  "czech republic": "CZE", "czechia": "CZE", "denmark": "DEN", "egypt": "EGY",
  "estonia": "EST", "finland": "FIN", "france": "FRA", "germany": "GER",
  "great britain": "GBR", "united kingdom": "GBR", "greece": "GRE",
  "hungary": "HUN", "india": "IND", "italy": "ITA", "japan": "JPN",
  "kazakhstan": "KAZ", "latvia": "LAT", "mexico": "MEX", "netherlands": "NED",
  "new zealand": "NZL", "norway": "NOR", "poland": "POL", "portugal": "POR",
  "romania": "ROU", "russia": "RUS", "serbia": "SRB", "slovakia": "SVK",
  "slovenia": "SLO", "south africa": "RSA", "south korea": "KOR", "spain": "ESP",
  "sweden": "SWE", "switzerland": "SUI", "tunisia": "TUN", "turkey": "TUR",
  "ukraine": "UKR", "united states": "USA", "usa": "USA", "uzbekistan": "UZB"
};

export function normalizeCountry(rawCodeOrName = "") {
  const cleaned = String(rawCodeOrName || "").trim();
  if (!cleaned) {
    return { countryCode: "INT", countryIso2: "" };
  }
  const upper = cleaned.toUpperCase();
  if (upper.length === 3 && IOC_TO_ISO2[upper]) {
    return { countryCode: upper, countryIso2: IOC_TO_ISO2[upper] };
  }
  if (upper.length === 2) {
    const matched = Object.entries(IOC_TO_ISO2).find(([, iso2]) => iso2 === upper);
    if (matched) {
      return { countryCode: matched[0], countryIso2: upper };
    }
    return { countryCode: upper, countryIso2: upper };
  }
  const byName = COUNTRY_NAME_TO_IOC[cleaned.toLowerCase()];
  if (byName) {
    return { countryCode: byName, countryIso2: IOC_TO_ISO2[byName] || "" };
  }
  return { countryCode: upper.slice(0, 3), countryIso2: "" };
}

export function slugifyPlayerId(tour, fullName) {
  const normalized = String(fullName || "unknown")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${String(tour || "atp").toLowerCase()}-${normalized}`;
}

export function toShortPlayerName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "TBD";
  const initial = parts[0][0].toUpperCase();
  const surname = parts.slice(1).join(" ");
  return `${initial}. ${surname}`;
}

export function normalizeSurface(rawSurface, tournamentName = "", calendarMeta = []) {
  const s = String(rawSurface || "").toLowerCase();
  if (s.includes("clay")) return "CLAY";
  if (s.includes("grass")) return "GRASS";
  if (s.includes("indoor")) return "INDOOR_HARD";
  if (s.includes("hard")) return "HARD";

  const lowerName = String(tournamentName || "").toLowerCase();
  for (const entry of calendarMeta) {
    if (lowerName.includes(entry.match)) {
      return entry.surface;
    }
  }
  return "HARD";
}

export function resolveTournamentMetadata(tournamentName, calendarMeta = []) {
  const lower = String(tournamentName || "").toLowerCase();
  for (const entry of calendarMeta) {
    if (lower.includes(entry.match)) {
      return {
        surface: entry.surface,
        category: entry.category,
        drawSize: entry.drawSize,
        city: entry.city
      };
    }
  }
  return { surface: "HARD", category: "TOUR_250", drawSize: 32, city: "" };
}

export function roundsForDrawSize(drawSize = 32) {
  if (drawSize >= 96) return ["R128", "R64", "R32", "R16", "QF", "SF", "F"];
  if (drawSize >= 48) return ["R64", "R32", "R16", "QF", "SF", "F"];
  if (drawSize >= 16) return ["R32", "R16", "QF", "SF", "F"];
  return ["RR", "SF", "F"];
}

export function normalizeRoundCode(rawRound, drawSize = 32) {
  const text = String(rawRound || "").trim().toLowerCase();
  if (!text) return roundsForDrawSize(drawSize)[0];
  if (text === "f" || (text.includes("final") && !text.includes("semi") && !text.includes("quarter"))) {
    return "F";
  }
  if (text === "sf" || text.includes("semi")) return "SF";
  if (text === "qf" || text.includes("quarter")) return "QF";
  if (text.includes("round robin") || text === "rr") return "RR";
  if (text.includes("128") || text === "r128") return "R128";
  if (text.includes("64") || text === "r64") return "R64";
  if (text.includes("32") || text === "r32") return "R32";
  if (text.includes("16") || text === "r16") return "R16";

  const roundNumMatch = text.match(/round\s*(\d+)|^r(\d+)$/);
  if (roundNumMatch) {
    const roundNumber = Number(roundNumMatch[1] || roundNumMatch[2]);
    const rounds = roundsForDrawSize(drawSize);
    const idx = Math.max(0, Math.min(rounds.length - 1, roundNumber - 1));
    return rounds[idx];
  }
  return text.toUpperCase().slice(0, 6);
}

export function validatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object") {
    return { valid: false, errors: ["Payload must be a JSON object"] };
  }
  if (payload.schemaVersion !== 1) errors.push("schemaVersion must equal 1");
  if (!payload.generatedAt || Number.isNaN(Date.parse(payload.generatedAt))) {
    errors.push("generatedAt must be a valid ISO-8601 UTC timestamp");
  }
  if (!Array.isArray(payload.grandSlams) || payload.grandSlams.length !== 4) {
    errors.push("grandSlams must contain exactly 4 Grand Slam entries");
  }
  if (!Array.isArray(payload.players) || payload.players.length === 0) {
    errors.push("players must be a non-empty array");
  } else {
    const seenIds = new Set();
    for (const p of payload.players) {
      if (!p.id || seenIds.has(p.id)) {
        errors.push(`Invalid or duplicate player id: ${p.id}`);
        break;
      }
      seenIds.add(p.id);
      if (!VALID_TOURS.has(p.tour)) errors.push(`Invalid tour for ${p.id}: ${p.tour}`);
      if (typeof p.rank !== "number" || p.rank < 1) errors.push(`Invalid rank for ${p.id}`);
      if (p.nextMatch) {
        if (!VALID_SURFACES.has(p.nextMatch.surface)) {
          errors.push(`Invalid nextMatch surface for ${p.id}`);
        }
        if (!VALID_MATCH_STATUSES.has(p.nextMatch.status)) {
          errors.push(`Invalid nextMatch status for ${p.id}`);
        }
      }
      if (p.tournamentPath) {
        if (!VALID_SURFACES.has(p.tournamentPath.surface)) {
          errors.push(`Invalid tournamentPath surface for ${p.id}`);
        }
        if (!VALID_PATH_STATUSES.has(p.tournamentPath.status)) {
          errors.push(`Invalid tournamentPath status for ${p.id}`);
        }
        if (!Array.isArray(p.tournamentPath.rounds) || p.tournamentPath.rounds.length < 3) {
          errors.push(`Invalid tournamentPath rounds for ${p.id}`);
        }
      }
    }
  }
  return { valid: errors.length === 0, errors };
}
