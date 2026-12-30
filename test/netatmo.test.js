import test from "node:test";
import assert from "node:assert/strict";
import { finregn, gyldigToken, hentStasjon, historikk, regnteller, tolk } from "../supabase/functions/netatmo-hent/netatmo.js";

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

test("regntelleren starter på null ved midnatt norsk tid", () => {
  const m = Date.parse("2026-07-02T00:00:00+02:00") / 1000;
  const r = regnteller([{ tid: m - 900, regn: 0.2 }, { tid: m + 900, regn: 0.3 }, { tid: m + 2700, regn: 0.1 }]);
  assert.deepEqual(r.slice(1), [{ tid: m - 900, regn_dag: 0.2 }, { tid: m, regn_dag: 0 }, { tid: m + 900, regn_dag: 0.3 }, { tid: m + 2700, regn_dag: 0.4 }]);
});

test("historikken hentes i biter uten hull eller overlapp, og stopper ved egne målinger", async () => {
  const til = 1.7985e9, start = til - 50 * 86400, vinduer = [];
  const punkter = await historikk({ token: "A", til, modul: { stasjon: "s", netatmo_id: "m", type: "NAModule2" }, fetch: async (_, { body: b }) => {
    const fra = +b.get("date_begin"), slutt = +b.get("date_end");
    if (b.get("scale") === "1day") return svar({ body: { [start]: [1] } });
    vinduer.push([b.get("scale"), fra, slutt]);
    return svar({ body: { [fra]: [10, -1, 20, 90], [slutt]: [null, null, null, null], [slutt + 1]: [1, 1, 1, 1] } });
  } });
  assert.deepEqual(vinduer.map((v) => v[0]), ["30min", "30min", "30min", "max"]);
  vinduer.slice(1).forEach((v, i) => assert.equal(v[1], vinduer[i][2] + 1));
  assert.equal(vinduer.at(-1)[2], til - 1);
  assert.equal(punkter.length, 4);
  assert.deepEqual(punkter[0], { tid: vinduer[0][1], vind: 10, kast: 20, kast_retning: 90 });
});

test("503 prøves på nytt, men ikke for alltid", async () => {
  let n = 0;
  assert.equal((await hentStasjon({ token: "A", vent: 1, fetch: async () => (++n < 3 ? svar({}, 503) : svar(STASJON)) })).length, 5);
  n = 0;
  await assert.rejects(hentStasjon({ token: "A", vent: 1, fetch: async () => { n++; return svar({}, 503); } }), { kode: "stasjon_503" });
  assert.equal(n, 3);
});

test("regn med full oppløsning lagres underveis, uten nuller", async () => {
  let siste; const lagret = [], fra = 1767000000, til = fra + 4 * 86400;
  const f = async (_, { body }) => {
    const b = Number(body.get("date_begin"));
    assert.equal(body.get("scale"), "max"); assert.equal(body.get("type"), "Rain");
    return new Response(JSON.stringify({ body: { [b]: [0], [b + 300]: [0.101], [b + 600]: [0], [b + 905]: [0.202] } }));
  };
  const r = await finregn({ fetch: f, token: "x", modul: { stasjon: "a", netatmo_id: "b" }, fra, til, lagre: async (p, t) => { lagret.push(...p); siste = t; } });
  assert.deepEqual(r, { punkter: 8, steg: 300 });
  assert.deepEqual(lagret.map((p) => p.mm), [0.101, 0.202, 0.101, 0.202]);
  assert.equal(siste, fra + 3 * 86400 + 905);
});
