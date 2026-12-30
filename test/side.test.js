import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { akse, dagnr, dagstart, fraIso, isod, kl, mndstart, nb, retning } from "../nettside/tid.js";
import { gjentak, hendelser, lsha, storst } from "../nettside/regn.js";

const u = (s) => Date.parse(s) / 1000;
test("døgn og måneder følger norsk tid, også ved sommertid og nyttår", () => {
  assert.equal(dagstart(dagnr(u("2026-07-01T12:00Z"))), u("2026-06-30T22:00Z"));
  assert.equal(dagstart(dagnr(u("2026-12-31T23:30Z"))), u("2026-12-31T23:00Z"));
  assert.equal(fraIso("2026-03-30") - fraIso("2026-03-29"), 23 * 3600);
  assert.equal(fraIso("2026-10-26") - fraIso("2026-10-25"), 25 * 3600);
  assert.equal(mndstart(2026, 12), u("2026-12-31T23:00Z"));
  assert.equal(isod(u("2026-12-31T23:00Z")), "2027-01-01");
  assert.equal(kl(u("2026-07-01T12:05Z")), "14.05");
});
test("tall og akser", () => {
  assert.equal(nb(-0.04, 1), "0,0"); assert.equal(nb(null), "–"); assert.equal(retning(350), "nord"); assert.equal(retning(225), "sørvest");
  for (const [a, b] of [[-7.3, 21.4], [0, 1], [1004.2, 1009.9], [20, 20]]) { const y = akse(a, b); assert.ok(y[0] <= a && y.at(-1) >= b && y.length <= 7); }
});
test("største mengde i et vindu, og hendelser skilt av opphold", () => {
  const r = [[1000, 1000], [1301, 2000], [1599, 3000], [1900, 500], [40000, 700]];
  assert.equal(storst(r, 5).mm, 3); assert.equal(storst(r, 10).mm, 5); assert.equal(storst(r, 15).mm, 6);
  const h = hendelser(r, 6);
  assert.deepEqual(h.map((e) => [e.mm, e.min]), [[6.5, 20], [0.7, 5]]);
  assert.equal(h[0].torr, null); assert.ok(Math.abs(h[1].torr - (39700 - 1900) / 3600) < 1e-9);
  assert.equal(hendelser(r, 6, [[5000, 30000]])[1].torr, null); // stasjonen var nede
});
test("IVF-verdiene og gjentaksintervallet", () => {
  const ivf = JSON.parse(readFileSync(new URL("../nettside/ivf.json", import.meta.url)));
  ivf.mm.forEach((rad, i) => { assert.equal(rad.length, ivf.gjentak.length); rad.forEach((x, j) => assert.ok((!j || x > rad[j - 1]) && (!i || x > ivf.mm[i - 1][j]))); });
  assert.ok(Math.abs(lsha(ivf.mm[ivf.varighet.indexOf(10)][0], 10) - 118.1) < 0.2); // MET oppgir 118,1 l/s·ha for 2 år og 10 minutter
  const ti = ivf.mm[ivf.varighet.indexOf(10)];
  assert.deepEqual(gjentak(ivf, 10, ti[0] - 0.1), { under: 2 }); assert.deepEqual(gjentak(ivf, 10, 99), { over: 200 });
  assert.ok(Math.abs(gjentak(ivf, 10, ti[2]).aar - 10) < 1e-9);
});
