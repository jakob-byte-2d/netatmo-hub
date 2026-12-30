// Rene funksjoner, testet i test/tolk.test.js.
const nb = (v, d) => v.toLocaleString("nb-NO", { minimumFractionDigits: d, maximumFractionDigits: d });
export const grader = (v) => (v == null ? "–" : `${nb(v, 1).replace(/^[-−]0,0$/, "0,0")}°`);
export const mm = (v) => (v == null ? "–" : `${nb(v, 1)} mm`);
export const ms = (kmt) => (kmt == null ? null : kmt / 3.6);
export const heltall = (v, enhet) => (v == null ? "–" : `${nb(Math.round(v), 0)} ${enhet}`);

const RETNINGER = ["nord", "nordøst", "øst", "sørøst", "sør", "sørvest", "vest", "nordvest"];
export const retning = (g) => (g == null ? null : RETNINGER[Math.round(g / 45) % 8]);

export function luft(co2) {
  if (co2 == null) return null;
  if (co2 < 1000) return { nivaa: "god", tekst: "God luft" };
  return co2 < 1500 ? { nivaa: "advarsel", tekst: "Bør luftes" } : { nivaa: "kritisk", tekst: "Luft ut nå" };
}

// Runde tall på aksen, som dekker lav til hoy.
export function akse(lav, hoy, antall = 4) {
  if (lav === hoy) { lav -= 1; hoy += 1; }
  const raa = (hoy - lav) / antall, p = 10 ** Math.floor(Math.log10(raa));
  const steg = [1, 2, 5, 10].find((s) => s * p >= raa) * p;
  const ut = [];
  for (let i = Math.floor(lav / steg + 1e-9); ; i++) { ut.push(+(i * steg).toFixed(6)); if (i * steg >= hoy - 1e-9) return ut; }
}

// Deler linjen der det mangler målinger, så et hull ikke ser ut som en måling.
export function deler(punkter, steg) {
  const ut = [];
  punkter.forEach((p, i) => { if (!i || p.t - punkter[i - 1].t > steg * 2.5) ut.push([]); ut.at(-1).push(p); });
  return ut;
}

export const gammel = (m, naa = Date.now()) => !m.naabar || !m.siste || naa - Date.parse(m.siste.tid) > 45 * 60000;
