import test from "node:test";
import assert from "node:assert/strict";
import { hent, tolk, tolkVarsel } from "../supabase/functions/netatmo-blindern/blindern.js";

const T = 1798664400;
const SVAR = { data: [{ sourceId: "SN18700:0", referenceTime: new Date(T * 1000).toISOString(), observations: [
  { elementId: "air_temperature", value: -2.1 }, { elementId: "air_temperature", value: 99 }, { elementId: "wind_speed", value: 5 },
  { elementId: "wind_from_direction", value: -3 }, { elementId: "sum(precipitation_amount PT1H)", value: -1 }] }] };

test("tolk gjør om vind til km/t og legger nedbøren i timen før", () => {
  assert.deepEqual(tolk(SVAR), { vaer: [{ tid: T, temp: -2.1, vind: 18, vind_retning: null }], regn: [{ tid: T - 1800, regn_mm: 0 }] });
  assert.deepEqual(tolk({}), { vaer: [], regn: [] });
});
test("henter i biter, tåler tomme perioder og 503, og sier fra om feil nøkkel", async () => {
  const kall = []; let n = 0;
  const d = await hent({ nokkel: "id", fra: T - 70 * 86400, til: T, vent: 1, fetch: async (u, o) => {
    kall.push(new URL(u).searchParams.get("referencetime")); assert.equal(o.headers.Authorization, `Basic ${btoa("id:")}`);
    return ++n === 1 ? new Response("", { status: 503 }) : n === 3 ? new Response("", { status: 404 }) : new Response(JSON.stringify(SVAR));
  } });
  assert.equal(kall.length, 4); assert.equal(kall[0], kall[1]); assert.equal(d.vaer.length, 2);
  await assert.rejects(hent({ nokkel: "x", fra: T - 60, til: T, fetch: async () => new Response("", { status: 401 }) }), { kode: "nokkel_ugyldig" });
});

test("varselet stopper der det ikke lenger er time for time", () => {
  const t = (h, time = true) => ({ time: `2026-01-01T${String(h).padStart(2, "0")}:00:00Z`, data: { instant: { details: { air_temperature: h, relative_humidity: 80, air_pressure_at_sea_level: 1000, wind_speed: 2, wind_from_direction: 90 } }, ...(time && { next_1_hours: { details: { precipitation_amount: 0.4 } } }) } });
  const v = tolkVarsel({ properties: { timeseries: [t(1), t(2), t(3, false), t(9)] } });
  assert.deepEqual(v.map((x) => [x.temp, x.regn, x.kast]), [[1, 0.4, null], [2, 0.4, null]]);
  assert.throws(() => tolkVarsel({}));
});
