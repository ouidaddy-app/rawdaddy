import { test } from "node:test";
import assert from "node:assert/strict";
import { absoluteWb, frameMaps, geometryFromOrientation, orientationOf, radialFromStored, radialToStored, readSidecar, relativeWb, sidecarName, writeSidecar } from "../src/edit/lightroom";
import { emptyEdit, neutral, type Edit } from "../src/edit/model";
import { maskWeights, newMask, type Mask } from "../src/edit/masks";

const near = (a: number, b: number, eps = 1e-3, msg = "") => assert.ok(Math.abs(a - b) < eps, `${msg} ${a} ≠ ${b}`);
const FULL = { x: 0, y: 0, w: 1, h: 1 };

test("orientation: camera flip, turn and mirror compose and come back", () => {
  assert.equal(orientationOf({ rotate: 0, flipH: false }, 0), 1);
  assert.equal(orientationOf({ rotate: 90, flipH: false }, 0), 6);
  assert.equal(orientationOf({ rotate: 270, flipH: false }, 0), 8);
  assert.equal(orientationOf({ rotate: 0, flipH: false }, 6), 6);
  assert.equal(orientationOf({ rotate: 90, flipH: false }, 6), 3);
  assert.equal(orientationOf({ rotate: 0, flipH: true }, 0), 2);
  for (const flip of [0, 3, 5, 6])
    for (const rotate of [0, 90, 180, 270] as const)
      for (const flipH of [false, true]) assert.deepEqual(geometryFromOrientation(orientationOf({ rotate, flipH }, flip), flip), { rotate, flipH });
});

test("frame maps: the frame and the stored photo convert both ways", () => {
  for (const flip of [0, 6, 5, 3])
    for (const rotate of [0, 90, 180] as const) {
      const m = frameMaps(4000, 3000, { rotate, flipH: rotate === 90, straighten: 3, crop: FULL, aspect: "free" }, flip);
      const [sx, sy] = m.toStored(0.2, 0.7);
      const [fx, fy] = m.fromStored(sx, sy);
      near(fx, 0.2, 1e-9);
      near(fy, 0.7, 1e-9);
    }
  // portrait camera file (flip 6): the stored photo is landscape; upright top-left is stored bottom-left
  const m = frameMaps(3000, 4000, { rotate: 0, flipH: false, straighten: 0, crop: FULL, aspect: "free" }, 6);
  assert.deepEqual([m.SW, m.SH], [4000, 3000]);
  const tl = m.toStored(0, 0);
  near(tl[0], 0, 1e-9);
  near(tl[1], 1, 1e-9);
});

test("white balance: kelvin and tint round-trip around the camera's", () => {
  const a = absoluteWb(5500, 20, -10);
  assert.ok(a.kelvin > 5500);
  const r = relativeWb(5500, a.kelvin, a.tint);
  near(r.temp, 20, 0.5);
  near(r.tint, -10, 1);
});

test("radial: box and angle convert both ways, folded into ±45°", () => {
  const maps = frameMaps(4000, 3000, { rotate: 90, flipH: false, straighten: 0, crop: FULL, aspect: "free" }, 0);
  for (const angle of [0, 20, -30]) {
    const r = { cx: 0.4, cy: 0.6, rx: 0.2, ry: 0.1, angle };
    const back = radialFromStored(radialToStored(r, maps), maps);
    for (const k of ["cx", "cy", "rx", "ry", "angle"] as const) near(back[k], r[k], 0.02, `${k} @${angle}`);
  }
});

function photoEdit(): Edit {
  const e = emptyEdit({ wb: "camera", highlights: "clip" });
  e.params = { ...neutral(), exposure: 0.7, contrast: 15, temp: 12, tint: -6, rotate: 90, crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 }, aspect: "free" };
  const lin = { ...newMask("linear", "Sky"), x0: 0.5, y0: 0.1, x1: 0.5, y1: 0.45, adj: { exposure: -0.8, contrast: 0, highlights: -30, shadows: 0, temp: 0, tint: 0, saturation: 10 } } as Mask;
  const rad = { ...newMask("radial", "Face"), cx: 0.45, cy: 0.55, rx: 0.15, ry: 0.2, feather: 60, adj: { exposure: 0.4, contrast: 0, highlights: 0, shadows: 20, temp: 0, tint: 0, saturation: 0 } } as Mask;
  const br = { ...newMask("brush", "Dodge"), strokes: [{ mode: "add" as const, r: 0.03, feather: 50, pts: [0.3, 0.3, 0.5, 0.35, 0.6, 0.5] }, { mode: "erase" as const, r: 0.02, feather: 30, pts: [0.5, 0.35] }], adj: { exposure: 0.3, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0 } } as Mask;
  const col = { ...newMask("range", "Greens"), color: { L: 0.5, a: -0.1, b: 0.1, tol: 30 }, adj: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: -20 } } as Mask;
  e.masks = [lin, rad, br, col];
  return e;
}

test("sidecar: written, then read back onto the same photo", () => {
  const e = photoEdit();
  const photo = { width: 4000, height: 3000, cameraFlip: 0, asShot: 5600 };
  const { xmp, report } = writeSidecar({ edit: e, params: e.params, ...photo });
  assert.match(xmp, /tiff:Orientation="6"/);
  assert.match(xmp, /crs:WhiteBalance="Custom"/);
  assert.match(xmp, /crs:HasCrop="True"/);
  assert.match(xmp, /Mask\/Gradient/);
  assert.match(xmp, /Mask\/CircularGradient/);
  assert.match(xmp, /Mask\/Paint/);
  assert.ok(report.some((l) => l.setting === "Greens" && l.level === "omitted"));
  assert.ok(!/IncrementalTemperature/.test(xmp));

  const base = emptyEdit({ wb: "camera", highlights: "clip" });
  const r = readSidecar(xmp, "DSCF0001.xmp", { ...photo, base });
  const p = r.edit.params;
  near(p.exposure, 0.7, 0.01);
  near(p.contrast, 15, 0.5);
  near(p.temp, 12, 1);
  near(p.tint, -6, 1);
  assert.equal(p.rotate, 90);
  for (const k of ["x", "y", "w", "h"] as const) near(p.crop[k], e.params.crop[k], 1e-4, `crop ${k}`);
  assert.equal(r.edit.masks.length, 3);
  assert.deepEqual(r.edit.masks.map((m) => m.name), ["Sky", "Face", "Dodge"]);
  const [lin, rad, br] = r.edit.masks as any[];
  assert.equal(lin.kind, "linear");
  for (const k of ["x0", "y0", "x1", "y1"]) near(lin[k], (e.masks[0] as any)[k], 1e-4, k);
  near(lin.adj.exposure, -0.8, 1e-4);
  near(lin.adj.highlights, -30, 1e-3);
  assert.equal(rad.kind, "radial");
  for (const k of ["cx", "cy", "rx", "ry"]) near(rad[k], (e.masks[1] as any)[k], 1e-3, k);
  assert.equal(br.kind, "brush");
  assert.equal(br.strokes.length, 2);
  assert.equal(br.strokes[1].mode, "erase");
  near(br.strokes[0].r, 0.03, 1e-4);
  // the brush covers the same pixels, give or take its resampling
  const W = 120, H = 160;
  const a = maskWeights(e.masks[2], W, H, FULL, 0.75), b = maskWeights(br, W, H, FULL, 0.75);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
  assert.ok(diff / a.length < 0.01, `brush diff ${diff / a.length}`);
});

test("sidecar: as shot white balance, no crop, and a Lightroom 11 mask group", () => {
  const e = emptyEdit({ wb: "auto", highlights: "clip" });
  const { xmp } = writeSidecar({ edit: e, params: e.params, width: 6000, height: 4000 });
  assert.match(xmp, /crs:WhiteBalance="Auto"/);
  assert.match(xmp, /crs:HasCrop="False"/);
  const lr11 = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" crs:Exposure2012="+0.50" crs:WhiteBalance="As Shot">
   <crs:MaskGroupBasedCorrections><rdf:Seq><rdf:li><rdf:Description crs:What="Correction" crs:CorrectionAmount="1" crs:CorrectionActive="true" crs:CorrectionName="Sky" crs:LocalExposure2012="-0.25">
   <crs:CorrectionMasks><rdf:Seq><rdf:li crs:What="Mask/Gradient" crs:MaskValue="1" crs:ZeroX="0.5" crs:ZeroY="0.5" crs:FullX="0.5" crs:FullY="0"/></rdf:Seq></crs:CorrectionMasks></rdf:Description></rdf:li>
   <rdf:li><rdf:Description crs:What="Correction" crs:CorrectionAmount="1" crs:LocalSaturation="0.3"><crs:CorrectionMasks><rdf:Seq><rdf:li crs:What="Mask/Image" crs:MaskSubType="1"/></rdf:Seq></crs:CorrectionMasks></rdf:Description></rdf:li>
   </rdf:Seq></crs:MaskGroupBasedCorrections></rdf:Description></rdf:RDF></x:xmpmeta>`;
  const r = readSidecar(lr11, "x.xmp", { width: 6000, height: 4000, base: emptyEdit({ wb: "auto", highlights: "clip" }) });
  near(r.edit.params.exposure, 0.5, 0.01);
  assert.equal(r.edit.raw?.wb, "camera");
  assert.equal(r.edit.masks.length, 1);
  assert.equal(r.edit.masks[0].name, "Sky");
  near(r.edit.masks[0].adj.exposure, -1, 1e-6);
  assert.ok(r.report.some((l) => l.status === "unsupported" && l.field === "Masks"));
  assert.equal(sidecarName("DSCF0630.RAF"), "DSCF0630.xmp");
});
