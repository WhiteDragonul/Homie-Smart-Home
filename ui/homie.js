// Homie, the assistant's face: a small smiling 3D house (img/homie.webp, mouth painted out) in the style
// of the app icons. The mouth is SVG on top, so it can smile, grin, say "o", frown and talk. CSS-only animation:
// it breathes and sways, the window glows, the chimney puffs smoke; a tap makes it hop, spin or wiggle.
// The HTML only changes with the mood, so the 1 s re-render does not restart it. Positions are % of homie.webp.
// It keeps moving with "reduce motion" on (the !important beats liquid.css): Homie is the one thing meant to look alive.
const CSS = `
.homie { display: block; position: relative; width: 100%; max-width: 170px; aspect-ratio: 1; margin: 0 auto 6px;
  cursor: pointer; -webkit-tap-highlight-color: transparent; }
.homie .hm-body { position: absolute; inset: 0; transform-origin: 50% 92%; animation: hm-idle 3.6s ease-in-out infinite !important; }
.homie img { display: block; width: 100%; height: 100%; filter: drop-shadow(0 6px 10px rgba(0,0,0,.35)); transition: filter .6s; pointer-events: none; }
.homie .hm-glow { position: absolute; left: 82.6%; top: 67%; width: 22%; height: 26%; translate: -50% -50%; border-radius: 50%;
  background: radial-gradient(rgba(255,196,90,.85), rgba(255,140,30,0) 70%); mix-blend-mode: screen; animation: hm-glow 2.8s ease-in-out infinite !important; }
.homie .hm-puff { position: absolute; left: 70%; top: 0; width: 11%; aspect-ratio: 1; border-radius: 50%; opacity: 0;
  background: radial-gradient(rgba(255,244,232,.8), rgba(255,244,232,0) 70%); animation: hm-puff 3.6s ease-out infinite !important; }
.homie .hm-puff:nth-of-type(2) { animation-delay: 1.2s !important; } .homie .hm-puff:nth-of-type(3) { animation-delay: 2.4s !important; }
.homie .hm-dots { position: absolute; left: 50%; top: -14%; translate: -50% 0; display: flex; gap: 6%; width: 36%; justify-content: center; }
.homie .hm-dots i { width: 22%; aspect-ratio: 1; border-radius: 50%; background: #ffb066; animation: hm-dot 1.2s infinite !important; }
.homie .hm-dots i:nth-child(2) { animation-delay: .2s !important; } .homie .hm-dots i:nth-child(3) { animation-delay: .4s !important; }
/* mouth: one shape shown per mood */
.homie .hm-mouth { position: absolute; left: 30.3%; top: 62.6%; width: 14%; height: 9.2%; overflow: visible; }
.homie .hm-mouth > * { opacity: 0; transition: opacity .15s; }
.homie .m-smile, .homie.happy .m-grin, .homie.curious .m-o, .homie.sad .m-frown, .homie.talk .m-talk { opacity: 1; }
.homie.happy .m-smile, .homie.curious .m-smile, .homie.sad .m-smile, .homie.talk .m-smile,
.homie.talk .m-grin, .homie.talk .m-o, .homie.talk .m-frown { opacity: 0; }
.homie .m-talk { transform-box: fill-box; transform-origin: 50% 0; animation: hm-talk .26s ease-in-out infinite alternate !important; }
/* thinking: head tilted, quicker smoke */
.homie.curious .hm-body { animation: hm-think 2.4s ease-in-out infinite !important; }
.homie.curious .hm-puff { animation-duration: 2.2s !important; }
/* answered: a happy hop with squash and stretch, window bright */
.homie.happy .hm-body { animation: hm-hop 2.2s cubic-bezier(.3, .7, .4, 1) infinite !important; }
.homie.happy .hm-glow { animation-duration: 1.1s !important; }
/* talking (typing its answer): little bobs in time with the mouth */
.homie.talk .hm-body { animation: hm-chat .52s ease-in-out infinite !important; }
/* error: droops, colours fade, light and smoke off */
.homie.sad .hm-body { animation: hm-sad 4s ease-in-out infinite !important; }
.homie.sad img { filter: grayscale(.55) brightness(.8) drop-shadow(0 6px 10px rgba(0,0,0,.35)); }
.homie.sad .hm-glow, .homie.sad .hm-puff { display: none; }
/* tap: the outer box moves, so the mood animation inside keeps going */
.homie.poke-hop { animation: hm-p-hop .75s cubic-bezier(.3, .7, .4, 1) !important; }
.homie.poke-spin { animation: hm-p-spin .9s cubic-bezier(.4, 0, .2, 1) !important; }
.homie.poke-wiggle { animation: hm-p-wiggle .7s ease-in-out !important; }
.homie[class*="poke"] .m-grin { opacity: 1; } .homie[class*="poke"] .m-smile, .homie[class*="poke"] .m-o,
.homie[class*="poke"] .m-frown, .homie[class*="poke"] .m-talk { opacity: 0; }
.homie[class*="poke"] .hm-glow { opacity: 1; animation: none !important; }
@keyframes hm-idle { 0%, 100% { transform: translateY(0) rotate(0) scale(1) } 25% { transform: translateY(-3%) rotate(-2deg) }
  50% { transform: translateY(0) scale(1.025, .975) } 75% { transform: translateY(-3%) rotate(2deg) } }
@keyframes hm-think { 0%, 100% { transform: rotate(-7deg) translateY(-1%) } 50% { transform: rotate(-4deg) translateY(-4%) } }
@keyframes hm-hop { 0%, 60%, 100% { transform: none } 10% { transform: scale(1.08, .9) } 25% { transform: translateY(-14%) scale(.94, 1.07) }
  40% { transform: scale(1.07, .92) } 50% { transform: scale(.98, 1.02) } }
@keyframes hm-chat { 0%, 100% { transform: translateY(0) rotate(-1deg) } 50% { transform: translateY(-2.5%) rotate(1deg) scale(1.01, .99) } }
@keyframes hm-sad { 0%, 100% { transform: translateY(3%) rotate(4deg) scale(1, .97) } 50% { transform: translateY(3%) rotate(2deg) scale(1, .95) } }
@keyframes hm-talk { 0% { transform: scaleY(.25) } 100% { transform: scaleY(1) } }
@keyframes hm-glow { 0%, 100% { opacity: .55 } 50% { opacity: 1 } }
@keyframes hm-puff { 0% { opacity: 0; transform: translate(0, 0) scale(.4) } 20% { opacity: .9 }
  100% { opacity: 0; transform: translate(-60%, -280%) scale(1.5) } }
@keyframes hm-dot { 0%, 60%, 100% { opacity: .25 } 30% { opacity: 1 } }
@keyframes hm-p-hop { 0%, 100% { transform: none } 15% { transform: scale(1.12, .85) } 45% { transform: translateY(-28%) scale(.92, 1.1) }
  75% { transform: scale(1.1, .88) } 88% { transform: scale(.97, 1.03) } }
@keyframes hm-p-spin { 0% { transform: none } 20% { transform: scale(1.08, .9) } 60% { transform: translateY(-16%) rotate(360deg) }
  85% { transform: rotate(360deg) scale(1.06, .94) } 100% { transform: rotate(360deg) } }
@keyframes hm-p-wiggle { 0%, 100% { transform: none } 20% { transform: rotate(-12deg) } 40% { transform: rotate(10deg) }
  60% { transform: rotate(-7deg) } 80% { transform: rotate(4deg) } }`;

const MOUTH = `<svg class="hm-mouth" viewBox="0 0 40 26" aria-hidden="true">
  <path class="m-smile" d="M4 5 Q20 31 36 5" fill="none" stroke="#4a2416" stroke-width="6" stroke-linecap="round"/>
  <g class="m-grin"><path d="M3 4 Q20 36 37 4 Z" fill="#4a2416" stroke="#4a2416" stroke-width="3" stroke-linejoin="round"/>
    <ellipse cx="20" cy="15" rx="7" ry="4" fill="#e8806e"/></g>
  <ellipse class="m-o" cx="20" cy="11" rx="5" ry="6.5" fill="#4a2416"/>
  <path class="m-frown" d="M8 18 Q20 6 32 18" fill="none" stroke="#4a2416" stroke-width="6" stroke-linecap="round"/>
  <g class="m-talk"><ellipse cx="20" cy="11" rx="10" ry="10" fill="#4a2416"/><ellipse cx="20" cy="16" rx="6" ry="3.5" fill="#e8806e"/></g>
</svg>`;

let styled = false;
function style() {
  if (styled) return;
  const el = document.createElement("style");
  el.textContent = CSS;
  document.head.append(el);
  styled = true;
  // tap on Homie anywhere: a random little trick (the tap still reaches links like data-go)
  document.addEventListener("pointerdown", (e) => {
    const h = e.target.closest?.(".homie");
    if (!h || [...h.classList].some((c) => c.startsWith("poke"))) return;
    const trick = ["poke-hop", "poke-spin", "poke-wiggle"][Math.floor(Math.random() * 3)];
    h.classList.add(trick);
    setTimeout(() => h.classList.remove(trick), 950);
  });
}

/** mood: neutral (idle), curious (thinking), happy (answered), talk (typing its answer), sad (error). */
export function homie(mood = "neutral") {
  style();
  const dots = mood === "curious" ? `<span class="hm-dots"><i></i><i></i><i></i></span>` : "";
  return `<span class="homie ${mood}" role="img" aria-label="Homie">${dots}<span class="hm-body">
    <i class="hm-puff"></i><i class="hm-puff"></i><i class="hm-puff"></i>
    <img src="img/homie.webp" alt="" draggable="false"><i class="hm-glow"></i>${MOUTH}</span></span>`;
}

/** How long Homie "types" a reply: ~45 ms a letter, never more than 5 s. */
export const typeMs = (text) => Math.min(5000, 300 + String(text || "").length * 45);

/** Types text into node letter by letter in typeMs(text); tick() after each frame, done() at the end.
 *  Returns a stop function (shows the whole text at once). */
export function typeOut(node, text, done, tick) {
  text = String(text || "");
  const total = typeMs(text), t0 = performance.now();
  let raf = 0;
  const step = () => {
    const n = Math.min(text.length, Math.ceil(((performance.now() - t0) / total) * text.length));
    node.textContent = text.slice(0, n);
    tick?.();
    if (n < text.length) raf = requestAnimationFrame(step);
    else done?.();
  };
  step();
  return () => { cancelAnimationFrame(raf); node.textContent = text; };
}
