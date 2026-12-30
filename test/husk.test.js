import test from "node:test";
import assert from "node:assert/strict";
import { dato, tolkVarsel, vurder } from "../supabase/functions/netatmo-husk/husk.js";

const VALG = { frost_grense: 1, frost_milde_dogn: 3, vann_regn_uke: 10, vann_regn_varsel: 5, vann_pause_dager: 7, vann_fra_mnd: 5, vann_til_mnd: 9 };
const S = { valg: VALG, regn_uke: 20, timer_siden_frost: 100, frost_apen: null, frost_sist: null, vann_apen: false, dager_siden_vann: null };
const V = { natt: 8, regn: 0, helt: true };
const VINTER = new Date("2026-12-28T10:17:00Z"), SOMMER = new Date("2026-07-10T10:17:00Z"), HOST = new Date("2026-10-19T10:17:00Z");

test("tolkVarsel tar natten fra 18 til 10 norsk tid og teller ikke nedbør to ganger", () => {
  const start = Date.parse("2026-12-28T10:00:00Z");
  const punkt = (t, temp, timer) => ({ time: new Date(start + t * 3600000).toISOString(), data: { instant: { details: { air_temperature: temp } },
    ...(timer ? { next_1_hours: { details: { precipitation_amount: 0.1 } } } : {}), next_6_hours: { details: { precipitation_amount: 1 } } } });
  // Kl. 11 er det −9 og neste dag kl. 11 −8, men de er utenfor natten. Kl. 10 neste dag er innenfor.
  const temp = (t) => ({ 0: -9, 23: -3, 24: -8 })[t] ?? 2;
  const serie = [...Array.from({ length: 48 }, (_, t) => punkt(t, temp(t), true)), ...[48, 54, 60, 66, 72, 78].map((t) => punkt(t, 2, false))];
  const v = tolkVarsel({ properties: { timeseries: serie } }, VINTER);
  assert.equal(v.natt, -3); assert.equal(Math.round(v.regn * 10), 98); // 48 × 0,1 + 5 × 1 mm
  assert.equal(v.helt, true);
  assert.equal(tolkVarsel({ properties: { timeseries: serie.slice(0, 10) } }, VINTER).helt, false);
  assert.throws(() => tolkVarsel({}, VINTER));
});
test("dato følger norsk tid", () => assert.equal(dato(new Date("2026-07-10T22:30:00Z")), "2026-07-11"));
test("frost om vinteren varsles bare etter milde døgn", () => {
  const kald = { ...V, natt: -2.6 };
  assert.deepEqual(vurder(S, kald, VINTER), { nye: [{ type: "frost", dag: "2026-12-28", frist: "2026-12-28", tekst: "Frostfare i natt, ned mot −3°. Se opp for glatte trapper" }], fjern: [] });
  assert.deepEqual(vurder({ ...S, timer_siden_frost: 5 }, kald, VINTER).nye, []);
  assert.deepEqual(vurder({ ...S, timer_siden_frost: null }, kald, VINTER).nye, []);
  assert.deepEqual(vurder(S, { ...V, natt: 1.1 }, VINTER).nye, []);
  assert.match(vurder(S, { ...V, natt: -0.4 }, VINTER).nye[0].tekst, / 0°/);
});
test("i plantetiden varsles hver frostnatt, men bare én gang per natt", () => {
  const kald = { ...V, natt: 0.6 };
  assert.match(vurder({ ...S, timer_siden_frost: 5 }, kald, HOST).nye[0].tekst, /ned mot 1°\. Dekk til plantene/);
  assert.deepEqual(vurder({ ...S, frost_sist: "2026-10-19" }, kald, HOST), { nye: [], fjern: [] });
});
test("frosten fjernes når natten er over eller varselet snur", () => {
  assert.deepEqual(vurder({ ...S, frost_apen: "2026-12-27", frost_sist: "2026-12-27", timer_siden_frost: 3 }, { ...V, natt: -5 }, VINTER), { nye: [], fjern: ["frost"] });
  const iDag = { ...S, frost_apen: "2026-12-28", frost_sist: "2026-12-28" };
  assert.deepEqual(vurder(iDag, { ...V, natt: 1.5 }, VINTER).fjern, []);
  assert.deepEqual(vurder(iDag, { ...V, natt: 2.5 }, VINTER).fjern, ["frost"]);
});
test("vanning når det er tørt og ikke meldt regn", () => {
  const torr = { ...S, regn_uke: 3.2 };
  assert.deepEqual(vurder(torr, V, SOMMER).nye, [{ type: "vann", dag: "2026-07-10", frist: null, tekst: "Vann hagen: 3 mm regn siste uke, 0 mm i vente" }]);
  for (const [s, v, d] of [[S, V, SOMMER], [torr, { ...V, regn: 6 }, SOMMER], [torr, V, VINTER], [{ ...torr, regn_uke: null }, V, SOMMER],
    [{ ...torr, dager_siden_vann: 6 }, V, SOMMER], [torr, { ...V, helt: false }, SOMMER], [{ ...torr, vann_apen: true }, V, SOMMER]]) assert.deepEqual(vurder(s, v, d), { nye: [], fjern: [] });
  assert.equal(vurder({ ...torr, dager_siden_vann: 7 }, V, SOMMER).nye.length, 1);
  assert.deepEqual(vurder({ ...S, vann_apen: true }, V, SOMMER).fjern, ["vann"]);
  assert.deepEqual(vurder({ ...torr, vann_apen: true }, V, VINTER).fjern, ["vann"]);
});
