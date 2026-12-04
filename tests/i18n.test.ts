import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain JS helper
import keys from "../scripts/i18n-keys.mjs";
import { FR } from "../src/i18n/fr";
import { ZH } from "../src/i18n/zh";
import { PAGE_IDS, SLUGS, pathFor, routeFor, translate, translateMessage } from "../src/i18n";

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

for (const [name, dict] of [["French", FR], ["Chinese", ZH]] as const) {
  test(`every interface string has a ${name} translation`, () => {
    const missing = [...(keys as Set<string>)].filter((k) => !(k in dict));
    assert.deepEqual(missing, [], `missing ${name}:\n${missing.join("\n")}`);
  });
  test(`${name} translations keep their placeholders`, () => {
    const bad = Object.entries(dict).filter(([k, v]) => vars(k).join() !== vars(v).join());
    assert.deepEqual(bad, []);
  });
  test(`${name} has no stale entries`, () => {
    const stale = Object.keys(dict).filter((k) => !(keys as Set<string>).has(k));
    assert.deepEqual(stale, []);
  });
}

test("each page has a path in each language, and the path leads back to it", () => {
  for (const l of ["en", "fr", "zh"] as const)
    for (const p of PAGE_IDS) assert.deepEqual(routeFor(pathFor(p, l)), { page: p, locale: l });
  assert.equal(pathFor("apply", "fr"), "/fr/appliquer");
  assert.equal(pathFor("home", "zh"), "/zh/");
  assert.equal(new Set(PAGE_IDS.map((p) => SLUGS[p].fr)).size, PAGE_IDS.length);
});

test("engine messages with numbers are translated", () => {
  assert.equal(translateMessage("fr", "The export was stretched 4%; corrected for it."), "L’export était étiré de 4 % ; c’est corrigé.");
  assert.equal(translateMessage("zh", "Exported at 1080px instead of 1548px; scaled to match."), "匯出尺寸是 1080px 而不是 1548px，已縮放對齊。");
  assert.equal(translateMessage("fr", "something new"), "something new");
  assert.equal(translate("zh", "{n} LUTs ready", { n: 3 }), "3 個 LUT 已完成");
});
