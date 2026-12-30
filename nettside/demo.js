// Oppdiktede data for forhåndsvisning: åpne siden med ?demo. ?demo&langt gir 15 måneder.
const D = 86400, b = (t, p, f = 0) => Math.sin((t / p) * 2 * Math.PI + f);
const naa = Math.floor(Date.now() / 3.6e6) * 3600, n = new URLSearchParams(globalThis.location?.search).has("langt") ? 11000 : 5000, start = naa - (n - 1) * 3600;
const V = {
  temp: (t) => 60 + 40 * b(t, D, 4) + 40 * b(t, D * 9) + 110 * b(t, D * 365, 4.4), fukt: (t) => 80 + 14 * b(t, D, 1), trykk: (t) => 10080 + 90 * b(t, D * 5),
  vind: (t) => Math.max(0, 14 + 12 * b(t, D * 1.7) + 5 * b(t, 50000)),
};
V.kast = (t) => V.vind(t) * 2 + 10;
const rekke = (f, fra, antall) => Array.from({ length: antall }, (_, i) => Math.round(f(fra + i * 3600)));

export function demo(navn) {
  if (navn === "netatmo_naa") {
    const m = (type, siste, mer = {}) => ({ type, naabar: true, batteri: 70, siste: { tid: new Date().toISOString(), ...siste }, ...mer });
    return { sist_ok: new Date().toISOString(), feil: false, trykk: { trykk: V.trykk(naa) / 10, trend: "up" }, moduler: [m("NAModule1", { temp: V.temp(naa) / 10, fukt: 81 }, { dag: { temp_min: -2.1, temp_maks: 4 } }), m("NAModule2", { vind: 9, vind_retning: 225, kast: 21 }), m("NAModule3", { regn_1t: 0.4, regn_dag: 3.2 }, { batteri: 12 })] };
  }
  // En regnbyge hvert femte døgn, sterkest i starten.
  const regn = []; for (let t = start + D, k = 0; t < naa; t += 5 * D, k++) for (let i = 0; i < 20 + (k % 7) * 12; i++) { const mm = Math.round((8 * (1 + (k % 5)) * Math.exp(-i / 6)) + (i % 3 ? 0 : 1)); if (mm) regn.push([t + 7 + i * 300, mm * 101]); }
  const time = new Array(n).fill(0); for (const [t, m] of regn) { const i = Math.floor((t - 1 - start) / 3600); if (i < n) time[i] += m / 100; }
  const timer = { start, n, regn: time.map(Math.round), bregn: time.map((x) => Math.round(x * 1.1)), retn: rekke((t) => (200 + 90 * b(t, D * 3) + 360) % 360, start, n) };
  for (const k in V) timer[k] = rekke(V[k], start, n);
  timer.tmin = timer.temp.map((x) => x - 6); timer.tmax = timer.temp.map((x) => x + 7); for (const k of ["temp", "fukt", "trykk", "vind"]) timer["b" + k] = rekke((t) => V[k](t) * 0.99 + 6 * b(t, 40000), start, n);
  for (const k of ["temp", "tmin", "tmax", "fukt", "trykk", "vind", "kast", "retn", "regn"]) timer[k].fill(null, 2000, 2200); // et hull
  const varsel = Object.fromEntries(Object.keys(V).map((k) => [k, rekke(V[k], naa + 3600, 56)])); varsel.regn = Array.from({ length: 56 }, (_, i) => (i > 20 && i < 28 ? 12 : 0));
  return { timer, varsel, regn: regn.filter(([t]) => t < start + 2000 * 3600 || t > start + 2200 * 3600) };
}
