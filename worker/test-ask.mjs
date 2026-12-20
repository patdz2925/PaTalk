import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = (process.env.WORKER_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");

function loadAppToken() {
  if (process.env.APP_TOKEN) {
    return process.env.APP_TOKEN.trim();
  }
  const devVarsPath = path.join(__dirname, ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const content = fs.readFileSync(devVarsPath, "utf8");
    const match = content.match(/^APP_TOKEN=(.+)$/m);
    if (match) {
      return match[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`FAIL: ${message}`);
  }
}

async function run() {
  const appToken = loadAppToken();
  assert(appToken.length > 0, "Set APP_TOKEN env var or add APP_TOKEN to worker/.dev.vars");

  // 1. /health
  console.log(`1. GET ${BASE_URL}/health`);
  const healthRes = await fetch(`${BASE_URL}/health`);
  assert(healthRes.status === 200, `expected 200, got ${healthRes.status}`);
  console.log("   OK:", await healthRes.json());

  // 2. Missing X-App-Token -> 401
  console.log(`2. POST ${BASE_URL}/ask (no token -> expect 401)`);
  const unauthRes = await fetch(`${BASE_URL}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "2+2" }),
  });
  assert(unauthRes.status === 401, `expected 401, got ${unauthRes.status}`);
  console.log("   OK: got 401");

  // 3. Text routed locally (no Gemini call)
  console.log(`3. POST ${BASE_URL}/ask (local math route)`);
  const localRes = await fetch(`${BASE_URL}/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Token": appToken,
    },
    body: JSON.stringify({ text: "12 times 15", tz: "Asia/Manila" }),
  });
  assert(localRes.status === 200, `expected 200, got ${localRes.status}`);
  const localJson = await localRes.json();
  assert(localJson.route?.startsWith("local:"), `expected local:* route, got ${localJson.route}`);
  assert(localJson.reply === "180", `expected reply "180", got "${localJson.reply}"`);
  console.log("   OK:", localJson);

  // 4. Tiny audio (< 2 KB) rejected locally
  console.log(`4. POST ${BASE_URL}/ask (short audio < 2 KB)`);
  const shortAudioRes = await fetch(`${BASE_URL}/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Token": appToken,
    },
    body: JSON.stringify({
      audioBase64: Buffer.alloc(512, 0).toString("base64"),
      audioMimeType: "audio/mp4",
    }),
  });
  assert(shortAudioRes.status === 200, `expected 200, got ${shortAudioRes.status}`);
  const shortAudioJson = await shortAudioRes.json();
  assert(shortAudioJson.route === "local:short_audio", `unexpected route ${shortAudioJson.route}`);
  assert(shortAudioJson.emotion === "confused", `unexpected emotion ${shortAudioJson.emotion}`);
  console.log("   OK:", shortAudioJson);

  // 5. Text sent to provider
  console.log(`5. POST ${BASE_URL}/ask (provider text route)`);
  const providerRes = await fetch(`${BASE_URL}/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-App-Token": appToken,
    },
    body: JSON.stringify({ text: "What is the capital of Japan?", length: "short" }),
  });
  assert(providerRes.status === 200, `expected 200, got ${providerRes.status}`);
  const providerJson = await providerRes.json();
  assert(providerJson.route?.startsWith("provider:"), `expected provider:* route, got ${providerJson.route}`);
  assert(typeof providerJson.reply === "string" && providerJson.reply.length > 0, "empty provider reply");
  console.log("   OK:", providerJson);

  // 6. Optional sample .m4a audio test
  const samplePath = process.env.SAMPLE_M4A || path.join(__dirname, "sample.m4a");
  if (fs.existsSync(samplePath)) {
    console.log(`6. POST ${BASE_URL}/ask (audio from ${samplePath})`);
    const audioBytes = fs.readFileSync(samplePath);
    const audioRes = await fetch(`${BASE_URL}/ask`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-App-Token": appToken,
      },
      body: JSON.stringify({
        audioBase64: audioBytes.toString("base64"),
        audioMimeType: "audio/mp4",
        length: "short",
      }),
    });
    assert(audioRes.status === 200, `expected 200, got ${audioRes.status}`);
    console.log("   OK:", await audioRes.json());
  } else {
    console.log(`6. SKIP audio test (no file at ${samplePath})`);
  }

  console.log("All smoke checks passed.");
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
