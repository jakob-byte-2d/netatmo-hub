// Oppdiktede data for forhåndsvisning: åpne siden med ?demo.
const naa = () => Math.floor(Date.now() / 1000);
const MODULER = [
  { id: 1, type: "NAMain", navn: "Stue", batteri: null }, { id: 2, type: "NAModule1", navn: "Ute", batteri: 71 },
  { id: 3, type: "NAModule2", navn: "Vind", batteri: 64 }, { id: 4, type: "NAModule3", navn: "Regn", batteri: 12 }, { id: 5, type: "NAModule4", navn: "Soverom", batteri: 58 },
];
const b = (t, p, f = 0) => Math.sin((t / p) * 2 * Math.PI + f), D = 86400;
const VERDI = {
  1: (t) => ({ temp: 21.2 + b(t, D, 4), fukt: 36 + 4 * b(t, D * 3), co2: Math.max(430, 760 + 420 * b(t, D, 4)), trykk: 1008 + 9 * b(t, D * 5) }),
  2: (t) => ({ temp: -2 + 4 * b(t, D, 4) + 5 * b(t, D * 9) + 9 * b(t, D * 365, 4.4), fukt: 82 + 10 * b(t, D, 1) }),
  3: (t) => ({ vind: Math.max(0, 11 + 8 * b(t, D * 1.7) + 3 * b(t, 5000)), kast: Math.max(3, 21 + 13 * b(t, D * 1.7) + 6 * b(t, 5000)) }),
  5: (t) => ({ temp: 18.1 + 0.8 * b(t, D, 3), fukt: 41 + 3 * b(t, D * 2), co2: Math.max(420, 900 + 500 * b(t, D, 0.4)) }),
};
const rund = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 10) / 10]));

export function demo(navn, { p_periode } = {}) {
  const n = naa();
  if (navn === "netatmo_naa") return {
    sist_ok: new Date((n - 240) * 1000).toISOString(), feil: false,
    moduler: MODULER.map((m) => ({ ...m, naabar: true, trend_temp: "down", trend_trykk: "up",
      siste: { tid: new Date((n - 300) * 1000).toISOString(), ...(m.id === 4 ? { regn_1t: 0.4, regn_dag: 3.2 } : rund(VERDI[m.id](n))), ...(m.id === 3 && { vind_retning: 225 }) },
      dag: { temp_min: VERDI[m.id] ? VERDI[m.id](n).temp - 2 : null, temp_maks: VERDI[m.id] ? VERDI[m.id](n).temp + 1.4 : null, kast_maks: 41 } })),
  };
  const [dager, steg, regnsteg] = { dogn: [1, 600, "hour"], uke: [7, 3600, "day"], maned: [30, 10800, "day"], aar: [365, D, "month"] }[p_periode];
  const fra = n - dager * D, serier = {};
  for (const id in VERDI) { serier[id] = []; for (let t = Math.ceil(fra / steg) * steg; t < n; t += steg) if (!(p_periode === "dogn" && t > n - 40000 && t < n - 33000)) serier[id].push({ t, ...rund(VERDI[id](t)) }); }
  const regn = [], d = new Date(fra * 1000);
  if (regnsteg === "hour") d.setMinutes(0, 0, 0); else d.setHours(0, 0, 0, 0);
  if (regnsteg === "month") { d.setDate(1); d.setMonth(d.getMonth() + 1); }
  for (let i = 0; d / 1000 < n; i++) {
    regn.push({ t: d / 1000, mm: Math.round(Math.max(0, Math.sin(i * 1.3) + Math.sin(i * 0.4) - 0.4) * { hour: 1.1, day: 7, month: 50 }[regnsteg] * 10) / 10 + (regnsteg === "month" ? 30 : 0) });
    if (regnsteg === "hour") d.setHours(d.getHours() + 1); else if (regnsteg === "day") d.setDate(d.getDate() + 1); else d.setMonth(d.getMonth() + 1);
  }
  const punkter = []; for (let t = Math.ceil(fra / Math.max(steg, 3600)) * Math.max(steg, 3600); t < n; t += Math.max(steg, 3600)) punkter.push({ t, temp: Math.round((VERDI[2](t).temp - 0.7 + b(t, 40000)) * 10) / 10, fukt: 80, trykk: 1008, vind: 14, kast: 30 });
  return { fra, til: n, steg, regnsteg, serier, regn, blindern: { punkter, regn: regn.map((r) => ({ t: r.t, mm: Math.round(r.mm * 12) / 10 })) },
    sammenlign: [{ hva: "temp", hjemme: 3.1, blindern: 2.6, timer: 24 }, { hva: "regn", hjemme: 12.1, blindern: 14.5, timer: 24 }, { hva: "vind", hjemme: 5, blindern: 14, timer: 24 }] };
}
