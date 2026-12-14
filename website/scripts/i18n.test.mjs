// Every language must have exactly the same keys, with no empty strings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DICTIONARIES, LOCALES, homePath, dict } from "../src/i18n/index.mjs";

function keys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

test("all locales have the same keys as Romanian", () => {
  const ro = keys(DICTIONARIES.ro).sort();
  for (const lang of LOCALES) assert.deepEqual(keys(DICTIONARIES[lang]).sort(), ro, lang);
});

test("no translation is empty", () => {
  for (const lang of LOCALES) {
    for (const k of keys(DICTIONARIES[lang])) {
      const value = k.split(".").reduce((o, p) => o[p], DICTIONARIES[lang]);
      assert.equal(typeof value, "string", `${lang}.${k}`);
      assert.ok(value.trim().length > 0, `${lang}.${k} is empty`);
    }
  }
});

test("Augustelift is named on every page title", () => {
  for (const lang of LOCALES) assert.match(dict(lang).meta.title, /Augustelift/);
});

test("Romanian lives at the root, other languages under their prefix", () => {
  assert.equal(homePath("ro"), "/");
  assert.equal(homePath("ru"), "/ru/");
  assert.equal(homePath("en"), "/en/");
  assert.throws(() => dict("de"));
});
