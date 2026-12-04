# RAWDaddy

A free photo editor that runs in your browser: RAW files, Lightroom presets, Fujifilm recipes and LUTs. Your photos never leave your device; there's no account and no upload, and it works offline once installed.

**Use it:** [raw.ouidaddy.app](https://raw.ouidaddy.app) · **Tip:** [ko-fi.com/ouidaddy](https://ko-fi.com/ouidaddy) · Sister app: [StripDaddy](https://strip.ouidaddy.app)

## What it does

- Edit photos, including RAW files from most cameras, with masks, spot removal and motion blur
- Use and make Lightroom presets, and exchange edits with Lightroom
- Fujifilm recipes, including reading them from a screenshot
- Copy the look of a photo as a LUT, and turn phone-app looks into LUTs and Lightroom profiles
- English, French and Traditional Chinese

## Build it

Node 22, then:

```
npm ci
npm run build   # the site lands in dist/
npm test
```

`npm run dev` starts a local server.

The Daddy Recipes film looks aren't part of this repository. Without them the app builds and runs normally, and the Daddy Recipes tab says they aren't included.

## Licence

Copyright © 2026 RemingtonX16. RAWDaddy is free software under the **GNU General Public License v3** (`LICENSE`), with no warranty. If you share or host a changed version, keep it under the GPL with its source available, and keep the credits.

Built on [Extra Sauce](https://github.com/wrkxflw/extra-sauce) by wrkxflw (GPL-3.0). Other open-source work it uses is listed in `THIRD-PARTY-NOTICES.md`.

The Daddy Recipes are © RemingtonX16, all rights reserved, and not covered by the GPL.
