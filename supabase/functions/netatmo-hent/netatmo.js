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
  return stasjoner.flatMap((s) => [s, ...(s.modules ?? [])]).filter((m) => m._id && STANDARDNAVN[m.type]).map((m) => modul(m, STANDARDNAVN[m.type]));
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

export async function hentStasjon({ fetch, token }) {
  const r = await fetch(`${API}/api/getstationsdata?get_favorites=false`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Feil(`stasjon_${r.status}`);
  return tolk(await r.json());
}
