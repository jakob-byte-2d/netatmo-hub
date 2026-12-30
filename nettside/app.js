import { gammel, grader, heltall, luft, mm, ms, retning } from "./tolk.js";
import { graf, h } from "./graf.js";

// Nøkkelen er ment å være offentlig. Den gir bare tilgang til de to lesefunksjonene for Netatmo.
const URL_ = "https://xgijzzboplladoshjhek.supabase.co/rest/v1/rpc/", NOKKEL = "sb_publishable_TvE7O0HgW3QM8hYG3nR9oA_ivxRow0E";
const DEMO = new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);

async function kall(navn, args = {}) {
  if (DEMO) return (await import("./demo.js")).demo(navn, args);
  const r = await fetch(URL_ + navn, { method: "POST", headers: { apikey: NOKKEL, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

let moduler = [], periode = "dogn", runde = 0, historikk = null, harBlindern = false;
const husk = { les: () => { try { return localStorage.getItem("blindern") !== "nei"; } catch { return true; } }, skriv: (v) => { try { localStorage.setItem("blindern", v ? "ja" : "nei"); } catch { /* sperret */ } } };
let medBlindern = husk.les();
const klokke = (iso) => { const d = new Date(iso), idag = d.toDateString() === new Date().toDateString(); return d.toLocaleString("nb-NO", { ...(!idag && { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" }); };
const TREND = { up: "stiger", down: "synker", stable: "stabil" };
const inne = (m) => m.type === "NAMain" || m.type === "NAModule4";

const rader = (...par) => h("dl", {}, ...par.filter(([, v]) => v != null).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
const fraTil = (m) => (m.dag?.temp_min == null ? null : `${grader(m.dag.temp_min)} til ${grader(m.dag.temp_maks)}`);
const tegning = (d, attr = {}) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "svg"); e.setAttribute("viewBox", "0 0 24 24"); e.setAttribute("aria-hidden", "true"); const p = document.createElementNS(e.namespaceURI, "path"); p.setAttribute("d", d); for (const k in attr) p.setAttribute(k, attr[k]); e.append(p); return e; };

function innhold(m) {
  const v = m.siste;
  if (!v) return [h("p", { class: "merknad" }, "Ingen målinger ennå")];
  if (m.type === "NAModule1") return [h("p", { class: "stort" }, grader(v.temp)), rader(["I dag", fraTil(m)], ["Luftfuktighet", heltall(v.fukt, "%")], ["Temperaturen", TREND[m.trend_temp]])];
  if (m.type === "NAModule3") return [h("p", { class: "stort" }, mm(v.regn_dag).replace(" mm", ""), h("small", {}, "mm i dag")), rader(["Siste time", mm(v.regn_1t ?? 0)])];
  if (m.type === "NAModule2") {
    const pil = v.vind_retning != null && v.vind > 0 ? tegning("M12 21V4M5 11l7-7 7 7") : null;
    if (pil) pil.style.transform = `rotate(${v.vind_retning + 180}deg)`; // peker dit vinden blåser
    return [h("div", { class: "vindrad" }, h("p", { class: "stort" }, (ms(v.vind) ?? 0).toLocaleString("nb-NO", { maximumFractionDigits: v.vind < 36 ? 1 : 0 }), h("small", {}, "m/s")), pil),
      rader(["Retning", pil ? `fra ${retning(v.vind_retning)}` : "vindstille"], ["Vindkast", heltall(ms(v.kast), "m/s")], ["Sterkeste kast i dag", m.dag?.kast_maks == null ? null : heltall(ms(m.dag.kast_maks), "m/s")])];
  }
  const l = luft(v.co2);
  return [h("p", { class: "tall" }, grader(v.temp)), rader(["Fuktighet", heltall(v.fukt, "%")], ["CO₂", v.co2 == null ? null : heltall(v.co2, "ppm")], ["Lufttrykk", v.trykk == null ? null : heltall(v.trykk, "hPa")]),
    l && h("p", { class: "merknad luft" }, tegning(l.nivaa === "god" ? "M4 13l5 5L20 7" : "M12 3v11M12 20v.1", { fill: "none", stroke: `var(--${l.nivaa})`, "stroke-width": 4, "stroke-linecap": "round" }), l.tekst)];
}

const REKKE = { NAModule1: 0, NAModule3: 1, NAModule2: 2, NAMain: 3, NAModule4: 4 };
function visNaa({ sist_ok, feil }) {
  $("naa").replaceChildren(...(moduler.length ? [...moduler].sort((a, b) => REKKE[a.type] - REKKE[b.type]).map((m) => h("article", { class: inne(m) ? "kort inne" : "kort" }, h("h2", {}, m.navn), ...innhold(m).filter(Boolean),
    m.siste && gammel(m) ? h("p", { class: "merknad" }, `⚠ Ingen kontakt siden ${klokke(m.siste.tid)}`) : null,
    m.batteri != null && m.batteri < 20 ? h("p", { class: "merknad" }, `⚠ Lavt batteri, ${m.batteri} %`) : null))
    : [h("p", { class: "tom" }, "Ingen målinger ennå. De kommer når Netatmo er koblet til.")]));
  $("status").textContent = (DEMO ? "Oppdiktede data for forhåndsvisning. " : "") + (sist_ok ? `Sist hentet ${klokke(sist_ok)}` : "Ikke hentet ennå") + (feil && sist_ok ? ". Siste forsøk mislyktes." : "");
}

const des = (v, n) => v.toLocaleString("nb-NO", { minimumFractionDigits: n, maximumFractionDigits: n });
const MAAL = { temp: ["Temperatur", "snitt, °C", 1], regn: ["Nedbør", "sum, mm", 1], vind: ["Vind", "snitt, m/s", 1, ms], fukt: ["Luftfuktighet", "snitt, %", 0], trykk: ["Lufttrykk", "snitt, hPa", 1] };
function visSammenligning(rader) {
  $("sammenlign").replaceChildren(...(medBlindern && harBlindern && rader?.length ? [h("article", { class: "mot" }, h("table", {},
    h("thead", {}, h("tr", {}, ...["", "Hjemme", "Blindern", "Forskjell"].map((t) => h("th", { scope: "col" }, t)))),
    h("tbody", {}, ...rader.map((r) => {
      const [navn, enhet, n, om = (v) => v] = MAAL[r.hva], [a, b] = [r.hjemme, r.blindern].map((v) => Number(om(v).toFixed(n))), f = Number((a - b).toFixed(n));
      return h("tr", {}, h("th", { scope: "row" }, navn, " ", h("small", {}, enhet)), h("td", {}, des(a, n)), h("td", {}, des(b, n)), h("td", {}, (f > 0 ? "+" : "") + des(f === 0 ? 0 : f, n)));
    }))), h("p", { class: "svak" }, "Bare timer der begge har målt er med. Vinden på Blindern måles 10 meter over bakken, og er derfor vanligvis sterkere. Snø kommer ofte ikke med i regnmåleren før den smelter."))] : []));
}

function visGrafer(d, valgt) {
  const b = medBlindern && harBlindern ? d.blindern : null;
  const met = (felt, om = (v) => v, navn = "Blindern") => { const p = (b?.punkter ?? []).filter((p) => p[felt] != null).map((p) => ({ t: p.t, v: om(p[felt]) })); return p.length ? [{ navn, farge: "var(--s3)", steg: 3600, punkter: p }] : []; };
  visSammenligning(d.sammenlign);
  // Fargen følger modulen: ute først, så rommene i fast rekkefølge. Farge 3 er alltid Blindern.
  const rom = [...moduler.filter((m) => m.type === "NAModule1"), ...moduler.filter(inne)], farge = new Map(rom.map((m, i) => [m.id, `var(--s${[1, 2, 4, 5][Math.min(i, 3)]})`]));
  const serie = (m, felt, navn = m.navn, f = farge.get(m.id), om = (v) => v) => ({ navn, farge: f, punkter: (d.serier[m.id] ?? []).filter((p) => p[felt] != null).map((p) => ({ t: p.t, v: om(p[felt]) })) });
  const av = (felt, liste) => liste.map((m) => serie(m, felt)).filter((x) => x.punkter.length);
  const felles = { periode: valgt, fra: d.fra, til: d.til, steg: d.steg };
  const vind = moduler.find((m) => m.type === "NAModule2"), tall = (enhet, des = 0) => (v, kort) => { const t = v.toLocaleString("nb-NO", { maximumFractionDigits: kort ? 2 : des, minimumFractionDigits: kort ? 0 : des }); return kort ? t : `${t}${enhet}`; };
  const regnmaaler = moduler.some((m) => m.type === "NAModule3");
  $("grafer").replaceChildren(...[
    { tittel: "Temperatur", enhet: "°C", vis: tall("°", 1), serier: [...av("temp", rom), ...met("temp")] },
    regnmaaler && { tittel: "Nedbør", enhet: { hour: "mm per time", day: "mm per dag", month: "mm per måned" }[d.regnsteg], vis: tall(" mm", 1), soyler: d.regnsteg, nullpunkt: true, serier: [{ navn: b ? "Hjemme" : "Nedbør", farge: "var(--s1)", punkter: d.regn.map((p) => ({ t: p.t, v: p.mm })) }, ...(b?.regn.length ? [{ navn: "Blindern", farge: "var(--s3)", punkter: b.regn.map((p) => ({ t: p.t, v: p.mm })) }] : [])] },
    vind && { tittel: "Vind", enhet: "m/s", vis: tall(" m/s", 1), nullpunkt: true, serier: [serie(vind, "vind", "Middelvind", "var(--s1)", ms), serie(vind, "kast", "Sterkeste kast", "var(--s2)", ms), ...met("vind", ms, "Blindern, middelvind")].filter((x) => x.punkter.length) },
    { tittel: "Luftfuktighet", enhet: "%", vis: tall(" %"), serier: [...av("fukt", rom), ...met("fukt")] },
    { tittel: "CO₂ inne", enhet: "ppm", vis: tall(" ppm"), serier: av("co2", rom.filter(inne)) },
    { tittel: "Lufttrykk", enhet: "hPa", vis: tall(" hPa", 1), serier: [...av("trykk", rom.filter(inne)), ...met("trykk")] },
  ].filter(Boolean).map((g) => graf({ ...g, ...felles })));
}

async function oppdater() {
  const min = ++runde, valgt = periode;
  $("grafer").classList.add("henter");
  try {
    const [naa, hist] = await Promise.all([kall("netatmo_naa"), kall("netatmo_historikk", { p_periode: valgt })]);
    if (min !== runde) return;
    moduler = naa.moduler.map((m) => ({ ...m, navn: m.navn.trim().replace(/^./u, (b) => b.toUpperCase()) })); visNaa(naa);
    historikk = [hist, valgt]; harBlindern = Boolean(hist.blindern?.punkter.length);
    $("blindern").hidden = !harBlindern;
    if (moduler.length) visGrafer(hist, valgt); else $("grafer").replaceChildren();
  } catch (e) {
    console.error(e);
    if (min === runde) $("status").textContent = "Får ikke hentet målingene nå. Prøver igjen om litt.";
  } finally { if (min === runde) $("grafer").classList.remove("henter"); }
}

for (const k of document.querySelectorAll("[data-periode]")) k.onclick = () => {
  periode = k.dataset.periode;
  for (const x of document.querySelectorAll("[data-periode]")) x.setAttribute("aria-pressed", x === k);
  oppdater();
};
const visBryter = () => $("blindern").setAttribute("aria-pressed", medBlindern);
$("blindern").onclick = () => { medBlindern = !medBlindern; husk.skriv(medBlindern); visBryter(); if (historikk) visGrafer(...historikk); };
visBryter();
// Er det lagt ut en ny versjon, lastes siden på nytt, men bare én gang per versjon. Lokalt finnes ingen versjon.
const VERSJON = new URL(import.meta.url).searchParams.get("v");
async function sjekkVersjon() {
  if (!VERSJON) return;
  try {
    const { versjon } = await (await fetch("versjon.json", { cache: "no-store" })).json();
    if (versjon && versjon !== VERSJON && sessionStorage.getItem("lastet") !== versjon) { sessionStorage.setItem("lastet", versjon); location.reload(); }
  } catch { /* prøver igjen senere */ }
}
sjekkVersjon();
// Ikke tegn på nytt mens noen leser en graf eller en tabell.
const leser = () => document.querySelector("#grafer details[open], #grafer .boble:not([hidden])");
let sist = Date.now();
const kanskje = () => { if (document.visibilityState === "visible" && Date.now() - sist > 4 * 60000 && !leser()) { sist = Date.now(); oppdater(); sjekkVersjon(); } };
setInterval(kanskje, 60000);
document.addEventListener("visibilitychange", kanskje);
oppdater();
