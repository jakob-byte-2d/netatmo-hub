// Timesmålinger fra Blindern (SN18700) fra Frost, API-et til MET Norge. Uten Deno, så det kan testes med Node.
export class Feil extends Error {
  constructor(kode) { super(kode); this.kode = kode; }
}

const DOGN = 86400;
const FELT = { air_temperature: "temp", relative_humidity: "fukt", air_pressure_at_sea_level: "trykk", wind_speed: "vind", "max(wind_speed_of_gust PT1H)": "kast", wind_from_direction: "vind_retning" };
const REGN = "sum(precipitation_amount PT1H)";
// Basen har vind i km/t, som Netatmo.
const gjorOm = { vind: (v) => v * 3.6, kast: (v) => v * 3.6, vind_retning: (v) => (v >= 0 ? v : null) };

export function tolk(svar) {
  const vaer = new Map(), regn = new Map();
  for (const rad of svar?.data ?? []) {
    const t = Date.parse(rad.referenceTime) / 1000;
    if (!Number.isFinite(t)) continue;
    for (const { elementId, value } of rad.observations ?? []) {
      if (typeof value !== "number") continue;
      // Summen gjelder timen før klokkeslettet, så den legges midt i den timen. −1 betyr ingen nedbør.
      if (elementId === REGN) { if (!regn.has(t - 1800)) regn.set(t - 1800, Math.max(0, value)); continue; }
      const felt = FELT[elementId];
      if (!felt) continue;
      const p = vaer.get(t) ?? { tid: t }; vaer.set(t, p);
      p[felt] ??= gjorOm[felt] ? gjorOm[felt](value) : value; // den første tidsserien er den foretrukne
    }
  }
  return { vaer: [...vaer.values()].sort((a, b) => a.tid - b.tid), regn: [...regn].sort((a, b) => a[0] - b[0]).map(([tid, mm]) => ({ tid, regn_mm: mm })) };
}

export async function hent({ fetch, nokkel, fra, til, vent = 2000 }) {
  const ut = { vaer: [], regn: [] };
  for (let a = fra; a < til; a += 30 * DOGN) {
    const tid = (t) => new Date(t * 1000).toISOString().slice(0, 19) + "Z";
    const q = new URLSearchParams({ sources: "SN18700:0", referencetime: `${tid(a)}/${tid(Math.min(a + 30 * DOGN, til))}`, elements: [...Object.keys(FELT), REGN].join(","),
      timeresolutions: "PT1H", timeoffsets: "default", levels: "default", qualities: "0,1,2,3,4", fields: "referenceTime,elementId,value" });
    let r;
    for (let i = 0; ; i++) {
      r = await fetch(`https://frost.met.no/observations/v0.jsonld?${q}`, { headers: { Authorization: `Basic ${btoa(`${nokkel}:`)}` }, signal: AbortSignal.timeout(30000) });
      if (r.status < 500 || i === 2) break;
      await new Promise((f) => setTimeout(f, vent * 3 ** i));
    }
    if (r.status === 404 || r.status === 412) continue; // ingen data i perioden
    if (!r.ok) throw new Feil(r.status === 401 ? "nokkel_ugyldig" : `frost_${r.status}`);
    const d = tolk(await r.json());
    ut.vaer.push(...d.vaer); ut.regn.push(...d.regn);
  }
  return ut;
}

// Værvarselet fra MET, så langt det er gitt time for time (om lag to og et halvt døgn). Vind i m/s.
export function tolkVarsel(svar) {
  const ut = [];
  for (const { time, data } of svar?.properties?.timeseries ?? []) {
    const tid = Date.parse(time) / 1000, i = data.instant.details;
    if (!data.next_1_hours || (ut.length && tid !== ut.at(-1).tid + 3600)) break;
    ut.push({ tid, temp: i.air_temperature, fukt: i.relative_humidity, trykk: i.air_pressure_at_sea_level, vind: i.wind_speed, vind_retning: i.wind_from_direction,
      kast: i.wind_speed_of_gust ?? null, regn: data.next_1_hours.details?.precipitation_amount ?? 0 });
  }
  if (!ut.length) throw new Feil("varsel_svar");
  return ut;
}

export async function varsel({ fetch, sted }) {
  const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${sted.lat}&lon=${sted.lon}`, { headers: { "User-Agent": sted.navn }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Feil(`varsel_${r.status}`);
  return tolkVarsel(await r.json());
}
