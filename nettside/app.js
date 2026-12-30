import { VARIGHETER, gjentak, hendelser, lsha, storst } from "./regn.js";
import { DOGN, MND, UKE, akse, dagnr, dagstart, fraIso, isod, kl, lok, mndstart, nb, off, retning, stor } from "./tid.js";

// Nøkkelen er ment å være offentlig. Den gir bare tilgang til lesefunksjonene for Netatmo.
const URL_ = "https://xgijzzboplladoshjhek.supabase.co/rest/v1/rpc/", NOKKEL = "sb_publishable_TvE7O0HgW3QM8hYG3nR9oA_ivxRow0E";
const DEMO = new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);
async function kall(navn) {
  if (DEMO) return (await import("./demo.js")).demo(navn);
  const r = await fetch(URL_ + navn, { method: "POST", headers: { apikey: NOKKEL, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${navn} ${r.status}`);
  return r.json();
}
const trygg = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

let D, REGN, IVF, NAA_, T0, N, V, NAA, SLUTT, FORST, DAG, hull, dager;
// Året tas med når det ikke er det samme som nå.
const dato = (t, uke) => { const d = lok(t), y = d.getUTCFullYear(); return `${uke ? UKE[d.getUTCDay()] + " " : ""}${d.getUTCDate()}. ${uke ? MND[d.getUTCMonth()] : MND[d.getUTCMonth()].slice(0, 3)}${y === lok(NAA).getUTCFullYear() ? "" : ` ${y}`}`; };

// ---------- Målingene
const M = {
  temp: { navn: "Temperatur", enhet: "°C", kort: "°", d: 1, del: 10, dag: "Middeltemperatur" }, regn: { navn: "Nedbør", enhet: "mm", kort: " mm", d: 1, del: 10, sum: true, dag: "Nedbør" },
  vind: { navn: "Vind", enhet: "m/s", kort: " m/s", d: 1, del: 10, null0: true, dag: "Sterkeste vindkast" }, fukt: { navn: "Luftfuktighet", enhet: "%", kort: " %", d: 0, del: 1, dag: "Luftfuktighet" }, trykk: { navn: "Lufttrykk", enhet: "hPa", kort: " hPa", d: 1, del: 10, dag: "Lufttrykk" },
};
const delt = (a, k) => (a ?? []).map((x) => (x == null ? null : x / k)), ti = (i) => T0 + i * 3600;
// Alt som regnes ut av målingene. Kjøres på nytt hver gang det kommer nye.
function lesInn(alt, naa) {
  D = { ...alt.timer, varsel: alt.varsel }; REGN = alt.regn; NAA_ = naa;
  T0 = D.start; N = D.n; V = D.varsel.temp?.length ?? 0; NAA = T0 + (N - 1) * 3600; SLUTT = NAA + Math.max(V, 1) * 3600; FORST = T0 - 3600;
  for (const k in M) { const m = M[k]; m.v = [...delt(D[k], m.del), ...delt(D.varsel[k], m.del)]; m.b = delt(D["b" + k], m.del); }
  // Timesummene regnes av 5-minuttersverdiene, så avrundingen ikke spiser noe av regnet.
  for (let i = 0; i < N; i++) if (M.regn.v[i] != null) M.regn.v[i] = 0;
  for (const [t, m] of REGN) { const i = Math.floor((t - 1 - T0) / 3600); if (i >= 0 && i < N) M.regn.v[i] = (M.regn.v[i] ?? 0) + m / 1000; }
  M.vind.kast = [...delt(D.kast, 10), ...delt(D.varsel.kast, 10)]; M.temp.lav = delt(D.tmin, 10); M.temp.hoy = delt(D.tmax, 10);
  DAG = Array.from({ length: N + V }, (_, i) => dagnr(ti(i)));
  hull = []; for (let i = 0, a = null; i <= N; i++) { if (i < N && D.temp[i] == null) a ??= i; else if (a != null) { if (i - a >= 6) hull.push([ti(a), ti(i)]); a = null; } }
  dager = new Map();
  for (let i = 0; i < N; i++) {
    let d = dager.get(DAG[i]); if (!d) dager.set(DAG[i], d = { nr: DAG[i], n: 0, st: 0, sf: 0, sp: 0, np: 0, regn: 0, kast: null, lav: null, hoy: null });
    if (M.temp.v[i] != null) { d.n++; d.st += M.temp.v[i]; d.sf += M.fukt.v[i] ?? 0; d.lav = Math.min(d.lav ?? 99, M.temp.lav[i]); d.hoy = Math.max(d.hoy ?? -99, M.temp.hoy[i]); }
    if (M.trykk.v[i] != null) { d.np++; d.sp += M.trykk.v[i]; }
    d.regn += M.regn.v[i] ?? 0; if (M.vind.kast[i] != null) d.kast = Math.max(d.kast ?? 0, M.vind.kast[i]);
  }
}
const dagverdi = (d, k) => (!d || d.n < 1 ? null : { temp: d.st / d.n, regn: d.regn, vind: d.kast, fukt: d.sf / d.n, trykk: d.np ? d.sp / d.np : null }[k]);

// ---------- Utforsk
// Avstanden låses når datoen velges, så begge periodene følger med når man drar.
const laasSkift = () => { S.skift = Math.round((Math.max(S.fra, T0 - 3600 * 24) - fraIso(S.motdato)) / 3600) * 3600; };
const S = { m: "temp", m2: "", mot: "blindern", motdato: null, skift: 0, fra: 0, til: 0, peker: null };
const MIN = 6 * 3600;
function periode(fra, til) {
  let l = Math.max(MIN, Math.min(til - fra, SLUTT - FORST)); fra = Math.max(FORST, Math.min(fra, SLUTT - l));
  S.fra = fra; S.til = fra + l; S.peker = null; tegnSnart();
}
const zoom = (k, midt = (S.fra + S.til) / 2) => { const l = Math.max(MIN, Math.min((S.til - S.fra) * k, SLUTT - FORST)), a = (midt - S.fra) / (S.til - S.fra); periode(midt - a * l, midt - a * l + l); };
function apne(fra, til, m) { if (m) S.m = m; if (S.m2 === S.m) S.m2 = ""; periode(fra, til); $("utforsk").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
const forskyv = () => (S.mot === "forrige" ? Math.round((Math.min(S.til, NAA) - S.fra) / 3600) * 3600 : S.mot === "dato" ? S.skift : 0);

// Tidsaksen: merker på hele timer, døgn eller måneder i norsk tid.
function tidsmerker(fra, til, px) {
  const per = 78 * (til - fra) / px, ut = [];
  if (per <= 12 * 3600) { const s = [3600, 7200, 10800, 21600, 43200].find((x) => x >= per); for (let l = Math.ceil((fra + off(fra)) / s) * s; ; l += s) { const t = l - off(l - 3600); if (t > til) break; const d = lok(t); ut.push([t, d.getUTCHours() ? kl(t) : dato(t)]); } return ut; }
  if (per <= 14 * DOGN) { const s = [1, 2, 4, 7, 14].find((x) => x * DOGN >= per); for (let n = dagnr(fra) + 1; dagstart(n) <= til; n++) if (n % s === 0) ut.push([dagstart(n), dato(dagstart(n))]); return ut; }
  const d = lok(fra), hver = Math.ceil(per / (31 * DOGN)); for (let i = 1; ; i++) { const m = d.getUTCMonth() + i, t = mndstart(d.getUTCFullYear(), m); if (t > til) break; if (i % hver === 0) ut.push([t, m % 12 ? MND[m % 12].slice(0, 3) : String(d.getUTCFullYear() + m / 12)]); } return ut;
}
// Slår timene sammen til passe store steg for bredden.
function steg(m, w) {
  const t = (S.til - S.fra) / 3600;
  if (m.sum) return t * 4 <= w ? "time" : (t / 24) * 3 <= w ? "dag" : "mnd";
  return t <= w / 2 ? "time" : t / 3 <= w / 2 ? "tre" : "dag";
}
const nokkel = { time: (t) => t, tre: (t) => Math.floor((t + off(t)) / 10800), dag: dagnr, mnd: (t) => { const d = lok(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); } };
const grense = { time: (k) => [k, k + 3600], dag: (k) => [dagstart(k), dagstart(k + 1)], mnd: (k) => [mndstart(Math.floor(k / 12), k % 12), mndstart(Math.floor(k / 12), (k % 12) + 1)] };
function samle(v, m, st, skift = 0, { lav, hoy, bare } = {}) {
  const ut = [], a = Math.max(0, Math.floor((S.fra - skift - T0) / 3600) - (st === "mnd" ? 0 : 1)), b = Math.min(v.length - 1, Math.ceil((S.til - skift - T0) / 3600) + 1); let g = null;
  for (let i = a; i <= b; i++) {
    const t = ti(i) + skift, f = i >= N; if (m.sum && (t < S.fra - 3599 || t >= S.til)) continue; if (bare === "for" && f) break;
    const k = nokkel[st](t); if (!g || g.k !== k || (g.f !== f && !m.sum)) ut.push(g = { k, f, s: 0, n: 0, t: 0, lav: null, hoy: null });
    if (v[i] == null) continue; g.s += v[i]; g.n++; g.t += t; if (f) g.f = true;
    if (lav) { const x = lav[i] ?? v[i]; g.lav = g.lav == null ? x : Math.min(g.lav, x); } if (hoy) { const x = hoy[i] ?? v[i]; g.hoy = g.hoy == null ? x : Math.max(g.hoy, x); }
  }
  for (const g of ut) { g.v = g.n ? (m.sum ? g.s : g.s / g.n) : null; g.t = g.n ? g.t / g.n : null; if (m.sum) [g.fra, g.til] = grense[st](g.k); }
  return ut;
}
const linje = (p, X, Y, felt = "v") => { let s = "", på = false; for (const g of p) { if (g[felt] == null) { på = false; continue; } s += `${på ? "L" : "M"}${X(g.t).toFixed(1)} ${Y(g[felt]).toFixed(1)}`; på = true; } return s; };
const VEN = 46, HOY = 8;
let paneler = [];

function panel(k, w, h) {
  const m = M[k], st = steg(m, w - VEN), iw = w - VEN - HOY, X = (t) => VEN + ((t - S.fra) / (S.til - S.fra)) * iw, skift = forskyv(), serier = [];
  const egen = samle(m.v, m, st, 0, k === "temp" ? { lav: M.temp.lav, hoy: M.temp.hoy } : {});
  serier.push({ navn: "Hjemme", farge: "var(--s1)", p: egen });
  if (k === "vind") serier.push({ navn: "Sterkeste kast", farge: "var(--s2)", p: samle(m.kast, m, st, 0, { hoy: m.kast }).map((g) => ({ ...g, v: g.hoy })) });
  if (S.mot === "blindern") serier.push({ navn: "Blindern", farge: "var(--s3)", p: samle(m.b, m, st) });
  else if (skift) serier.push({ navn: `Fra ${dato(S.fra - skift)}`, farge: "var(--s3)", skift, p: samle(m.v, m, st, skift, { bare: "for" }) });
  const alle = serier.flatMap((s) => s.p.map((g) => g.v)).filter((v) => v != null), band = k === "temp" && st !== "time";
  if (band) for (const g of egen) if (g.lav != null) alle.push(g.lav, g.hoy);
  const y = alle.length ? akse(m.sum || m.null0 ? 0 : Math.min(...alle), Math.max(m.sum ? 1 : -1e9, ...alle)) : [0, 1], o = 10, u = h - 26, Y = (v) => u - ((v - y[0]) / (y.at(-1) - y[0])) * (u - o);
  let s = y.map((v) => `<line x1="${VEN}" x2="${w - HOY}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v === 0 && y[0] < 0 ? "--akse" : "--rute"})"/><text x="${VEN - 8}" y="${Y(v) + 4}" text-anchor="end">${v.toLocaleString("nb-NO")}</text>`).join("");
  s += tidsmerker(S.fra, S.til, iw).filter(([t]) => X(t) > VEN + 14 && X(t) < w - 22).map(([t, n]) => `<text x="${X(t)}" y="${h - 6}" text-anchor="middle">${n}</text>`).join("");
  if (S.til > NAA) { const x = Math.max(VEN, X(NAA)); s += `<rect x="${x}" y="${o}" width="${w - HOY - x}" height="${u - o}" fill="var(--s1)" opacity=".06"/>` + (w - x > 70 ? `<text x="${x + 6}" y="${o + 13}">Varsel</text>` : ""); }
  for (const [a, b] of hull) if (b > S.fra && a < S.til && X(b) - X(a) > 60) s += `<text x="${(Math.max(X(a), VEN) + Math.min(X(b), w)) / 2}" y="${u - 8}" text-anchor="middle">Mangler data</text>`;
  s += `<g clip-path="url(#kl${k})">`;
  if (m.sum) serier.forEach((r, i) => { for (const g of r.p) if (g.v > 0) { const a = X(g.fra), b = X(g.til), l = Math.max(1, (b - a - (b - a > 5 ? 2 : 0)) / serier.length), x = a + i * l; s += `<rect x="${x.toFixed(1)}" y="${Y(g.v).toFixed(1)}" width="${Math.max(1, l - (l > 4 ? 1 : 0)).toFixed(1)}" height="${(u - Y(g.v)).toFixed(1)}" fill="${r.farge}" ${g.f && !i ? 'opacity=".5"' : ""} rx="${l > 5 ? 2 : 0}"/>`; } });
  else {
    if (band) { let d = [], b = []; const lukk = () => { if (d.length) s += `<path d="M${d.join("L")}L${b.reverse().join("L")}Z" fill="var(--s1)" opacity=".16"/>`; d = []; b = []; }; for (const g of egen) { if (g.lav == null || g.f) { lukk(); continue; } d.push(`${X(g.t)} ${Y(g.hoy)}`); b.push(`${X(g.t)} ${Y(g.lav)}`); } lukk(); }
    for (const r of [...serier].reverse()) { const før = r.p.filter((g) => !g.f), etter = r.p.filter((g) => g.f); s += `<path d="${linje(før, X, Y)}" fill="none" stroke="${r.farge}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; if (etter.length) s += `<path d="${linje([...før.slice(-1), ...etter], X, Y)}" fill="none" stroke="${r.farge}" stroke-width="2" stroke-dasharray="4 4"/>`; }
  }
  s += `</g><g class="mark"></g>`;
  return { k, m, st, serier, X, Y, o, u, w, band, html: `<div class="les"></div><svg viewBox="0 0 ${w} ${h}" height="${h}" aria-hidden="true"><defs><clipPath id="kl${k}"><rect x="${VEN}" y="0" width="${iw}" height="${h}"/></clipPath></defs>${s}</svg>` };
}
const naermest = (p, t, sum) => { let b = null, d = 1e18; for (const g of p) { if (sum) { if (t >= g.fra && t < g.til) return g; continue; } if (g.v == null) continue; const x = Math.abs(g.t - t); if (x < d) { d = x; b = g; } } return b; };
const tidstekst = (g, st, m) => (st === "mnd" ? `${stor(MND[g.k % 12])} ${Math.floor(g.k / 12)}` : st === "dag" ? dato(dagstart(g.k) + 43200, true) : m.sum ? `${dato(g.fra)} kl. ${kl(g.fra)}–${kl(g.til)}` : `${dato(g.t)} kl. ${kl(g.t)}`);
function marker() {
  const boks = $("graf");
  paneler.forEach((p, i) => {
    const t = S.peker ?? Math.min(NAA, S.til - 1), g = naermest(p.serier[0].p, t, p.m.sum), les = boks.querySelectorAll(".les")[i]; let mk = "";
    const x = g ? (p.m.sum ? p.X((g.fra + g.til) / 2) : p.X(g.t)) : p.X(t);
    if (S.peker != null) { mk = `<line x1="${x}" x2="${x}" y1="${p.o}" y2="${p.u}" stroke="var(--svak)"/>`; if (!p.m.sum && g) for (const s of p.serier) { const q = naermest(s.p, g.t); if (q && Math.abs(q.t - g.t) < 5400 * (p.st === "dag" ? 12 : 2)) mk += `<circle cx="${p.X(q.t)}" cy="${p.Y(q.v)}" r="5" fill="${s.farge}" stroke="var(--flate)" stroke-width="2"/>`; } }
    boks.querySelectorAll(".mark")[i].innerHTML = mk;
    les.innerHTML = `${paneler.length > 1 ? `<b>${p.m.navn}</b>` : ""}<span>${g ? tidstekst(g, p.st, p.m) + (g.f ? ", varsel" : "") : "Ingen måling"}</span>` + p.serier.map((s) => { const q = g && naermest(s.p, p.m.sum ? (g.fra + g.til) / 2 : g.t, p.m.sum), ok = q && (p.m.sum || Math.abs(q.t - g.t) < (p.st === "dag" ? DOGN : 10800)); return `<span><i class="nk" style="background:${s.farge}"></i>${s.navn} <b>${ok ? nb(q.v, p.m.d) + p.m.kort : "–"}</b>${ok && p.band && s.navn === "Hjemme" && q.lav != null ? ` (${nb(q.lav, 1)}° til ${nb(q.hoy, 1)}°)` : ""}</span>`; }).join("");
  });
}
function tallene() {
  const k = S.m, m = M[k], a = Math.max(0, Math.ceil((S.fra - T0) / 3600)), b = Math.min(N - 1, Math.floor((S.til - T0) / 3600)); let s = 0, n = 0, h = null, l = null, bs = 0, hs = 0, bn = 0, ks = null;
  const hv = k === "temp" ? M.temp.hoy : m.v, lv = k === "temp" ? M.temp.lav : m.v;
  for (let i = a; i <= b; i++) { const v = m.v[i]; if (v == null) continue; s += v; n++; if (h == null || hv[i] > hv[h]) h = i; if (l == null || lv[i] < lv[l]) l = i; if (m.kast && m.kast[i] != null && (ks == null || m.kast[i] > m.kast[ks])) ks = i; if (m.b[i] != null) { bs += m.b[i]; hs += v; bn++; } }
  const lk = (i, v, t) => `<div><span>${t}</span><b>${nb(v, m.d)}${m.kort}</b><button class="lenke svak" data-dag="${DAG[i]}">${dato(ti(i))} kl. ${kl(ti(i))}</button></div>`;
  if (!n) { $("tall").innerHTML = `<p class="svak">Ingen målinger i perioden.</p>`; return; }
  const d = m.sum ? hs - bs : (hs - bs) / bn, ut = [m.sum ? `<div><span>Sum</span><b>${nb(s, 1)} mm</b><span>målt</span></div>` : `<div><span>Snitt</span><b>${nb(s / n, m.d)}${m.kort}</b><span>målt</span></div>`];
  if (m.sum) { if (m.v[h] > 0) ut.push(lk(h, m.v[h], "Våteste time")); } else if (ks != null) ut.push(lk(ks, m.kast[ks], "Sterkeste kast")); else ut.push(lk(h, hv[h], "Høyest"), lk(l, lv[l], "Lavest"));
  if (bn) ut.push(`<div><span>Mot Blindern</span><b>${d > 0 ? "+" : ""}${nb(d, m.d)}${m.kort}</b><span>${nb(m.sum ? bs : bs / bn, m.d)}${m.kort} der</span></div>`);
  $("tall").innerHTML = ut.join("");
}
function oversikt() {
  const w = $("oversikt").clientWidth, h = 54, m = M[S.m], X = (t) => ((t - FORST) / (SLUTT - FORST)) * w, L = [...dager.values()], v = L.map((d) => dagverdi(d, S.m)), g = v.filter((x) => x != null), hi = Math.max(...g), lo = m.sum || m.null0 ? 0 : Math.min(...g), Y = (x) => 40 - ((x - lo) / (hi - lo || 1)) * 36;
  const p = L.map((d, i) => ({ t: dagstart(d.nr) + 43200, v: v[i] })), x1 = X(S.fra), x2 = Math.max(x1 + 6, X(S.til));
  let s = m.sum ? p.map((q) => (q.v > 0 ? `<rect x="${X(q.t) - 1}" y="${Y(q.v)}" width="2" height="${40 - Y(q.v)}" fill="var(--s1)" opacity=".7"/>` : "")).join("") : `<path d="${linje(p, X, Y)}" fill="none" stroke="var(--s1)" stroke-width="1.5" opacity=".7"/>`;
  const f = lok(T0), hver = Math.ceil(34 / ((30 * DOGN * w) / (SLUTT - FORST))); for (let i = f.getUTCMonth() + 1; ; i++) { const t = mndstart(f.getUTCFullYear(), i), x = X(t); if (x > w - 24) break; if (i % hver === 0) s += `<text x="${x + 3}" y="53">${i % 12 ? MND[i % 12].slice(0, 3) : f.getUTCFullYear() + i / 12}</text>`; }
  s += `<rect x="${x1}" y="1" width="${x2 - x1}" height="40" rx="4" fill="var(--s1)" fill-opacity=".14" stroke="var(--s1)" stroke-width="2"/>`;
  $("oversikt").innerHTML = `<svg viewBox="0 0 ${w} ${h}" height="${h}">${s}</svg>`;
}
let venter = 0; const tegnSnart = () => { venter ||= requestAnimationFrame(() => { venter = 0; tegn(); }); };
let sistM = null;
function tegn() {
  const w = $("graf").clientWidth, mob = w < 560; paneler = [S.m, S.m2].filter(Boolean).map((k, i) => panel(k, w, i ? (mob ? 170 : 190) : mob ? 270 : 340));
  $("graf").innerHTML = paneler.map((p) => p.html).join(""); marker(); tallene(); oversikt();
  $("tittel").textContent = M[S.m].navn; $("fra").value = isod(Math.max(S.fra, T0)); $("til").value = isod(S.til - 1); $("motdato").hidden = S.mot !== "dato"; $("mot").value = S.mot;
  for (const b of $("faste").children) { const [f, t] = fast(b.dataset.p); b.setAttribute("aria-pressed", Math.abs(f - S.fra) < 1800 && Math.abs(t - S.til) < 1800); }
  if (sistM !== S.m) { sistM = S.m; kort(); kalender(); $("ogsaa").innerHTML = `<option value="">Ingen</option>` + Object.keys(M).filter((k) => k !== S.m).map((k) => `<option value="${k}">${M[k].navn}</option>`).join(""); }
  $("ogsaa").value = S.m2; if ($("roseper").value === "graf") rose();
}
const fast = (p) => (p === "naa" ? [NAA - DOGN, Math.min(SLUTT, NAA + 2 * DOGN)] : p === "alt" ? [FORST, SLUTT] : [NAA - p * DOGN, NAA + 3600]);
const TREND = { up: "stiger", down: "synker", stable: "stabil" };
function kort() {
  const mod = Object.fromEntries((NAA_?.moduler ?? []).map((m) => [m.type, m])), ute = mod.NAModule1, regn = mod.NAModule3, vind = mod.NAModule2, tr = NAA_?.trykk, g1 = (v) => nb(v, 1);
  const naa = {
    temp: [ute, ute?.siste?.temp, ute?.dag?.temp_min == null ? "" : `${g1(ute.dag.temp_min)}° til ${g1(ute.dag.temp_maks)}° i dag`], regn: [regn, regn?.siste?.regn_dag, `${nb(regn?.siste?.regn_1t ?? 0, 1)} mm siste time`],
    vind: [vind, vind?.siste?.vind == null ? null : vind.siste.vind / 3.6, vind?.siste?.vind > 0 && vind.siste.vind_retning != null ? `fra ${retning(vind.siste.vind_retning)}, kast ${nb(vind.siste.kast / 3.6)} m/s` : "vindstille"],
    fukt: [ute, ute?.siste?.fukt, "ute"], trykk: [null, tr?.trykk, TREND[tr?.trend] ?? ""],
  };
  $("kort").innerHTML = Object.keys(M).map((k) => {
    const m = M[k], [mo, v0, info] = naa[k], v = m.v.slice(Math.max(0, N - 24), N), g = v.filter((x) => x != null), hi = Math.max(...g, m.sum ? 1 : -1e9), lo = m.sum || m.null0 ? 0 : Math.min(...g), Y = (x) => 32 - ((x - lo) / (hi - lo || 1)) * 28;
    const borte = mo && (!mo.naabar || !mo.siste || Date.now() - Date.parse(mo.siste.tid) > 45 * 60000), varsel = borte ? `⚠ Ingen kontakt${mo.siste ? ` siden ${dato(Date.parse(mo.siste.tid) / 1000)} kl. ${kl(Date.parse(mo.siste.tid) / 1000)}` : ""}` : mo?.batteri != null && mo.batteri < 20 ? `⚠ Lavt batteri, ${mo.batteri} %` : info;
    const tegn = m.sum ? v.map((x, i) => (x > 0 ? `<rect x="${i * 5}" y="${Y(x)}" width="4" height="${32 - Y(x)}" fill="var(--s1)"/>` : "")).join("") + `<path d="M0 32H120" stroke="var(--akse)" vector-effect="non-scaling-stroke"/>` : `<path d="${linje(v.map((x, i) => ({ t: i, v: x })), (i) => (i * 120) / 23, Y)}" fill="none" stroke="var(--s1)" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    return `<button data-m="${k}" aria-pressed="${S.m === k}"><span>${m.navn}</span><b>${nb(v0, m.d)}<small>${m.enhet}${m.sum ? " i dag" : ""}</small></b><span class="svak">${trygg(varsel)}</span><svg viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true">${tegn}</svg></button>`;
  }).join("");
}

// Betjening av grafen
{
  const g = $("graf"), pek = new Map(); let start = null, flyttet = false;
  const tid = (x) => { const r = g.getBoundingClientRect(); return S.fra + ((x - r.left - VEN) / (r.width - VEN - HOY)) * (S.til - S.fra); };
  const sett = (e) => { const t = tid(e.clientX); S.peker = t >= S.fra && t <= S.til ? t : null; marker(); };
  g.addEventListener("pointerdown", (e) => { if (e.button) return; pek.set(e.pointerId, e.clientX); flyttet = false; start = { fra: S.fra, til: S.til, x: [...pek.values()] }; });
  g.addEventListener("pointermove", (e) => {
    if (!pek.has(e.pointerId)) { if (e.pointerType === "mouse") sett(e); return; }
    pek.set(e.pointerId, e.clientX); const x = [...pek.values()], b = g.clientWidth - VEN - HOY, l = start.til - start.fra;
    if (x.length === 1) { const d = x[0] - start.x[0]; if (!flyttet && Math.abs(d) < 6) return; if (!flyttet) { flyttet = true; g.setPointerCapture(e.pointerId); g.classList.add("drar"); } periode(start.fra - (d / b) * l, start.til - (d / b) * l); }
    else if (x.length === 2 && start.x.length === 2) { flyttet = true; const r = g.getBoundingClientRect().left + VEN, d0 = Math.max(20, Math.abs(start.x[0] - start.x[1])), d1 = Math.max(20, Math.abs(x[0] - x[1])), ny = Math.max(MIN, Math.min(l * d0 / d1, SLUTT - FORST)), m0 = start.fra + (((start.x[0] + start.x[1]) / 2 - r) / b) * l, f = m0 - (((x[0] + x[1]) / 2 - r) / b) * ny; periode(f, f + ny); }
  });
  const slipp = (e) => { if (!pek.delete(e.pointerId)) return; g.classList.remove("drar"); if (e.type === "pointerup" && !flyttet) sett(e); start = { fra: S.fra, til: S.til, x: [...pek.values()] }; };
  g.addEventListener("pointerup", slipp); g.addEventListener("pointercancel", slipp);
  g.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pek.size) { S.peker = null; marker(); } });
  g.addEventListener("dblclick", (e) => zoom(0.4, tid(e.clientX)));
  g.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.01), tid(e.clientX)); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const d = (e.deltaX / g.clientWidth) * (S.til - S.fra); periode(S.fra + d, S.til + d); } }, { passive: false });
  g.addEventListener("keydown", (e) => { const s = { time: 3600, tre: 10800, dag: DOGN, mnd: 30 * DOGN }[paneler[0].st]; if (e.key === "ArrowLeft" || e.key === "ArrowRight") { S.peker = Math.max(S.fra, Math.min(S.til - 1, (S.peker ?? Math.min(NAA, S.til)) + (e.key === "ArrowLeft" ? -s : s))); marker(); } else if (e.key === "+") zoom(0.5); else if (e.key === "-") zoom(2); else return; e.preventDefault(); });
  const o = $("oversikt"); let d = null; const ot = (x) => { const r = o.getBoundingClientRect(); return FORST + ((x - r.left) / r.width) * (SLUTT - FORST); };
  o.addEventListener("pointerdown", (e) => { o.setPointerCapture(e.pointerId); const t = ot(e.clientX), p = (SLUTT - FORST) / o.clientWidth, l = S.til - S.fra, bred = l / p > 40; if (t < S.fra - 12 * p || t > S.til + 12 * p) periode(t - l / 2, t + l / 2);
    d = { t, fra: Math.max(FORST, Math.min(S.fra, SLUTT - l)), til: S.til, hva: bred && Math.abs(t - S.fra) < 14 * p ? "fra" : bred && Math.abs(t - S.til) < 14 * p ? "til" : "alt" }; });
  o.addEventListener("pointermove", (e) => { if (!d) return; const x = ot(e.clientX) - d.t; if (d.hva === "alt") periode(d.fra + x, d.til + x); else if (d.hva === "fra") periode(Math.min(d.fra + x, d.til - MIN), d.til); else { S.fra = d.fra; const til = Math.max(d.fra + MIN, Math.min(SLUTT, d.til + x)); periode(d.fra, til); } });
  for (const n of ["pointerup", "pointercancel"]) o.addEventListener(n, () => { d = null; });
}
$("inn").onclick = () => zoom(0.5); $("ut").onclick = () => zoom(2);
for (const [id, r] of [["bak", -1], ["frem", 1]]) $(id).onclick = () => { const d = (S.til - S.fra) * 0.8 * r; periode(S.fra + d, S.til + d); };
$("faste").onclick = (e) => { const p = e.target.dataset.p; if (p) periode(...fast(p)); };
const grenser = () => { $("fra").min = $("til").min = $("motdato").min = isod(T0); $("fra").max = $("motdato").max = isod(NAA); $("til").max = isod(SLUTT); };
$("fra").onchange = (e) => { if (e.target.value) { const f = fraIso(e.target.value); periode(f, S.til > f ? S.til : f + DOGN); } };
$("til").onchange = (e) => { if (e.target.value) { const t = dagstart(dagnr(fraIso(e.target.value)) + 1); periode(S.fra < t ? S.fra : t - DOGN, t); } };
$("mot").onchange = (e) => { S.mot = e.target.value; if (S.mot === "dato" && !S.motdato) { S.motdato = isod(Math.max(T0 + DOGN, S.fra - 30 * DOGN)); $("motdato").value = S.motdato; } if (S.mot === "dato") laasSkift(); tegnSnart(); };
$("motdato").onchange = (e) => { if (e.target.value) { S.motdato = e.target.value; laasSkift(); tegnSnart(); } };
$("ogsaa").onchange = (e) => { S.m2 = e.target.value; tegnSnart(); };
$("kort").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.m = b.dataset.m; if (S.m2 === S.m) S.m2 = ""; S.peker = null; tegn(); $("kort").querySelector("[aria-pressed=true]").focus({ preventScroll: true }); };
document.addEventListener("click", (e) => { const b = e.target.closest("[data-dag]"); if (b) { const n = +b.dataset.dag; apne(dagstart(n), dagstart(n + (+b.dataset.antall || 1)), b.dataset.maal); } });

// ---------- Kalender
function fargeFor(k) {
  const bl = (f, p) => `color-mix(in oklab,var(${f}) ${Math.round(Math.max(0, Math.min(1, p)) * 68)}%,var(--bunn))`;
  if (k === "temp") return { f: (v) => (v < 0 ? bl("--s1", 0.12 + -v / 10) : bl("--roed", 0.06 + v / 25)), skala: [-8, -3, 0.5, 8, 16, 24] };
  if (k === "regn") return { f: (v) => (v < 0.1 ? "var(--bunn)" : bl("--s1", 0.12 + Math.sqrt(v / 30))), skala: [0, 1, 5, 10, 20, 30] };
  const alle = [...dager.values()].map((d) => dagverdi(d, k)).filter((v) => v != null), a = Math.min(...alle), b = Math.max(...alle);
  return { f: (v) => bl("--s1", 0.05 + (0.95 * (v - a)) / (b - a)), skala: [0, 0.25, 0.5, 0.75, 1].map((x) => a + x * (b - a)) };
}
// Alle måneder med målinger. Er det flere enn tolv, vises de siste tolv eller ett år.
function maanedene() {
  const a = lok(T0), b = lok(NAA), L = []; for (let y = a.getUTCFullYear(), i = a.getUTCMonth(); y < b.getUTCFullYear() || (y === b.getUTCFullYear() && i <= b.getUTCMonth()); i++) { if (i === 12) { i = 0; y++; } if (y === b.getUTCFullYear() && i > b.getUTCMonth()) break; L.push([y, i]); }
  const v = $("aar"); v.hidden = L.length <= 12; if (v.hidden) return L;
  const valg = ["", ...new Set(L.map(([y]) => String(y)))]; if (v.options.length !== valg.length) v.innerHTML = valg.map((y) => `<option value="${y}">${y || "Siste 12 måneder"}</option>`).join("");
  return v.value ? L.filter(([y]) => String(y) === v.value) : L.slice(-12);
}
function kalender() {
  const k = S.m, m = M[k], { f, skala } = fargeFor(k), d = k === "trykk" ? 0 : m.d; $("ktittel").textContent = `${m.dag} dag for dag`;
  $("skala").innerHTML = `${nb(skala[0])}${skala.map((v) => `<i style="background:${f(v)}"></i>`).join("")}${nb(skala.at(-1))} ${m.enhet}`;
  const ut = [], vis = maanedene(); for (const [y, i] of vis) {
    const a = Date.UTC(y, i, 1) / 1000 / DOGN, b = Date.UTC(y, i + 1, 1) / 1000 / DOGN, uke = (new Date(a * DOGN * 1000).getUTCDay() + 6) % 7;
    let s = `<div class="mnd"><h3>${stor(MND[i])}${i === 0 || y !== vis.at(-1)[0] ? ` ${y}` : ""}</h3>`;
    for (let n = a; n < b; n++) { const v = dagverdi(dager.get(n), k), kol = n === a ? ` style="grid-column:${uke + 1};` : ` style="`; s += v == null ? `<button disabled${kol}">${n - a + 1}</button>` : `<button data-dag="${n}"${kol}background:${f(v)}" aria-label="${dato(dagstart(n) + 43200, true)}, ${nb(v, d)} ${m.enhet}" title="${dato(dagstart(n) + 43200, true)}: ${nb(v, d)} ${m.enhet}">${n - a + 1}</button>`; }
    ut.push(s + "</div>");
  }
  $("kalender").innerHTML = ut.join("");
}

// ---------- Måneder og rekorder
const temp = (e) => { let s = 0, n = 0; for (let i = Math.max(0, Math.floor((e.fra - T0) / 3600)); i <= Math.min(N - 1, (e.til - T0) / 3600); i++) if (M.temp.v[i] != null) { s += M.temp.v[i]; n++; } return n ? s / n : null; };
function maaneder() {
  const m = new Map(); for (const d of dager.values()) { const t = lok(dagstart(d.nr) + 43200), k = t.getUTCFullYear() * 12 + t.getUTCMonth(); if (!m.has(k)) m.set(k, []); m.get(k).push(d); }
  const maks = (a, f) => a.reduce((b, x) => (f(x) != null && (b == null || f(x) > f(b)) ? x : b), null);
  const fleraar = lok(T0).getUTCFullYear() !== lok(NAA).getUTCFullYear(), rader = [...m].map(([k, L]) => { const g = L.filter((d) => d.n), n = g.reduce((s, d) => s + d.n, 0), y = Math.floor(k / 12), i = k % 12, a = Date.UTC(y, i, 1) / 1000 / DOGN, b = Date.UTC(y, i + 1, 1) / 1000 / DOGN, fra = Math.max(a, dagnr(T0) + 1), til = Math.min(b, dagnr(NAA)), godt = L.filter((d) => d.nr >= fra && d.nr < til && d.n >= 20).length;
    if (!n) return null; return { navn: stor(MND[i]) + (fleraar ? ` ${y}` : ""), a, b, forst: a < dagnr(T0), mangler: Math.max(0, til - fra - godt), v: [nb(g.reduce((s, d) => s + d.st, 0) / n, 1) + "°", nb(Math.max(...g.map((d) => d.hoy)), 1) + "°", nb(Math.min(...g.map((d) => d.lav)), 1) + "°", nb(g.reduce((s, d) => s + d.regn, 0), 1), g.filter((d) => d.regn >= 1).length, nb(Math.max(...g.map((d) => d.kast ?? 0)), 1), g.filter((d) => d.lav < 0).length] }; }).filter(Boolean);
  $("mtab").innerHTML = `<thead><tr><th scope="col" class="navn">Måned</th>${["Snitt", "Høyest", "Lavest", "Nedbør, mm", "Døgn med<br>minst 1 mm", "Sterkeste<br>kast, m/s", "Døgn med<br>frost"].map((x) => `<th scope="col">${x}</th>`).join("")}</tr></thead><tbody>${rader.map((r) => `<tr><th scope="row" class="navn"><button class="lenke" data-dag="${r.a}" data-antall="${r.b - r.a}">${r.navn}</button>${r.mangler > 1 || r.forst ? "*" : ""}</th>${r.v.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody>`;
  $("mmerk").textContent = "* " + [...rader.filter((r) => r.forst).map((r) => `${r.navn}: målingene starter ${dato(T0)}`), ...rader.filter((r) => r.mangler > 1).map((r) => `${r.navn}: ${r.mangler} døgn mangler eller er ufullstendige`)].join(". ") + ". Trykk på en måned for å åpne den i grafen.";
  $("rtittel").textContent = `Rekorder siden ${MND[lok(T0).getUTCMonth()]} ${lok(T0).getUTCFullYear()}`; $("roseper").options[0].textContent = `Siden ${MND[lok(T0).getUTCMonth()]} ${lok(T0).getUTCFullYear()}`;
  const L = [...dager.values()].filter((d) => d.n), h = maks(L, (d) => d.hoy), l = maks(L, (d) => -d.lav), r = maks(L, (d) => d.regn), v = maks(L, (d) => d.kast), sv = maks(L.filter((d) => d.n >= 20), (d) => d.hoy - d.lav);
  let torr = { l: 0 }; for (let i = 1; i < REGN.length; i++) { const a = REGN[i - 1][0], b = REGN[i][0] - 300; if (b - a > torr.l && temp({ fra: a, til: b }) > 2 && !hull.some(([x, y]) => x < b && y > a)) torr = { l: b - a, a, b }; }
  const e10 = storst(REGN, 10), t10 = dagnr(e10.til), dag = (d, x = "") => dato(dagstart(d.nr) + 43200, true) + x;
  $("rekorder").innerHTML = [["Varmest", nb(h.hoy, 1) + "°", dag(h), h.nr, 1, "temp"], ["Kaldest", nb(l.lav, 1) + "°", dag(l), l.nr, 1, "temp"], ["Største sving på ett døgn", nb(sv.hoy - sv.lav, 1) + "°", dag(sv, `, ${nb(sv.lav, 1)}° til ${nb(sv.hoy, 1)}°`), sv.nr, 1, "temp"], ["Våteste døgn", nb(r.regn, 1) + " mm", dag(r), r.nr, 1, "regn"], ["Kraftigste ti minutter med regn", nb(lsha(e10.mm, 10)) + " l/s·ha", `${dato(e10.til, true)} kl. ${kl(e10.til)}, ${nb(e10.mm, 1)} mm`, t10, 1, "regn"], ["Lengst uten regn i mildvær", nb(torr.l / DOGN, 1) + " døgn", `${dato(torr.a)} til ${dato(torr.b)}`, dagnr(torr.a), dagnr(torr.b) - dagnr(torr.a) + 1, "regn"], ["Sterkeste vindkast", nb(v.kast, 1) + " m/s", dag(v), v.nr, 1, "vind"]]
    .map(([n, x, t, d, a, k]) => `<li><span>${n}</span><b>${x}</b><button class="lenke" data-dag="${d}" data-antall="${a}" data-maal="${k}">${t}</button></li>`).join("");
}

// ---------- Vindrose
function rose() {
  const alt = $("roseper").value === "alt", a = alt ? 0 : Math.max(0, Math.ceil((S.fra - T0) / 3600)), b = alt ? N - 1 : Math.min(N - 1, Math.floor((S.til - T0) / 3600)), kl_ = [1, 2, 3, 99], sek = Array.from({ length: 16 }, () => [0, 0, 0, 0]); let n = 0;
  for (let i = a; i <= b; i++) { const v = M.vind.v[i], r = D.retn[i]; if (v == null || r == null || v <= 0) continue; sek[Math.round(r / 22.5) % 16][kl_.findIndex((x) => v < x)]++; n++; }
  const sum = sek.map((s) => s.reduce((x, y) => x + y, 0)), topp = Math.max(...sum, 1), R = 150, F = [28, 50, 74, 100].map((p) => `color-mix(in oklab,var(--s1) ${p}%,var(--flate))`), pk = (v, r) => `${(200 + Math.sin((v * Math.PI) / 180) * r).toFixed(1)} ${(195 - Math.cos((v * Math.PI) / 180) * r).toFixed(1)}`;
  const pros = (100 * topp) / (n || 1), ring = akse(0, pros, 3).filter((x) => x > 0 && x <= pros); let s = ring.map((p) => `<circle cx="200" cy="195" r="${(R * p) / pros}" fill="none" stroke="var(--rute)"/>`).join("");
  sek.forEach((c, i) => { let r0 = 0, x = 0; c.forEach((q, j) => { x += q; const r1 = (R * x) / topp, v1 = i * 22.5 - 9.5, v2 = i * 22.5 + 9.5; if (q) s += `<path d="M${pk(v1, r0)}L${pk(v1, r1)}A${r1} ${r1} 0 0 1 ${pk(v2, r1)}L${pk(v2, r0)}${r0 ? `A${r0} ${r0} 0 0 0 ${pk(v1, r0)}` : ""}Z" fill="${F[j]}" stroke="var(--flate)"/>`; r0 = r1; }); });
  s += ring.map((p) => `<text x="${204 + ((R * p) / pros) * 0.2}" y="${195 - ((R * p) / pros) * 0.98 - 3}" style="paint-order:stroke;stroke:var(--flate);stroke-width:3px">${nb(p, p % 1 ? 1 : 0)} %</text>`).join("") + [["N", 0], ["Ø", 90], ["S", 180], ["V", 270]].map(([t, v]) => { const [x, y] = pk(v, R + 20).split(" "); return `<text x="${x}" y="${+y + 5}" text-anchor="middle" style="font-size:15px;fill:var(--tekst)">${t}</text>`; }).join("");
  const RN = ["nord", "nord-nordøst", "nordøst", "øst-nordøst", "øst", "øst-sørøst", "sørøst", "sør-sørøst", "sør", "sør-sørvest", "sørvest", "vest-sørvest", "vest", "vest-nordvest", "nordvest", "nord-nordvest"];
  $("rose").innerHTML = n ? `<svg viewBox="0 0 400 390" role="img" aria-label="Vindrose">${s}</svg>` : `<p class="svak">Ingen vind målt i perioden.</p>`;
  $("rles").innerHTML = (n ? `<span>Oftest fra <b>${RN[sum.indexOf(topp)]}</b></span>` : "") + ["under 1", "1–2", "2–3", "over 3 m/s"].map((t, i) => `<span><i class="nk" style="background:${F[i]};height:12px"></i>${t}</span>`).join("");
}
$("roseper").onchange = rose;

// ---------- Regnhendelser, hyetogram og IVF
const H = { alle: [], vis: [], valgt: null, v: 30, sort: "fra", ned: true };
const varig = (min) => (min < 60 ? `${nb(min)} min` : `${Math.floor(min / 60)} t${Math.round(min % 60) ? ` ${Math.round(min % 60)} min` : ""}`), vnavn = (v) => (v < 60 ? `${v} min` : v % 60 ? `${nb(v / 60, 1)} t` : `${v / 60} t`);
const torrt = (t) => (t == null ? "Ukjent" : t < 48 ? `${nb(t)} t` : `${nb(t / 24, 1)} døgn`);
const gt = (g, r) => (g.under ? (r == null ? `Under ${g.under} år` : `${nb(r * 100)} % av 2-årsregn`) : g.over ? `Over ${g.over} år` : `Ca. ${nb(g.aar, g.aar < 10 ? 1 : 0)} år`);
const verst = (e) => e.maks.filter((x) => x.v >= 10 && x.v <= Math.max(10, e.min + 5)).map((x) => { const g = gjentak(IVF, x.v, x.mm), rad = IVF.mm[IVF.varighet.indexOf(x.v)]; return { ...x, g, r: x.mm / rad[0], aar: g.aar ?? (g.over ? 999 : 0) }; }).reduce((a, b) => (b.aar > a.aar || (b.aar === a.aar && b.r > a.r) ? b : a));
const KOL = [["fra", "Start"], ["mm", "Mengde"], ["min", "Varighet"], ["i10", "Maks 10 min<br>l/s·ha"], ["i60", "Maks 60 min<br>l/s·ha"], ["torr", "Tørrtid før"], ["aar", "Gjentaks-<br>intervall"]];
function regnUt() {
  H.alle = hendelser(REGN, +$("opphold").value, hull); for (const e of H.alle) { e.i10 = lsha(e.maks[1].mm, 10); e.i60 = lsha(e.maks[6].mm, 60); e.temp = temp(e); e.verst = verst(e); e.aar = e.verst.aar + e.verst.r / 100; }
  H.vis = H.alle.filter((e) => e.mm >= +$("minst").value - 0.05); const gammel = H.valgt; if (!H.vis.length) H.vis = H.alle.slice(); if (!H.vis.length) return; H.valgt = (gammel && H.vis.find((e) => e.fra <= gammel.til && e.til >= gammel.fra)) || H.vis.reduce((a, b) => (b.aar > a.aar ? b : a)); liste(); hendelse();
}
function liste() {
  const s = H.sort, L = [...H.vis].sort((a, b) => ((a[s] ?? -1) - (b[s] ?? -1)) * (H.ned ? -1 : 1));
  $("hendelser").innerHTML = `<table><thead><tr>${KOL.map(([k, n], i) => `<th scope="col"${i ? "" : ' class="navn"'}${k === s ? ` aria-sort="${H.ned ? "descending" : "ascending"}"` : ""}><button class="lenke" data-s="${k}">${n}${k === s ? (H.ned ? " ↓" : " ↑") : ""}</button></th>`).join("")}</tr></thead><tbody>${L.map((e) => `<tr data-e="${e.fra}" aria-selected="${e === H.valgt}"><th scope="row" class="navn"><button class="lenke">${dato(e.fra)} ${kl(e.fra)}</button>${e.temp != null && e.temp < 1 ? " ❄︎" : ""}</th><td>${nb(e.mm, 1)} mm</td><td>${varig(e.min)}</td><td>${nb(e.i10)}</td><td>${nb(e.i60)}</td><td>${torrt(e.torr)}</td><td>${gt(e.verst.g, e.verst.r)}</td></tr>`).join("")}</tbody></table>`;
}
$("hendelser").onclick = (e) => { const s = e.target.closest("[data-s]"), r = e.target.closest("[data-e]"); if (s) { H.ned = H.sort === s.dataset.s ? !H.ned : true; H.sort = s.dataset.s; liste(); } else if (r) { H.valgt = H.vis.find((x) => x.fra === +r.dataset.e); for (const x of $("hendelser").querySelectorAll("[data-e]")) x.setAttribute("aria-selected", x === r); hendelse(); if (innerWidth < 860) $("htittel").scrollIntoView({ block: "start", behavior: "smooth" }); } };
$("opphold").onchange = $("minst").onchange = regnUt;
let hy = null;
function hendelse() {
  const e = H.valgt; let bl = 0, bn = 0; for (let i = Math.floor((e.fra - T0) / 3600); i <= Math.floor((e.til - 1 - T0) / 3600); i++) if (M.regn.b[i] != null) { bl += M.regn.b[i]; bn++; }
  if (H.v > e.min + 5 || H.v < 5) H.v = [...VARIGHETER].reverse().find((v) => v <= Math.max(5, e.min)) ?? 5; if (H.v > 60 || H.v < 10) H.v = e.min >= 30 ? 30 : H.v;
  $("htittel").textContent = `${dato(e.fra, true).replace(/^./, (c) => c.toUpperCase())}: ${nb(e.mm, 1)} mm på ${varig(e.min)}`;
  $("hinfo").textContent = `Kl. ${kl(e.fra)} til ${dagnr(e.fra) === dagnr(e.til) ? "" : dato(e.til) + " kl. "}${kl(e.til)}. Tørrtid før: ${torrt(e.torr).toLowerCase()}.${bn ? ` Blindern fikk ${nb(bl, 1)} mm i de samme timene.` : ""}${e.temp < 1 ? " Det var rundt null eller kaldere, så dette kan være snø eller smelting." : ""}`;
  hyeto(); ivf(); tabell();
}
function hyeto(pek) {
  const e = H.valgt, w = $("hyeto").clientWidth, tot = e.til - e.fra, B = [300, 600, 900, 1800, 3600].find((b) => tot / b <= (w - VEN) / 5) ?? 3600, a = Math.floor(e.fra / B) * B, b = Math.ceil(e.til / B) * B, n = (b - a) / B, sum = new Array(n).fill(0);
  for (const [t, m] of e.regn) sum[Math.min(n - 1, Math.floor((t - 1 - a) / B))] += m / 1000;
  const h1 = 190, h2 = 150, X = (t) => VEN + ((t - a) / (b - a)) * (w - VEN - HOY), I = sum.map((m) => lsha(m, B / 60)), y1 = akse(0, Math.max(...I), 3), y2 = akse(0, e.mm, 3), Y1 = (v) => h1 - (v / y1.at(-1)) * (h1 - 12), Y2 = (v) => h2 - (v / y2.at(-1)) * (h2 - 12), mx = e.maks.find((x) => x.v === H.v);
  const nett = (y, Y) => y.map((v) => `<line x1="${VEN}" x2="${w - HOY}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--rute)"/><text x="${VEN - 8}" y="${Y(v) + 4}" text-anchor="end">${v.toLocaleString("nb-NO")}</text>`).join("");
  const felt = (h) => (mx.til ? `<rect x="${Math.max(VEN, X(mx.til - H.v * 60))}" y="6" width="${Math.max(2, Math.min(X(mx.til), w - HOY) - Math.max(VEN, X(mx.til - H.v * 60)))}" height="${h - 6}" fill="var(--s2)" opacity=".16"/>` : "");
  let s1 = nett(y1, Y1) + felt(h1) + I.map((v, i) => (v ? `<rect x="${X(a + i * B) + 0.5}" y="${Y1(v)}" width="${Math.max(1, (w - VEN - HOY) / n - 1)}" height="${h1 - Y1(v)}" fill="var(--s1)"/>` : "")).join("");
  let k = 0, sist = e.fra, d = `M${X(e.fra)} ${Y2(0)}`; for (const [t, m] of e.regn) { d += `L${X(Math.max(sist, t - 300))} ${Y2(k)}`; k += m / 1000; sist = t; d += `L${X(t)} ${Y2(k)}`; }
  let s2 = nett(y2, Y2) + felt(h2) + `<path d="${d}" fill="none" stroke="var(--s1)" stroke-width="2.5" stroke-linejoin="round"/>` + tidsmerker(a, b, w - VEN).filter(([t]) => X(t) > VEN + 14 && X(t) < w - 20).map(([t, x]) => `<text x="${X(t)}" y="${h2 + 20}" text-anchor="middle">${x}</text>`).join("");
  let t = `Søyler på ${varig(B / 60)}`; if (pek != null) { const i = Math.max(0, Math.min(n - 1, Math.floor((a + ((pek - VEN) / (w - VEN - HOY)) * (b - a) - a) / B))), slutt = a + (i + 1) * B, ak = e.regn.reduce((s, r) => s + (r[0] - 1 < slutt ? r[1] : 0), 0) / 1000, x = X(a + (i + 0.5) * B); t = `<b>Kl. ${kl(a + i * B)}–${kl(slutt)}</b></span><span>${nb(sum[i], 1)} mm</span><span>${nb(I[i])} l/s·ha</span><span>samlet ${nb(ak, 1)} mm`; const l = (h) => `<line x1="${x}" x2="${x}" y1="6" y2="${h}" stroke="var(--svak)"/>`; s1 += l(h1); s2 += l(h2); }
  $("hles").innerHTML = `<span>${t}</span>`; hy = w;
  $("hyeto").innerHTML = `<p class="svak">Intensitet, l/s·ha</p><svg viewBox="0 0 ${w} ${h1 + 4}" height="${h1 + 4}" role="img" aria-label="Hyetogram">${s1}</svg><p class="svak" style="margin-top:8px">Akkumulert nedbør, mm</p><svg viewBox="0 0 ${w} ${h2 + 26}" height="${h2 + 26}" role="img" aria-label="Akkumulert nedbør">${s2}</svg>`;
}
const VIS_F = [2, 5, 10, 25, 50, 100, 200];
function ivf() {
  const e = H.valgt, w = $("ivf").clientWidth, h = Math.min(430, Math.max(340, w * 0.85)), lo = 5, hi = 1440, X = (v) => VEN + (Math.log(v / lo) / Math.log(hi / lo)) * (w - VEN - 40), y0 = 0.5, y1 = 700, u = h - 40, Y = (v) => u - (Math.log(v / y0) / Math.log(y1 / y0)) * (u - 10);
  const pk = (L) => L.map(([v, i], j) => `${j ? "L" : "M"}${X(v).toFixed(1)} ${Y(Math.max(y0, i)).toFixed(1)}`).join(""), kurve = (x) => x.maks.filter((q) => q.v <= Math.max(10, x.min + 5) || q.v <= 60).map((q) => [q.v, lsha(q.mm, q.v)]).filter(([, i]) => i >= y0);
  let s = [1, 5, 10, 50, 100, 500].map((v) => `<line x1="${VEN}" x2="${w - 40}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--rute)"/><text x="${VEN - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  s += (w < 440 ? [5, 15, 60, 180, 1440] : [5, 10, 30, 60, 180, 360, 1440]).map((v) => `<line x1="${X(v)}" x2="${X(v)}" y1="10" y2="${u}" stroke="var(--rute)"/><text x="${X(v)}" y="${u + 18}" text-anchor="middle">${vnavn(v)}</text>`).join("");
  for (const x of H.vis) if (x !== e) s += `<path d="${pk(kurve(x))}" fill="none" stroke="var(--akse)" stroke-width="1" opacity=".7"/>`;
  let forrige = 1e9; VIS_F.map((f, i) => { const j = IVF.gjentak.indexOf(f), L = IVF.varighet.map((v, q) => [v, lsha(IVF.mm[q][j], v)]).filter(([v]) => v >= lo); return { f, i, L, y: Y(L.at(-1)[1]) }; }).forEach(({ f, i, L, y }) => { s += `<path d="${pk(L)}" fill="none" stroke="color-mix(in oklab,var(--s1) ${34 + i * 11}%,var(--flate))" stroke-width="2"/>`; const p = Math.min(y, forrige - 13); s += `<text x="${w - 35}" y="${p + 4}">${f} år</text>`; forrige = p; });
  const K = kurve(e); s += `<path d="${pk(K)}" fill="none" stroke="var(--s2)" stroke-width="3" stroke-linejoin="round"/>` + K.map(([v, i]) => `<circle cx="${X(v)}" cy="${Y(i)}" r="${v === H.v ? 7 : 4}" fill="${v === 5 ? "var(--flate)" : "var(--s2)"}" stroke="${v === 5 ? "var(--s2)" : "var(--flate)"}" stroke-width="2"/>`).join("");
  const q = e.maks.find((x) => x.v === H.v); $("iles").innerHTML = `<b>${vnavn(H.v)}</b><span>${nb(q.mm, 1)} mm</span><span>${nb(lsha(q.mm, H.v), 1)} l/s·ha</span><span>${gt(gjentak(IVF, H.v, q.mm), q.mm / IVF.mm[IVF.varighet.indexOf(H.v)][0]).toLowerCase()}</span>`;
  $("ivf").innerHTML = `<p class="svak">Intensitet, l/s·ha</p><svg viewBox="0 0 ${w} ${h}" height="${h}" role="img" aria-label="IVF-kurver for Blindern med regnhendelsen">${s}</svg>`; $("ivf")._x = X;
}
function tabell() {
  const e = H.valgt; $("varighet").innerHTML = `<thead><tr><th scope="col" class="navn">Varighet</th><th scope="col">Mengde</th><th scope="col">l/s·ha</th><th scope="col">Gjentaksintervall</th><th scope="col">2-årsregn, l/s·ha</th></tr></thead><tbody>${e.maks.filter((x) => x.v <= Math.max(10, e.min + 5)).map((x) => { const g = gjentak(IVF, x.v, x.mm), to_ = IVF.mm[IVF.varighet.indexOf(x.v)][0]; return `<tr data-v="${x.v}" aria-selected="${x.v === H.v}" style="cursor:pointer"><th scope="row" class="navn"><button class="lenke">${vnavn(x.v)}</button></th><td>${nb(x.mm, 1)} mm</td><td>${nb(lsha(x.mm, x.v), 1)}</td><td>${gt(g, x.mm / to_)}</td><td>${nb(lsha(to_, x.v), 1)}</td></tr>`; }).join("")}</tbody>`;
}
const velgV = (v) => { if (v && v !== H.v) { H.v = v; hyeto(); ivf(); for (const r of $("varighet").querySelectorAll("[data-v]")) r.setAttribute("aria-selected", +r.dataset.v === v); } };
$("varighet").onclick = (e) => velgV(+e.target.closest("[data-v]")?.dataset.v);
for (const n of ["pointermove", "pointerdown"]) {
  $("hyeto").addEventListener(n, (e) => hyeto(e.clientX - $("hyeto").getBoundingClientRect().left));
  $("ivf").addEventListener(n, (e) => { const x = e.clientX - $("ivf").getBoundingClientRect().left, X = $("ivf")._x; velgV(VARIGHETER.filter((v) => v <= Math.max(10, H.valgt.min + 5)).reduce((a, b) => (Math.abs(X(b) - x) < Math.abs(X(a) - x) ? b : a))); });
}
$("hyeto").addEventListener("pointerleave", () => hyeto());
const merknad = () => { $("imerk").textContent = `Kurvene er de offisielle IVF-verdiene for Blindern (${IVF.stasjon}, ${IVF.sesonger} sesonger ${IVF.fra}–${IVF.til}), og gjentaksintervallet er lest av mellom dem. Det gjelder altså regnet på Blindern, ikke hjemme. Regnmåleren gir om lag én verdi hvert 5. minutt, i trinn på 0,1 mm. Varigheter fra 10 minutter kan brukes; 5 minutter er for lavt anslått og er tegnet som en åpen sirkel. I listen gjelder gjentaksintervallet den varigheten der hendelsen var sjeldnest. Måleren fanger nesten ikke snø, så tørrtid i frost kan være for lang. ❄︎ betyr at det var under 1 grad.`; };

// ---------- Henting. Siden henter nye målinger mens den er åpen, men ikke mens noen bruker grafen.
const naer = (p) => { const [a, b] = fast(p); return Math.abs(a - S.fra) < 1800 && Math.abs(b - S.til) < 1800; };
async function oppdater() {
  try {
    const [alt, naa, ivfen] = await Promise.all([kall("netatmo_alt"), kall("netatmo_naa"), IVF ?? fetch("ivf.json").then((r) => r.json())]);
    if (!alt?.timer) throw new Error("tomt");
    const folg = T0 ? ["naa", "7", "30", "alt"].find(naer) : "naa", forste = !T0; IVF = ivfen; lesInn(alt, naa);
    if (folg) [S.fra, S.til] = fast(folg); grenser(); sistM = null; tegn(); maaneder(); rose(); regnUt(); if (forste) merknad();
    $("status").textContent = (DEMO ? "Oppdiktede data for forhåndsvisning. " : "") + `Sist hentet ${naa.sist_ok ? "kl. " + kl(Date.parse(naa.sist_ok) / 1000) : "aldri"}` + (naa.feil ? ". Siste forsøk mislyktes." : "");
    document.body.classList.remove("venter");
  } catch (e) { console.error(e); $("status").textContent = "Får ikke hentet målingene nå. Prøver igjen om litt."; sist = 0; }
}
// Er det lagt ut en ny versjon, lastes siden på nytt, men bare én gang per versjon. Lokalt finnes ingen versjon.
const VERSJON = new URL(import.meta.url).searchParams.get("v");
async function sjekkVersjon() {
  if (!VERSJON) return;
  try {
    const { versjon } = await (await fetch("versjon.json", { cache: "no-store" })).json();
    if (versjon && versjon !== VERSJON && sessionStorage.getItem("lastet") !== versjon) { sessionStorage.setItem("lastet", versjon); location.reload(); }
  } catch { /* prøver igjen senere */ }
}
let sist = Date.now(), rort = 0;
for (const n of ["pointerdown", "keydown", "scroll"]) addEventListener(n, () => { rort = Date.now(); }, { passive: true, capture: true });
const kanskje = () => { if (document.visibilityState === "visible" && Date.now() - sist > 5 * 60000 && Date.now() - rort > 20000) { sist = Date.now(); oppdater(); sjekkVersjon(); } };
setInterval(kanskje, 30000); document.addEventListener("visibilitychange", kanskje);
$("aar").onchange = kalender;
sjekkVersjon(); await oppdater();
let bredde = innerWidth; new ResizeObserver(() => { if (innerWidth === bredde || !T0) return; bredde = innerWidth; tegnSnart(); if (H.valgt) { hyeto(); ivf(); } }).observe(document.body);
