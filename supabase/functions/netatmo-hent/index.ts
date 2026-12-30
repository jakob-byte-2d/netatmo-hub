// Henter målingene fra Netatmo og lagrer dem. Kalles bare av cron-jobben «netatmo-hent» i databasen.
// verify_jwt er av: funksjonen har sin egen nøkkel, som databasen sjekker i netatmo_start().
import { Feil, finregn, gyldigToken, hentStasjon, historikk } from "./netatmo.js";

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
  const nokkel = req.headers.get("x-netatmo-cron");
  if (req.method !== "POST" || !nokkel) return svar({ feil: "ingen tilgang" }, 403);
  let start;
  try { start = await rpc("netatmo_start", { p_nokkel: nokkel }); } catch { return svar({ feil: "database" }, 502); }
  if (start.status === "nekt") return svar({ feil: "ingen tilgang" }, 403);
  if (start.status === "opptatt") return svar({ status: "opptatt" });

  // { etterfyll: "NAModule1" } henter gamle målinger for den modultypen. Kjøres for hånd, se supabase/netatmo_etterfyll.sql.
  // { finregn: true } henter regnet med full oppløsning, se supabase/netatmo_overvann.sql.
  const { etterfyll, finregn: fin } = await req.json().catch(() => ({})) ?? {};
  let feil: string | null = null, nye = 0, punkter = 0, steg: number | null = null;
  try {
    const [id, hemmelighet, fro] = ["NETATMO_CLIENT_ID", "NETATMO_CLIENT_SECRET", "NETATMO_REFRESH_TOKEN"].map((n) => Deno.env.get(n)?.trim());
    if (!id || !hemmelighet || !fro) throw new Feil("mangler_nokler");
    const token = await gyldigToken({ fetch, lagret: start.token, id, hemmelighet, fro, lagre: (t: unknown) => rpc("netatmo_token_lagre", { p_token: t }) });
    const moduler = await hentStasjon({ fetch, token });
    if (fin) {
      const modul = moduler.find((m) => m.type === "NAModule3");
      if (!modul) throw new Feil("ingen_regnmaler");
      const lagre = async (p: unknown[]) => { nye += await rpc("netatmo_regn_fin_lagre", { p_punkter: p }); };
      ({ punkter, steg } = await finregn({ fetch, token, modul, fra: await rpc("netatmo_regn_fin_start", {}), til: Math.floor(Date.now() / 1000), lagre }));
    } else if (!etterfyll) nye = await rpc("netatmo_lagre", { p_moduler: moduler });
    else for (const modul of moduler.filter((m) => m.type === etterfyll)) {
      const til = await rpc("netatmo_forste", { p_netatmo_id: modul.netatmo_id });
      if (!til) continue;
      const punkter = await historikk({ fetch, token, modul, til });
      for (let i = 0; i < punkter.length; i += 2000) nye += await rpc("netatmo_etterfyll", { p_netatmo_id: modul.netatmo_id, p_punkter: punkter.slice(i, i + 2000) });
    }
  } catch (e) {
    feil = e instanceof Feil ? e.kode : "ukjent";
    console.error("netatmo:", feil, (e as Error).name); // aldri innholdet
  }
  await rpc("netatmo_ferdig", { p_feil: feil }).catch(() => {});
  return svar({ feil, nye, ...(fin && { punkter, steg }) }, feil ? 502 : 200);
});
