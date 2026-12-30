// Norsk tid uansett hvor man er, og hjelpere for akser og tall. Tider er sekunder siden 1970.
export const DOGN = 86400;
const sisteSondag = (y, m) => { const d = new Date(Date.UTC(y, m + 1, 0, 1)); return d / 1000 - d.getUTCDay() * DOGN; };
export const off = (t) => { const y = new Date(t * 1000).getUTCFullYear(); return t >= sisteSondag(y, 2) && t < sisteSondag(y, 9) ? 7200 : 3600; };
export const lok = (t) => new Date((t + off(t)) * 1000); // les med getUTC…
export const dagnr = (t) => Math.floor((t + off(t)) / DOGN);
export const dagstart = (n) => n * DOGN - off(n * DOGN - 3600);
export const mndstart = (y, m) => dagstart(Date.UTC(y, m, 1) / 1000 / DOGN);
export const MND = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
export const UKE = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
export const stor = (s) => s.replace(/^./, (c) => c.toUpperCase());
const to = (n) => String(n).padStart(2, "0");
export const kl = (t) => { const d = lok(t); return `${to(d.getUTCHours())}.${to(d.getUTCMinutes())}`; };
export const isod = (t) => lok(t).toISOString().slice(0, 10);
export const fraIso = (s) => dagstart(Date.parse(`${s}T00:00Z`) / 1000 / DOGN);
export const nb = (v, d = 0) => (v == null || !Number.isFinite(v) ? "–" : v.toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/^[-−]0(,0+)?$/, "0$1"));

const RETNING = ["nord", "nordøst", "øst", "sørøst", "sør", "sørvest", "vest", "nordvest"];
export const retning = (g) => (g == null ? null : RETNING[Math.round(g / 45) % 8]);

// Runde tall som dekker lav til høy.
export function akse(lav, hoy, antall = 4) {
  if (lav === hoy) { lav -= 1; hoy += 1; }
  const raa = (hoy - lav) / antall, p = 10 ** Math.floor(Math.log10(raa)), steg = [1, 2, 5, 10].find((s) => s * p >= raa) * p, ut = [];
  for (let i = Math.floor(lav / steg + 1e-9); ; i++) { ut.push(+(i * steg).toFixed(6)); if (i * steg >= hoy - 1e-9) return ut; }
}
