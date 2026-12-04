/**
 * A drawn sample scene for preset and recipe thumbnails when no photo is open: sky, sea, sand,
 * foliage, a red umbrella and skin tones, so a look's effect on the usual colours shows at a glance.
 * Drawn in code: nothing to license, nothing to download.
 */
let cache: { w: number; h: number; img: HTMLCanvasElement } | null = null;

export function sampleCanvas(w = 480, h = 320): HTMLCanvasElement {
  if (cache && cache.w === w && cache.h === h) return cache.img;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  const H = h, W = w;
  // sky
  let gr = x.createLinearGradient(0, 0, 0, H * 0.55);
  gr.addColorStop(0, "#5f9fd9");
  gr.addColorStop(0.7, "#bcd7ec");
  gr.addColorStop(1, "#f6d6ac");
  x.fillStyle = gr;
  x.fillRect(0, 0, W, H * 0.55);
  // sun glow
  const sun = x.createRadialGradient(W * 0.78, H * 0.42, 2, W * 0.78, H * 0.42, H * 0.3);
  sun.addColorStop(0, "rgba(255,246,220,1)");
  sun.addColorStop(0.15, "rgba(255,226,170,0.9)");
  sun.addColorStop(1, "rgba(255,210,150,0)");
  x.fillStyle = sun;
  x.fillRect(0, 0, W, H * 0.55);
  // sea
  gr = x.createLinearGradient(0, H * 0.55, 0, H * 0.72);
  gr.addColorStop(0, "#3f8ea3");
  gr.addColorStop(1, "#1f5e6e");
  x.fillStyle = gr;
  x.fillRect(0, H * 0.55, W, H * 0.17);
  // sand
  gr = x.createLinearGradient(0, H * 0.72, 0, H);
  gr.addColorStop(0, "#efd6ab");
  gr.addColorStop(1, "#c9a573");
  x.fillStyle = gr;
  x.fillRect(0, H * 0.72, W, H * 0.28);
  // foliage on the left
  const leaf = (cx: number, cy: number, r: number, col: string) => {
    x.fillStyle = col;
    x.beginPath();
    x.ellipse(cx, cy, r, r * 0.8, 0, 0, Math.PI * 2);
    x.fill();
  };
  leaf(W * 0.05, H * 0.5, H * 0.2, "#2f5d2a");
  leaf(W * 0.14, H * 0.58, H * 0.16, "#4f8a35");
  leaf(W * 0.02, H * 0.68, H * 0.14, "#6ea544");
  leaf(W * 0.2, H * 0.68, H * 0.1, "#8bbb4f");
  // umbrella: red and white
  x.save();
  x.translate(W * 0.5, H * 0.6);
  for (let i = 0; i < 6; i++) {
    x.fillStyle = i % 2 ? "#f4efe6" : "#d4342c";
    x.beginPath();
    x.moveTo(0, 0);
    x.arc(0, 0, H * 0.22, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6);
    x.closePath();
    x.fill();
  }
  x.fillStyle = "#5a4632";
  x.fillRect(-2, 0, 4, H * 0.24);
  x.restore();
  // towel
  x.fillStyle = "#f2c230";
  x.fillRect(W * 0.32, H * 0.84, W * 0.2, H * 0.07);
  x.fillStyle = "#2f6fd1";
  x.fillRect(W * 0.32, H * 0.86, W * 0.2, H * 0.015);
  // skin tones: three faces in shade and light
  const face = (cx: number, cy: number, r: number, col: string, hair: string) => {
    x.fillStyle = hair;
    x.beginPath();
    x.ellipse(cx, cy - r * 0.25, r * 1.08, r * 1.05, 0, Math.PI, 0);
    x.fill();
    const f = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    f.addColorStop(0, col);
    f.addColorStop(1, "rgba(0,0,0,0.25)");
    x.fillStyle = col;
    x.beginPath();
    x.ellipse(cx, cy, r * 0.85, r, 0, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = f;
    x.fill();
  };
  face(W * 0.66, H * 0.8, H * 0.08, "#f1c6a6", "#3b2a1e");
  face(W * 0.78, H * 0.82, H * 0.075, "#c68b62", "#1e1612");
  face(W * 0.89, H * 0.8, H * 0.08, "#8d5a3b", "#120d0a");
  // a grey ramp along the bottom edge, for neutrality
  for (let i = 0; i < 8; i++) {
    const v = Math.round((i / 7) * 255);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect((W / 8) * i, H - H * 0.04, W / 8 + 1, H * 0.04);
  }
  cache = { w, h, img: c };
  return c;
}
