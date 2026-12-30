import test from "node:test";
import assert from "node:assert/strict";
import { gyldigToken, hentStasjon, tolk } from "../supabase/functions/netatmo-hent/netatmo.js";

const STASJON = { body: { devices: [{
  _id: "70:ee:50:00:00:01", type: "NAMain", module_name: "Stue", home_name: "Hemmelig", place: { location: [10, 59] },
  dashboard_data: { time_utc: 1798660000, Temperature: 21.4, CO2: 640, Humidity: 38, Noise: 36, Pressure: 1009.2, pressure_trend: "down" },
  modules: [
    { _id: "02:00", type: "NAModule1", module_name: "Ute", battery_percent: 71, reachable: true, dashboard_data: { time_utc: 1798660001, Temperature: -3.2, Humidity: 86, temp_trend: "stable" } },
    { _id: "06:00", type: "NAModule2", battery_percent: 60, dashboard_data: { time_utc: 1798660002, WindStrength: 0, WindAngle: -1, GustStrength: 14, GustAngle: 200 } },
    { _id: "05:00", type: "NAModule3", dashboard_data: { time_utc: 1798660003, Rain: 0 } },
    { _id: "03:00", type: "NAModule4", module_name: "Bad", reachable: false },
  ] }], user: { mail: "x@y.no" } } };
const svar = (data, status = 200) => new Response(JSON.stringify(data), { status });
const felles = { id: "a", hemmelighet: "b", fro: "FRO", naa: 1e12 };

test("tolk tar med alle modulene, men ikke sted eller bruker", () => {
  const m = tolk(STASJON);
  assert.deepEqual(m.map((x) => x.navn), ["Stue", "Ute", "Vind", "Regn", "Bad"]);
  assert.doesNotMatch(JSON.stringify(m), /Hemmelig|location|y\.no/);
  assert.equal(m[1].maling.temp, -3.2);
  assert.equal(m[2].maling.vind_retning, null); // vindstille
  assert.equal(m[2].maling.vind, 0);
  assert.equal(m[3].maling.regn_dag, 0);
  assert.equal(m[1].maling.regn_dag, null);
  assert.equal(m[4].maling, null);
  assert.throws(() => tolk({}), { kode: "svar" });
});

test("tokenet fra secrets byttes første gang, og det nye lagres", async () => {
  let sendt, lagret;
  const t = await gyldigToken({ ...felles, lagret: null, lagre: async (x) => { lagret = x; },
    fetch: async (_, o) => { sendt = o.body; return svar({ access_token: "A1", refresh_token: "R1", expires_in: 10800 }); } });
  assert.equal(t, "A1");
  assert.equal(sendt.get("refresh_token"), "FRO");
  assert.equal(lagret.refresh, "R1");

  // Gyldig: ingen kall. Utløpt: bruker det lagrede. Nytt i secrets: bruker det nye.
  assert.equal(await gyldigToken({ ...felles, lagret, fetch: () => assert.fail(), lagre: () => assert.fail() }), "A1");
  const fornyet = async (o) => { let s; await gyldigToken({ ...felles, lagret, lagre: async () => {}, fetch: async (_, v) => { s = v.body; return svar({ access_token: "A2", refresh_token: "R2" }); }, ...o }); return s.get("refresh_token"); };
  assert.equal(await fornyet({ naa: felles.naa + 3 * 3600e3 }), "R1");
  assert.equal(await fornyet({ fro: "NYTT" }), "NYTT");
});

test("lagring av nytt token prøves på nytt, og ugyldig token gir egen feil", async () => {
  let n = 0;
  await gyldigToken({ ...felles, lagret: null, fetch: async () => svar({ access_token: "A", refresh_token: "R" }), lagre: async () => { if (++n < 3) throw new Error(); } });
  assert.equal(n, 3);
  await assert.rejects(gyldigToken({ ...felles, lagret: null, fetch: async () => svar({ error: "invalid_grant" }, 400) }), { kode: "token_ugyldig" });
  await assert.rejects(hentStasjon({ fetch: async () => svar({}, 403), token: "A" }), { kode: "stasjon_403" });
});
