# Third-party notices

RAWDaddy is licensed under GPL-3.0 (see `LICENSE`). It includes or follows work from these projects.

## Extra Sauce
https://github.com/wrkxflw/extra-sauce — GPL-3.0. The LUT and camera-profile engines are ports of it.

## Fuji Recipe Converter
MIT licence. Recipe schema, film-simulation approximations, text and X RAW Studio parsing and the XMP targets in `src/fuji/` are ported from it.

## XMPconverter
https://github.com/michelerenzullo/XMPconverter — MIT. The Lightroom look-profile format in `src/engine/xmp.ts` follows it.

## MLSColorTransfer
https://github.com/OpusGang/MLSColorTransfer — MIT. The before/after mode of Copy a style (`src/style/transfer.ts`) follows its moving-least-squares approach (Hwang et al., 2019), re-implemented in TypeScript.

## Tesseract.js
https://github.com/naptha/tesseract.js — Apache-2.0. Reads recipe screenshots on the device. The worker, the WebAssembly core (tesseract.js-core, Apache-2.0) and the English trained data (tessdata_best, Apache-2.0) are self-hosted under `/ocr` at build time and downloaded only on first use.

## LibRaw, Little CMS and libraw-wasm
- LibRaw 0.22.1 — https://www.libraw.org — LGPL-2.1 or CDDL-1.0; used under the LGPL-2.1. Source: https://github.com/LibRaw/LibRaw (tag 0.22.1).
- Little CMS 2.19.1 — https://github.com/mm2/Little-CMS — MIT.
- libraw-wasm 1.6.0 — https://github.com/ybouane/LibRaw-Wasm — ISC. The WebAssembly build of the two above, copied unmodified into `/raw` at build time. You can rebuild or replace it with your own build of LibRaw (its `compileLibraw.sh`), as the LGPL allows.

## ExifTool (documentation only)
https://exiftool.org — Phil Harvey. Fujifilm maker-note tag numbers and value tables in `src/fuji/exif.ts` follow ExifTool's FujiFilm tag documentation; no ExifTool code is included.

## fp (petabyt)
https://github.com/petabyt/fp — MIT. Two X RAW Studio sample profiles in `tests/fixtures/` are used by the tests only; they are not shipped.

## Published methods (no code used)
- F. Pitié, A. Kokaram, R. Dahyot, "N-dimensional probability density function transfer and its application to colour transfer", ICCV 2005.
- F. Pitié, A. Kokaram, "The linear Monge-Kantorovitch linear colour mapping for example-based colour transfer", CVMP 2007.
- B. Ottosson, "A perceptual color space for image processing" (Oklab), 2020.

lut-maker (o-l-l-i) and ReinaLook (QuagKhai003) publish no licence; they were read for ideas only and no code from them is included.

## Libraries
React (MIT), motion (MIT), idb-keyval (Apache-2.0), fflate (MIT), Workbox (MIT), Vite (MIT), Tailwind CSS (MIT).
