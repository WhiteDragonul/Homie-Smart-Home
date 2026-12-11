// Idle-screen photo (hub hub/homie): from the full picture make, once per photo,
// a soft blurred copy for the background, a sharp copy sized for the screen, the accent colour of the picture
// and how bright it is (so the clock on top stays readable). Everything is done on a canvas here, on the Pi;
// nothing is sent anywhere. The blur is baked into a small image, so the Pi GPU does not blur 60 times a second.

const cache = new Map();   // photo name -> Promise<{blur, sharp, accent, lum}>

function cover(img, w, h) {
  const r = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / r, sh = h / r;
  return [(img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh];
}

const toURL = (cv, q) => new Promise((res) => cv.toBlob((b) => res(URL.createObjectURL(b)), "image/jpeg", q));

// Accent: the colour that is both common and lively in the picture, lifted so it reads on a dark background.
function accentOf(data) {
  const bins = new Map();
  let lum = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b; n++;
    if (d < 0.12 || l < 0.12 || l > 0.92) continue;     // greys, near-black and blown-out white say nothing
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const k = Math.round(h / 15) % 24;
    const e = bins.get(k) || { w: 0, h: 0 };
    const wgt = s * s * (1 - Math.abs(l - 0.5));
    e.w += wgt; e.h += h * wgt;
    bins.set(k, e);
  }
  let best = null;
  for (const e of bins.values()) if (!best || e.w > best.w) best = e;
  const hue = best && best.w > n * 0.004 ? Math.round(best.h / best.w) : null;
  return { accent: hue == null ? "#f2efe9" : `hsl(${hue} 78% 70%)`, lum: lum / n };
}

export function photo(name) {
  if (!name) return null;
  if (!cache.has(name)) cache.set(name, new Promise((res, rej) => {
    const img = new Image();
    img.onerror = rej;
    img.onload = async () => {
      const sw = Math.min(1280, img.naturalWidth), sh = Math.round(sw * img.naturalHeight / img.naturalWidth);
      const sharp = Object.assign(document.createElement("canvas"), { width: sw, height: sh });
      sharp.getContext("2d").drawImage(img, 0, 0, sw, sh);

      // small canvas, heavy blur: big soft colour fields like frosted glass, no blocky pixels when stretched.
      // Drawn larger than the canvas so the blur never pulls in a dark edge.
      const blur = Object.assign(document.createElement("canvas"), { width: 320, height: 192 });
      const bx = blur.getContext("2d");
      bx.filter = "blur(12px) saturate(1.3)";
      bx.drawImage(img, ...cover(img, 400, 240), -40, -24, 400, 240);

      const tiny = Object.assign(document.createElement("canvas"), { width: 48, height: 32 });
      const tx = tiny.getContext("2d", { willReadFrequently: true });
      tx.drawImage(img, ...cover(img, 48, 32), 0, 0, 48, 32);
      const { accent, lum } = accentOf(tx.getImageData(0, 0, 48, 32).data);

      res({ blur: await toURL(blur, 0.86), sharp: await toURL(sharp, 0.9), accent, lum, portrait: sh > sw });
    };
    img.src = `/api/wallpaper/${encodeURIComponent(name)}`;
  }));
  return cache.get(name);
}

// Photos that left the hub: free their copies.
export function forget(keep) {
  for (const [name, p] of cache) {
    if (keep.includes(name)) continue;
    cache.delete(name);
    p.then((x) => { URL.revokeObjectURL(x.blur); URL.revokeObjectURL(x.sharp); }, () => {});
  }
}
