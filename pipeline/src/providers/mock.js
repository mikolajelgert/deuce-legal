import { normalizeCountry, slugifyPlayerId, toShortPlayerName } from "../schema.js";

const ATP_SEED_PLAYERS = [
  ["Jannik Sinner", "ITA", 1, 0, 11830],
  ["Carlos Alcaraz", "ESP", 2, 1, 9620],
  ["Alexander Zverev", "GER", 3, -1, 8135],
  ["Taylor Fritz", "USA", 4, 0, 5350],
  ["Novak Djokovic", "SRB", 5, 1, 4910],
  ["Jack Draper", "GBR", 6, 2, 4640],
  ["Alex de Minaur", "AUS", 7, -1, 4215],
  ["Casper Ruud", "NOR", 8, -1, 4055],
  ["Andrey Rublev", "RUS", 9, 0, 3890],
  ["Daniil Medvedev", "RUS", 10, -2, 3760],
  ["Holger Rune", "DEN", 11, 1, 3420],
  ["Tommy Paul", "USA", 12, 0, 3310],
  ["Ben Shelton", "USA", 13, 2, 3195],
  ["Lorenzo Musetti", "ITA", 14, -1, 3040],
  ["Grigor Dimitrov", "BUL", 15, 0, 2910],
  ["Hubert Hurkacz", "POL", 16, 1, 2780],
  ["Frances Tiafoe", "USA", 17, -1, 2650],
  ["Arthur Fils", "FRA", 18, 2, 2540],
  ["Ugo Humbert", "FRA", 19, -1, 2415],
  ["Stefanos Tsitsipas", "GRE", 20, -2, 2380],
  ["Felix Auger-Aliassime", "CAN", 21, 1, 2245],
  ["Sebastian Korda", "USA", 22, 0, 2180],
  ["Tomas Machac", "CZE", 23, 3, 2110],
  ["Karen Khachanov", "RUS", 24, -1, 2030],
  ["Francisco Cerundolo", "ARG", 25, 1, 1985]
];

const WTA_SEED_PLAYERS = [
  ["Aryna Sabalenka", "BLR", 1, 0, 9986],
  ["Iga Swiatek", "POL", 2, 0, 8640],
  ["Coco Gauff", "USA", 3, 0, 7125],
  ["Jessica Pegula", "USA", 4, 1, 6180],
  ["Jasmine Paolini", "ITA", 5, -1, 5690],
  ["Mirra Andreeva", "RUS", 6, 2, 5240],
  ["Madison Keys", "USA", 7, 0, 4895],
  ["Qinwen Zheng", "CHN", 8, -2, 4710],
  ["Elena Rybakina", "KAZ", 9, 0, 4490],
  ["Emma Navarro", "USA", 10, 1, 4120],
  ["Paula Badosa", "ESP", 11, -1, 3840],
  ["Daria Kasatkina", "AUS", 12, 0, 3510],
  ["Karolina Muchova", "CZE", 13, 2, 3360],
  ["Diana Shnaider", "RUS", 14, 0, 3190],
  ["Barbora Krejcikova", "CZE", 15, -2, 3040],
  ["Beatriz Haddad Maia", "BRA", 16, 0, 2890],
  ["Amanda Anisimova", "USA", 17, 3, 2775],
  ["Donna Vekic", "CRO", 18, -1, 2610],
  ["Marta Kostyuk", "UKR", 19, 0, 2530],
  ["Magdalena Frech", "POL", 20, 2, 2390],
  ["Jelena Ostapenko", "LAT", 21, -1, 2285],
  ["Elina Svitolina", "UKR", 22, 1, 2210],
  ["Clara Tauson", "DEN", 23, 3, 2140],
  ["Naomi Osaka", "JPN", 24, 4, 2060],
  ["Emma Raducanu", "GBR", 25, 2, 1970]
];

function hoursFromNowIso(hours) {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function buildSeedRows(tour, rows) {
  return rows.map(([name, ioc, rank, delta, points]) => {
    const { countryCode, countryIso2 } = normalizeCountry(ioc);
    return {
      id: slugifyPlayerId(tour, name),
      name,
      shortName: toShortPlayerName(name),
      tour,
      countryCode,
      countryIso2,
      rank,
      rankDelta: delta,
      points
    };
  });
}

export class MockProvider {
  constructor() {
    this.name = "mock";
  }

  async fetchRankings(tour) {
    return tour === "ATP"
      ? buildSeedRows("ATP", ATP_SEED_PLAYERS)
      : buildSeedRows("WTA", WTA_SEED_PLAYERS);
  }

  async fetchScoreboard(tour) {
    const matchesByPlayerId = new Map();
    const today = new Date().toISOString().slice(0, 10);

    if (tour === "WTA") {
      matchesByPlayerId.set("wta-iga-swiatek", [
        {
          matchId: "bris27-w-r32-swiatek",
          tournamentId: "wta-brisbane-2027",
          tournamentName: "Brisbane International",
          tournamentCategory: "TOUR_500",
          surface: "HARD",
          drawSize: 32,
          round: "R32",
          seed: 2,
          drawSection: "Q4",
          opponentName: "M. Kostyuk",
          opponentCountryIso2: "UA",
          opponentRank: 19,
          scheduledAt: hoursFromNowIso(-48),
          timeConfirmed: true,
          status: "COMPLETED",
          won: true,
          score: "6-2, 6-3"
        },
        {
          matchId: "bris27-w-r16-swiatek",
          tournamentId: "wta-brisbane-2027",
          tournamentName: "Brisbane International",
          tournamentCategory: "TOUR_500",
          surface: "HARD",
          drawSize: 32,
          round: "R16",
          seed: 2,
          drawSection: "Q4",
          opponentName: "E. Raducanu",
          opponentCountryIso2: "GB",
          opponentRank: 25,
          scheduledAt: hoursFromNowIso(-22),
          timeConfirmed: true,
          status: "COMPLETED",
          won: true,
          score: "6-3, 6-1"
        },
        {
          matchId: "bris27-w-qf-swiatek",
          tournamentId: "wta-brisbane-2027",
          tournamentName: "Brisbane International",
          tournamentCategory: "TOUR_500",
          surface: "HARD",
          drawSize: 32,
          round: "QF",
          seed: 2,
          drawSection: "Q4",
          potentialNextOpponent: "Winner of E. Navarro / M. Andreeva",
          opponentName: "D. Kasatkina",
          opponentCountryIso2: "AU",
          opponentRank: 12,
          scheduledAt: hoursFromNowIso(9),
          timeConfirmed: true,
          status: "UPCOMING",
          won: false,
          score: ""
        }
      ]);

      matchesByPlayerId.set("wta-aryna-sabalenka", [
        {
          matchId: "bris27-w-r16-sabalenka",
          tournamentId: "wta-brisbane-2027",
          tournamentName: "Brisbane International",
          tournamentCategory: "TOUR_500",
          surface: "HARD",
          drawSize: 32,
          round: "R16",
          seed: 1,
          drawSection: "Q1",
          opponentName: "N. Osaka",
          opponentCountryIso2: "JP",
          opponentRank: 24,
          scheduledAt: hoursFromNowIso(-20),
          timeConfirmed: true,
          status: "COMPLETED",
          won: true,
          score: "6-4, 6-2"
        },
        {
          matchId: "bris27-w-qf-sabalenka",
          tournamentId: "wta-brisbane-2027",
          tournamentName: "Brisbane International",
          tournamentCategory: "TOUR_500",
          surface: "HARD",
          drawSize: 32,
          round: "QF",
          seed: 1,
          drawSection: "Q1",
          potentialNextOpponent: "Winner of J. Pegula / E. Rybakina",
          opponentName: "P. Badosa",
          opponentCountryIso2: "ES",
          opponentRank: 11,
          scheduledAt: hoursFromNowIso(6),
          timeConfirmed: true,
          status: "UPCOMING",
          won: false,
          score: ""
        }
      ]);

      matchesByPlayerId.set("wta-coco-gauff", [
        {
          matchId: "uc27-w-sf-gauff",
          tournamentId: "wta-united-cup-2027",
          tournamentName: "United Cup",
          tournamentCategory: "TEAM",
          surface: "HARD",
          drawSize: 32,
          round: "SF",
          seed: 3,
          drawSection: "Q2",
          opponentName: "J. Paolini",
          opponentCountryIso2: "IT",
          opponentRank: 5,
          scheduledAt: hoursFromNowIso(-14),
          timeConfirmed: true,
          status: "COMPLETED",
          won: true,
          score: "6-4, 6-2"
        }
      ]);

      return {
        activeTournaments: [
          {
            id: "wta-brisbane-2027",
            name: "Brisbane International",
            tour: "WTA",
            category: "TOUR_500",
            surface: "HARD",
            city: "Brisbane",
            drawSize: 32,
            roundLabel: "QF",
            startDate: today,
            endDate: today
          }
        ],
        matchesByPlayerId
      };
    }

    // ATP mock matches
    matchesByPlayerId.set("atp-jannik-sinner", [
      {
        matchId: "bris27-m-r32-sinner",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "R32",
        seed: 1,
        drawSection: "Q1",
        opponentName: "F. Auger-Aliassime",
        opponentCountryIso2: "CA",
        opponentRank: 21,
        scheduledAt: hoursFromNowIso(-46),
        timeConfirmed: true,
        status: "COMPLETED",
        won: true,
        score: "6-3, 6-2"
      },
      {
        matchId: "bris27-m-r16-sinner",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "R16",
        seed: 1,
        drawSection: "Q1",
        opponentName: "B. Shelton",
        opponentCountryIso2: "US",
        opponentRank: 13,
        scheduledAt: hoursFromNowIso(-18),
        timeConfirmed: true,
        status: "COMPLETED",
        won: true,
        score: "6-4, 7-6(4)"
      },
      {
        matchId: "bris27-m-qf-sinner",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "QF",
        seed: 1,
        drawSection: "Q1",
        potentialNextOpponent: "Winner of T. Fritz / J. Draper",
        opponentName: "G. Dimitrov",
        opponentCountryIso2: "BG",
        opponentRank: 15,
        scheduledAt: hoursFromNowIso(5),
        timeConfirmed: true,
        status: "UPCOMING",
        won: false,
        score: ""
      }
    ]);

    matchesByPlayerId.set("atp-carlos-alcaraz", [
      {
        matchId: "bris27-m-r16-alcaraz",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "R16",
        seed: 2,
        drawSection: "Q4",
        opponentName: "A. Fils",
        opponentCountryIso2: "FR",
        opponentRank: 18,
        scheduledAt: hoursFromNowIso(-24),
        timeConfirmed: true,
        status: "COMPLETED",
        won: true,
        score: "6-4, 6-3"
      },
      {
        matchId: "bris27-m-qf-alcaraz",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "QF",
        seed: 2,
        drawSection: "Q4",
        potentialNextOpponent: "Winner of N. Djokovic / H. Rune",
        opponentName: "A. de Minaur",
        opponentCountryIso2: "AU",
        opponentRank: 7,
        scheduledAt: hoursFromNowIso(11),
        timeConfirmed: true,
        status: "UPCOMING",
        won: false,
        score: ""
      }
    ]);

    matchesByPlayerId.set("atp-hubert-hurkacz", [
      {
        matchId: "uc27-m-r16-hurkacz",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "R16",
        seed: 7,
        drawSection: "Q3",
        opponentName: "S. Korda",
        opponentCountryIso2: "US",
        opponentRank: 22,
        scheduledAt: hoursFromNowIso(-30),
        timeConfirmed: true,
        status: "COMPLETED",
        won: true,
        score: "7-6(5), 6-4"
      },
      {
        matchId: "uc27-m-qf-hurkacz",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "QF",
        seed: 7,
        drawSection: "Q3",
        potentialNextOpponent: "Winner of C. Alcaraz / A. de Minaur",
        opponentName: "N. Djokovic",
        opponentCountryIso2: "SRB",
        opponentRank: 5,
        scheduledAt: hoursFromNowIso(14),
        timeConfirmed: false,
        status: "UPCOMING",
        won: false,
        score: ""
      }
    ]);

    matchesByPlayerId.set("atp-novak-djokovic", [
      {
        matchId: "bris27-m-r16-djokovic",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "R16",
        seed: 5,
        drawSection: "Q3",
        opponentName: "F. Tiafoe",
        opponentCountryIso2: "US",
        opponentRank: 17,
        scheduledAt: hoursFromNowIso(-16),
        timeConfirmed: true,
        status: "COMPLETED",
        won: true,
        score: "6-3, 7-5"
      },
      {
        matchId: "bris27-m-qf-djokovic",
        tournamentId: "atp-brisbane-2027",
        tournamentName: "Brisbane International",
        tournamentCategory: "TOUR_500",
        surface: "HARD",
        drawSize: 32,
        round: "QF",
        seed: 5,
        drawSection: "Q3",
        potentialNextOpponent: "Winner of C. Alcaraz / A. de Minaur",
        opponentName: "H. Hurkacz",
        opponentCountryIso2: "PL",
        opponentRank: 16,
        scheduledAt: hoursFromNowIso(14),
        timeConfirmed: false,
        status: "UPCOMING",
        won: false,
        score: ""
      }
    ]);

    return {
      activeTournaments: [
        {
          id: "atp-brisbane-2027",
          name: "Brisbane International",
          tour: "ATP",
          category: "TOUR_500",
          surface: "HARD",
          city: "Brisbane",
          drawSize: 32,
          roundLabel: "QF",
          startDate: today,
          endDate: today
        }
      ],
      matchesByPlayerId
    };
  }
}
