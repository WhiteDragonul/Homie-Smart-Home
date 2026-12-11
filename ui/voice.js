// House voice + sensor hook.
// speak(text): text-to-speech in the screen language; hub texts go through th() first. Romanian uses the hub's Piper voice
// (POST /api/tts, hub/homie/tts.py: natural, offline), other languages and a hub without Piper use window.speechSynthesis. The kiosk on the Pi (Bluetooth speaker) reads
// every hub `decisions.say`; the phone only reads its own assistant replies, so the house does not talk twice.
// handleSensorTrigger(sensorType, value): feeds a sensor reading into the hub, which decides (hub/homie):
// rooms / door / SOS change in the state, a "Decizii" entry is added, the counter goes up and the house speaks.
// Real readings do not pass through here: Arduino -> hub/homie/link.py -> hub.on("gas"|"motion"|...) -> same logic.
import { post } from "./core.js";
import { th, lang } from "./i18n.js";

export const isKiosk = () => ["127.0.0.1", "localhost", "::1"].includes(location.hostname) && !window.webkit;
let enabled = true, lastSay = null, queued = 0, piper = false;
const VOICE = { ro: "ro-RO", en: "en-GB", es: "es-ES", fr: "fr-FR", de: "de-DE" };
function pickVoice(code) {
  const all = window.speechSynthesis?.getVoices() || [];
  return all.find((v) => v.lang === code) || all.find((v) => v.lang?.startsWith(code.slice(0, 2))) || null;
}

// Piper clips play one after another; like the browser queue, a burst keeps only the newest when 2 are waiting.
// now (screen reader): stop what is playing and drop the queue, the newest button is said at once.
let chain = Promise.resolve(), waiting = 0, playing = null, turn = 0;
function piperSay(text, now) {
  if (now || waiting >= 2) { turn++; playing?.pause(); waiting = 0; chain = Promise.resolve(); }
  const mine = turn;
  waiting++;
  chain = chain.then(async () => {
    try {
      if (mine !== turn) return;
      const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (!r.ok) throw new Error("no_tts");
      const blob = await r.blob();
      if (mine !== turn) return;   // a newer text came while this one was made
      const url = URL.createObjectURL(blob);
      playing = new Audio(url);
      await new Promise((ok) => { playing.onended = playing.onerror = ok; playing.play().catch(ok); });
      URL.revokeObjectURL(url);
    } catch { browserSay(text); }   // this clip failed (signed out, Piper busy): the browser voice, Piper again next time
    finally { if (mine === turn) { waiting = Math.max(0, waiting - 1); playing = null; } }   // a dropped clip must not forget the one playing now
  });
}

export function speak(text, force = false, now = false) {
  if (!text || (!enabled && !force)) return;
  let said = th(String(text));
  if (lang() === "ro") said = said.replace(/\bHomie\b/gi, "Houmi");   // the name is said "houmi" (English), not "ho-mi-e"
  if (piper && lang() === "ro") return piperSay(said, now);
  if (now) { window.speechSynthesis?.cancel(); queued = 0; }
  browserSay(said);
}

function browserSay(said) {
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(said);
  u.lang = VOICE[lang()] || "en-GB";
  const voice = pickVoice(u.lang);
  if (voice) u.voice = voice;
  u.rate = 0.95;
  // The browser queues utterances (no overlap). A burst must not leave the house reading old news a minute later:
  // with 2 already waiting, drop them and say only the newest.
  if (queued >= 2) { speechSynthesis.cancel(); queued = 0; }
  queued++;
  u.onend = u.onerror = () => { queued = Math.max(0, queued - 1); };
  speechSynthesis.speak(u);
}

// Called on every state update.
let lastVoice = null;   // Homie's voice changed in Settings: say a short line in the new voice
export function watchVoice(s) {
  piper = !!s.tts?.ro;
  const v = s.tts?.voice;
  if (lastVoice && v && v !== lastVoice && lang() === "ro") speak("Bună, sunt Homie. Așa sună vocea mea acum.", true);
  if (v) lastVoice = v;
  const d = s.decisions;
  if (!d) return;
  enabled = d.voice !== false;
  if (!enabled) { window.speechSynthesis?.cancel(); playing?.pause(); }
  if (lastSay === null) { lastSay = d.say.id; return; }   // do not read old messages when the screen opens
  if (d.say.id !== lastSay) {
    lastSay = d.say.id;
    if (isKiosk()) speak(d.say.text);
  }
}

// Demo / simulation: the same events the Arduino sends (protocol/PROTOCOL.md). Works with the fake and the real Arduino
// (hub app.py SIM_EVENTS), not in the HOMIE_PROD build.
const EVENTS = {
  gas: (v) => ({ evt: "gas", level: v ?? 800 }),
  motion: (v) => ({ evt: "motion", room: v || "hol" }),
  light: (v) => ({ evt: "light", level: v ?? 5 }),
  temp: (v) => ({ evt: "climate", temp_c: v ?? 34, humidity: 45 }),
  intercom_key: (v) => ({ evt: "rfid", uid: v || "a1b2c3d4" }),
};
export function handleSensorTrigger(sensorType, value) {
  const make = EVENTS[sensorType];
  if (!make) return false;
  post("/api/dev/event", make(value));
  return true;
}
window.handleSensorTrigger = handleSensorTrigger;   // for tests from the browser console during the demo

// Keyboard shortcuts for the live demo: G gas, M motion, K intercom key, T high temperature.
const KEYS = { g: "gas", m: "motion", k: "intercom_key", t: "temp" };
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, [contenteditable]")) return;
  const type = KEYS[e.key.toLowerCase()];
  if (type) handleSensorTrigger(type);
});
