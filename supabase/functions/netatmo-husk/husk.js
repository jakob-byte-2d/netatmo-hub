// Avgjør om frost og vanning skal stå i huskelisten i Hjemmehub. Uten Deno, så det kan testes med Node.
// Grensene ligger i netatmo.husk_valg, så de kan endres uten ny utrulling.
const TIME = 3600000;
const oslo = (d, valg) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo", hourCycle: "h23", ...valg }).formatToParts(d).map((p) => [p.type, p.value]));
export const dato = (d) => { const p = oslo(d, { year: "numeric", month: "2-digit", day: "2-digit" }); return `${p.year}-${p.month}-${p.day}`; };
const kl = (d) => Number(oslo(d, { hour: "2-digit" }).hour);
const tall = (n) => { const t = Math.round(n); return t < 0 ? `−${-t}` : `${t}`; };

// Laveste temperatur i natt (kl. 18 til 10) og nedbøren de neste tre døgnene, fra locationforecast hos MET.
export function tolkVarsel(svar, naa) {
  const serie = svar?.properties?.timeseries;
  if (!Array.isArray(serie)) throw new Error("ukjent svar fra MET");
  const idag = dato(naa), imorgen = dato(new Date(+naa + 24 * TIME));
  const slutt = +naa + 72 * TIME;
  let natt = null, regn = 0, til = 0;
  for (const { time, data } of serie) {
    const t = new Date(time), temp = data.instant.details.air_temperature, d = dato(t);
    if ((d === idag && kl(t) >= 18) || (d === imorgen && kl(t) <= 10)) natt = natt == null ? temp : Math.min(natt, temp);
    // Varselet går fra én til seks timer mellom punktene. Det som alt er talt med, telles ikke igjen.
    const [timer, neste] = data.next_1_hours ? [1, data.next_1_hours] : [6, data.next_6_hours];
    if (!neste || +t < til || +t < +naa - TIME || +t >= slutt) continue;
    regn += neste.details?.precipitation_amount ?? 0;
    til = +t + timer * TIME;
  }
  return { natt, regn, helt: til >= slutt - 6 * TIME };
}

// s kommer fra netatmo_husk_start. Gir nye påminnelser, og typene som skal bort fordi de ikke gjelder lenger.
export function vurder(s, varsel, naa) {
  const { valg } = s, idag = dato(naa), mnd = Number(idag.slice(5, 7));
  const nye = [], fjern = [];

  if (varsel.natt != null) {
    const frost = varsel.natt <= valg.frost_grense;
    // Om vinteren er det frost hele tiden, så da varsles bare den første natten etter noen milde døgn.
    const plantetid = mnd >= 5 && mnd <= 10;
    const nytt = plantetid || (s.timer_siden_frost != null && s.timer_siden_frost >= valg.frost_milde_dogn * 24);
    if (s.frost_apen && (s.frost_apen !== idag || varsel.natt > valg.frost_grense + 1)) fjern.push("frost");
    if (frost && nytt && s.frost_sist !== idag)
      nye.push({ type: "frost", dag: idag, frist: idag, tekst: `Frostfare i natt, ned mot ${tall(varsel.natt)}°. ${plantetid ? "Dekk til plantene" : "Se opp for glatte trapper"}` });
  }

  const sesong = mnd >= valg.vann_fra_mnd && mnd <= valg.vann_til_mnd;
  if (!sesong) { if (s.vann_apen) fjern.push("vann"); }
  else if (s.regn_uke != null && varsel.helt) {
    const tort = s.regn_uke < valg.vann_regn_uke && varsel.regn < valg.vann_regn_varsel;
    if (s.vann_apen) { if (!tort) fjern.push("vann"); }
    else if (tort && (s.dager_siden_vann == null || s.dager_siden_vann >= valg.vann_pause_dager))
      nye.push({ type: "vann", dag: idag, frist: null, tekst: `Vann hagen: ${tall(s.regn_uke)} mm regn siste uke, ${tall(varsel.regn)} mm i vente` });
  }
  return { nye, fjern };
}
