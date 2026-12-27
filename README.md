# Deuce: Tennis Widgets — Legal & Public Data Feed

Public repository powering GitHub Pages for **Deuce: Tennis Widgets**:

- **Live JSON Feed (v1):** `https://mikolajelgert.github.io/deuce-legal/v1/tennis_data.json`
- **Privacy Policy:** `https://mikolajelgert.github.io/deuce-legal/privacy.html`
- **Terms of Use:** `https://mikolajelgert.github.io/deuce-legal/terms.html`

## Automated Refresh (GitHub Actions)
`.github/workflows/update-tennis-data.yml` runs every 30 minutes (`schedule` + manual `workflow_dispatch`):
1. Runs zero-dependency Node.js unit tests (`pipeline/test/pipeline.test.js`).
2. Fetches ATP & WTA rankings and tournament schedules via `BalldontlieProvider` (when `BDL_API_KEY` secret is configured) or `EspnProvider` fallback, merged with curated `pipeline/data/calendar_2027.json`.
3. Validates schema and sanity guards before deploying `public/` to GitHub Pages.
