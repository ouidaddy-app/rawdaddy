/**
 * Lightroom round-trip: XMP sidecars for RAW photos (DSCF0630.RAF ↔ DSCF0630.xmp).
 *
 * Out: the adjustments (as in a preset), white balance, orientation, crop and the masks Lightroom
 * reads in its classic forms (graduated filter, radial filter, brush). In: the same from a sidecar
 * or a preset, plus Lightroom's own masks of those three kinds, in either the classic or the
 * current (Lightroom 11+) layout, which use the same mask components.
 *
 * Coordinates: Lightroom keeps crop and mask positions as fractions of the photo as the camera
 * stored it (before its orientation), and the turn and mirror in tiff:Orientation. RAWDaddy keeps
 * them in the upright, straightened frame; the maps below convert through the same geometry the
 * renderer uses. Every setting is reported: carried over, approximate or left out.
 */
import { apply, geometryMatrix, invert, turned, type Geo } from "./geometry";
import { LOCAL_KEYS, newMask, noAdj, type LocalAdj, type Mask, type Stroke } from "./masks";
import { emptyEdit, normalizePartial, type Crop, type Edit, type EditParams } from "./model";
import { presetSettings, readPreset, type ReportLine } from "./xmpPreset";
import { k } from "../i18n";
import type { RawDev } from "../raw/dev";

/* ---------- orientation ---------- */

/** EXIF orientation as a matrix on centred coordinates, stored → display: x' = a x + b y, y' = c x + d y. */
type M2 = [number, number, number, number];
const ORIENT: Record<number, M2> = { 1: [1, 0, 0, 1], 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1], 4: [1, 0, 0, -1], 5: [0, 1, 1, 0], 6: [0, -1, 1, 0], 7: [0, -1, -1, 0], 8: [0, 1, -1, 0] };
/** LibRaw / dcraw flip → EXIF orientation */
const FLIP_TO_EXIF: Record<number, number> = { 0: 1, 3: 3, 5: 8, 6: 6 };
const mul = (p: M2, q: M2): M2 => [p[0] * q[0] + p[1] * q[2], p[0] * q[1] + p[1] * q[3], p[2] * q[0] + p[3] * q[2], p[2] * q[1] + p[3] * q[3]];
const tr = (p: M2): M2 => [p[0], p[2], p[1], p[3]];
const same = (p: M2, q: M2) => p.every((x, i) => Math.abs(x - q[i]) < 1e-9);
const rotM = (deg: number): M2 => (deg === 90 ? [0, -1, 1, 0] : deg === 180 ? [-1, 0, 0, -1] : deg === 270 ? [0, 1, -1, 0] : [1, 0, 0, 1]);
const FLIPH: M2 = [-1, 0, 0, 1];
const ID: M2 = [1, 0, 0, 1];

/** The orientation a sidecar records: the camera's, then RAWDaddy's turn, then its mirror. */
export function orientationOf(g: Pick<Geo, "rotate" | "flipH">, cameraFlip = 0): number {
  const m = mul(mul(g.flipH ? FLIPH : ID, rotM(g.rotate)), ORIENT[FLIP_TO_EXIF[cameraFlip] ?? 1]);
  return +(Object.entries(ORIENT).find(([, v]) => same(v, m))?.[0] ?? 1);
}
/** RAWDaddy's turn and mirror from a sidecar's orientation (relative to the camera's own). */
export function geometryFromOrientation(o: number, cameraFlip = 0): { rotate: 0 | 90 | 180 | 270; flipH: boolean } {
  const user = mul(ORIENT[o] ?? ID, tr(ORIENT[FLIP_TO_EXIF[cameraFlip] ?? 1]));
  for (const flipH of [false, true])
    for (const rotate of [0, 90, 180, 270] as const) if (same(mul(flipH ? FLIPH : ID, rotM(rotate)), user)) return { rotate, flipH };
  return { rotate: 0, flipH: false };
}

/* ---------- frame ↔ stored photo ---------- */

const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };

/**
 * Converters between RAWDaddy's frame (upright, turned, straightened, uncropped; 0..1) and the
 * photo as stored (0..1). w × h is the upright photo.
 */
export function frameMaps(w: number, h: number, g: Geo, cameraFlip = 0) {
  const [W, H] = turned(w, h, g.rotate);
  const fwd = geometryMatrix(w, h, { ...g, crop: FULL }, W, H);
  const inv = invert(fwd);
  const C = ORIENT[FLIP_TO_EXIF[cameraFlip] ?? 1], Ci = tr(C);
  const toStored = (fx: number, fy: number): [number, number] => {
    const [ux, uy] = apply(inv, fx * W, fy * H);
    const a = ux / w - 0.5, b = uy / h - 0.5;
    return [Ci[0] * a + Ci[1] * b + 0.5, Ci[2] * a + Ci[3] * b + 0.5];
  };
  const fromStored = (sx: number, sy: number): [number, number] => {
    const a = sx - 0.5, b = sy - 0.5;
    const ux = (C[0] * a + C[1] * b + 0.5) * w, uy = (C[2] * a + C[3] * b + 0.5) * h;
    const [fx, fy] = apply(fwd, ux, uy);
    return [fx / W, fy / H];
  };
  // stored photo size, for lengths
  const [SW, SH] = cameraFlip === 5 || cameraFlip === 6 ? [h, w] : [w, h];
  return { toStored, fromStored, W, H, SW, SH };
}

type Maps = ReturnType<typeof frameMaps>;
interface StoredEllipse {
  top: number;
  left: number;
  bottom: number;
  right: number;
  /** degrees, Lightroom's sign */
  angle: number;
}
/** Fold an ellipse's angle into ±45° by swapping its axes, so turned photos keep round numbers. */
function fold(a: number, ra: number, rb: number): [number, number, number] {
  a = ((((a + 90) % 180) + 180) % 180) - 90;
  if (a > 45) return [a - 90, rb, ra];
  if (a < -45) return [a + 90, rb, ra];
  return [a, ra, rb];
}
/** A radial mask (frame) as Lightroom's box and angle on the stored photo. */
export function radialToStored(m: { cx: number; cy: number; rx: number; ry: number; angle: number }, maps: Maps): StoredEllipse {
  const r = (m.angle * Math.PI) / 180, aspect = maps.W / maps.H;
  const c = maps.toStored(m.cx, m.cy);
  const u = maps.toStored(m.cx + m.rx * Math.cos(r), m.cy + m.rx * aspect * Math.sin(r));
  const q = maps.toStored(m.cx - (m.ry * Math.sin(r)) / aspect, m.cy + m.ry * Math.cos(r));
  const ux = (u[0] - c[0]) * maps.SW, uy = (u[1] - c[1]) * maps.SH, qx = (q[0] - c[0]) * maps.SW, qy = (q[1] - c[1]) * maps.SH;
  const [a, ra, rb] = fold((Math.atan2(uy, ux) * 180) / Math.PI, Math.hypot(ux, uy), Math.hypot(qx, qy));
  return { left: c[0] - ra / maps.SW, right: c[0] + ra / maps.SW, top: c[1] - rb / maps.SH, bottom: c[1] + rb / maps.SH, angle: -a };
}
/** Lightroom's box and angle on the stored photo as a radial mask in the frame. */
export function radialFromStored(e: StoredEllipse, maps: Maps) {
  const cx = (e.left + e.right) / 2, cy = (e.top + e.bottom) / 2;
  const ra = (Math.abs(e.right - e.left) / 2) * maps.SW, rb = (Math.abs(e.bottom - e.top) / 2) * maps.SH;
  const r = (-e.angle * Math.PI) / 180;
  const c = maps.fromStored(cx, cy);
  const u = maps.fromStored(cx + (ra * Math.cos(r)) / maps.SW, cy + (ra * Math.sin(r)) / maps.SH);
  const q = maps.fromStored(cx - (rb * Math.sin(r)) / maps.SW, cy + (rb * Math.cos(r)) / maps.SH);
  const ux = (u[0] - c[0]) * maps.W, uy = (u[1] - c[1]) * maps.H, qx = (q[0] - c[0]) * maps.W, qy = (q[1] - c[1]) * maps.H;
  const [a, la, lb] = fold((Math.atan2(uy, ux) * 180) / Math.PI, Math.hypot(ux, uy), Math.hypot(qx, qy));
  return { cx: c[0], cy: c[1], rx: la / maps.W, ry: lb / maps.H, angle: Math.round(a * 100) / 100 };
}

/* ---------- white balance ---------- */

const mired = (kelvin: number) => 1e6 / kelvin;
/** RAWDaddy's relative temperature and tint on top of the camera's, as Lightroom's absolute values. */
export function absoluteWb(asShot: number, temp: number, tint: number) {
  const kelvin = Math.round(Math.min(50000, Math.max(2000, 1e6 / Math.max(20, mired(asShot) - temp * 1.6))));
  return { kelvin, tint: Math.round(Math.max(-150, Math.min(150, tint * 1.2))) };
}
export function relativeWb(asShot: number, kelvin: number, tint: number) {
  return { temp: Math.max(-100, Math.min(100, (mired(asShot) - mired(kelvin)) / 1.6)), tint: Math.max(-100, Math.min(100, tint / 1.2)) };
}

/* ---------- writing ---------- */

export type Carry = "close" | "approximate" | "omitted";
export interface SidecarLine {
  setting: string;
  level: Carry;
  note?: string;
}
const NOTE = {
  wb: k("Written as a colour temperature estimated from the camera's own white balance."),
  crop: k("Crop and straightening: check the frame in Lightroom."),
  straighten: k("A straightened crop isn't written: crop again in Lightroom."),
  ranges: k("Brightness and colour ranges aren't written: Lightroom's range masks use another format."),
  rangeMask: k("Colour masks aren't written: Lightroom's range masks use another format."),
  brushInvert: k("An inverted brush mask isn't written."),
  brush: k("Brush strokes: size follows the photo's long side; check the edges in Lightroom."),
  lut: k("The LUT layer can't go into Lightroom."),
  spots: k("Spot removal isn't written: remove spots again in Lightroom."),
  motion: k("Lightroom has no motion blur: it isn't written."),
  look: k("RAWDaddy develops RAW files with its own engine: the same numbers look a little different in Lightroom."),
  grainSharpen: k("Grain, vignette and sharpening are drawn differently."),
  nr: k("Same strengths, Lightroom's own noise reduction: compare at 100%."),
};

const f6 = (x: number) => (Math.round(x * 1e6) / 1e6).toFixed(6);
const xmlEsc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Local adjustments in Lightroom's units (exposure in quarters of ±4 EV, the rest ±1). */
function localAttrs(a: LocalAdj, I: string, name: string): string[] {
  const v = (x: number) => f6(x);
  return [
    `${I}crs:What="Correction"`,
    `${I}crs:CorrectionName="${xmlEsc(name)}"`,
    `${I}crs:CorrectionAmount="1.000000"`,
    `${I}crs:CorrectionActive="true"`,
    `${I}crs:LocalExposure2012="${v(a.exposure / 4)}"`,
    `${I}crs:LocalContrast2012="${v(a.contrast / 100)}"`,
    `${I}crs:LocalHighlights2012="${v(a.highlights / 100)}"`,
    `${I}crs:LocalShadows2012="${v(a.shadows / 100)}"`,
    `${I}crs:LocalTemperature="${v(a.temp / 100)}"`,
    `${I}crs:LocalTint="${v(a.tint / 100)}"`,
    `${I}crs:LocalSaturation="${v(a.saturation / 100)}"`,
    `${I}crs:LocalClarity2012="0.000000"`,
    `${I}crs:LocalWhites2012="0.000000"`,
    `${I}crs:LocalBlacks2012="0.000000"`,
  ];
}

/** Dabs along a stroke: points every quarter radius, as Lightroom's brush lays them. */
function dabs(s: Stroke, toStored: (x: number, y: number) => [number, number], aspect: number): string[] {
  const out: string[] = [];
  const pts: [number, number][] = [];
  for (let i = 0; i < s.pts.length; i += 2) pts.push([s.pts[i], s.pts[i + 1]]);
  const step = Math.max(0.002, s.r * 0.25);
  const push = (x: number, y: number) => {
    const [sx, sy] = toStored(x, y);
    out.push(`d ${f6(sx)} ${f6(sy)}`);
  };
  push(...pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot((bx - ax) * aspect, by - ay) / step));
    for (let j = 1; j <= n; j++) push(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n);
  }
  return out;
}

export interface SidecarSource {
  edit: Edit;
  params: EditParams;
  /** upright photo size */
  width: number;
  height: number;
  cameraFlip?: number;
  /** the camera's white balance in kelvin, when known */
  asShot?: number;
}

/** A Lightroom / Camera Raw sidecar for a RAW photo, and what carries over. */
export function writeSidecar(src: SidecarSource): { xmp: string; report: SidecarLine[] } {
  const p = src.params, e = src.edit;
  const report: SidecarLine[] = [{ setting: k("Adjustments"), level: "approximate", note: NOTE.look }];
  const { settings, curves } = presetSettings(p, { rendered: false });
  const extra: [string, string][] = [];
  // white balance
  const dev: RawDev = e.raw ?? { wb: "camera", highlights: "clip" };
  if (!p.temp && !p.tint) {
    extra.push(["WhiteBalance", dev.wb === "auto" ? "Auto" : "As Shot"]);
    report.push({ setting: k("White balance"), level: "close" });
  } else if (src.asShot) {
    const wb = absoluteWb(src.asShot, p.temp, p.tint);
    extra.push(["WhiteBalance", "Custom"], ["Temperature", String(wb.kelvin)], ["Tint", (wb.tint > 0 ? "+" : "") + wb.tint]);
    report.push({ setting: k("White balance"), level: "approximate", note: NOTE.wb });
  } else {
    extra.push(["WhiteBalance", "As Shot"]);
    report.push({ setting: k("White balance"), level: "omitted", note: NOTE.wb });
  }
  if (p.grain.amount || p.vignette.amount || p.sharpness) report.push({ setting: k("Effects"), level: "approximate", note: NOTE.grainSharpen });
  if (p.noise || p.colorNoise) report.push({ setting: k("Noise reduction"), level: "approximate", note: NOTE.nr });
  if (e.lut) report.push({ setting: k("LUT layer"), level: "omitted", note: NOTE.lut });
  if (e.spots?.length) report.push({ setting: k("Spot removal"), level: "omitted", note: NOTE.spots });
  if (p.motion?.amount) report.push({ setting: k("Motion blur"), level: "omitted", note: NOTE.motion });

  // geometry
  const flip = src.cameraFlip ?? 0;
  const orient = orientationOf(p, flip);
  const maps = frameMaps(src.width, src.height, p, flip);
  const crop = p.crop;
  const cropped = crop.x > 0.0005 || crop.y > 0.0005 || crop.w < 0.9995 || crop.h < 0.9995;
  if (cropped || p.straighten) {
    if (p.straighten) report.push({ setting: k("Crop and rotation"), level: "omitted", note: NOTE.straighten });
    else {
      const a = maps.toStored(crop.x, crop.y), b = maps.toStored(crop.x + crop.w, crop.y + crop.h);
      const L = Math.max(0, Math.min(a[0], b[0])), R = Math.min(1, Math.max(a[0], b[0])), T = Math.max(0, Math.min(a[1], b[1])), B = Math.min(1, Math.max(a[1], b[1]));
      extra.push(["HasCrop", "True"], ["CropLeft", f6(L)], ["CropTop", f6(T)], ["CropRight", f6(R)], ["CropBottom", f6(B)], ["CropAngle", "0"], ["CropConstrainToWarp", "0"]);
      report.push({ setting: k("Crop and rotation"), level: "approximate", note: NOTE.crop });
    }
  } else extra.push(["HasCrop", "False"]);

  // masks, in Lightroom's classic layouts
  const grads: string[] = [], circs: string[] = [], paints: string[] = [];
  const I = "      ";
  const aspect = maps.W / maps.H;
  const strokeXml = (s: Stroke) => {
    const r = (s.r * maps.H) / Math.max(maps.SW, maps.SH);
    return [
      `${I}  <rdf:li>`,
      `${I}   <rdf:Description crs:What="Mask/Paint" crs:MaskValue="${s.mode === "add" ? "1.000000" : "0.000000"}" crs:Radius="${f6(r)}" crs:Flow="1.000000" crs:CenterWeight="${f6(1 - s.feather / 100)}">`,
      `${I}    <crs:Dabs>`,
      `${I}     <rdf:Seq>`,
      ...dabs(s, maps.toStored, aspect).map((d) => `${I}      <rdf:li>${d}</rdf:li>`),
      `${I}     </rdf:Seq>`,
      `${I}    </crs:Dabs>`,
      `${I}   </rdf:Description>`,
      `${I}  </rdf:li>`,
    ];
  };
  let ranged = false, brushNote = false;
  for (const m of e.masks) {
    if (!m.on || !LOCAL_KEYS.some((x) => m.adj[x])) continue;
    if (m.color || m.range.lo > 0 || m.range.hi < 100) ranged = true;
    if (m.kind === "range") {
      report.push({ setting: m.name, level: "omitted", note: NOTE.rangeMask });
      continue;
    }
    if (m.kind === "brush" && m.invert) {
      report.push({ setting: m.name, level: "omitted", note: NOTE.brushInvert });
      continue;
    }
    const shape: string[] = [];
    if (m.kind === "linear") {
      // RAWDaddy's start is full effect; invert swaps the ends
      const [fx, fy, zx, zy] = m.invert ? [m.x1, m.y1, m.x0, m.y0] : [m.x0, m.y0, m.x1, m.y1];
      const F = maps.toStored(fx, fy), Z = maps.toStored(zx, zy);
      shape.push(`${I}  <rdf:li crs:What="Mask/Gradient" crs:MaskValue="1.000000" crs:ZeroX="${f6(Z[0])}" crs:ZeroY="${f6(Z[1])}" crs:FullX="${f6(F[0])}" crs:FullY="${f6(F[1])}"/>`);
    } else if (m.kind === "radial") {
      const box = radialToStored(m, maps);
      shape.push(
        `${I}  <rdf:li crs:What="Mask/CircularGradient" crs:MaskValue="1.000000" crs:Top="${f6(box.top)}" crs:Left="${f6(box.left)}" crs:Bottom="${f6(box.bottom)}" crs:Right="${f6(box.right)}" crs:Angle="${f6(box.angle)}" crs:Midpoint="50" crs:Roundness="0" crs:Feather="${Math.round(m.feather)}" crs:Flipped="${m.invert ? "false" : "true"}" crs:Version="2"/>`,
      );
    }
    if (m.strokes.length) brushNote = true;
    const masksXml = [...shape, ...m.strokes.flatMap(strokeXml)];
    if (!masksXml.length) continue;
    const block = [`${I}<rdf:li>`, `${I} <rdf:Description`, ...localAttrs(m.adj, `${I}  `, m.name)];
    block[block.length - 1] += ">";
    block.push(`${I}  <crs:CorrectionMasks>`, `${I}   <rdf:Seq>`, ...masksXml.map((l) => " " + l), `${I}   </rdf:Seq>`, `${I}  </crs:CorrectionMasks>`, `${I} </rdf:Description>`, `${I}</rdf:li>`);
    (m.kind === "linear" ? grads : m.kind === "radial" ? circs : paints).push(...block);
    report.push({ setting: m.name, level: m.strokes.length || m.kind === "radial" ? "approximate" : "close" });
  }
  if (ranged) report.push({ setting: k("Masks"), level: "omitted", note: NOTE.ranges });
  if (brushNote) report.push({ setting: k("Brush"), level: "approximate", note: NOTE.brush });

  // the document
  const all = [...settings.filter(([n]) => !extra.some(([x]) => x === n)), ...extra];
  const L: string[] = [];
  L.push('<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">');
  L.push(' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">');
  L.push('  <rdf:Description rdf:about=""');
  L.push('    xmlns:tiff="http://ns.adobe.com/tiff/1.0/"');
  L.push('    xmlns:xmp="http://ns.adobe.com/xap/1.0/"');
  L.push('    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"');
  L.push(`   tiff:Orientation="${orient}"`);
  L.push(`   xmp:CreatorTool="RAWDaddy"`);
  for (const [n, v] of [["Version", "15.0"], ["ProcessVersion", "11.0"], ...all, ["HasSettings", "True"]] as [string, string][]) L.push(`   crs:${n}="${xmlEsc(v)}"`);
  L[L.length - 1] += ">";
  for (const [tag, pts] of curves) {
    L.push(`   <crs:${tag}>`, "    <rdf:Seq>");
    pts.forEach(([x, y]) => L.push(`     <rdf:li>${x}, ${y}</rdf:li>`));
    L.push("    </rdf:Seq>", `   </crs:${tag}>`);
  }
  for (const [tag, rows] of [["GradientBasedCorrections", grads], ["CircularGradientBasedCorrections", circs], ["PaintBasedCorrections", paints]] as const) {
    if (!rows.length) continue;
    L.push(`   <crs:${tag}>`, "    <rdf:Seq>", ...rows, "    </rdf:Seq>", `   </crs:${tag}>`);
  }
  L.push("  </rdf:Description>", " </rdf:RDF>", "</x:xmpmeta>", "");
  return { xmp: L.join("\n"), report };
}

/* ---------- reading ---------- */

const attr = (s: string, name: string) => {
  const m = new RegExp(`\\bcrs:${name}="([^"]*)"`).exec(s) ?? new RegExp(`<crs:${name}>([^<]*)</crs:${name}>`).exec(s);
  return m ? m[1] : undefined;
};
const nattr = (s: string, name: string) => {
  const v = attr(s, name);
  const n = v === undefined ? NaN : parseFloat(v.replace("+", ""));
  return Number.isFinite(n) ? n : undefined;
};

export interface SidecarRead {
  /** the edit to use, built on the photo's own */
  edit: Edit;
  report: ReportLine[];
  found: { masks: number; crop: boolean; orientation: boolean };
}

/**
 * Read a Lightroom sidecar (or a preset) onto a photo. Settings come from the preset reader;
 * crop, orientation and masks are added here. `base` keeps the photo's RAW development.
 */
export function readSidecar(text: string, fileName: string, photo: { width: number; height: number; cameraFlip?: number; asShot?: number; base?: Edit }): SidecarRead {
  const r = readPreset(text, fileName);
  // settings at zero change nothing: only the ones that do are worth reading
  const report = r.report.filter((l) => !/^Crop|^Masks$|^HasCrop$/.test(l.field) && !(l.status !== "unsupported" && /^[+-]?0+(\.0+)?$/.test(String(l.value).trim())));
  const base = photo.base ?? emptyEdit();
  const values: Partial<EditParams> = { ...r.values };
  const flip = photo.cameraFlip ?? 0;
  const found = { masks: 0, crop: false, orientation: false };

  // white balance on a RAW photo: the camera's as shot, auto, or a temperature relative to the camera's
  const wbMode = attr(text, "WhiteBalance");
  let raw = base.raw;
  if (base.raw) {
    if (wbMode === "As Shot" || wbMode === "Auto") {
      values.temp = 0;
      values.tint = 0;
      raw = { ...base.raw, wb: wbMode === "Auto" ? "auto" : "camera" };
    } else if (photo.asShot && nattr(text, "Temperature") !== undefined) {
      const rel = relativeWb(photo.asShot, nattr(text, "Temperature")!, nattr(text, "Tint") ?? 0);
      values.temp = rel.temp;
      values.tint = rel.tint;
      raw = { ...base.raw, wb: "camera" };
    }
  }

  // orientation, then crop (through the new geometry)
  const o = /\btiff:Orientation="(\d)"/.exec(text) ?? /<tiff:Orientation>(\d)<\/tiff:Orientation>/.exec(text);
  const geo: Geo = { rotate: base.params.rotate, flipH: base.params.flipH, straighten: base.params.straighten, aspect: base.params.aspect, crop: base.params.crop };
  if (o) {
    Object.assign(geo, geometryFromOrientation(+o[1], flip));
    found.orientation = geo.rotate !== 0 || geo.flipH;
    report.push({ field: "Orientation", value: o[1], status: "mapped" });
  }
  const angle = nattr(text, "CropAngle") ?? 0;
  if (attr(text, "HasCrop") === "True") {
    // Lightroom turns the crop clockwise over the photo; RAWDaddy turns the photo under the crop
    geo.straighten = Math.max(-45, Math.min(45, -angle));
    const maps = frameMaps(photo.width, photo.height, { ...geo, crop: FULL }, flip);
    const L = nattr(text, "CropLeft") ?? 0, T = nattr(text, "CropTop") ?? 0, R = nattr(text, "CropRight") ?? 1, B = nattr(text, "CropBottom") ?? 1;
    const pts = [maps.fromStored(L, T), maps.fromStored(R, T), maps.fromStored(L, B), maps.fromStored(R, B)];
    const x0 = Math.max(0, Math.min(...pts.map((q) => q[0]))), y0 = Math.max(0, Math.min(...pts.map((q) => q[1])));
    const x1 = Math.min(1, Math.max(...pts.map((q) => q[0]))), y1 = Math.min(1, Math.max(...pts.map((q) => q[1])));
    if (x1 - x0 > 0.01 && y1 - y0 > 0.01) {
      geo.crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      geo.aspect = "free";
      found.crop = true;
    }
    report.push({ field: "Crop", value: `${L.toFixed(3)}, ${T.toFixed(3)}, ${R.toFixed(3)}, ${B.toFixed(3)}${angle ? ` · ${angle.toFixed(1)}°` : ""}`, status: angle ? "approximated" : "mapped", note: angle ? NOTE.crop : undefined });
  } else if (attr(text, "HasCrop") === "False") {
    geo.crop = FULL;
    geo.straighten = 0;
    geo.aspect = "free";
  }

  // masks: every correction with its components
  const maps = frameMaps(photo.width, photo.height, { ...geo, crop: FULL }, flip);
  const masks: Mask[] = [];
  const blocks = text.split(/(?=crs:What="Correction")/).slice(1);
  let skipped = 0;
  for (const b of blocks) {
    const head = b.slice(0, b.search(/<crs:CorrectionMasks|\/>|$/));
    const amt = nattr(head, "CorrectionAmount") ?? 1;
    if (attr(head, "CorrectionActive") === "false") continue;
    const adj: LocalAdj = {
      ...noAdj(),
      exposure: (nattr(head, "LocalExposure2012") ?? 0) * 4 * amt,
      contrast: (nattr(head, "LocalContrast2012") ?? 0) * 100 * amt,
      highlights: (nattr(head, "LocalHighlights2012") ?? 0) * 100 * amt,
      shadows: (nattr(head, "LocalShadows2012") ?? 0) * 100 * amt,
      temp: (nattr(head, "LocalTemperature") ?? 0) * 100 * amt,
      tint: (nattr(head, "LocalTint") ?? 0) * 100 * amt,
      saturation: (nattr(head, "LocalSaturation") ?? 0) * 100 * amt,
    };
    const end = b.indexOf("</crs:CorrectionMasks>");
    const body = end > 0 ? b.slice(0, end) : b;
    const comps = body.split(/(?=crs:What="Mask\/)/).slice(1);
    let shape: Mask | null = null;
    const strokes: Stroke[] = [];
    const extra: Mask[] = [];
    for (const c of comps) {
      const what = /crs:What="Mask\/(\w+)"/.exec(c)?.[1];
      const value = nattr(c, "MaskValue") ?? 1;
      if (what === "Gradient") {
        const F = maps.fromStored(nattr(c, "FullX") ?? 0.5, nattr(c, "FullY") ?? 0), Z = maps.fromStored(nattr(c, "ZeroX") ?? 0.5, nattr(c, "ZeroY") ?? 1);
        const mk = { ...newMask("linear", ""), x0: F[0], y0: F[1], x1: Z[0], y1: Z[1], invert: attr(c, "MaskInverted") === "true" } as Mask;
        if (shape) extra.push(mk);
        else shape = mk;
      } else if (what === "CircularGradient") {
        const e = radialFromStored({ top: nattr(c, "Top") ?? 0.3, left: nattr(c, "Left") ?? 0.3, bottom: nattr(c, "Bottom") ?? 0.7, right: nattr(c, "Right") ?? 0.7, angle: nattr(c, "Angle") ?? 0 }, maps);
        const mk = { ...newMask("radial", ""), ...e, feather: nattr(c, "Feather") ?? 50, invert: (attr(c, "Flipped") === "false") !== (attr(c, "MaskInverted") === "true") } as Mask;
        if (shape) extra.push(mk);
        else shape = mk;
      } else if (what === "Paint") {
        const pts: number[] = [];
        for (const d of c.matchAll(/d\s+([-\d.]+)\s+([-\d.]+)/g)) {
          const [fx, fy] = maps.fromStored(+d[1], +d[2]);
          pts.push(Math.round(fx * 1e5) / 1e5, Math.round(fy * 1e5) / 1e5);
        }
        if (pts.length < 2) continue;
        const radius = nattr(c, "Radius") ?? 0.05;
        strokes.push({ mode: value > 0 ? "add" : "erase", r: Math.max(0.002, Math.min(0.5, (radius * Math.max(maps.SW, maps.SH)) / maps.H)), feather: Math.round((1 - Math.min(1, nattr(c, "CenterWeight") ?? 0.5)) * 100), pts });
      } else skipped++;
    }
    const kind = shape ? null : strokes.length ? "brush" : null;
    const main = shape ?? (kind ? newMask("brush", "") : null);
    if (!main) continue;
    const name = (attr(head, "CorrectionName") ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").slice(0, 60) || `Lightroom ${masks.length + 1}`;
    masks.push({ ...main, name, adj, strokes: [...main.strokes, ...strokes] } as Mask);
    for (const x of extra) masks.push({ ...x, name: `${name} +`, adj } as Mask);
  }
  if (/crs:(RetouchAreas|RetouchInfo)\b/.test(text)) report.push({ field: "RetouchAreas", value: "", status: "unsupported", note: k("Lightroom's spot removal isn't read: remove spots again here.") });
  found.masks = masks.length;
  if (masks.length) report.push({ field: "Masks", value: String(masks.length), status: "approximated", note: k("Graduated, radial and brush masks carried over; brush edges are approximate.") });
  if (skipped || (/<crs:(MaskGroupBasedCorrections|GradientBasedCorrections|CircularGradientBasedCorrections|PaintBasedCorrections)\b/.test(text) && !masks.length))
    report.push({ field: "Masks", value: String(skipped || ""), status: "unsupported", note: k("Subject, sky, range and AI masks aren't available: they're left out.") });

  const params = { ...base.params, ...normalizePartial(values), rotate: geo.rotate, flipH: geo.flipH, straighten: geo.straighten, crop: geo.crop, aspect: geo.aspect } as EditParams;
  return { edit: { ...base, params, look: null, masks: [...base.masks, ...masks], ...(raw ? { raw } : {}) }, report, found };
}

/** The sidecar's file name for a photo: same name, .xmp. */
export const sidecarName = (fileName: string) => fileName.replace(/\.[^.]+$/, "") + ".xmp";
