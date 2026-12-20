# PaTalk — Apple Watch AI Companion (Phase 2.5)

A lightweight, watchOS 8.0+ personal AI assistant app with an animated 2D character face (**PaTalk**) designed for **Apple Watch Series 3** (watchOS 8.8.2, 272×340 and 312×390).

## Project Structure

- `shared/face-expressions.json` — Single source of truth for all 7 face states (`idle`, `listening`, `thinking`, `speaking`, `happy`, `confused`, `error`) and animation timings.
- `tools/gen_expressions.py` — Validates `shared/face-expressions.json` and generates:
  - `watch/TekWatch/FaceExpressions.generated.swift`
  - `web-prototype/expressions.js` (used as a `file://` fallback when opening the prototype directly)
- `web-prototype/index.html` — Plain HTML/CSS/JS interactive 272×340 watch face preview.
- `watch/project.yml` — XcodeGen spec targeting watchOS 8.0, Swift 5, single-target SwiftUI app (`com.yourname.assistantwatch`).
- `watch/TekWatch/` — SwiftUI source (`TekWatchApp.swift`, `FaceView.swift`, `ContentView.swift`, `AudioRecorder.swift`, `SpeechManager.swift`, `AssistantService.swift`, `AssistantCoordinator.swift`, `ActionHandler.swift`, `Secrets.swift.example`, `FaceExpressions.generated.swift`).
- `worker/` — Cloudflare Worker backend with local command router, modular AI providers, rate limiting, and privacy-safe telemetry.
- `.github/workflows/watch-build.yml` — GitHub Actions CI workflow running Worker typecheck/tests (`ubuntu-latest`) and the watchOS Simulator build (`macos-26`, Xcode 26.x).

## 1. Opening the Web Prototype

You can open `web-prototype/index.html` directly by **double-clicking** it in Windows File Explorer.

- It renders a 272×340 `#000000` watch screen with rounded corners, buttons for all 7 states, a **Mic Level** slider, and an **Amplitude** slider.
- When opened via `file://`, it uses `web-prototype/expressions.js` (generated from `shared/face-expressions.json`).
- If you serve the repo over HTTP (e.g., `python -m http.server` from the repo root and visit `http://localhost:8000/web-prototype/`), it fetches `../shared/face-expressions.json` directly.

## 2. Regenerating Expressions (JSON → Swift & JS)

Whenever you edit `shared/face-expressions.json`, run:

```powershell
python tools/gen_expressions.py
```

Commit `shared/face-expressions.json`, `watch/TekWatch/FaceExpressions.generated.swift`, and `web-prototype/expressions.js` together. CI checks that `tools/gen_expressions.py` leaves no uncommitted diff.

## 3. Cloudflare Worker Backend (Phase 2.5)

The backend lives in `worker/` and keeps all API keys and tokens off the watch.

- **Auth**: Every `POST /ask` request must include `X-App-Token` matching the `APP_TOKEN` secret (missing/invalid returns `401`).
- **Local Command Router (`worker/src/router/`)**: Text-only requests (such as from the watch **Dictate** button) are matched locally for time, date/day, safe math, small talk, and watch commands (`stop`, `repeat`, `clear`, `mute`, `unmute`, `shorter`/`longer` answers) with **zero AI cost**. Audio always goes straight to the AI provider in a single call.
- **Modular Providers (`worker/src/providers/`)**:
  - `gemini.ts` — Default provider (`GEMINI_MODEL: "gemini-3.5-flash-lite"`, `thinkingLevel: "MINIMAL"`, Google Search grounding controlled by `ENABLE_SEARCH`).
  - `openai.ts` — Stub only (not wired up). **Note:** OpenAI API access requires its own API key (`OPENAI_API_KEY`) and separate paid API billing — it is **not** included with ChatGPT Free. Official, key-based APIs only; never use scraping or unofficial consumer endpoints.
- **Response Length**: Configured via `RESPONSE_LENGTH` (`short` = 150 tokens, `normal` = 400 tokens, `detailed` = 800 tokens), overridable per request with `length`.
- **Limits & Rate Limiting**: Text ≤ 500 chars, audio ≤ 1 MB, audio < 2 KB rejected locally (`local:short_audio`), global Cloudflare Rate Limiting binding (`ASK_RATE_LIMITER`: 30 req/min).

### Local Worker Dev & Tests

```powershell
cd worker
npm install
Copy-Item .dev.vars.example .dev.vars   # add GEMINI_API_KEY and APP_TOKEN
npm run types
npm run typecheck
npm test                                # Vitest unit tests (router & math parser)
npm run dev
```

In a second terminal, run the live smoke test against the running Worker:

```powershell
cd worker
npm run test:live
```

### Deploy to Cloudflare

```powershell
cd worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put APP_TOKEN
npm run deploy
```

After deploying, update `AssistantConfig.defaultBackendURL` in `watch/TekWatch/TekWatchApp.swift`, copy `watch/TekWatch/Secrets.swift.example` to `watch/TekWatch/Secrets.swift` (gitignored), and set `Secrets.appToken` to the same value as `APP_TOKEN`.

### Usage Logs & Analytics (No Personal Data)

Every `/ask` request emits **one** structured JSON log line to Workers Logs (with `observability.enabled` and `observability.traces.enabled` turned on) and **one** data point to Workers Analytics Engine dataset `patalk_usage` (`USAGE_ANALYTICS`).

**Exact fields tracked (and nothing else):**
- `hourUtc` (UTC hour bucket, e.g. `2026-12-20T08:00:00.000Z`)
- `route` (e.g. `local:math`, `local:time`, `local:short_audio`, `provider:gemini`)
- `provider` (`none`, `gemini`, `openai`)
- `model` (`none`, `gemini-3.5-flash-lite`, etc.)
- `audio` (boolean; stored as `1`/`0` in Analytics Engine)
- `length` (`short`, `normal`, `detailed`)
- `status` (`ok`, `error`, `rate_limited`, `unauthorized`)
- `errorType` (short code or `null`)
- `latencyMs` (number)
- `inputTokens` (number)
- `outputTokens` (number)
- `searched` (boolean; stored as `1`/`0` in Analytics Engine)

Request text, audio, transcripts, replies, IP addresses, user agents, tokens, and headers are **never** logged or stored.

**How to view:**
- **Workers Logs**: Cloudflare Dashboard → **Workers & Pages** → `tek-assistant-worker` → **Observability** / **Logs** (or run `npx wrangler tail` locally).
- **Analytics Engine SQL**: Cloudflare Dashboard → **Workers & Pages** → **Analytics Engine** → query `patalk_usage`, e.g.:
  ```sql
  SELECT
    blob1 AS hour_utc,
    blob2 AS route,
    blob6 AS status,
    SUM(_sample_interval) AS requests,
    AVG(double2) AS avg_latency_ms,
    SUM(double3 * _sample_interval) AS input_tokens,
    SUM(double4 * _sample_interval) AS output_tokens
  FROM patalk_usage
  GROUP BY hour_utc, route, status
  ORDER BY hour_utc DESC
  ```

## 4. What the Mac Session Will Need (Later)

When you are ready to sign and install on your Apple Watch Series 3:

1. Install Xcode 26.x and XcodeGen (`brew install xcodegen`).
2. If the watchOS platform isn't installed yet in Xcode, run `xcodebuild -downloadPlatform watchOS`.
3. Copy `watch/TekWatch/Secrets.swift.example` to `watch/TekWatch/Secrets.swift` and fill in your `APP_TOKEN`.
4. Generate the Xcode project:
   ```bash
   xcodegen generate --spec watch/project.yml
   ```
5. Open `watch/TekWatch.xcodeproj` in Xcode.
6. In **Signing & Capabilities**, select your Apple Developer Team and change the placeholder bundle ID (`com.yourname.assistantwatch`) to your own unique identifier.
7. Pair/connect your iPhone + Apple Watch Series 3 (watchOS 8.8.2), select the watch as the run destination, and build & run.

### Add the Complication to Your Watch Face

1. Press and hold your Apple Watch face, then tap **Customize** (or **Edit**).
2. Swipe to the **Complications** page and tap a complication slot (Modular, Utilitarian, Circular, or X-Large).
3. Turn the Digital Crown to choose **PaTalk**.
4. Press the Digital Crown to save — tapping the complication now opens PaTalk in one tap.
