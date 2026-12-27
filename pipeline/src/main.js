import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeContentHash, mergeTennisData } from "./merger.js";
import { validatePayload } from "./schema.js";
import { BalldontlieProvider } from "./providers/balldontlie.js";
import { EspnProvider } from "./providers/espn.js";
import { MockProvider } from "./providers/mock.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PIPELINE_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = {
    provider: process.env.TENNIS_PROVIDER || "auto",
    output: path.resolve(PIPELINE_ROOT, "../public/v1/tennis_data.json"),
    copyFallback: null,
    forceWrite: false
  };
  for (const item of argv) {
    if (item.startsWith("--provider=")) args.provider = item.split("=")[1];
    else if (item.startsWith("--output=")) args.output = path.resolve(process.cwd(), item.split("=")[1]);
    else if (item.startsWith("--copy-fallback=")) args.copyFallback = path.resolve(process.cwd(), item.split("=")[1]);
    else if (item === "--force") args.forceWrite = true;
  }
  return args;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function fetchFromProvider(provider) {
  const [atpRankings, wtaRankings, atpScoreboard, wtaScoreboard] = await Promise.all([
    provider.fetchRankings("ATP"),
    provider.fetchRankings("WTA"),
    provider.fetchScoreboard("ATP"),
    provider.fetchScoreboard("WTA")
  ]);
  return { atpRankings, wtaRankings, atpScoreboard, wtaScoreboard };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const calendar = JSON.parse(
    fs.readFileSync(path.join(PIPELINE_ROOT, "data/calendar_2027.json"), "utf8")
  );
  const previousPayload = readJsonIfExists(args.output);

  let selectedProvider;
  if (args.provider === "mock") {
    selectedProvider = new MockProvider();
  } else if (args.provider === "balldontlie") {
    selectedProvider = new BalldontlieProvider(process.env.BDL_API_KEY, calendar.tournamentMetadata);
  } else if (args.provider === "espn") {
    selectedProvider = new EspnProvider(calendar.tournamentMetadata);
  } else {
    // Auto mode: prefer licensed BALLDONTLIE when API key is configured, else ESPN
    selectedProvider = process.env.BDL_API_KEY
      ? new BalldontlieProvider(process.env.BDL_API_KEY, calendar.tournamentMetadata)
      : new EspnProvider(calendar.tournamentMetadata);
  }

  console.log(`[deuce-pipeline] Fetching tennis data using provider: ${selectedProvider.name}`);
  let effectiveSource = selectedProvider.name;
  let fetched;
  try {
    fetched = await fetchFromProvider(selectedProvider);
  } catch (err) {
    console.warn(`[deuce-pipeline] Primary provider (${selectedProvider.name}) failed: ${err.message}`);
    if (args.provider === "auto" && selectedProvider.name === "balldontlie") {
      console.log("[deuce-pipeline] Falling back to ESPN provider...");
      effectiveSource = "espn";
      fetched = await fetchFromProvider(new EspnProvider(calendar.tournamentMetadata));
    } else if (previousPayload) {
      console.warn("[deuce-pipeline] Keeping previous valid snapshot untouched.");
      process.exit(0);
    } else {
      throw err;
    }
  }

  const merged = mergeTennisData({
    calendar,
    atpRankings: fetched.atpRankings,
    wtaRankings: fetched.wtaRankings,
    atpScoreboard: fetched.atpScoreboard,
    wtaScoreboard: fetched.wtaScoreboard,
    previousPayload,
    source: effectiveSource,
    minPlayersPerTour: args.provider === "mock" ? 15 : 40
  });

  const validation = validatePayload(merged);
  if (!validation.valid) {
    console.error("[deuce-pipeline] Validation failed:", validation.errors);
    process.exit(1);
  }

  const newHash = computeContentHash(merged);
  const oldHash = previousPayload ? computeContentHash(previousPayload) : null;

  if (!args.forceWrite && newHash === oldHash) {
    console.log("[deuce-pipeline] No data changes detected — skipping write to preserve HTTP ETag.");
    return;
  }

  const serialized = JSON.stringify(merged);
  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, serialized, "utf8");
  console.log(
    `[deuce-pipeline] Wrote ${args.output} (${(Buffer.byteLength(serialized) / 1024).toFixed(1)} KB, ${merged.players.length} players)`
  );

  if (args.copyFallback) {
    fs.mkdirSync(path.dirname(args.copyFallback), { recursive: true });
    fs.writeFileSync(args.copyFallback, serialized, "utf8");
    console.log(`[deuce-pipeline] Copied fallback snapshot to ${args.copyFallback}`);
  }
}

main().catch((err) => {
  console.error("[deuce-pipeline] Fatal error:", err);
  process.exit(1);
});
