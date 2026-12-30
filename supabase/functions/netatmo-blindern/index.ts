// Henter timesmålingene fra Blindern og værvarselet én gang i timen. Kalles bare av cron-jobben «netatmo-blindern» i databasen.
// verify_jwt er av: funksjonen har samme egen nøkkel som netatmo-hent, som databasen sjekker.
import { Feil, hent, varsel } from "./blindern.js";

const svar = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const BASE = Deno.env.get("SUPABASE_URL")!;
const TJENESTE = (JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) as string;

async function rpc(navn: string, args: unknown) {
  const r = await fetch(`${BASE}/rest/v1/rpc/${navn}`, {
    method: "POST",
    headers: { apikey: TJENESTE, "Content-Type": "application/json", ...(TJENESTE.startsWith("eyJ") ? { Authorization: `Bearer ${TJENESTE}` } : {}) },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Feil(`database_${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

Deno.serve(async (req) => {
  const cron = req.headers.get("x-netatmo-cron");
  if (req.method !== "POST" || !cron) return svar({ feil: "ingen tilgang" }, 403);
  try {
    // Første gang hentes alt siden egen stasjon startet. Ellers de siste tre døgnene, så rettelser fra MET kommer med.
    const fra = await rpc("netatmo_blindern_start", { p_nokkel: cron });
    if (fra == null) return svar({ feil: "ingen tilgang" }, 403);
    // Varselet først, og for seg selv: det ene skal ikke stoppe det andre.
    try {
      const sted = await rpc("netatmo_varsel_sted", {});
      if (sted) await rpc("netatmo_varsel_lagre", { p_timer: await varsel({ fetch, sted }) });
    } catch (e) { console.error("varsel:", e instanceof Feil ? e.kode : "ukjent"); }
    const nokkel = Deno.env.get("FROST_CLIENT_ID")?.trim();
    if (!nokkel) throw new Feil("mangler_nokkel");
    const d = await hent({ fetch, nokkel, fra, til: Math.floor(Date.now() / 1000) });
    let lagret = 0;
    // Nedbøren først: været avgjør hvor det hentes fra neste gang, så et avbrudd her gir et nytt fullt forsøk.
    for (let i = 0; i < d.regn.length; i += 2000) lagret += await rpc("netatmo_blindern_lagre", { p_vaer: [], p_regn: d.regn.slice(i, i + 2000) });
    for (let i = d.vaer.length; i > 0; i -= 2000) lagret += await rpc("netatmo_blindern_lagre", { p_vaer: d.vaer.slice(Math.max(0, i - 2000), i), p_regn: [] });
    await rpc("netatmo_side_lag", {});
    return svar({ feil: null, lagret });
  } catch (e) {
    const feil = e instanceof Feil ? e.kode : "ukjent";
    console.error("blindern:", feil, (e as Error).name);
    return svar({ feil }, 502);
  }
});
