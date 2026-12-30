// Legger frost og vanning i huskelisten i Hjemmehub. Kalles bare av cron-jobben «netatmo-husk» i databasen.
// verify_jwt er av: funksjonen har samme egen nøkkel som netatmo-hent, som databasen sjekker.
import { tolkVarsel, vurder } from "./husk.js";

const svar = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const BASE = Deno.env.get("SUPABASE_URL")!;
const TJENESTE = (JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) as string;

async function rpc(navn: string, args: unknown) {
  const r = await fetch(`${BASE}/rest/v1/rpc/${navn}`, {
    method: "POST",
    headers: { apikey: TJENESTE, "Content-Type": "application/json", ...(TJENESTE.startsWith("eyJ") ? { Authorization: `Bearer ${TJENESTE}` } : {}) },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`database_${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

Deno.serve(async (req) => {
  const cron = req.headers.get("x-netatmo-cron");
  if (req.method !== "POST" || !cron) return svar({ feil: "ingen tilgang" }, 403);
  try {
    const s = await rpc("netatmo_husk_start", { p_nokkel: cron });
    if (!s) return svar({ feil: "ingen tilgang" }, 403);
    // MET krever at den som spør sier hvem den er. Navnet og det avrundede stedet ligger i databasen.
    const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${s.valg.lat}&lon=${s.valg.lon}`, {
      headers: { "User-Agent": s.valg.met_navn }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`met_${r.status}`);
    const naa = new Date();
    const { nye, fjern } = vurder(s, tolkVarsel(await r.json(), naa), naa);
    if (nye.length || fjern.length) await rpc("netatmo_husk_lagre", { p_nye: nye, p_fjern: fjern });
    return svar({ feil: null, nye: nye.map((n) => n.type), fjern });
  } catch (e) {
    console.error("husk:", (e as Error).message);
    return svar({ feil: "feilet" }, 502);
  }
});
