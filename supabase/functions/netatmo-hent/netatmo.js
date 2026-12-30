// Selve logikken, uten Deno, så den kan testes med Node.
const API = "https://api.netatmo.com";

export class Feil extends Error {
  constructor(kode) { super(kode); this.kode = kode; }
}

const tall = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function modul(m, navn) {
  const d = m.dashboard_data;
  return {
    netatmo_id: m._id,
    type: m.type,
    navn: String(m.module_name || navn).slice(0, 60),
    batteri: tall(m.battery_percent),
    naabar: m.reachable !== false,
    trend_temp: d?.temp_trend ?? null,
    trend_trykk: d?.pressure_trend ?? null,
    maling: d && tall(d.time_utc) ? {
      tid: d.time_utc,
      temp: tall(d.Temperature), fukt: tall(d.Humidity), co2: tall(d.CO2), stoy: tall(d.Noise), trykk: tall(d.Pressure),
      regn_1t: tall(d.sum_rain_1), regn_dag: m.type === "NAModule3" ? tall(d.sum_rain_24) ?? 0 : null,
      vind: tall(d.WindStrength), vind_retning: d.WindAngle >= 0 ? tall(d.WindAngle) : null,
      kast: tall(d.GustStrength), kast_retning: d.GustAngle >= 0 ? tall(d.GustAngle) : null,
    } : null,
  };
}

const STANDARDNAVN = { NAMain: "Inne", NAModule1: "Ute", NAModule2: "Vind", NAModule3: "Regn", NAModule4: "Inne" };

// Bare det siden trenger. Sted, adresse og brukeropplysninger tas aldri med.
export function tolk(svar) {
  const stasjoner = svar?.body?.devices;
  if (!Array.isArray(stasjoner)) throw new Feil("svar");
  return stasjoner.flatMap((s) => [s, ...(s.modules ?? [])].filter((m) => m._id && STANDARDNAVN[m.type])
    .map((m) => ({ stasjon: s._id, ...modul(m, STANDARDNAVN[m.type]) })));
}

async function hash(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// frø: refresh token fra secrets. Det brukes første gang, og når Jakob har lagt inn et nytt.
export async function gyldigToken({ fetch, lagret, id, hemmelighet, fro, lagre, naa = Date.now() }) {
  const froHash = await hash(fro);
  const brukLagret = lagret?.fro === froHash;
  if (brukLagret && lagret.access && lagret.utloper > naa + 10 * 60000) return lagret.access;

  const r = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: brukLagret ? lagret.refresh : fro, client_id: id, client_secret: hemmelighet }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) {
    const kode = (await r.json().catch(() => null))?.error;
    throw new Feil(kode === "invalid_grant" ? "token_ugyldig" : kode === "invalid_client" ? "app_ugyldig" : `token_${r.status}`);
  }
  const s = await r.json();
  if (!s.access_token || !s.refresh_token) throw new Feil("token_svar");
  const nytt = { fro: froHash, refresh: s.refresh_token, access: s.access_token, utloper: naa + (s.expires_in ?? 10800) * 1000 };
  // Det gamle tokenet er dødt nå. Prøv flere ganger før vi gir opp.
  for (let i = 0; ; i++) {
    try { await lagre(nytt); break; } catch (e) { if (i === 3) throw new Feil("token_ikke_lagret"); await new Promise((f) => setTimeout(f, 300 * 2 ** i)); }
  }
  return nytt.access;
}

// Netatmo svarer 503 av og til. Lesing er trygt å prøve på nytt, i motsetning til bytte av token.
async function les(fetch, adresse, valg, vent) {
  for (let i = 0; ; i++) {
    const r = await fetch(adresse, { ...valg, signal: AbortSignal.timeout(20000) });
    if (r.status < 500 || i === 2) return r;
    await new Promise((f) => setTimeout(f, vent * 3 ** i));
  }
}

export async function hentStasjon({ fetch, token, vent = 2000 }) {
  const r = await les(fetch, `${API}/api/getstationsdata?get_favorites=false`, { headers: { Authorization: `Bearer ${token}` } }, vent);
  if (!r.ok) throw new Feil(`stasjon_${r.status}`);
  return tolk(await r.json());
}

// Gamle målinger. Halvtimer rekker langt nok tilbake uten å fylle databasen, og de siste to døgnene tas med full oppløsning.
const FELT = {
  NAMain: { Temperature: "temp", Humidity: "fukt", CO2: "co2", Noise: "stoy", Pressure: "trykk" },
  NAModule1: { Temperature: "temp", Humidity: "fukt" },
  NAModule2: { WindStrength: "vind", WindAngle: "vind_retning", GustStrength: "kast", GustAngle: "kast_retning" },
  NAModule3: { sum_rain: "regn" },
  NAModule4: { Temperature: "temp", Humidity: "fukt", CO2: "co2" },
};
const DOGN = 86400, FORST = 1577836800; // 2020

async function getmeasure({ fetch, token, modul, scale, type, fra, til }) {
  const r = await les(fetch, `${API}/api/getmeasure`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ device_id: modul.stasjon, ...(modul.netatmo_id !== modul.stasjon && { module_id: modul.netatmo_id }), scale, type,
      date_begin: String(fra), date_end: String(til), limit: "1024", optimize: "false" }),
  }, 2000);
  if (!r.ok) throw new Feil(`historikk_${r.status}`);
  return Object.entries((await r.json()).body ?? {}).map(([t, v]) => [Number(t), v]).sort((a, b) => a[0] - b[0]);
}

const oslo = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo", dateStyle: "short" });
const iso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const sekunderIDag = (t) => iso.format(t * 1000).split(":").reduce((a, b) => a * 60 + Number(b), 0);

// Mengden per halvtime blir til samme teller som Netatmo gir nå: summen siden midnatt. Hvert døgn starter med en null ved midnatt.
export function regnteller(punkter) {
  const ut = []; let dag = null, sum = 0;
  for (const { tid, regn } of punkter) {
    const d = oslo.format(tid * 1000);
    if (d !== dag) { dag = d; sum = 0; const midnatt = tid - sekunderIDag(tid); if (midnatt < tid) ut.push({ tid: midnatt, regn_dag: 0 }); }
    sum += regn ?? 0;
    ut.push({ tid, regn_dag: Math.round(sum * 1000) / 1000 });
  }
  return ut;
}

// til: tidspunktet for den første målingen vi har selv. Bare eldre målinger hentes.
export async function historikk({ fetch, token, modul, til }) {
  const felt = FELT[modul.type], typer = Object.keys(felt), regn = modul.type === "NAModule3";
  const felles = { fetch, token, modul };
  const dager = await getmeasure({ ...felles, scale: "1day", type: regn ? "sum_rain" : typer[0], fra: Math.max(FORST, til - 1000 * DOGN), til });
  if (!dager.length) return [];
  const skille = regn ? til : til - 2 * DOGN, punkter = [];
  const ta = async (scale, fra, slutt, steg) => {
    for (let a = fra; a < slutt; a += steg) {
      for (const [tid, v] of await getmeasure({ ...felles, scale, type: typer.join(","), fra: a, til: Math.min(a + steg, slutt) - 1 })) {
        if (tid < a || tid >= Math.min(a + steg, slutt)) continue;
        const p = { tid };
        typer.forEach((t, i) => { const x = tall(v[i]); if (x != null && !(t.endsWith("Angle") && x < 0)) p[felt[t]] = x; });
        if (Object.keys(p).length > 1) punkter.push(p);
      }
    }
  };
  await ta("30min", dager[0][0] - DOGN, skille, 20 * DOGN);
  if (!regn) await ta("max", skille, til, 2 * DOGN);
  return regn ? regnteller(punkter) : punkter;
}

// Regnet med full oppløsning. Et kall gir høyst 1024 verdier, så det hentes tre døgn om gangen og lagres underveis.
// steg: vanligste avstand mellom verdiene, i sekunder. Den sier hvor korte varigheter målingene kan brukes til.
export async function finregn({ fetch, token, modul, fra, til, lagre }) {
  let punkter = 0, forrige = null; const avstand = new Map();
  for (let a = fra; a < til; a += 3 * DOGN) {
    const slutt = Math.min(a + 3 * DOGN, til), regn = [];
    for (const [tid, v] of await getmeasure({ fetch, token, modul, scale: "max", type: "Rain", fra: a, til: slutt - 1 })) {
      if (tid < a || tid >= slutt) continue;
      punkter++;
      if (forrige != null) { const d = Math.round((tid - forrige) / 60) * 60; avstand.set(d, (avstand.get(d) ?? 0) + 1); }
      forrige = tid;
      const mm = tall(v[0]);
      if (mm > 0) regn.push({ tid, mm });
    }
    if (forrige != null) await lagre(regn, forrige);
  }
  return { punkter, steg: [...avstand].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null };
}
