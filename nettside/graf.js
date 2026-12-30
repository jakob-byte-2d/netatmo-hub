import { akse, deler } from "./tolk.js";

const NS = "http://www.w3.org/2000/svg";
const s = (navn, attr = {}, tekst) => { const e = document.createElementNS(NS, navn); for (const k in attr) e.setAttribute(k, attr[k]); if (tekst != null) e.textContent = tekst; return e; };
export const h = (navn, attr = {}, ...barn) => { const e = document.createElement(navn); for (const k in attr) if (attr[k] != null) e.setAttribute(k, attr[k]); e.append(...barn.filter((b) => b != null)); return e; };

const dato = (o) => { const f = new Intl.DateTimeFormat("nb-NO", o); return (t) => f.format(t * 1000); };
const kl = dato({ hour: "2-digit", minute: "2-digit" }), dag = dato({ day: "numeric", month: "short" }), mnd = dato({ month: "short" });
const TITTEL = {
  dogn: dato({ weekday: "short", hour: "2-digit", minute: "2-digit" }), uke: dato({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
  maned: dato({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), aar: dato({ day: "numeric", month: "short", year: "numeric" }),
};
const REGNTITTEL = { hour: (t) => `kl. ${kl(t)}–${kl(t + 3600)}`, day: dato({ weekday: "short", day: "numeric", month: "short" }), month: dato({ month: "long", year: "numeric" }) };

function tidsmerker(periode, fra, til, bredde) {
  const d = new Date(fra * 1000), ut = [], tett = bredde < 420;
  const steg = { dogn: () => d.setHours(d.getHours() + (tett ? 6 : 3)), uke: () => d.setDate(d.getDate() + (tett ? 2 : 1)), maned: () => d.setDate(d.getDate() + (tett ? 10 : 5)), aar: () => d.setMonth(d.getMonth() + (tett ? 3 : 1)) }[periode];
  if (periode === "dogn") d.setHours(Math.ceil((d.getHours() + 1) / 3) * 3, 0, 0, 0); else d.setHours(0, 0, 0, 0);
  for (; d / 1000 <= til; steg()) if (d / 1000 >= fra) ut.push(d / 1000);
  return ut.map((t) => [t, { dogn: kl, aar: mnd }[periode]?.(t) ?? dag(t)]);
}

// serier: [{ navn, farge, punkter: [{ t, v }] }]. soyler: nedbør, med regnsteg for bredden.
export function graf({ tittel, enhet, vis, serier, periode, fra, til, steg, soyler, nullpunkt }) {
  const alle = serier.flatMap((x) => x.punkter);
  const kort = h("article", { class: "graf" }, h("h2", {}, tittel, h("span", { class: "svak" }, ` ${enhet}`)));
  const navn = h("div", { class: "forklaring" });
  if (serier.length > 1) for (const x of serier) navn.append(h("span", {}, h("i", { style: `background:${x.farge}` }), x.navn));
  kort.append(navn);
  if (!alle.length) { kort.append(h("p", { class: "svak" }, "Ingen målinger i denne perioden ennå.")); return kort; }
  const merke = soyler ? REGNTITTEL[soyler] : TITTEL[periode];

  const lerret = h("div", { class: "lerret", tabindex: "0", role: "img", "aria-label": `${tittel}. Bruk piltastene for å lese verdiene, eller åpne tabellen under.` });
  const boble = h("div", { class: "boble", hidden: "" });
  kort.append(lerret, boble);

  const tider = [...new Set(alle.map((p) => p.t))].sort((a, b) => a - b);
  const oppslag = serier.map((x) => new Map(x.punkter.map((p) => [p.t, p.v])));
  let valgt = null, tegnMarkor = () => {};
  const neste = (t) => { const d = new Date(t * 1000); if (soyler === "month") d.setMonth(d.getMonth() + 1); else if (soyler === "day") d.setDate(d.getDate() + 1); else return t + 3600; return d / 1000; };
  // Dagsnitt og søyler starter ved midnatt, så aksen må gå ut hele det siste steget.
  const slutt = soyler ? Math.max(til, neste(tider.at(-1))) : til, start = soyler ? Math.min(fra, tider[0]) : Math.min(fra, tider[0]);

  function tegn() {
    const B = lerret.clientWidth, H = lerret.clientHeight; if (!B) return;
    const verdier = alle.map((p) => p.v);
    const y = akse(nullpunkt ? 0 : Math.min(...verdier), nullpunkt ? Math.max(1, ...verdier) : Math.max(...verdier));
    const V = 12 + 7 * Math.max(...y.map((v) => vis(v, true).length)), T = 10, U = 24;
    const X = (t) => V + ((t - start) / (slutt - start)) * (B - V - 6), Y = (v) => T + (1 - (v - y[0]) / (y.at(-1) - y[0])) * (H - T - U);
    const svg = s("svg", { viewBox: `0 0 ${B} ${H}`, "aria-hidden": "true" });
    for (const v of y) svg.append(s("line", { class: v === y[0] ? "akse" : "rute", x1: V, x2: B - 6, y1: Y(v), y2: Y(v) }), s("text", { x: V - 8, y: Y(v) + 4, "text-anchor": "end" }, vis(v, true)));
    for (const [t, tekst] of tidsmerker(periode, start, slutt, B)) { const x = X(t); if (x < B - 24) svg.append(s("text", { x, y: H - 5, "text-anchor": "middle" }, tekst)); }
    const midt = (t) => (soyler ? (X(t) + X(neste(t))) / 2 : X(t));
    if (soyler) {
      serier.forEach((serie, i) => { for (const p of serie.punkter) if (p.v > 0) {
        const n = serier.length, plass = X(neste(p.t)) - X(p.t), b = Math.max(1.5, Math.min(24, (plass - 2 * n) / n)), bredde = n * b + (n - 1) * 2;
        const x = midt(p.t) - bredde / 2 + i * (b + 2), topp = Y(p.v), bunn = Y(0), r = Math.min(4, b / 2, bunn - topp);
        svg.append(s("path", { fill: serie.farge, d: `M${x} ${bunn}V${topp + r}q0 ${-r} ${r} ${-r}h${b - 2 * r}q${r} 0 ${r} ${r}V${bunn}Z` }));
      } });
    } else for (const x of serier) for (const del of deler(x.punkter, Math.max(steg, x.steg ?? 0))) {
      if (del.length === 1) svg.append(s("circle", { cx: X(del[0].t), cy: Y(del[0].v), r: 3, fill: x.farge }));
      else svg.append(s("path", { class: "linje", stroke: x.farge, d: del.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join("") }));
    }
    const markor = s("g"); svg.append(markor);
    lerret.replaceChildren(svg);
    tegnMarkor = () => {
      markor.replaceChildren(); boble.hidden = valgt == null; if (valgt == null) return;
      const x = midt(valgt);
      markor.append(s("line", { class: "akse", x1: x, x2: x, y1: T, y2: H - U }));
      boble.replaceChildren(h("p", {}, merke(valgt)));
      serier.forEach((r, i) => {
        const v = oppslag[i].get(valgt); if (v == null) return;
        if (!soyler) markor.append(s("circle", { class: "punkt", cx: x, cy: Y(v), r: 5, fill: r.farge }));
        boble.append(h("div", {}, h("i", { style: `background:${r.farge}` }), h("b", {}, vis(v)), ` ${serier.length > 1 ? r.navn : ""}`));
      });
      const plass = lerret.offsetLeft + x, w = boble.offsetWidth;
      boble.style.left = `${Math.max(4, plass + 14 + w > kort.clientWidth ? plass - w - 14 : plass + 14)}px`; boble.style.top = `${lerret.offsetTop + 6}px`;
    };
    lerret.onpointermove = lerret.onpointerdown = (e) => {
      const mx = e.clientX - lerret.getBoundingClientRect().left;
      valgt = tider.reduce((a, b) => (Math.abs(midt(b) - mx) < Math.abs(midt(a) - mx) ? b : a)); tegnMarkor();
    };
    tegnMarkor();
  }
  const skjul = () => { valgt = null; tegnMarkor(); };
  lerret.onpointerleave = (e) => { if (e.pointerType === "mouse") skjul(); };
  lerret.onblur = skjul;
  lerret.onkeydown = (e) => {
    const steg = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === "Escape") return skjul();
    if (!steg) return;
    e.preventDefault();
    const i = valgt == null ? (steg > 0 ? -1 : tider.length) : tider.indexOf(valgt);
    valgt = tider[Math.max(0, Math.min(tider.length - 1, i + steg))]; tegnMarkor();
  };
  new ResizeObserver(tegn).observe(lerret);

  const tabell = h("details", {}, h("summary", {}, "Vis som tabell"));
  tabell.addEventListener("toggle", () => {
    if (tabell.children.length > 1) return;
    tabell.append(h("div", { class: "tabell" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Tid"), ...serier.map((x) => h("th", {}, x.navn)))),
      h("tbody", {}, ...[...tider].reverse().map((t) => h("tr", {}, h("td", {}, merke(t)), ...oppslag.map((o) => h("td", {}, o.has(t) ? vis(o.get(t)) : "–"))))))));
  });
  kort.append(tabell);
  return kort;
}
