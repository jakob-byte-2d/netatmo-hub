// Rene funksjoner for regn og IVF. Regnet er [slutt på intervallet i sekunder, tusendels mm], om lag hvert 5. minutt.
export const VARIGHETER = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 360, 720, 1440];
export const lsha = (mm, min) => (mm / min) * (10000 / 60);

// Største mengde i et vindu på gitt varighet. Hver verdi gjelder de fem minuttene før klokkeslettet.
export function storst(regn, min) {
  let best = { mm: 0, til: null }, sum = 0, a = 0;
  for (let i = 0; i < regn.length; i++) {
    sum += regn[i][1];
    while (regn[a][0] <= regn[i][0] - min * 60 + 30) sum -= regn[a++][1]; // 30 s slakk: klokkeslettene varierer litt
    if (sum / 1000 > best.mm) best = { mm: sum / 1000, til: regn[i][0] };
  }
  return best;
}

// Hendelser skilles av opphold i timer. hull: [fra, til] der stasjonen manglet data.
export function hendelser(regn, opphold, hull = []) {
  const grupper = [];
  regn.forEach((r, i) => { if (!i || r[0] - 300 - regn[i - 1][0] >= opphold * 3600) grupper.push([]); grupper.at(-1).push(r); });
  return grupper.map((g, i) => {
    const fra = g[0][0] - 300, til = g.at(-1)[0], for_ = i ? grupper[i - 1].at(-1)[0] : null;
    const ukjent = for_ == null || hull.some(([a, b]) => a < fra && b > for_);
    return { regn: g, fra, til, mm: g.reduce((s, r) => s + r[1], 0) / 1000, min: (til - fra) / 60, torr: ukjent ? null : (fra - for_) / 3600,
      maks: VARIGHETER.map((v) => ({ v, ...storst(g, v) })) };
  });
}

// Gjentaksintervall i år, lest av mellom kurvene (rett linje mot logaritmen av årene).
export function gjentak(ivf, min, mm) {
  const rad = ivf.mm[ivf.varighet.indexOf(min)], F = ivf.gjentak;
  if (mm < rad[0]) return { under: F[0] };
  if (mm >= rad.at(-1)) return { over: F.at(-1) };
  const i = rad.findIndex((x) => x > mm) - 1, d = (mm - rad[i]) / (rad[i + 1] - rad[i]);
  return { aar: Math.exp(Math.log(F[i]) + d * Math.log(F[i + 1] / F[i])) };
}
