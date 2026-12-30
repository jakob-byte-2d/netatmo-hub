import test from "node:test";
import assert from "node:assert/strict";
import { akse, deler, gammel, grader, luft, retning } from "../nettside/tolk.js";

test("tekster", () => {
  assert.match(grader(-3.24), /^[-−]3,2°$/);
  assert.equal(grader(-0.04), "0,0°");
  assert.equal(grader(null), "–");
  assert.equal(retning(350), "nord");
  assert.equal(retning(225), "sørvest");
  assert.deepEqual([999, 1000, 1500].map((v) => luft(v).nivaa), ["god", "advarsel", "kritisk"]);
});
test("aksen dekker verdiene med runde tall", () => {
  for (const [a, b] of [[-7.3, 21.4], [0, 1], [1004.2, 1009.9], [20, 20], [0.1, 0.3]]) {
    const y = akse(a, b);
    assert.ok(y[0] <= a && y.at(-1) >= b && y.length <= 7, String(y));
  }
});
test("hull deler linjen", () => assert.equal(deler([{ t: 0 }, { t: 600 }, { t: 6000 }], 600).length, 2));
test("gammel måling", () => {
  const m = { naabar: true, siste: { tid: new Date(1e12).toISOString() } };
  assert.equal(gammel(m, 1e12 + 60000), false);
  assert.equal(gammel(m, 1e12 + 3600e3), true);
});
