// On-screen keyboard for the Pi touchscreen (the kiosk has no system keyboard).
// kbdHTML() + put() are shared with the login screens (auth.js draws its own copy inside #lock).
// For every other text field in the app: tap the field -> the keyboard slides up at the bottom; tap anywhere else,
// the down arrow or Done -> it goes away. Keys never take the focus, so the caret stays in the field.
// Only on the touchscreen (the hub says so in /api/auth/status); phones and PCs have their own keyboard.
// The keyboard height goes into --osk-h. A field inside [data-osk-lift] (the Homie bar) lifts that box just above the
// keyboard while typing, so what you write stays visible. Done/Next in a form sends it (like Enter).
import { esc } from "./cards/util.js";
import { setHTML } from "./core.js";
import { t } from "./i18n.js";

const ROWS = { a: ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"], A: ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"],
  s: ["1234567890", "!#$%&*+=?^", "_-~()[]{}", "'\";:,/\\|"] };

export function kbdHTML(layer, okText = t("Next")) {
  const keys = (r) => [...r].map((k) => `<button type="button" data-k="${esc(k)}">${esc(k)}</button>`).join("");
  return `<div class="au-kbd">${ROWS[layer].map((r, i) => `<div>${i === 3 ? `<button type="button" class="w${layer === "A" ? " on" : ""}" data-kx="shift">&#8679;</button>` : ""}${keys(r)}${i === 3 ? `<button type="button" class="w" data-kx="back">&#9003;</button>` : ""}</div>`).join("")}
    <div><button type="button" class="w" data-kx="hide" aria-label="${esc(t("Hide keyboard"))}"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><button type="button" class="w" data-kx="sym">${layer === "s" ? "abc" : "#+="}</button><button type="button" data-k="@">@</button>
    <button type="button" data-k=".">.</button><button type="button" class="space" data-k=" ">${esc(t("space"))}</button>
    <button type="button" class="w" data-k=".com">.com</button><button type="button" class="w ok" data-kx="next">${esc(okText)}</button></div></div>`;
}

// Inserts text at the caret (or deletes one char). Email fields have no caret API in Chromium (setRangeText throws),
// so for them the text simply goes at the end. Fires "input" like real typing (search boxes filter on it).
export function put(inp, text, back) {
  const v = inp.value;
  let a = v.length, z = v.length;
  try { if (inp.selectionStart !== null) { a = inp.selectionStart; z = inp.selectionEnd; } } catch {}
  if (back && a === z) a = Math.max(0, a - 1);
  if (inp.maxLength > 0 && !back && v.length - (z - a) + text.length > inp.maxLength) return;
  inp.value = v.slice(0, a) + text + v.slice(z);
  try { inp.setSelectionRange(a + text.length, a + text.length); } catch {}
  inp.dispatchEvent(new Event("input", { bubbles: true }));
}

// ---------- the app-wide keyboard (everything outside the login screens) ----------
const TEXT = 'input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="password"], input[type="url"], input[type="tel"], input[type="number"], textarea';
let touch = false, box = null, field = null, layer = "a", lifted = null;
fetch("/api/auth/status").then((r) => r.json()).then((s) => { touch = !!s.touchscreen; }).catch(() => {});

function draw() { setHTML(box, kbdHTML(layer, t("Done"))); }

function show(inp) {
  field = inp;
  if (!box) { box = document.createElement("div"); box.id = "osk"; document.body.append(box); }
  layer = "a";
  draw();
  box.hidden = false;
  document.body.classList.add("osk-open");
  document.body.style.setProperty("--osk-h", `${box.offsetHeight}px`);
  lifted?.classList.remove("osk-lift");
  lifted = inp.closest("[data-osk-lift]");
  lifted?.classList.add("osk-lift");
  requestAnimationFrame(() => inp.scrollIntoView({ block: "nearest" }));
  inp.dispatchEvent(new Event("osk", { bubbles: true }));   // listeners (Homie page) can scroll their content
}

function hide() {
  field = null;
  if (box) box.hidden = true;
  document.body.classList.remove("osk-open");
  lifted?.classList.remove("osk-lift");
  lifted = null;
  document.activeElement?.blur?.();
}

function press(b) {
  if (!field?.isConnected) return hide();   // the page was redrawn without the field
  const x = b.dataset.kx;
  if (x === "next" && field.form) { const f = field.form; hide(); return f.requestSubmit(); }
  if (x === "hide" || x === "next") return hide();
  if (b.dataset.k !== undefined) { put(field, b.dataset.k, false); if (layer === "A") { layer = "a"; draw(); } }
  else if (x === "back") put(field, "", true);
  else if (x === "shift") { layer = layer === "A" ? "a" : "A"; draw(); }
  else if (x === "sym") { layer = layer === "s" ? "a" : "s"; draw(); }
  field.focus();
}

document.addEventListener("pointerdown", (ev) => {
  if (!touch || ev.target.closest?.("#lock")) return;   // the login screens have their own keyboard
  const k = ev.target.closest?.("#osk button");
  if (k) { ev.preventDefault(); return press(k); }
  const inp = ev.target.closest?.(TEXT);
  if (inp && !inp.readOnly && !inp.disabled) show(inp);
  else if (field && !ev.target.closest?.("#osk") && !ev.target.closest?.("[data-osk-keep]")) hide();   // one tap anywhere else closes it
}, true);   // capture: boxes that stop pointerdown (the Homie bar on the home grid) still get the keyboard
