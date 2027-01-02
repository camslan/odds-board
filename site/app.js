"use strict";
{
/* ------------------------------------------------ helpers */
const $ = s => document.querySelector(s), app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem("ob." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("ob." + k, JSON.stringify(v)); } catch {} } };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const n1 = v => v == null ? "–" : (Math.round(v * 10) / 10).toLocaleString("en-US");
const sgn = v => v > 0 ? "+" + v : v === 0 ? "PK" : "−" + -v;
const localDay = z => { const d = new Date(z), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };   // the visitor's own date
const today = () => localDay(Date.now());
const dayDate = d => new Date(d + "T12:00:00");
const dayName = (d, o) => dayDate(d).toLocaleDateString("en-US", o);
const longDay = d => d === today() ? "Today, " + dayName(d, { month: "long", day: "numeric" }) : dayName(d, { weekday: "long", month: "long", day: "numeric" });
const clock = g => g.tbd ? "Time TBD" : new Date(g.utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

let D, G, P, PBY, TEAMS;
function load() {
  D = window.DATA; for (const g of D.games) { g.et ??= g.day; g.day = g.tbd ? g.et : localDay(g.utc); }      // et = the league's date, day = the visitor's
  G = Object.fromEntries(D.games.map(g => [g.id, g]));
  P = D.props; PBY = {}; for (const p of P) (PBY[p.pid] ??= []).push(p);
  TEAMS = {}; for (const g of D.games) for (const s of ["away", "home"]) (TEAMS[g.lg + g[s].id] ??= { t: g[s], lg: g.lg, g: [] }).g.push(g);
  logs = {}; played = {}; outs = {}; fits = {}; pranks = {}; MV = {};
  for (const lg in D.news || {}) for (const n of [...D.news[lg]].reverse()) for (const m of n.imp?.moves || []) MV[m.pid + m.s + n.gid] = { m, n };
}
const LG = () => D.leagues.map(l => l[0]);
const lname = k => D.leagues.find(l => l[0] === k)[1];

/* ------------------------------------------------ prices (whole cents) */
let fmt = store.get("fmt", "c");
const live = p => p != null && p > 0 && p < 100;
const money = p => { if (!live(p)) return "–"; if (fmt === "p") return Math.round(p) + "%"; if (fmt === "c") return n1(p) + "¢"; const o = p > 50 ? -p / (100 - p) * 100 : (100 - p) / p * 100; return (o > 0 || Math.round(o) === -100 ? "+" : "−") + Math.abs(Math.round(o)); };
const am = o => o == null ? "–" : o > 0 ? "+" + o : "−" + -o;
// a price is [ticker, bid, ask, last, volume]
const mid = p => p[1] > 0 && live(p[2]) && p[2] - p[1] <= 25 ? (p[1] + p[2]) / 2 : p[3] > 0 ? p[3] : live(p[2]) ? (p[1] + p[2]) / 2 : null;
const noAsk = p => p[1] > 0 ? 100 - p[1] : null;
const near = (rows, at) => rows?.map(r => [r, mid(r.slice(at))]).filter(x => x[1] != null).sort((a, b) => Math.abs(a[1] - 50) - Math.abs(b[1] - 50) || b[0].at(-1) - a[0].at(-1))[0]?.[0];
function lines(g) {          // the Kalshi rung closest to a coin flip plays the part of "the line"
  const k = g.k, o = { ml: [null, null] }; if (!k) return o;
  o.ml = k.ml.map(p => p[2]); o.mid = k.ml.map(mid);
  const s = near(k.spread, 2); if (s) { const f = s[0] === "away" ? 0 : 1; o.sp = []; o.sp[f] = [-s[1], s[4]]; o.sp[1 - f] = [s[1], noAsk(s.slice(2))]; }
  const t = near(k.total, 1); if (t) o.tot = [[t[0], t[3]], [t[0], noAsk(t.slice(1))]];
  if (k.team) o.team = ["away", "home"].map(x => near(k.team.filter(r => r[0] === x), 2) || null);
  return o;
}
function prob(g) { const m = lines(g).mid; return m && m[0] != null && m[1] != null ? m[0] / (m[0] + m[1]) * 100 : null; }

/* ------------------------------------------------ pictures: sprite sheet first, link second, initials last */
function pic(sheet, key, url, size, cls, text, w = 1, h = 1) {
  const s = D.sprites[sheet], i = s?.at[key]; let inner = `<b>${esc(text)}</b>`;
  if (i != null) inner = `<i style="width:${w * 100}%;height:${h * 100}%;left:${(1 - w) * 50}%;bottom:0;background:url(${s.src}) ${s.n > 1 ? i % s.n / (s.n - 1) * 100 : 0}% ${s.rows > 1 ? (i / s.n | 0) / (s.rows - 1) * 100 : 0}%/${s.n * 100}% ${s.rows * 100}%"></i>`;
  else if (url && !s) inner += `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()" onload="this.previousSibling.remove()">`;
  return `<span class="pic ${cls}" style="--s:${size}px">${inner}</span>`;
}
const logo = (lg, t, s = 34) => { const n = lg === "cfb" || lg === "cbb"; return pic(n ? "logos_ncaa" : "logos_pro", `${n ? "ncaa" : lg}:${t.id}`, t.logo && D.cdn + t.logo, s, "logo", t.ab.slice(0, 3)).replace('style="', `style="--c:#${esc(t.color)};`); };
const lgOf = pid => D.nba.players[pid] ? "nba" : "nfl";
const setOf = pid => D[lgOf(pid)];                  // the stats block a player belongs to; both leagues share one shape
const person = pid => setOf(pid).players[pid];
const head = (pid, s = 58) => { const nfl = lgOf(pid) === "nfl", p = person(pid), id = p.e;
  return pic(nfl ? "nfl" : "nba", id, id && `${D.cdn}/i/headshots/${nfl ? "nfl" : "nba"}/players/full/${id}.png`, s, "head", p.n.split(" ").map(x => x[0]).slice(0, 2).join(""), 1.28, .93); };

/* ------------------------------------------------ stats */
const NBAS = { pts: 1, ast: 1, reb: 1, fg3: 1, pra: 1, stl: 1, blk: 1 };
const S = {
  pass_yds: ["Pass yards", "Passing"], pass_td: ["Pass TDs", "Passing"], pass_att: ["Pass attempts", "Passing"], pass_cmp: ["Completions", "Passing"], pass_int: ["Interceptions", "Passing"],
  rush_yds: ["Rush yards", "Rushing"], rush_att: ["Carries", "Rushing"],
  rec_yds: ["Rec yards", "Receiving"], rec: ["Receptions", "Receiving"], rr_yds: ["Rush + rec yards", "Rushing"],
  td: ["Anytime TD", "Anytime TD"],
  pts: ["Points", "Points"], ast: ["Assists", "Assists"], reb: ["Rebounds", "Rebounds"], fg3: ["Threes", "Threes"], pra: ["Pts + Reb + Ast", "Combo"], stl: ["Steals", "Defense"], blk: ["Blocks", "Defense"]
};
const CATS = { nfl: { passing: ["pass_yds", "pass_td", "pass_att", "pass_cmp", "pass_int"], rushing: ["rush_yds", "rush_att", "rr_yds"], receiving: ["rec_yds", "rec"], "anytime-td": ["td"] }, nba: { points: ["pts"], assists: ["ast"], rebounds: ["reb"], threes: ["fg3"], combo: ["pra"], defense: ["stl", "blk"] } };
const catName = c => c === "anytime-td" ? "Anytime TD" : c === "combo" ? "Pts + Reb + Ast" : c[0].toUpperCase() + c.slice(1);
const lineText = (s, k) => s === "td" ? (k === 1 ? "Anytime TD" : `${k}+ TDs`) : `${k}+ ${S[s][0]}`;
const slug = s => s.replace(/_/g, "-");

let logs = {};
function gameLog(pid) {      // newest first, each row joined to its game
  if (logs[pid]) return logs[pid];
  const { cols: C, players, games } = setOf(pid), p = players[pid]; if (!p) return [];
  return logs[pid] = p.g.map(r => {
    const [season, wk, type, date, wd, time, away, home, as, hs, spread, total, roof, div, ar, hr, neutral, , , pa_, ph_] = games[r[0]];
    const h = r[1] === home, o = { gi: r[0], season, wk, type, date, wd, team: r[1], opp: h ? away : home, home: h && !neutral, away: !h && !neutral, neutral, pf: h ? hs : as, pa: h ? as : hs, total, roof, div, rest: h ? hr : ar, proe: h ? ph_ : pa_,
      spread: spread == null ? null : h ? -spread : spread, prime: +time?.slice(0, 2) >= 19, lg: wk == null ? "nba" : "nfl" };
    C.forEach((c, i) => o[c] = r[i + 2]); if (o.lg === "nba") o.pra = o.pts + o.reb + o.ast; else o.rr_yds = o.rush_yds + o.rec_yds;
    return o;
  }).reverse();
}
const defRank = (lg, season, pos, s, team) => D[lg].defense[season]?.[pos]?.[s === "rr_yds" ? "rush_yds" : s]?.[team];
const yr = (lg, y) => lg === "nba" ? `${y - 1}-${String(y).slice(2)}` : y;
const shortDate = d => { const [, m, x] = d.split("-"); return +m + "/" + +x; };
const when = r => r.lg === "nba" ? shortDate(r.date) : r.type === "REG" ? "wk " + r.wk : r.type;
const samples = { 5: "Last 5", 10: "Last 10", 20: "Last 20", s: "This season", all: "" };
const samplesFor = lg => ({ ...samples, all: "Since " + (lg === "nba" ? yr("nba", D.nba.season - 1) : D.nfl.season - 2) });
const take = (rows, w) => w === "all" ? rows : w === "s" ? rows.filter(r => r.season === D[r.lg].season) : rows.slice(0, +w);
const hitsOf = (rows, s, k) => rows.filter(r => r[s] >= k).length;
const rate = (rows, s, k) => rows.length ? hitsOf(rows, s, k) / rows.length * 100 : null;
const teamSide = (g, p) => g.home.ab === p.t || g.home.id === p.tid ? "home" : "away";
function spot(g, p) {        // this week's situation for a player's team
  const me = teamSide(g, p), it = me === "home" ? "away" : "home";
  let sp = g.dk?.spread != null ? (me === "home" ? g.dk.spread : -g.dk.spread) : null;
  if (sp == null) { const l = lines(g).sp; if (l) sp = l[me === "home" ? 1 : 0][0]; }
  return { me, opp: g[it], sp, fav: sp == null || sp === 0 ? null : sp < 0, home: me === "home" && !g.neutral, away: me === "away" && !g.neutral };
}
const mainRung = (p) => p.s === "td" ? p.r.find(r => r[0] === 1) : near(p.r, 1) || p.r[0];
const edgeHTML = v => { const e = v == null ? null : Math.round(v) || 0; return e == null ? "<b>–</b>" : `<b class="${e >= 1 ? "up" : e <= -1 ? "dn" : ""}">${e > 0 ? "+" : e < 0 ? "−" : ""}${Math.abs(e)}</b>`; };

/* ------------------------------------------------ small bars + rows */
function mini(rows, s, k) {
  const r = rows.slice(0, 10).reverse(), max = Math.max(k * 1.1, ...r.map(x => x[s]));
  return `<div class="bars" aria-hidden="true">${r.map(x => `<i class="${x[s] >= k ? "" : "m"}" style="height:${Math.max(7, x[s] / max * 100)}%"></i>`).join("")}</div>`;
}
function propRow(p, o) {
  const pl = person(p.pid), r = mainRung(p); if (!r) return null;
  const g = G[p.gid], sp = spot(g, pl); let all = gameLog(p.pid);
  if (o.venue) all = all.filter(x => sp.home ? x.home : sp.away ? x.away : x.neutral);
  if (o.role) all = all.filter(x => sp.fav == null || x.spread == null ? false : sp.fav ? x.spread < 0 : x.spread > 0);
  const lack = o.outs && lgOf(p.pid) === "nba" ? Object.keys(outFilter(p.pid, g, o.min).use) : [];
  if (lack.length) all = withMates(all, pl, Object.fromEntries(lack.map(i => [i, "without"])));
  const rows = take(all, o.w), hr = rate(rows, p.s, r[0]), ask = r[3], e = hr != null && live(ask) ? hr - ask : null;
  return { p, pl, r, g, sp, rows, lack, dr: propRank(lgOf(p.pid), pl.p, p.s, sp.opp.ab), hr, ask, e, k: r[0], avg: avg(rows.map(x => x[p.s])), l5: rate(all.slice(0, 5), p.s, r[0]), team: pl.t };
}
const rowHTML = x => { const { p, pl, rows, k } = x, h = hitsOf(rows, p.s, k);
  return `<a class="row" href="#player-${p.pid}-${slug(p.s)}">${head(p.pid)}
  <div class="who"><p><strong>${esc(pl.n)}</strong> <small class="w">${esc(pl.t)} ${esc(pl.p)}</small>${inj(pl, 1)}</p><div class="ln"><span>${lineText(p.s, k).replace("yards", "yds").replace("attempts", "att").replace("Pts + Reb + Ast", "PRA")}</span><small>${money(x.ask)}</small></div><p><small><span class="nw">${esc(pl.t)} ${esc(pl.p)} </span>${x.sp.me === "home" ? "vs" : "at"} ${esc(x.sp.opp.ab)}${x.sp.sp != null ? ", " + sgn(x.sp.sp) : ""}${x.lack.length ? `, <span class="wo">w/o ${x.lack.length === 1 ? esc(surname(person(x.lack[0]).n)) : x.lack.length + " out"}</span>` : ""}${x.dr ? `, <span class="wo${x.dr >= soft(lgOf(p.pid)) ? " up" : x.dr <= hard(lgOf(p.pid)) ? " dn" : " md"}">Def Rank ${x.dr}</span>` : ""}${moveTag(p)}</small></p></div>
  <div class="st"><small>Edge</small>${edgeHTML(x.e)}</div>
  <div class="st x"><small>Hit rate</small><b>${x.hr == null ? "–" : Math.round(x.hr) + "%"}</b></div>
  <div class="st x"><small>Last 5</small><b>${x.l5 == null ? "–" : Math.round(x.l5) + "%"}</b></div>
  <div class="st x"><small>Average</small><b>${n1(x.avg)}</b></div>
  <div class="mini">${rows.length ? mini(rows, p.s, k) : ""}<small>${rows.length ? `${h}/${rows.length}, avg ${n1(x.avg)}` : "No matching games"}</small></div></a>`; };
const inj = (pl, short) => { const i = pl.inj; if (!i) return ""; if (i[0] == null) return ` <small class="inj">${short ? (i[1] === "Day-To-Day" ? "DTD" : esc(i[1])) : esc(i[1] === "Day-To-Day" ? "Day to day" : i[1]) + (i[2] ? ", " + esc(i[2]) : "")}</small>`; return ` <small class="inj" title="Week ${i[0]} injury report">${short ? `${i[1] === "Questionable" ? "Q" : i[1] === "Doubtful" ? "D" : "Out"} wk ${i[0]}` : `${esc(i[1])}, ${esc(i[2] || "undisclosed")} (week ${i[0]} report)`}</small>`; };

/* ------------------------------------------------ the props board, shared by the Props page and each game page */
const B = store.get("board", { w: "10", sort: "", pos: "", group: false, venue: false, role: false }); B.outs ??= true; let bq = ""; const picked = new Set();      // picked = games chosen on the Player Props page, none means all
function board(lg, cat, gid, wide) {          // gid: one game id, a set of them, or nothing for every game
  const inGame = p => !gid || (gid.has ? !gid.size || gid.has(p.gid) : p.gid === gid);
  const stats = CATS[lg][cat], have = stats.filter(s => P.some(p => p.lg === lg && p.s === s && inGame(p)));
  const stat = have.includes(B.stat) ? B.stat : have[0]; const td = stat === "td";
  let ps = P.filter(p => p.lg === lg && p.s === stat && G[p.gid] && inGame(p));
  let xs = ps.filter(p => lg !== "nba" || !isOut(person(p.pid), G[p.gid])).map(p => propRow(p, B)).filter(Boolean); const gone = lg === "nba" ? new Set(ps.filter(p => isOut(person(p.pid), G[p.gid])).map(p => person(p.pid).n)) : new Set();
  const poss = [...new Set(xs.map(x => x.pl.p))].sort();
  if (B.pos && poss.includes(B.pos)) xs = xs.filter(x => x.pl.p === B.pos);
  if (bq) { const q = bq.toLowerCase(); xs = xs.filter(x => (x.pl.n + " " + x.pl.t).toLowerCase().includes(q)); }
  const sort = B.sort || (td ? "price" : "hit");
  const few = x => x.rows && x.rows.length < 4 ? 1 : 0;      // tiny samples never lead the list
  const key = { hit: x => x.hr ?? -1, edge: x => x.e ?? -999, line: x => x.k * 1000 + (x.ask || 0), price: x => live(x.ask) ? x.ask : -1, avg: x => x.avg ?? -1 }[sort];
  xs.sort((a, b) => (sort === "hit" || sort === "edge" ? few(a) - few(b) : 0) || key(b) - key(a) || (b.e ?? 0) - (a.e ?? 0) || a.pl.n.localeCompare(b.pl.n));
  const opt = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}"${k === String(v) ? " selected" : ""}>${t}</option>`).join("");
  const html = rowHTML; let list;
  if (!xs.length) list = `<p class="empty">${ps.length ? "No players match those filters." : "Kalshi has not listed these markets yet. They usually appear closer to the start."}</p>`;
  else if (B.group) { const by = {}; xs.forEach(x => (by[x.team] ??= []).push(x)); list = Object.keys(by).sort().map(t => { const x = by[t][0]; return `<div class="grp">${logo(lg, x.g[x.sp.me], 28)}${esc(x.g[x.sp.me].full)}</div>${by[t].map(html).join("")}`; }).join(""); }
  else list = xs.map(html).join("");
  return `<div class="ctl">${have.length > 1 ? `<div class="pills sm scroll">${have.map(s => `<button data-stat="${s}" aria-pressed="${s === stat}">${S[s][0]}</button>`).join("")}</div>` : ""}</div>
  <div class="ctl scroll one"><select id="b-w" aria-label="Sample">${opt(samplesFor(lg), B.w)}</select>
    <select id="b-sort" aria-label="Sort by">${opt({ hit: "Sort: hit rate", edge: "Sort: edge", price: "Sort: most likely", line: "Sort: highest line", avg: "Sort: average" }, sort)}</select>
    ${poss.length > 1 ? `<select id="b-pos" aria-label="Position"><option value="">All positions</option>${poss.map(p => `<option${p === B.pos ? " selected" : ""}>${p}</option>`).join("")}</select>` : ""}
    <button class="tog" data-tog="group" aria-pressed="${B.group}">Group by Team</button>
    ${lg === "nba" ? `<button class="tog" data-tog="outs" aria-pressed="${B.outs}">Without Ruled-Out Teammates</button>` : ""}<button class="tog" data-tog="venue" aria-pressed="${B.venue}">Same Venue Only</button><button class="tog" data-tog="role" aria-pressed="${B.role}">Same Role Only</button>
    ${gid && !wide ? "" : `<input id="b-q" type="search" placeholder="Filter by name" aria-label="Filter players by name" value="${esc(bq)}" style="flex:1 1 140px;max-width:240px">`}</div>
  <p class="lede">Edge is the hit rate minus Kalshi’s price, in points. ${B.venue || B.role ? `Only counting past games ${[B.venue && "at the same venue type (home or away)", B.role && "in the same role (favorite or underdog)"].filter(Boolean).join(" and ")} as this one.` : "Tap a player for every line, splits and filters."}${lg === "nba" && B.outs ? " Only counting games each player’s ruled-out teammates missed." : ""}${gone.size ? ` Hidden because they are ruled out: ${esc([...gone].join(", ")).replace(/\.$/, "")}.` : ""}</p>
  <div class="${wide ? "wide" : ""}" style="margin-top:10px">${list}</div>`;
}

/* ------------------------------------------------ schedule */
const count = (lg, d) => D.games.filter(g => g.lg === lg && g.day === d).length;
const defaultLeague = () => LG().find(l => count(l, today())) || LG().map(l => [l, D.games.find(g => g.lg === l && g.day > today())?.day || "9"]).sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)[0][0];
let pick = {}, cbbf = "";
function odd(main, sub, fav, inj) { return `<div class="odd${fav ? " fav" : ""}${inj ? inj.d > 0 ? " iup" : " idn" : ""}"${inj ? ` title="${esc(inj.t)}"` : ""}>${main}${inj ? `<span class="vh">. ${esc(inj.t)}</span>` : ""}${sub ? `<small${fav ? ' style="color:inherit"' : ""}>${sub}</small>` : ""}</div>`; }
/* ------------------------------------------------ weather
   wx.h holds five hours, from the hour before kickoff: [time, temp, feels like, wind, wind from, gust, chance, inches, inches of snow, sky code, 1 in daylight] */
const WXI = { sun: '<circle cx="12" cy="12" r="5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>', moon: '<path d="M19 14.5A8 8 0 1 1 9.5 5a6.5 6.5 0 0 0 9.5 9.5z"/>', cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5a4.3 4.3 0 0 0 1 8.5z"/>', rain: '<path d="M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5a4.3 4.3 0 0 0 1 8.5zM8 17l-1 4M13 17l-1 4M18 17l-1 4"/>', snow: '<path d="M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5a4.3 4.3 0 0 0 1 8.5zM8 18v.1M12 20v.1M16 18v.1"/>', wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h6"/>', dome: '<path d="M3 18a9 9 0 0 1 18 0zM3 18v2h18v-2M12 9v9M7.5 11v7M16.5 11v7"/>' };
const wicon = k => `<svg class="wi" viewBox="0 0 24 24" aria-hidden="true">${WXI[k]}</svg>`;
const COMP = d => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(d / 22.5) % 16];
const wsnow = h => h[8] > 0 || [71, 73, 75, 77, 85, 86].includes(h[9]);
function wsum(w) {
  const k = w.h[1], play = w.h.slice(1), peak = Math.max(...play.map(h => h[6])), wet = play.reduce((a, h) => a + h[7], 0), wind = Math.max(...play.map(h => h[3])), gust = Math.max(...play.map(h => h[5])), snow = play.some(h => wsnow(h) && h[6] >= 30), cold = Math.min(...play.map(h => h[1])), hot = Math.max(...play.map(h => h[1])), P = snow ? "Snow" : "Rain", night = !k[10];
  const c = [[wind >= 20 || gust >= 35, 2, `Wind ${wind} mph, Gusts ${gust}`], [peak >= 60 && (wet >= .15 || snow && wet >= .05), 2, `${P} ${peak}% Peak`], [cold <= 10, 2, `${cold}° Low`],
    [wind >= 15 || gust >= 25, 1, `Wind ${wind} mph, Gusts ${gust}`], [peak >= 40 && wet >= .02, 1, `${P} ${peak}% Peak`], [cold <= 20, 1, `${cold}° Low`], [hot >= 90, 1, `${hot}° High`]].find(x => x[0]) || [1, 0, "No Weather Concerns"];
  const code = k[9], ic = snow ? "snow" : k[6] >= 40 || code >= 51 && k[6] >= 25 ? "rain" : k[3] >= 15 ? "wind" : code <= 1 ? night ? "moon" : "sun" : "cloud";
  return { k, peak, P, lvl: c[1], why: c[2], ic };
}
const wclosed = { retract: 1, cover: 1 };
function wcard(g) {          // one short line for the schedule card
  const w = g.wx; if (!w || g.state === "post") return "";
  if (w.roof === "dome") return `<span class="wx">${wicon("dome")}Dome</span>`;
  if (w.h) { const s = wsum(w), roof = w.roof === "retract" ? "Roof may close" : w.roof === "cover" ? "Covered" : ""; return `<span class="wx${s.lvl && !roof ? " w" + s.lvl : ""}">${wicon(s.ic)}${s.k[1]}°${roof ? `, ${roof}` : `, Wind ${s.k[3]}, ${s.P} ${s.k[6]}%`}</span>`; }
  return w.e ? `<span class="wx">${w.e[0]}° ${esc(w.e[1])}</span>` : "";
}
function wpanel(g) {         // the full forecast on the game page
  const w = g.wx; if (!w || g.state === "post") return "";
  const box = x => `<section class="sect"><h2>Weather</h2>${x}</section>`;
  if (w.roof === "dome") return box(`<p class="empty" style="padding:0">${wicon("dome")} This game is indoors, so weather is not a factor.</p>`);
  if (!w.h) return w.e ? box(`<p class="empty" style="padding:0">${w.e[0]}° ${esc(w.e[1])} at kickoff. An hourly forecast is not available for this game yet.</p>`) : "";
  const s = wsum(w), [, tmp, feel, wd, dir, gu, ch] = s.k, a0 = w.az == null ? null : Math.abs(dir - w.az) % 180, off = a0 == null ? null : Math.min(a0, 180 - a0);
  const rel = wd < 5 ? "Light Wind" : off == null ? "" : off <= 22.5 ? "Along the Field" : off >= 67.5 ? "Crosswind" : "Quartering", tip = { "Along the Field": "The wind blows from one end zone toward the other.", Crosswind: "The wind blows from sideline to sideline.", Quartering: "The wind blows diagonally across the field.", "Light Wind": "Under 5 mph." }[rel];
  const T = w.h.map(h => h[1]), lo = Math.min(...T), span = Math.max(8, Math.max(...T) - lo), y = t => 34 + (lo + span - t) / span * 50, top = Math.max(20, ...w.h.map(h => h[3])), X = i => 10 + 20 * i;
  const arrow = d => `<svg class="wa" viewBox="0 0 24 24" style="transform:rotate(${(d + 180) % 360}deg)" aria-hidden="true"><path d="M12 2l7 9h-4.5v11h-5V11H5z"/></svg>`, cell = (i, x, t) => `<div class="${i === 1 ? "kk" : ""}" title="${esc(t)}">${x}</div>`;
  const hr = (h, i) => i === 1 ? clock(g) : new Date(h[0] * 1e3).toLocaleTimeString("en-US", { hour: "numeric" });
  const inch = x => x > 0 ? x.toFixed(2).replace(/^0/, "") + "″" : "", anysnow = w.h.some(h => wsnow(h) && h[6] >= 30), day = new Date(w.at);
  return box(`<div class="wxp">
  <div class="wtop">${w.az == null ? "" : `<svg class="wf" viewBox="-50 -50 100 100" role="img" aria-label="Wind from the ${COMP(dir)} on the field${rel ? ": " + rel.toLowerCase() : ""}"><g transform="rotate(${w.az})"><rect x="-19" y="-38" width="38" height="76" rx="2" class="f0"/><rect x="-19" y="-38" width="38" height="9" class="f1"/><rect x="-19" y="29" width="38" height="9" class="f1"/><path d="M-19-14h38M-19 0h38M-19 14h38" class="f2"/></g>${wd >= 1 ? `<g transform="rotate(${(dir + 180) % 360})"><path d="M0-36l13 17H5v52H-5v-52h-8z" class="f3"/></g>` : ""}</svg>`}
    <dl><div><dt>Temp</dt><dd>${tmp}°</dd><small>Feels like ${feel}°</small></div><div><dt>Wind</dt><dd>${COMP(dir)} ${wd}</dd><small>Gusts ${gu} mph</small></div><div><dt>${s.P}</dt><dd>${ch}%</dd><small>${s.peak}% peak</small></div></dl>
    ${wclosed[w.roof] ? `<div class="wb lr"><b>${w.roof === "retract" ? "Retractable Roof" : "Covered Stadium"}</b>${w.roof === "retract" ? "Outside forecast, applies if open" : "Open sides, so wind can get in"}</div>` : `<div class="wb l${s.lvl}"><b>${["Good Conditions", "Some Impact", "Major Impact"][s.lvl]}</b>${esc(s.why)}</div>`}</div>
  <p class="wk">At kickoff${rel ? `: <b title="${esc(tip)}">${rel}</b>. ${esc(tip)}` : "."}</p>
  <div class="wg"><div class="wl">Temp</div><div class="wr wt"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${T.map((t, i) => X(i) + "," + y(t)).join(" ")}"/></svg>${w.h.map((h, i) => cell(i, `<b style="top:calc(${y(h[1])}% - 34px)">${h[1]}°</b><i style="top:${y(h[1])}%"></i>`, `${hr(h, i)}: ${h[1]}°, feels like ${h[2]}°`)).join("")}</div>
    <div class="wl">Wind<small>mph</small></div><div class="wr ww"><span class="w15" style="bottom:${15 / top * 54}px"><em>15</em></span>${w.h.map((h, i) => cell(i, `<b>${COMP(h[4])} ${h[3]}</b>${arrow(h[4])}<u><i style="height:${Math.max(2, h[3] / top * 54)}px"></i></u>`, `${hr(h, i)}: wind from ${COMP(h[4])} at ${h[3]} mph, gusts ${h[5]}`)).join("")}</div>
    <div class="wl">${anysnow ? "Rain / Snow" : "Rain"}</div><div class="wr wp">${w.h.map((h, i) => cell(i, `<b>${h[6]}%</b><small>${(wsnow(h) && h[8] > 0 ? h[8].toFixed(1) + "″ snow" : inch(h[7])) || "&nbsp;"}</small><u><i style="height:${Math.max(1, h[6] * .54)}px"></i></u>`, `${hr(h, i)}: ${h[6]}% chance, ${h[7]} inches${h[8] ? `, ${h[8]} inches of snow` : ""}`)).join("")}</div>
    <div class="wl"></div><div class="wr wh">${w.h.map((h, i) => cell(i, `<b>${["Pre", "Kick", "+1H", "+2H", "+3H"][i]}</b><small>${hr(h, i)}</small>`, "")).join("")}</div></div>
  <p class="wn">Forecast from ${day.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>. Wind arrows point the way the wind is blowing.${g.lg === "cfb" && w.az != null ? ` Field direction © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors.` : ""}</p></div>`);
}

// Win price now against the price 15 minutes before today's first injury news on this game. Yesterday's news no longer counts, and a price that
// recovers loses its color. One team at most is colored, since a rise for one is a fall for the other, and the move has to fit that team's own
// news: down with someone out, up with someone cleared.
function injMove(g, ab) {
  if (g.state !== "pre" || !g.k?.ml) return null;
  const T = today(), xs = news(g.lg).filter(n => n.gid === g.id && n.imp?.win && localDay(n.t1 || n.t) === T).sort((a, b) => new Date(a.imp.frm) - new Date(b.imp.frm)), f = xs[0]; if (!f) return null;
  const now = mid(g.k.ml[f.team === g.away.ab ? 0 : 1]); if (now == null) return null;
  const d = now - (f.imp.w0 ?? f.imp.win[0]), move = n => n.team === f.team ? d : -d;
  const fits = xs.filter(n => n.kind === "back" ? move(n) >= 2 : move(n) <= -2), last = fits.at(-1); if (last?.team !== ab) return null;
  const c = Math.round(Math.abs(d));
  return { d: move(last), t: `${move(last) > 0 ? "Up" : "Down"} ${c}¢ today since ${fits.filter(n => n.team === ab).map(n => whyOf(g.lg, n)).join("; ")}` };
}
function gameCard(g) {
  const l = lines(g), fav = l.mid && l.mid[0] !== l.mid[1] ? (l.mid[0] > l.mid[1] ? 0 : 1) : -1, inplay = g.state === "in", done = g.state === "post";
  const row = (s, i) => { const t = g[s];
    return `<div class="team${done && !t.win && (g.away.win || g.home.win) ? " lost" : ""}">${logo(g.lg, t)}<div><strong>${t.rank ? `<sup>${t.rank}</sup>` : ""}${esc(t.short)}</strong><small>${esc(t.rec)}</small></div>${t.score != null ? `<em>${esc(t.score)}</em>` : ""}</div>
    ${odd(money(l.ml[i]), "", i === fav, l.ml[i] == null ? null : injMove(g, t.ab))}${l.sp ? odd(sgn(l.sp[i][0]), money(l.sp[i][1])) : odd("–")}${l.tot ? odd((i ? "U " : "O ") + l.tot[i][0], money(l.tot[i][1])) : odd("–")}`; };
  const dk = g.dk && g.dk.spread != null ? `${esc(g.dk.book)}: ${g.dk.spread === 0 ? "PK" : esc((g.dk.spread < 0 ? g.home : g.away).ab) + " −" + Math.abs(g.dk.spread)}${g.dk.total ? `, total ${g.dk.total}` : ""}` : "";
  const np = P.filter(p => p.gid === g.id).length;
  return `<a class="game" href="#game-${g.id}"><div class="gt"><div class="h${inplay ? " live" : ""}">${g.state === "pre" ? `<b style="color:var(--ink)">${clock(g)}</b>${g.tv ? " · " + esc(g.tv) : ""}` : esc(g.status)}</div><div class="h">Win</div><div class="h">Spread</div><div class="h">Total</div>${row("away", 0)}${row("home", 1)}</div>
  <div class="gf"><div>${g.note ? `<span>${esc(g.note)}</span>` : ""}${dk ? `<span>${dk}</span>` : ""}${wcard(g)}</div>${np ? `<b>${np} Player Props</b>` : ""}</div></a>`;
}
function sub(lg, on) { return lg in CATS ? `<div class="sub"><a href="#${lg}"${on ? "" : ' aria-current="page"'}>Schedule</a><a href="#${lg}-props"${on === 1 ? ' aria-current="page"' : ""}>Player Props</a>${lg === "nfl" && D.nfl.dvp.RZ ? `<a href="#nfl-redzone"${on === 5 ? ' aria-current="page"' : ""}>Red Zone</a>` : ""}${lg === "nba" && D.lineups ? `<a href="#nba-lineups"${on === 4 ? ' aria-current="page"' : ""}>Lineups</a>` : ""}${D[lg].dvp ? `<a href="#${lg}-defense"${on === 2 ? ' aria-current="page"' : ""}>Defense vs Position</a>` : ""}${lg === "nfl" && D.fan ? `<a href="#nfl-implied"${on === 3 ? ' aria-current="page"' : ""}>Implied Fantasy Points</a>` : ""}</div>` : ""; }
function schedule(lg) {
  const T = today(), days = D.days.filter(d => d >= T || count(lg, d)), gd = days.filter(d => count(lg, d)), up = gd.find(d => d >= T), weekly = lg === "nfl" || lg === "cfb";
  const day = pick[lg] && days.includes(pick[lg]) ? pick[lg] : count(lg, T) ? T : up;
  const strip = `<div class="days scroll" role="group" aria-label="Choose a day">${days.map(d => `<button data-day="${d}" class="${count(lg, d) ? "" : "none"}" aria-pressed="${d === day}"><b>${d === T ? "Today" : dayName(d, { weekday: "short" })}</b>${dayName(d, { month: "short", day: "numeric" })}<br>${count(lg, d) || "–"}<span class="vh"> games</span></button>`).join("")}</div>`;
  let body, note = "";
  if (!day) body = `<p class="empty">No ${lname(lg)} games in the next week.${D.next[lg] ? ` The next date on the calendar is ${dayName(D.next[lg], { weekday: "long", month: "long", day: "numeric" })}.` : ""}</p>`;
  else {
    if (!pick[lg] && day !== T) note = `<p class="note">No ${lname(lg)} games today. Showing the next ones.</p>`;
    const f = g => cbbf === "k" ? g.k : cbbf === "r" ? g.away.rank || g.home.rank : true, ord = g => ({ in: 0, pre: 1, post: 2 })[g.state];
    const show = weekly ? gd.filter(d => d >= day) : [day];
    body = show.map(d => { const gs = D.games.filter(g => g.lg === lg && g.day === d && (lg !== "cbb" || f(g))).sort((a, b) => ord(a) - ord(b) || (a.utc < b.utc ? -1 : a.utc > b.utc ? 1 : 0));
      return `<section class="daygrp"><h2>${longDay(d)}</h2>${gs.length ? `<div class="games">${gs.map(gameCard).join("")}</div>` : `<p class="empty">No games match.</p>`}</section>`; }).join("") || `<p class="empty">No games on ${longDay(day)}.</p>`;
    if (lg === "cbb") body = `<div class="ctl">${[["", "All games"], ["k", "With Kalshi odds"], ["r", "Top 25"]].map(([k, t]) => `<button class="tog" data-cbb="${k}" aria-pressed="${cbbf === k}" style="${cbbf === k ? "background:var(--ink);color:var(--bg)" : "border-color:var(--line)"}">${t}</button>`).join("")}</div>` + body;
  }
  let rail = "";
  if (lg in CATS) {
    const xs = P.filter(p => p.lg === lg && p.s !== "td" && G[p.gid]?.state === "pre" && (lg !== "nba" || !isOut(person(p.pid), G[p.gid]))).map(p => propRow(p, { w: "10", outs: true, min: 8 })).filter(x => x && x.rows.length >= 8 && x.e != null).sort((a, b) => b.hr - a.hr || b.e - a.e), seen = new Set();
    const top = xs.filter(x => !seen.has(x.p.pid) && seen.add(x.p.pid)).slice(0, 7);
    if (top.length) rail = `<aside class="board"><h2>Hottest Props ${lg === "nfl" ? "This Week" : top.every(x => x.g.day === T) ? "Today" : "Coming Up"}</h2><p class="lede">Best hit rate over the last 10 games${lg === "nba" ? " without the teammates who are ruled out" : ""}.</p><div style="margin-top:10px">${top.map(rowHTML).join("")}</div><a class="pills" style="margin-top:10px" href="#${lg}-props"><span>See all Player Props</span></a></aside>`;
  }
  rail = newsRail(lg) + rail;
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>${lname(lg)} Schedule</h1>${sub(lg)}</div>${strip}${note}${rail ? `<div class="cols"><div>${body}</div><div class="rail">${rail}</div></div>` : body}</div>`;
  scrollTo0(".days", "[aria-pressed=true]"); newsShow();
}
const scrollTo0 = (box, sel) => { const b = $(box), s = b?.querySelector(sel); if (s) b.scrollLeft = s.offsetLeft - b.offsetLeft - 40; };

/* ------------------------------------------------ news, and the line moves that followed it */
let MV = {};                                       // latest credited move for a prop: player|stat|game -> {m, n}
const news = lg => D.news?.[lg] || [];
const ago = z => { const m = Math.max(0, (Date.now() - new Date(z)) / 6e4); return m < 1 ? "Just now" : m < 60 ? Math.round(m) + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : dayName(new Date(z).toLocaleDateString("en-CA"), { month: "short", day: "numeric" }); };
const andList = a => a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const KINDT = { out: "Ruled Out", doubt: "Doubtful", quest: "Questionable", back: "Cleared", trade: "Trade", news: "News" };
const KINDS = { out: "ruled out", doubt: "doubtful", quest: "questionable", back: "off the injury report" };
const namesOf = (lg, n, f = x => x) => n.p.map(i => D[lg].players[i]).filter(Boolean).map(x => f(x.n));
const titleOf = (lg, n) => n.h || `${andList(namesOf(lg, n))} ${KINDS[n.kind]}${n.p.length === 1 && n.ty?.[n.p[0]] ? ` (${n.ty[n.p[0]].toLowerCase()})` : ""}`;
const whyOf = (lg, n) => { const a = namesOf(lg, n, surname); return `${a.length > 2 ? a[0] + " and others" : andList(a)} ${n.kind === "back" ? "cleared" : KINDS[n.kind]}`; };
const lineMove = m => m.lb != null && m.la != null && m.lb !== m.la;
const moveText = m => lineMove(m) ? `${m.lb} → ${m.la}` : `${money(m.b)} → ${money(m.a)}`;
const moveRow = m => { const pl = person(m.pid); if (!pl) return ""; const up = m.d > 0; return `<a class="mv" href="#player-${m.pid}-${slug(m.s)}"><span>${esc(pl.n)}${m.own ? "*" : ""} <small>${m.s === "pra" ? "PRA" : S[m.s][0]}</small></span><b class="${up ? "up" : "dn"}">${up ? "▲" : "▼"} ${moveText(m)}</b><small>${m.s === "td" && m.k === 1 ? "" : m.k + "+ "}${money(m.b)} → ${money(m.a)}</small></a>`; };
function newsItem(lg, n, full, here) {      // full: every move; here: already on this game's page, so there is no link to it
  const i = n.imp, mv = i?.moves || [], seen = new Set(), best = full ? mv : mv.filter(m => !seen.has(m.pid) && seen.add(m.pid)).slice(0, here && narrow.matches ? 2 : 3), t = n.t1 || n.t, g = G[n.gid], pid = n.p.find(x => D[lg].players[x]);
  const w = full && i?.win && Math.abs(i.win[1] - i.win[0]) >= 2 ? `${esc(n.team)} to win ${money(i.win[0])} → ${money(i.win[1])}` : "", o = full && i?.tot && Math.abs(i.tot[1] - i.tot[0]) >= 1 ? `Total ${i.tot[0]} → ${i.tot[1]}` : "";
  const h = esc(titleOf(lg, n)), fresh = !n.day && Date.now() - new Date(t) < 36e5;
  return `<article class="nw_"><div class="nh">${pid ? `<a href="#player-${pid}" aria-label="${esc(D[lg].players[pid].n)}">${head(pid, 44)}</a>` : ""}<div><p class="nk ${n.kind}">${KINDT[n.kind]}${fresh ? ' <b>New</b>' : ""}<small>${n.day ? dayName(n.t.slice(0, 10), { month: "short", day: "numeric" }) : ago(t)}</small></p><h3>${n.u ? `<a href="${esc(n.u)}" target="_blank" rel="noopener">${h}</a>` : h}</h3></div></div>
  ${best.length || w || o ? `<div class="nm">${here ? "" : "<p>Lines moved after this</p>"}<div class="mvs">${best.map(moveRow).join("")}</div>${w || o ? `<p class="gm">${[w, o].filter(Boolean).join(" · ")}</p>` : ""}${best.some(m => m.own) ? `<p>* Also named in this news, so the move may be partly about this player.</p>` : ""}${!full && g && !here && mv.length > best.length ? `<a class="more" href="#game-${g.id}">See all ${mv.length} moves</a>` : ""}</div>` : ""}</article>`;
}
function newsRail(lg) { const xs = news(lg); return xs.length ? newsPanel(lg, "Breaking News", xs, n => newsItem(lg, n), xs.length > 2 && ["Show More News", "Show Less"]) : ""; }
function newsPanel(key, title, xs, item, more, foot = "") {      // more: the two labels of the button that opens the whole list
  const top = xs[0].t + xs[0].kind + xs[0].p; if (N.key !== key) N = { key, at: 0, open: false, off: N.off, go: N.go, top }; else if (N.top !== top) { N.top = top; N.at = 0; }      // fresh news goes back to the front
  return `<aside class="board news${N.open ? " open" : ""}" id="news"><div class="nt"><h2>${title}</h2><div class="nc"><button data-news="prev" aria-label="Earlier page of news">‹</button><span id="npos"></span><button data-news="next" aria-label="Next page of news">›</button><button data-news="pause"></button></div></div><div id="nlist" style="height:${N.open ? "auto" : N.h ? N.h + "px" : key in CATS ? "340px" : "auto"}">${xs.map(item).join("")}</div>${foot}${more ? `<button class="tog" id="newsmore" aria-expanded="${N.open}">${more[N.open ? 1 : 0]}</button>` : ""}</aside>`;
}
/* The panel shows a few items at a time and moves on by itself. It waits while the mouse or keyboard is on it, while the tab is hidden, when
   paused or opened up, and for visitors whose device asks for less motion. Its height stays the same from page to page, so nothing below it moves. */
const NEWS_SECONDS = 10, still = matchMedia("(prefers-reduced-motion: reduce)"), narrow = matchMedia("(max-width: 1020px)");
let N = { key: "", at: 0, open: false, off: store.get("newsoff", false), top: "" }, nwait = 0;
function newsPages(box) {                             // sort the stories into pages; the list keeps its height meanwhile, so the page around it never moves
  const a = [...box.children]; box.style.height = (N.h || box.offsetHeight) + "px"; a.forEach(x => x.hidden = false);
  const h = a.map(x => x.getBoundingClientRect().height), room = Math.ceil(Math.max(N.key in CATS ? narrow.matches ? 250 : 340 : 0, ...h)); let used = room + 1, p = -1;
  N.page = h.map(v => { if (used + v > room) { p++; used = 0; } used += v; return p; });      // fill each page in order until the next story does not fit
  N.pages = p + 1; N.h = room;
}
function newsShow(move) {
  const box = $("#nlist"); if (!box) return;
  if (!move || !N.page) newsPages(box);
  const pages = N.pages, one = N.open || pages < 2;
  if (move) { N.at += move; nwait = 0; } N.at = (N.at % pages + pages) % pages;
  [...box.children].forEach((x, i) => { x.hidden = !one && N.page[i] !== N.at; x.classList.toggle("in", !!move && !x.hidden); });
  box.style.height = one ? "auto" : N.h + "px";
  const off = N.off || still.matches && !N.go;
  $(".nc").hidden = one; $("#npos").textContent = `${N.at + 1} of ${pages}`;
  const b = $('[data-news="pause"]'); b.textContent = off ? "▶" : "❚❚"; b.setAttribute("aria-label", off ? "Play: move through the news automatically" : "Pause the news");
}
function newsTick() {
  const n = $("#news"); if (!n || document.hidden || scrolling() || N.open || N.off || still.matches && !N.go || n.matches(":focus-within") && n.querySelector(":focus-visible") || matchMedia("(hover:hover)").matches && n.matches(":hover")) return;
  const at = n.getBoundingClientRect(); if (at.bottom < 80 || at.top > innerHeight) return;      // nobody can see it, so it waits
  if (++nwait >= NEWS_SECONDS && !$(".nc").hidden) newsShow(1);
}
for (const m of [still, narrow]) m.addEventListener("change", () => newsShow());
let wide = innerWidth; addEventListener("resize", () => { if (innerWidth !== wide) { wide = innerWidth; newsShow(); if (location.hash.startsWith("#nfl-redzone-compare")) redraw(); } });      // a phone's address bar sliding away only changes the height
 document.fonts?.ready.then(() => newsShow()); setInterval(newsTick, 1e3);
function gameNews(g) {
  const xs = news(g.lg).filter(n => n.gid === g.id || !n.gid && n.kind !== "news" && n.p.some(p => [g.away.ab, g.home.ab].includes(D[g.lg].players[p]?.t)));
  if (!xs.length) return ""; const open = N.key === "g" + g.id && N.open, cut = xs.some(n => n.imp?.moves?.length > 2 || new Set(n.imp?.moves?.map(m => m.pid)).size < (n.imp?.moves?.length || 0));
  const text = open && xs.some(n => n.imp?.moves?.length) ? `<p class="lede" style="margin:12px 0 0">Each move compares Kalshi’s price 15 minutes before the news with the price 45 minutes after. A prop is only listed if ${g.lg === "nba" ? "its implied line shifted by at least 1.5 (0.7 for rebounds, assists and threes) and " : ""}its price moved at least 4¢, at least twice as much as in the hour before. The timing points to the news, but it can’t prove the news was the only cause. The big numbers are the implied line, where over and under are both 50¢.</p>` : "";
  return `<section class="sect">${newsPanel("g" + g.id, "Game News", xs, n => newsItem(g.lg, n, open, !open), (xs.length > 1 || cut) && ["Show All News and Moves", "Show Less"], text)}</section>`;
}
const moveTag = (p, long) => { const x = MV[p.pid + p.s + p.gid]; if (!x) return ""; const { m, n } = x, lg = lgOf(p.pid), amt = lineMove(m) ? n1(Math.abs(m.la - m.lb)) : Math.abs(m.a - m.b) + "¢"; return long ? `<p class="fact"><b class="${m.d > 0 ? "up" : "dn"}">${m.d > 0 ? "▲" : "▼"} Line move:</b> ${S[m.s][0]} went ${lineMove(m) ? `from an implied line of ${m.lb} to ${m.la}` : ""}${lineMove(m) ? ", and " : ""}${m.k}+ went from ${money(m.b)} to ${money(m.a)} after ${esc(whyOf(lg, n))} (${ago(n.t1 || n.t)}).${m.own ? " This player was named in the same news, so the move may be partly about that." : ""} <a href="#game-${p.gid}">See all moves</a></p>` : `, <span class="mt ${m.d > 0 ? "up" : "dn"}">${m.d > 0 ? "▲" : "▼"} ${amt} after ${esc(whyOf(lg, n))}</span>`; };

/* ------------------------------------------------ implied fantasy points
   Runs in the visitor's browser: the username goes only to Sleeper's public, read-only API, and is remembered on this device. */
const SL = "https://api.sleeper.app/v1/";
let Z = { name: store.get("sleeper", {}).name || "", lid: store.get("sleeper", {}).lid || "", err: "", busy: "" };      // user, state, leagues, team
const sget = async p => { const r = await fetch(SL + p); if (!r.ok) throw Error(r.status === 404 ? "404" : "Sleeper " + r.status); return r.json(); };
const zmsg = e => /^Sleeper/.test(e.message) ? "Sleeper is not answering right now. Try again in a minute." : "Could not reach Sleeper. Check your connection and try again.";
async function zuser(name) {
  name = name.trim().replace(/^@/, ""); if (!name) return;
  const me = Z = { name, lid: Z.name === name ? Z.lid : "", err: "", busy: "Looking up " + name + "…" }; redraw();
  try {
    const u = await sget("user/" + encodeURIComponent(name)).catch(e => { if (e.message === "404") return null; throw e; });
    if (Z !== me) return;
    if (!u?.user_id) { me.busy = ""; me.err = `There is no Sleeper account called “${name}”. Use the username, not the team name.`; redraw(); return; }
    const st = await sget("state/nfl"), ls = await sget(`user/${u.user_id}/leagues/nfl/${st.league_season || st.season}`); if (Z !== me) return;
    Object.assign(me, { uid: u.user_id, show: u.display_name || name, st, leagues: ls || [], busy: "" });
    if (!me.leagues.length) me.err = `${me.show} has no NFL leagues on Sleeper for ${st.league_season || st.season}.`;
    store.set("sleeper", { name, lid: me.lid });
    const l = me.leagues.find(l => l.league_id === me.lid) || (me.leagues.length === 1 && me.leagues[0]);
    if (l) zteam(l.league_id); else redraw();
  } catch (e) { if (Z === me) { me.busy = ""; me.err = zmsg(e); redraw(); } }
}
async function zteam(lid) {
  const me = Z; Object.assign(me, { lid, team: null, err: "", busy: "Loading lineup…" }); store.set("sleeper", { name: me.name, lid }); redraw();
  try {
    const wk = zweek(), n = wk.split("-")[1], [ro, us, mu] = await Promise.all([sget(`league/${lid}/rosters`), sget(`league/${lid}/users`), sget(`league/${lid}/matchups/${n}`).catch(() => [])]);
    if (Z !== me || me.lid !== lid) return; me.busy = "";
    const mine = ro.find(r => r.owner_id === me.uid || r.co_owners?.includes(me.uid));
    if (!mine) me.err = "You do not have a team in this league yet.";
    else {
      const nameOf = r => { const u = us.find(u => u.user_id === r?.owner_id); return u?.metadata?.team_name || u?.display_name || "Team " + r?.roster_id; };
      const m = (mu || []).find(x => x.roster_id === mine.roster_id), o = m?.matchup_id != null && mu.find(x => x.matchup_id === m.matchup_id && x.roster_id !== m.roster_id);
      me.team = { name: nameOf(mine), wk, starters: m?.starters?.length ? m.starters : mine.starters || [], all: m?.players || mine.players || [], ir: mine.reserve || [], taxi: mine.taxi || [], pts: m?.players_points || {}, opp: !o ? null : { name: nameOf(ro.find(r => r.roster_id === o.roster_id)), starters: o.starters || [] } };
    }
    redraw();
  } catch (e) { if (Z === me) { me.busy = ""; me.err = zmsg(e); redraw(); } }
}
// Sleeper's current week if we have prices for it, otherwise the next week with games still to play
function zweek() {
  const gs = Object.values(D.fan.games), have = [...new Set(gs.map(g => g.wk))], s = Z.st, k = s && `${s.season_type === "post" ? 3 : 2}-${s.display_week || s.week}`;
  if (have.includes(k)) return k;
  return gs.filter(g => new Date(g.utc) > Date.now()).sort((a, b) => a.utc < b.utc ? -1 : 1)[0]?.wk || have.sort().at(-1) || "2-0";
}
const FD = { pass: .0474, rush: { QB: .083, RB: .053, WR: .056 }, rec: { RB: .044, WR: .047, TE: .05 } };      // first downs per yard this season
const FGS = { fgm_0_19: .004, fgm_20_29: .219, fgm_30_39: .285, fgm_40_49: .289, fgm_50_59: .195, fgm_60p: .008, fgm_50p: .203 };      // share of made field goals by distance this season
function points(sc, pos, r) {
  const v = s => r.v[s]?.[0] || 0, w = k => +sc[k] || 0, b = (s, i) => r.b[s]?.[i] || 0;
  if (pos === "K") return Object.entries(FGS).reduce((a, [k, x]) => a + (k === "fgm_50p" && ("fgm_50_59" in sc || "fgm_60p" in sc) ? 0 : w(k) * x * v("fgm")), 0) + w("fgm") * v("fgm") + w("fgm_yds") * 38.5 * v("fgm") + w("xpm") * v("xpm") + w("fgmiss") * .28 + w("xpmiss") * .1;
  if (pos === "DEF") {
    const c = r.b.pa || [1, 1, 1, 1, 1, 1], T = ["pts_allow_0", "pts_allow_1_6", "pts_allow_7_13", "pts_allow_14_20", "pts_allow_21_27", "pts_allow_28_34", "pts_allow_35p"];
    return T.reduce((a, k, i) => a + w(k) * ((i ? c[i - 1] : 1) - (i < 6 ? c[i] : 0)), 0) + w("pts_allow") * v("pa") + w("sack") * v("sack") + w("int") * v("int") + w("fum_rec") * v("fum_rec") + w("def_td") * v("def_td") + w("ff") * .81 + w("safe") * .017;
  }
  return FD.pass * w("pass_fd") * v("pass_yds") + (FD.rush[pos] || .05) * w("rush_fd") * v("rush_yds") + (FD.rec[pos] || .05) * w("rec_fd") * v("rec_yds")
    + w("pass_yd") * v("pass_yds") + w("pass_td") * v("pass_td") + w("pass_int") * v("pass_int") + w("pass_att") * v("pass_att") + w("pass_cmp") * v("pass_cmp") + w("pass_inc") * (v("pass_att") - v("pass_cmp"))
    + w("rush_yd") * v("rush_yds") + w("rush_att") * v("rush_att") + w("rush_td") * v("rush_td") + (w("rec") + w("bonus_rec_" + pos.toLowerCase())) * v("rec") + w("rec_yd") * v("rec_yds") + w("rec_td") * v("rec_td")
    + ["pass", "rush", "rec"].reduce((a, k) => { const [lo, hi] = k === "pass" ? [300, 400] : [100, 200]; return a + w(`bonus_${k}_yd_${lo}`) * (b(k + "_yds", 0) - b(k + "_yds", 1)) + w(`bonus_${k}_yd_${hi}`) * b(k + "_yds", 1); }, 0);
}
const ZS = { pass_yds: "Pass Yds", pass_td: "Pass TD", pass_int: "INT", rush_yds: "Rush Yds", rec: "Rec", rec_yds: "Rec Yds", td: "TD", fgm: "FG", xpm: "XP", tt: "Team Pts", pa: "Pts Allowed", sack: "Sacks", int: "INT", fum_rec: "Fum Rec", def_td: "TD" };
const ZL = { QB: ["pass_yds", "pass_td", "pass_int", "rush_yds", "td"], RB: ["rush_yds", "rec", "rec_yds", "td"], WR: ["rec", "rec_yds", "rush_yds", "td"], TE: ["rec", "rec_yds", "td"], K: ["fgm", "xpm", "tt"], DEF: ["pa", "sack", "int", "fum_rec", "def_td"] };
const ZK = { QB: ["pass_yds", "pass_td"], RB: ["rush_yds", "td"], WR: ["rec_yds", "td"], TE: ["rec_yds", "td"], K: [], DEF: ["pa"] };      // the stats that make up most of a score
const zdef = { LAR: "LA", JAC: "JAX", WSH: "WAS" };
function zplayer(id, sc, wk) {
  const def = /^[A-Z]{2,3}$/.test(id), t0 = zdef[id] || id, x = def ? [D.nfl.teams[t0] || id, "DEF", t0] : D.fan.ids[id], out = { id, n: x?.[0] || "Unknown player", pos: x?.[1] || "", t: x?.[2] || "", pid: x?.[3], e: x?.[4] };
  if (!x) return out;
  const [gid, g] = Object.entries(D.fan.games).find(([, g]) => g.wk === wk && (g.away === out.t || g.home === out.t)) || []; out.g = g; out.gid = gid;
  const r = g?.p[def || out.pos === "K" ? `${def ? "DEF" : "K"}:${out.t}` : out.pid]; if (!r) return out;
  out.r = { b: r.b, v: { ...r.v } }; const a = r.v.rush_td, b = r.v.rec_td;
  if (a || b) out.r.v.td = [(a?.[0] || 0) + (b?.[0] || 0), (a || b)[1]];
  out.pts = points(sc, out.pos, r); out.est = out.pos === "K" || (ZK[out.pos] || []).some(s => out.r.v[s]?.[1] === 2);
  return out;
}
const SLOT = { SUPER_FLEX: "SF", REC_FLEX: "W/T", WRRB_FLEX: "W/R", WRRB_WRT: "FLX", FLEX: "FLX", DEF: "DEF" };
const zhead = p => { const t = p.pos === "DEF" && D.games.filter(g => g.lg === "nfl").flatMap(g => [g.away, g.home]).find(t => t.ab === p.t);
  return t ? logo("nfl", t, 46) : D.nfl.players[p.pid] ? head(p.pid, 46) : pic("nfl", p.e || "x", p.e && `${D.cdn}/i/headshots/nfl/players/full/${p.e}.png`, 46, "head", p.n.split(" ").map(x => x[0]).slice(0, 2).join(""), 1.28, .93); };
function zrow(p, slot, live) {
  const badge = `<span class="slot s-${esc((slot === "BN" ? "BN" : slot).toLowerCase())}">${esc(SLOT[slot] || slot)}</span>`;
  if (!p) return `<div class="zr">${badge}<span></span><div class="zn"><strong class="z0">Empty</strong></div><div class="zp">–</div></div>`;
  const g = p.g, kick = g && new Date(g.utc), on = g && kick < Date.now(), ij = D.nfl.players[p.pid]?.inj?.[1];
  const when = !g ? "" : `${g.home === p.t ? "vs " + g.away : "at " + g.home}, ${kick.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(":00", "")}`;
  const st = p.r ? (ZL[p.pos] || []).filter(s => p.r.v[s] && !(s === "rush_yds" && p.r.v[s][0] < 1)).map(s => { const [x, src] = p.r.v[s], q = /yds|^pa$|^tt$/.test(s) ? Math.round(x) : x.toFixed(1); return `<span${src ? ' class="es"' : ""}>${src ? "~" : ""}<b>${q}</b> ${ZS[s]}</span>`; }).join("") : `<span class="es">${!g ? (p.t ? "No game this week" : "") : on ? "No odds were saved before kickoff" : "No player odds on Kalshi yet"}</span>`;
  const nm = `<strong>${esc(p.n)}</strong>`, act = live[p.id];
  return `<div class="zr">${badge}${zhead(p)}<div class="zn">${D.nfl.players[p.pid] ? `<a href="#player-${p.pid}">${nm}</a>` : nm}<small>${esc(p.pos)}${p.t ? " - " + esc(p.t) : ""}${ij && ij !== "None" ? ` <i>${esc(ij)}</i>` : ""}${when ? ` <span>${esc(when)}</span>` : ""}</small></div>
  <div class="zp">${p.pts == null ? "–" : `${p.est ? '<i title="Partly estimated">~</i>' : ""}${p.pts.toFixed(1)}`}${on && act != null ? `<small>Actual ${(+act).toFixed(1)}</small>` : ""}</div><div class="zs">${st}</div></div>`;
}
function impliedPage() {
  redraw = () => {
    const box = $("#zz"); if (!box) return;
    const typed = $("#zname")?.value, foc = document.activeElement?.id === "zname", lg = Z.leagues?.find(l => l.league_id === Z.lid), T = Z.team;
    let h = `<form id="zform" class="zf"><label for="zname">Sleeper Username</label><div><input id="zname" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" placeholder="Your username" value="${esc(foc ? typed : Z.name)}"><button class="go">Show My Teams</button></div></form>`;
    if (Z.leagues?.length) h += `<label class="zl">Team<select id="zlg">${lg ? "" : `<option value="">Choose one of ${Z.leagues.length} leagues</option>`}${Z.leagues.map(l => `<option value="${esc(l.league_id)}"${l === lg ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>`;
    if (Z.busy) h += `<p class="zm" role="status">${esc(Z.busy)}</p>`; if (Z.err) h += `<p class="zm" role="alert">${esc(Z.err)}</p>`;
    if (T && lg) {
      const sc = lg.scoring_settings || {}, slots = (lg.roster_positions || []).filter(s => !["BN", "IR", "TAXI"].includes(s)), P1 = id => zplayer(id, sc, T.wk);
      const st = slots.map((s, i) => [T.starters[i] && T.starters[i] !== "0" ? P1(T.starters[i]) : null, s]), used = new Set(T.starters), rest = T.all.filter(i => !used.has(i)), hold = new Set([...T.ir, ...T.taxi]);
      const by = (a, b) => (b.pts ?? -1) - (a.pts ?? -1), bench = rest.filter(i => !hold.has(i)).map(P1).sort(by), sum = a => a.reduce((x, p) => x + (p?.pts || 0), 0), mine = st.map(x => x[0]), n = mine.filter(p => p?.pts != null).length;
      const op = T.opp && T.opp.starters.filter(i => i !== "0").map(P1), on = op?.filter(p => p.pts != null).length;
      const more = [["yds_allow", "yards allowed"], ["bonus_rush_rec", "combined yardage bonuses"], ["_40p", "long plays"], ["_50p", "long plays"], ["idp_", "individual defenders"]].filter(([k]) => Object.keys(sc).some(x => x.includes(k) && !x.startsWith("fg") && +sc[x])).map(x => x[1]).filter((x, i, a) => a.indexOf(x) === i);
      const block = (t, xs) => xs.length ? `<h3>${t}</h3>${xs.join("")}` : "";
      h += `<div class="zt"><div><h2>${esc(T.name)}</h2><p>${esc(lg.name)}, ${T.wk[0] === "3" ? "Playoffs " : ""}Week ${T.wk.split("-")[1]}</p></div><div class="zb"><b>${sum(mine).toFixed(1)}</b><small>Implied Points</small><small>${n} of ${slots.length} starters priced</small></div></div>
      ${op ? `<p class="zv">Opponent: <b>${esc(T.opp.name)}</b> ${sum(op).toFixed(1)} implied, ${on} of ${slots.length} starters priced</p>` : ""}
      <div class="zc">${block("Starters", st.map(([p, s]) => zrow(p, s, T.pts)))}${block("Bench", bench.map(p => zrow(p, "BN", T.pts)))}${block("Injured Reserve", T.ir.filter(i => !used.has(i)).map(i => zrow(P1(i), "IR", T.pts)))}${block("Taxi Squad", T.taxi.map(i => zrow(P1(i), "TX", T.pts)))}</div>
      <p class="lede">Scored with this league’s own settings. Numbers marked ~ are estimated from the player’s other odds or recent average because Kalshi has no price for them. Fumbles and two-point conversions are left out${more.length ? `, and so are this league’s points for ${andList(more)}` : ""}. Predictions freeze at kickoff.</p>`;
    } else if (!Z.leagues && !Z.busy) h += `<p class="lede">Enter your Sleeper username to see what Kalshi’s prices imply for everyone on your team: yards, catches, touchdowns and fantasy points under your league’s scoring. No password is needed. Your username goes only to Sleeper and is remembered on this device.</p>`;
    box.innerHTML = h; if (foc) $("#zname").focus();
  };
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>Implied Fantasy Points</h1>${sub("nfl", 3)}</div><div class="board zz" id="zz"></div></div>`;
  scrollTo0(".sub", "[aria-current]"); redraw(); if (Z.name && !Z.leagues && !Z.busy && !Z.err) zuser(Z.name);
}
app.addEventListener("submit", e => { if (e.target.id === "zform") { e.preventDefault(); zuser($("#zname").value); } });
app.addEventListener("change", e => { if (e.target.id === "zlg" && e.target.value) zteam(e.target.value); });

/* ------------------------------------------------ props page */
function propsPage(lg, cat) {
  const cats = Object.keys(CATS[lg]); cat = cats.includes(cat) ? cat : cats.find(c => P.some(p => p.lg === lg && CATS[lg][c].includes(p.s))) || cats[0];
  const gs = [...new Set(P.filter(p => p.lg === lg).map(p => p.gid))].map(i => G[i]).filter(Boolean).sort((a, b) => a.utc < b.utc ? -1 : 1);
  for (const i of picked) if (!gs.some(g => g.id === i)) picked.delete(i);
  const when = g => `${g.day === today() ? "Today" : dayName(g.day, { weekday: "short" })} ${clock(g)}`, slots = {};
  for (const g of gs) if (!g.tbd) (slots[g.utc] ??= []).push(g);
  const shared = Object.values(slots).filter(x => x.length > 1);
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>${lname(lg)} Player Props</h1>${sub(lg, 1)}</div><div class="board">
  <nav class="pills scroll" aria-label="Prop type">${cats.map(c => `<a href="#${lg}-props-${c}"${c === cat ? ' aria-current="page"' : ""}>${catName(c)}</a>`).join("")}</nav>
  <div class="gchips scroll" role="group" aria-label="Choose one or more games"><button class="all" data-game="">All Games<small></small></button>${gs.map(g => `<button data-game="${g.id}">${logo(lg, g.away, 20)}<span>${esc(g.away.ab)}</span><time>${when(g).replace(" ", "<br>")}</time>${logo(lg, g.home, 20)}<span>${esc(g.home.ab)}</span></button>`).join("")}</div>
  <div class="slots scroll" role="group" aria-label="Choose games by start time"><span>Start Time</span>${shared.map(x => `<button data-slot="${x.map(g => g.id).join(" ")}">${when(x[0])}<small>${x.length} games</small></button>`).join("")}<button id="custom" aria-haspopup="dialog">Custom<small></small></button></div>
  <div id="bd"></div></div></div>`;
  const isSlot = ids => ids.length === picked.size && ids.every(i => picked.has(i));      // one start time at a time: lit only when it is exactly what is picked
  redraw = () => {
    document.querySelectorAll("[data-game]").forEach(b => b.setAttribute("aria-pressed", b.dataset.game ? picked.has(b.dataset.game) : !picked.size));
    document.querySelectorAll("[data-slot]").forEach(b => b.setAttribute("aria-pressed", isSlot(b.dataset.slot.split(" "))));
    const own = picked.size > 0 && !shared.some(x => isSlot(x.map(g => g.id)));      // any other mix of games is a custom pick
    $("#custom").setAttribute("aria-pressed", own); $("#custom small").textContent = own ? `${picked.size} ${picked.size === 1 ? "game" : "games"}` : "";
    $(".gchips .all small").textContent = picked.size ? `${picked.size} of ${gs.length} picked` : `${gs.length} listed`;
    $("#bd").innerHTML = board(lg, cat, picked, true);
  };
  redraw();
}
let redraw = () => {};
/* the Custom window: every listed game under its start time, tick any mix. It sits outside the page so a refresh does not close it. */
const pop = document.createElement("dialog"); pop.id = "pop"; pop.className = "board"; pop.setAttribute("aria-labelledby", "poph"); document.body.append(pop);
function pickGames() {
  const lg = location.hash.slice(1).split("-")[0], gs = [...new Set(P.filter(p => p.lg === lg).map(p => p.gid))].map(i => G[i]).filter(Boolean).sort((a, b) => a.utc < b.utc ? -1 : 1), by = {};
  for (const g of gs) (by[`${g.day === today() ? "Today" : dayName(g.day, { weekday: "long" })}, ${clock(g)}`] ??= []).push(g);
  pop.innerHTML = `<div class="ph"><h2 id="poph">Choose Games</h2><button data-pop="done" aria-label="Close">×</button></div><div class="pb">${Object.entries(by).map(([t, x]) => `<fieldset><legend class="vh">${t}</legend><label class="pt"><input type="checkbox" data-all><b>${t}</b><small>${x.length} ${x.length === 1 ? "game" : "games"}</small></label>${x.map(g => `<label><input type="checkbox" value="${g.id}">${logo(lg, g.away, 24)}<span>${esc(g.away.name)}</span><i>at</i>${logo(lg, g.home, 24)}<span>${esc(g.home.name)}</span></label>`).join("")}</fieldset>`).join("")}</div><div class="pf"><button class="tog" data-pop="clear">Clear</button><button class="go" data-pop="done"></button></div>`;
  popSync(); pop.showModal();
}
function popSync() {
  for (const f of pop.querySelectorAll("fieldset")) { const c = [...f.querySelectorAll("[value]")], all = f.querySelector("[data-all]"); c.forEach(x => x.checked = picked.has(x.value)); const n = c.filter(x => x.checked).length; all.checked = n === c.length; all.indeterminate = n > 0 && n < c.length; }
  const n = picked.size; pop.querySelector(".go").textContent = n ? `Show ${n} ${n === 1 ? "Game" : "Games"}` : "Show All Games"; pop.querySelector('[data-pop="clear"]').disabled = !n;
}
pop.addEventListener("change", e => { const t = e.target, ids = "all" in t.dataset ? [...t.closest("fieldset").querySelectorAll("[value]")].map(x => x.value) : [t.value]; ids.forEach(i => t.checked ? picked.add(i) : picked.delete(i)); popSync(); redraw(); });
pop.addEventListener("click", e => { const a = e.target.closest("[data-pop]")?.dataset.pop; if (a === "clear") { picked.clear(); popSync(); redraw(); } else if (a === "done" || e.target === pop) pop.close(); });
pop.addEventListener("close", () => $("#custom")?.focus({ preventScroll: true })); addEventListener("hashchange", () => pop.open && pop.close());

/* ------------------------------------------------ nba starting lineups */
let posted = {};                                   // starters this browser has seen posted since data.js was built: game -> side -> ids
const fiveOf = (g, s) => { const x = D.lineups?.[g.id]?.[s], p = posted[g.id]?.[s]; return x?.c || !p ? x : { p: x && p.every(i => x.p.includes(i)) ? x.p : p, c: 1, log: x?.log || [] }; };
const initial = n => { const a = n.split(" "); return a.length > 1 && n.length - a[0].length > 12 ? a.slice(1).join(" ") : a.length > 1 ? a[0][0] + ". " + a.slice(1).join(" ") : n; };
function lineupTeam(g, s) {
  const x = fiveOf(g, s), t = g[s]; if (!x) return `<div class="lu"><h3>${logo("nba", t, 24)} ${esc(t.ab)}</h3><p class="lo">No lineup yet.</p></div>`;
  const P = D.nba.players, pre = g.state === "pre", tag = p => !pre || x.c || !p.inj ? "" : p.inj[1] === "Out" ? ' <small class="inj">Exp. back</small>' : inj(p, 1), last = a => esc(andList(a.map(i => surname(person(i)?.n || "")).filter(Boolean)));
  const mins = p => { const m = p.g.filter(r => r[1] === t.ab && D.nba.games[r[0]][0] === D.nba.season).map(r => r[2]); return m.length ? avg(m) : 0; };
  const hurt = pre ? Object.entries(P).filter(([i, p]) => p.t === t.ab && p.inj && !x.p.includes(i) && mins(p) >= 15) : [], out = hurt.filter(([, p]) => isOut(p, g) || p.inj[1] === "Doubtful").map(z => z[0]), q = hurt.map(z => z[0]).filter(i => !out.includes(i));
  const c = pre && x.log?.find(l => Date.now() - new Date(l[0]) < 864e5);
  return `<div class="lu"><h3>${logo("nba", t, 24)} ${esc(t.ab)}<small class="${x.c ? "ok" : ""}">${x.c ? "Confirmed" : "Projected"}</small></h3>${x.p.map((i, k) => { const p = P[i]; return p ? `<a href="#player-${i}"><b>${POSL.nba[k]}</b>${head(i, 34)}<span>${esc(initial(p.n))}${tag(p)}</span></a>` : ""; }).join("")}
  ${c ? `<p class="lc"><b>${ago(c[0])}:</b> ${last(c[1])} in for ${last(c[2])}</p>` : ""}${out.length ? `<p class="lo"><b>Out:</b> ${last(out)}</p>` : ""}${q.length ? `<p class="lo"><b>Day to Day:</b> ${last(q)}</p>` : ""}</div>`;
}
const lineupBox = g => `<div class="lus">${lineupTeam(g, "away")}${lineupTeam(g, "home")}</div>`;
const hasLineup = g => g.lg === "nba" && (fiveOf(g, "away") || fiveOf(g, "home"));
function lineupsPage() {
  const T = today(), gs = D.games.filter(g => g.day >= T && hasLineup(g)), days = [...new Set(gs.map(g => g.day))].sort(), rank = { pre: 0, in: 1, post: 2 };
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>NBA Lineups</h1>${sub("nba", 4)}</div><p class="lede">Projected until teams post their starters, about 30 minutes before tip-off.</p>${days.map(d => `<h2 class="ld">${d === T ? "Today" : dayName(d, { weekday: "long", month: "short", day: "numeric" })}</h2><div class="lg3">${gs.filter(g => g.day === d).sort((a, b) => rank[a.state] - rank[b.state] || a.utc.localeCompare(b.utc)).map(g => `<section class="board"><a class="lh" href="#game-${g.id}"><b>${esc(g.away.short || g.away.name)} at ${esc(g.home.short || g.home.name)}</b><span>${g.state === "pre" ? clock(g) : `${esc(g.status)}, ${esc(g.away.score)}–${esc(g.home.score)}`}</span></a>${lineupBox(g)}</section>`).join("")}</div>`).join("") || `<p class="empty">No NBA games today or tomorrow.</p>`}</div>`;
}

/* ------------------------------------------------ game page */
let gcat = "";
function gamePage(id) {
  const g = G[id]; if (!g) return missing("That game is no longer on the board.");
  const l = lines(g), pr = prob(g), done = g.state !== "pre", dk = g.dk, cats = g.lg in CATS ? Object.keys(CATS[g.lg]).filter(c => P.some(p => p.gid === id && CATS[g.lg][c].includes(p.s))) : [];
  const tm = s => `<div>${logo(g.lg, g[s], 100)}<h2>${g[s].rank ? g[s].rank + " " : ""}${esc(g[s].full)}</h2><small>${esc(g[s].rec)}</small></div>`;
  const dsp = i => dk?.spread == null ? "–" : sgn(i ? dk.spread : -dk.spread);
  const trs = ["away", "home"].map((s, i) => `<tr><td>${esc(g[s].ab)}</td><td>${money(l.ml[i])}</td><td>${dk ? am(dk.ml[i]) : "–"}</td><td>${l.sp ? `${sgn(l.sp[i][0])} <span style="color:var(--mute)">${money(l.sp[i][1])}</span>` : "–"}</td><td>${dsp(i)}</td><td>${l.tot ? `${i ? "U" : "O"} ${l.tot[i][0]} <span style="color:var(--mute)">${money(l.tot[i][1])}</span>` : "–"}</td><td>${dk?.total ? (i ? "U " : "O ") + dk.total : "–"}</td>${l.team ? `<td>${l.team[i] ? `O ${l.team[i][1]} <span style="color:var(--mute)">${money(l.team[i][4])}</span>` : "–"}</td>` : ""}</tr>`).join("");
  const sr = near(g.k?.spread, 2), tr = near(g.k?.total, 1);
  const spread = [...(g.k?.spread || [])].sort((a, b) => a[0] === b[0] ? (a[0] === "away" ? b[1] - a[1] : a[1] - b[1]) : a[0] === "away" ? -1 : 1);
  app.innerHTML = `<section class="hero" style="--ca:#${esc(g.away.color)};--ch:#${esc(g.home.color)}"><div class="wrap"><a class="back" href="#${g.lg}">‹ ${lname(g.lg)} Schedule</a>
  <div class="vs">${tm("away")}<div class="mid">${done ? `<strong class="sc">${esc(g.away.score)} – ${esc(g.home.score)}</strong>${esc(g.status)}` : `<strong>${clock(g)}</strong>${longDay(g.day)}`}<br>${esc(g.tv)}${g.venue ? `<br>${esc(g.venue)}` : ""}${g.note ? `<br>${esc(g.note)}` : ""}</div>${tm("home")}</div>
  ${pr != null && g.state !== "post" ? `<div class="prob"><p><span>${Math.round(pr)}%</span><span>${100 - Math.round(pr)}%</span></p><div><i style="width:${pr}%;background:#${esc(g.away.color)}"></i><i style="width:${100 - pr}%;background:#${esc(g.home.color)}"></i></div><small>Kalshi chance to win, from ${Math.round(g.k.ml[0][4] + g.k.ml[1][4]).toLocaleString("en-US")} contracts traded</small></div>` : ""}</div></section>
  <div class="wrap">
  <section class="sect"><h2>Game Odds</h2>${g.k || dk ? `<div class="scroll"><table><thead><tr><th></th><th>Win, Kalshi</th><th>${esc(dk?.book || "Book")}</th><th>Spread, Kalshi</th><th>${esc(dk?.book || "Book")}</th><th>Total, Kalshi</th><th>${esc(dk?.book || "Book")}</th>${l.team ? "<th>Team Total, Kalshi</th>" : ""}</tr></thead><tbody>${trs}</tbody></table></div>${l.team?.some(Boolean) ? `<p class="tts">Team totals on Kalshi: ${["away", "home"].map((x, i) => l.team[i] ? `<b>${esc(g[x].ab)} ${l.team[i][1]}</b>` : "").filter(Boolean).join(", ")}</p>` : ""}` : `<p class="empty">No odds are posted for this game yet.</p>`}</section>
  ${wpanel(g)}
  ${hasLineup(g) ? `<section class="sect"><h2>Starting Lineups</h2><div class="board">${lineupBox(g)}</div></section>` : ""}
  ${gameNews(g)}
  ${cats.length ? `<section class="sect"><h2>Player Props</h2><div class="board"><nav class="pills scroll" aria-label="Prop type">${cats.map(c => `<button data-cat="${c}">${catName(c)}</button>`).join("")}</nav><div id="bd"></div></div></section>` : g.lg in CATS && g.state === "pre" ? `<section class="sect"><h2>Player Props</h2><p class="empty" style="padding:0">Kalshi has not listed player markets for this game yet. They usually appear closer to the start.</p></section>` : ""}
  ${sr || tr || l.team ? `<section class="sect"><h2>Every ${l.team ? "Spread, Total and Team Total" : "Spread and Total"} on Kalshi</h2><div class="mk${l.team ? " two" : ""}">${spread.length ? `<div class="lad"><table><thead><tr><th>Spread</th><th>Buy</th><th>Last</th><th>Volume</th></tr></thead><tbody>${spread.map(r => `<tr class="${r === sr ? "on" : ""}"><td>${esc(g[r[0]].ab)} −${r[1]}</td><td>${money(r[4])}</td><td>${money(r[5])}</td><td>${r[6].toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>` : ""}${g.k.total ? `<div class="lad"><table><thead><tr><th>Total</th><th>Over</th><th>Under</th><th>Volume</th></tr></thead><tbody>${g.k.total.map(r => `<tr class="${r === tr ? "on" : ""}"><td>${r[0]}</td><td>${money(r[3])}</td><td>${money(noAsk(r.slice(1)))}</td><td>${r[5].toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>` : ""}${l.team ? ["away", "home"].map((x, i) => { const rs = g.k.team.filter(r => r[0] === x); return rs.length ? `<div class="lad"><table><thead><tr><th>${esc(g[x].name)} Points</th><th>Over</th><th>Under</th><th>Volume</th></tr></thead><tbody>${rs.map(r => `<tr class="${r === l.team[i] ? "on" : ""}"><td>${r[1]}</td><td>${money(r[4])}</td><td>${money(noAsk(r.slice(2)))}</td><td>${r[6].toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>` : ""; }).join("") : ""}</div></section>` : ""}</div>`;
  redraw = () => { if (!cats.length) return; const c = cats.includes(gcat) ? gcat : cats[0]; document.querySelectorAll("[data-cat]").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === c)); $("#bd").innerHTML = board(g.lg, c, id, true); };
  redraw(); newsShow();
}

/* ------------------------------------------------ player page */
const F0 = () => ({ w: "s", venue: "", role: "", res: "", tot: "", def: "", when: "", mates: {}, opp: "", rush_att: "", tgt: "", pass_att: "", snap: "", min: "", fga: "", fg3a: "", fta: "" });
let F = F0(), Fp = "", K = null, gctx = {};
const NFLF = {
  venue: ["Venue", { home: ["Home", r => r.home], away: ["Away", r => r.away] }],
  role: ["Role", { fav: ["Favorite", r => r.spread < 0], dog: ["Underdog", r => r.spread > 0], fav7: ["Favored by 7+", r => r.spread != null && r.spread <= -7], close: ["Spread within 3", r => r.spread != null && Math.abs(r.spread) <= 3], dog7: ["Underdog by 7+", r => r.spread >= 7] }],
  res: ["Result", { w: ["Won", r => r.pf > r.pa], l: ["Lost", r => r.pf < r.pa] }],
  tot: ["Game total", { hi: ["47 or higher", r => r.total >= 47], lo: ["Under 42", r => r.total != null && r.total < 42], md: ["42 to 46.5", r => r.total >= 42 && r.total < 47] }],
  def: ["Opponent defense", { soft: ["Bottom 10", r => r.dr >= 23], tough: ["Top 10", r => r.dr <= 10] }],
  when: ["Setting", { prime: ["Night games", r => r.prime], dome: ["Indoors", r => r.roof === "dome" || r.roof === "closed"], out: ["Outdoors", r => r.roof === "outdoors" || r.roof === "open"], div: ["Division games", r => r.div], short: ["Short rest", r => r.rest != null && r.rest <= 5], long: ["Extra rest", r => r.rest >= 9], post: ["Playoffs", r => r.type !== "REG"] }]
};
const NBAF = { ...NFLF,
  tot: ["Game total", { hi: ["235 or higher", r => r.total >= 235], md: ["225 to 234.5", r => r.total >= 225 && r.total < 235], lo: ["Under 225", r => r.total != null && r.total < 225] }],
  def: ["Opponent defense", { soft: ["Bottom 10", r => r.dr >= 21], tough: ["Top 10", r => r.dr <= 10] }],
  when: ["Setting", { b2b: ["Back-to-back", r => r.rest === 1], one: ["One day off", r => r.rest === 2], long: ["Two or more days off", r => r.rest >= 3], start: ["Started", r => r.st], bench: ["Off the bench", r => !r.st], post: ["Playoffs", r => r.type !== "REG"] }]
};
const FILTERS = { nfl: NFLF, nba: NBAF };
const MINS = { min: "Minutes, at least", fga: "Shots taken, at least", fg3a: "Threes taken, at least", fta: "Free throws, at least", rush_att: "Carries, at least", tgt: "Targets, at least", pass_att: "Pass attempts, at least", snap: "Snap share %, at least" };
/* Teammates. "Team" is always today's roster, so a player who is traded stops being a teammate, and stops counting as ruled out, at the next refresh. */
let played = {};
// game -> team they played it for. A quarterback counts only with half the snaps or more: one who left early, or took a few snaps, was not that game's quarterback.
const gamesOf = (lg, id) => played[id] ??= (() => {
  const { players, cols } = D[lg], p = players[id], sn = cols.indexOf("snap") + 2, at = cols.indexOf("pass_att") + 2;
  return new Map((lg === "nfl" && p.p === "QB" ? p.g.filter(x => x[sn] == null ? x[at] >= 15 : x[sn] >= 50) : p.g).map(x => [x[0], x[1]]));
})();
function qbsOf(pid) {     // this season's quarterbacks on a runner's or receiver's team, most games together first: [id, games without]
  const pl = person(pid); if (lgOf(pid) !== "nfl" || pl.p === "QB") return [];
  const all = gameLog(pid), n = (i, m) => withMates(all, pl, { [i]: m }).length;
  return Object.entries(D.nfl.players).filter(([, x]) => x.p === "QB" && x.g.some(r => r[1] === pl.t && D.nfl.games[r[0]][0] === D.nfl.season))
    .map(([i]) => [i, n(i, "without"), n(i, "with")]).filter(x => x[1] && x[2] >= 2).sort((a, b) => b[2] - a[2]);
}
function setMate(i, m) {      // m "" removes. With under 5 such games this season, look at every season, and go back when the filter comes off
  const t = { ...F.mates }; if (m) t[i] = m; else delete t[i];
  if (F.wide) { F.w = "s"; F.wide = false; }
  F.mates = t; if (lgOf(gctx.pid) === "nfl" && F.w === "s" && Object.keys(t).length && filtered(gctx.pid, "td", F).length < 5) { F.w = "all"; F.wide = true; }
  syncF(); redraw();
}
function withMates(rows, pl, mates) {
  const ids = Object.keys(mates || {}); if (!ids.length || !rows.length) return rows;
  // seasons before a teammate first played here say nothing about life without him
  const from = ids.map(i => { const { players, games } = D[rows[0].lg], q = players[i].g.find(z => z[1] === pl.t); return q ? games[q[0]][0] : 0; });
  return rows.filter(x => x.team === pl.t && from.every(y => x.season >= y) && ids.every(i => (gamesOf(x.lg, i).get(x.gi) === x.team) === (mates[i] === "with")));
}
const isOut = (pl, g) => !!pl.inj && pl.inj[0] == null && pl.inj[1] === "Out" && !(g && pl.inj[3] && pl.inj[3] <= g.et);      // expected back by game day = not ruled out
let outs = {};
function ruledOut(lg, pl, g) {     // regulars on this roster who will miss this game, most minutes first
  if (lg !== "nba" || !g) return [];
  return outs[pl.t + g.id] ??= Object.entries(D.nba.players).filter(([, x]) => x.t === pl.t && isOut(x, g)).map(([i, x]) => { const m = x.g.filter(q => q[1] === pl.t).map(q => q[2]); return [i, avg(m) || 0, m.length]; })
    .filter(x => x[1] >= 15 && x[2]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function outFilter(pid, g, min = 5) {     // leave out as many of them as possible while keeping enough games to mean something
  const lg = lgOf(pid), pl = person(pid), use = {}, skip = [], rows = gameLog(pid), base = rows.filter(r => r.team === pl.t);
  for (const i of ruledOut(lg, pl, g)) { if (i === pid || !base.some(r => gamesOf(lg, i).get(r.gi) === r.team)) continue; const t = { ...use, [i]: "without" }; if (withMates(rows, pl, t).length >= min) use[i] = "without"; else skip.push(i); }
  return { use, skip };
}
// How a player's own workload changes in the games these teammates missed. Same seasons on both sides, this season alone once it has 5 such games.
const ROLE = [["min", "Minutes", 2], ["fga", "Shots", 1.5], ["fg3a", "Threes Taken", 1], ["fta", "Free Throws Taken", 1]];
function roleChange(pid, mates) {
  const ids = Object.keys(mates).filter(i => mates[i] === "without"), pl = person(pid); if (!ids.length) return null;
  const all = gameLog(pid).filter(r => r.team === pl.t), miss = withMates(all, pl, Object.fromEntries(ids.map(i => [i, "without"]))), y = D.nba.season, now = miss.filter(r => r.season === y).length >= 5;
  const { players, games } = D.nba, from = Math.max(now ? y : 0, ...ids.map(i => { const q = players[i].g.find(z => z[1] === pl.t); return q ? games[q[0]][0] : 0; })), w = new Set(miss);
  return { ids, now, out: miss.filter(r => r.season >= from), rest: all.filter(r => r.season >= from && !w.has(r)) };
}
function roleHTML(pid, stat, mates) {
  const x = roleChange(pid, mates); if (!x) return "";
  const nm = x.ids.map(i => esc(surname(person(i).n))), list = nm.length > 2 ? nm.slice(0, -1).join(", ") + " and " + nm.at(-1) : nm.join(" and "), head = `<h2>Role Without ${list}</h2>`, a = x.out, b = x.rest;
  if (a.length < 3 || b.length < 3) return `${head}<p class="lede">Not enough games to compare: ${a.length} without ${nm.length > 1 ? "them" : esc(nm[0])} and ${b.length} others.</p>`;
  const m = (r, s) => avg(r.map(q => q[s])), p36 = r => { const t = r.reduce((q, z) => q + z.min, 0); return t ? r.reduce((q, z) => q + z[stat], 0) / t * 36 : 0; }, sum = S[stat][0];
  const rows = [...ROLE.map(([s, t, cut]) => [t, m(b, s), m(a, s), cut]), [sum, m(b, stat), m(a, stat), Math.max(.3, m(b, stat) * .1)], [`${sum} per 36 Minutes`, p36(b), p36(a), Math.max(.3, p36(b) * .1)]];
  return `${head}<p class="lede">${x.now ? "This season" : samplesFor("nba").all}: the ${a.length} games ${nm.length > 1 ? "all of them" : nm[0]} missed against the ${b.length} others.${a.length < 10 ? " That is a small sample, so treat it as a rough guide." : ""} Color marks a clear change.</p><div class="scroll"><table class="splits role"><thead><tr><th>Average</th><th>${nm.length > 1 ? "Other Games" : "With"}</th><th>Without</th><th>Change</th></tr></thead><tbody>${rows.map(([t, u, v, cut]) => { const d = Math.round(v * 10) / 10 - Math.round(u * 10) / 10; return `<tr><td>${t}</td><td>${u.toFixed(1)}</td><td>${v.toFixed(1)}</td><td class="${d >= cut ? "up" : d <= -cut ? "dn" : ""}">${d > .04 ? "+" : d < -.04 ? "−" : ""}${Math.abs(d).toFixed(1)}</td></tr>`; }).join("")}</tbody></table></div>`;
}
const surname = n => n.replace(/ (Jr\.?|Sr\.?|I+|IV|V)$/, "").split(" ").slice(1).join(" ") || n;
function filtered(pid, stat, f) {
  const lg = lgOf(pid), pl = person(pid), FL = FILTERS[lg]; let r = gameLog(pid);
  r.forEach(x => x.dr = defRank(lg, x.season, pl.p, stat, x.opp)?.[1] ?? null);
  for (const k in FL) if (f[k]) { const t = FL[k][1][f[k]][1]; r = r.filter(x => (k !== "def" || x.dr != null) && t(x)); }
  for (const k in MINS) if (f[k] !== "") r = r.filter(x => x[k] != null && x[k] >= +f[k]);
  if (f.opp) r = r.filter(x => x.opp === f.opp);
  r = withMates(r, pl, f.mates);
  return take(r, f.w);      // the sample applies last: "last 10 home games", not "home games in the last 10"
}
function playerPage(pid, sk) {
  const lg = lgOf(pid), nba = lg === "nba", pl = person(pid); if (!pl) return missing("That player is not in the current data.");
  const mk = (PBY[pid] || []).filter(p => G[p.gid]), all = gameLog(pid);
  const used = Object.keys(S).filter(s => mk.some(p => p.s === s) || (nba ? s in NBAS : s in NBAS ? false : s === "rr_yds" ? pl.p === "RB" : all.filter(r => r[s] > 0).length >= (s === "td" ? 0 : Math.max(3, all.length * .25))));
  const stat = used.find(s => slug(s) === sk) || mk[0]?.s || used[0] || "td";
  const p = mk.find(x => x.s === stat), g = p ? G[p.gid] : D.games.find(x => x.lg === lg && x.state === "pre" && (x.home.ab === pl.t || x.away.ab === pl.t));
  if (Fp !== pid) { F = F0(); F.mates = outFilter(pid, g).use; if (Object.keys(F.mates).length && take(withMates(all, pl, F.mates), "s").length < 5) F.w = "all"; Fp = pid; if (all.filter(r => r.season === D[lg].season).length < 4) F.w = "all"; K = null; }
  if (K?.s !== stat) K = { s: stat, k: p ? mainRung(p)?.[0] : stat === "td" ? 1 : Math.max(1, Math.ceil(med(all.slice(0, 16).map(r => r[stat])) || 1)) };
  const sp = g && spot(g, pl), mates = Object.entries(D[lg].players).filter(([i, x]) => i !== pid && x.g.filter(r => r[1] === pl.t).length >= 3 && (x.t === pl.t || x.g.some(r => r[1] === pl.t && D[lg].games[r[0]][0] === D[lg].season))).sort((a, b) => a[1].n.localeCompare(b[1].n));
  const mopt = f => mates.filter(([, x]) => f(x)).map(([i, x]) => `<option value="${i} ">${esc(x.n)} (${esc(x.p)})</option>`).join(""), grp = (t, h) => h ? `<optgroup label="${t}">${h}</optgroup>` : "", ro = ruledOut(lg, pl, g).filter(i => i !== pid), qbs = qbsOf(pid), isQ = x => !nba && x.p === "QB";
  const opps = [...new Set(all.map(r => r.opp))].sort(), acts = nba ? { min: 1, fga: 1, fg3a: 1, fta: 1 } : { rush_att: all.some(r => r.rush_att > 2), tgt: all.some(r => r.tgt > 1), pass_att: pl.p === "QB", snap: true };
  const sel = (id, label, o, v, any = "Any") => `<label>${label}<select id="f-${id}">${any ? `<option value="">${any}</option>` : ""}${Object.entries(o).map(([k, t]) => `<option value="${k}"${k === String(v) ? " selected" : ""}>${esc(Array.isArray(t) ? t[0] : t)}</option>`).join("")}</select></label>`;
  app.innerHTML = `<div class="pp"><div class="wrap" style="padding-top:18px"><a class="back" href="#${g ? "game-" + g.id : lg + "-props"}">‹ ${g ? `${esc(g.away.ab)} at ${esc(g.home.ab)}` : "Player Props"}</a>
  <div class="phead">${head(pid, 120)}<div><h1>${esc(pl.n)}</h1><p>${esc(pl.t)} ${esc(pl.p)}${pl.no != null ? ` #${pl.no}` : ""}${g ? `. ${sp.me === "home" ? "Home vs" : "Away at"} ${esc(sp.opp.full)}, ${g.day === today() ? "today" : dayName(g.day, { weekday: "short", month: "short", day: "numeric" })} ${clock(g)}${sp.sp != null ? `, ${sgn(sp.sp)}` : ""}${g.dk?.total ? `, total ${g.dk.total}` : ""}${(x => x ? `, ${esc(pl.t)} team total ${x[1]}` : "")(lines(g).team?.[sp.me === "home" ? 1 : 0])}` : ""}</p>${pl.inj ? `<p>${inj(pl)}</p>` : ""}</div></div>
  <nav class="pills scroll" id="stats" aria-label="Stat">${used.map(s => `<a href="#player-${pid}-${slug(s)}"${s === stat ? ' aria-current="page"' : ""}>${S[s][0]}</a>`).join("")}</nav>
  <div class="lines scroll" id="lines">${p ? p.r.map(r => `<button data-k="${r[0]}">${r[0]}+<small>${money(r[3])}</small></button>`).join("") : ""}<label>${p ? "Or any number" : "No Kalshi line. Set your own"} <input type="number" id="k" min="0" step="1" inputmode="numeric"></label></div>
  <div class="pgrid board"><div id="res"></div><aside class="filt" id="filt"><h2>Filter Games<span><button id="fopen" aria-expanded="false" aria-controls="fg">Show Filters</button><button id="clear">Clear All</button></span></h2>
  ${sp && (sp.fav != null || sp.home || sp.away) ? `<button class="tog" id="same" aria-pressed="false">Match ${nba ? "This Game" : "This Week"}<small>${[sp.home ? "Home" : sp.away ? "Away" : "", sp.fav == null ? "" : sp.fav ? "favorite" : "underdog"].filter(Boolean).join(", ")}</small></button>` : ""}
  ${qbs.length ? `<div class="qbs"><h3>Without Quarterback</h3><div>${qbs.map(([i]) => `<button data-qb="${i}" aria-pressed="false" aria-label="Without ${esc(D.nfl.players[i].n)}">${esc(D.nfl.players[i].n)}</button>`).join("")}</div></div>` : ""}
  <div class="fg" id="fg">${sel("w", "Sample", samplesFor(lg), F.w, "").replace("<label>", '<label class="full">')}${Object.entries(FILTERS[lg]).map(([k, [t, o]]) => sel(k, t, o, F[k])).join("")}
  ${Object.entries(MINS).filter(([k]) => acts[k]).map(([k, t]) => `<label>${t}<input id="f-${k}" type="number" min="0" inputmode="numeric" placeholder="Any" value="${F[k]}"></label>`).join("")}
  ${sel("opp", "Opponent", Object.fromEntries(opps.map(o => [o, o])), F.opp)}</div>
  <div class="mates"><h3>Teammates</h3>${ro.length ? `<button class="tog" id="outs" aria-pressed="false">Without Ruled-Out Teammates<small>${ro.map(i => esc(D[lg].players[i].n)).join(", ")}</small></button>` : nba && g ? `<p>No regulars on ${esc(pl.t)} are ruled out for this game.</p>` : ""}<div id="mlist"></div>
  <label>Add a Teammate<select id="mateadd"><option value="">Choose a player</option>${grp("Ruled out", mopt(x => x.t === pl.t && nba && isOut(x, g)))}${grp("Quarterbacks", mopt(isQ))}${grp("On the team", mopt(x => !isQ(x) && x.t === pl.t && !(nba && isOut(x, g))))}${grp("No longer on the team", mopt(x => !isQ(x) && x.t !== pl.t))}</select></label></div></aside></div></div></div>`;
  gctx = { pid, g }; redraw = () => playerResults(pid, pl, stat, p, g, sp); redraw(); scrollTo0("#lines", "[aria-pressed=true]"); scrollTo0("#stats", "[aria-current]");
}
/* stats whose chart also shows the chances behind them, as a gray bar behind each colored one: [column, what they are, its label] */
const CHANCES = { fg3: ["fg3a", "attempts", "Attempts", "Made"], ast: ["past", "potential", "Potential Assists", "Assists"] };
let gray = store.get("gray", {});      // which of them have "Show ..." checked; off until someone turns it on, then remembered
const chances = (r, s) => { const v = r[CHANCES[s]?.[0]]; return v == null || v < r[s] ? null : v; };      // potential assists can fall below assists; then there is no gray bar, though the average still counts the game
/* tick marks for the bar chart: whole numbers in even steps, about four to six of them, the last at or above the tallest bar */
const axis = (top, most = 5) => { const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find(s => top / s <= most) || 500; return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step); };
function playerResults(pid, pl, stat, p, g, sp) {
  const lg = lgOf(pid), nba = lg === "nba", FL = FILTERS[lg];
  const k = K.k, rows = filtered(pid, stat, F), v = rows.map(r => r[stat]), h = hitsOf(rows, stat, k), hr = rate(rows, stat, k), rung = p?.r.find(r => r[0] === k), ask = rung?.[3], e = hr != null && live(ask) ? hr - ask : null;
  document.querySelectorAll("[data-k]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.k === k)); if (document.activeElement?.id !== "k") $("#k").value = k;
  const same = $("#same"), on = sp && F.venue === (sp.home ? "home" : sp.away ? "away" : "") && F.role === (sp.fav == null ? "" : sp.fav ? "fav" : "dog"); same?.setAttribute("aria-pressed", !!on);
  const act = [...Object.keys(FL).filter(x => F[x]).map(x => [x, FL[x][1][F[x]][0] + (x === "def" ? " defenses" : "")]), ...Object.keys(MINS).filter(x => F[x] !== "").map(x => [x, MINS[x].replace(", at least", "") + ` ${F[x]}+`]), ...(F.opp ? [["opp", "vs " + F.opp]] : []), ...Object.entries(F.mates).map(([i, m]) => ["m" + i, `${m === "with" ? "With" : "Without"} ${D[lg].players[i].n}`])];
  const of = outFilter(pid, g), want = Object.keys(of.use), low = of.skip.filter(i => !(i in F.mates)), names = a => a.map(i => D[lg].players[i].n).join(" and ");
  $("#outs")?.setAttribute("aria-pressed", want.length > 0 && want.every(i => F.mates[i] === "without"));
  document.querySelectorAll("[data-qb]").forEach(b => b.setAttribute("aria-pressed", F.mates[b.dataset.qb] === "without"));
  $("#mlist").innerHTML = Object.entries(F.mates).map(([i, m]) => `<div class="mate"><span>${esc(D[lg].players[i].n)}${inj(D[lg].players[i], 1)}</span><button data-mm="${i}" aria-label="Change to ${m === "with" ? "without" : "with"} ${esc(D[lg].players[i].n)}">${m === "with" ? "With" : "Without"}</button><button data-x="m${i}" aria-label="Remove ${esc(D[lg].players[i].n)}">×</button></div>`).join("");
  const bars = rows.slice(0, 40).reverse(), can = nba && CHANCES[stat] && rows.some(r => r[CHANCES[stat][0]] != null) && CHANCES[stat], ch = gray[stat] && can, cv = r => ch ? chances(r, stat) : null, ticks = axis(Math.max(1, k, ...bars.map(r => Math.max(r[stat], cv(r) || 0))), ch ? 8 : 5), max = ticks.at(-1), bw = ($("#res").clientWidth - 78) / bars.length, lab = bw >= (ch ? 34 : 18), xl = bw >= 29.5;      // 78: room for the axis on the left and the line on the right
  const dr = g && defRank(lg, D[lg].season, pl.p, stat, sp.opp.ab);
  const split = [["Last 5", { w: "5" }], ["Last 10", { w: "10" }], ["This season", { w: "s" }], ["Home", { venue: "home" }], ["Away", { venue: "away" }], ["Favorite", { role: "fav" }], ["Underdog", { role: "dog" }], ["Wins", { res: "w" }], ["Losses", { res: "l" }], ["Top 10 defenses", { def: "tough" }], ["Bottom 10 defenses", { def: "soft" }], ...(nba ? [["Back-to-back", { when: "b2b" }], ["Two or more days off", { when: "long" }], ["30+ minutes", { min: "30" }]] : pl.p === "RB" ? [["15+ carries", { rush_att: "15" }]] : pl.p === "QB" ? [["35+ attempts", { pass_att: "35" }]] : [["7+ targets", { tgt: "7" }]])];
  // NFL: a split that cannot describe this week's game is left out. With no game, line or defense rank to go by, both sides stay.
  const fits_ = f => nba || !sp || (f.venue ? sp[f.venue] : f.role ? sp.fav == null || sp.fav === (f.role === "fav") : f.def ? !dr || NFLF.def[1][f.def][1]({ dr: dr[1] }) : true);
  const tid = [...new Set([...Object.keys(F.mates), ...want, ...low, ...qbsOf(pid).map(x => x[0])])], tm = tid.flatMap(i => [["Without " + D[lg].players[i].n, { [i]: "without" }], ["With " + D[lg].players[i].n, { [i]: "with" }]]);
  if (Object.keys(F.mates).length > 1) tm.unshift(["Your teammate filters together", F.mates]);
  const ar = dr && dvpRank(lg, pl.p, stat, sp.opp.ab);
  const lean = v => { const x = pl.p === "RB" ? -v : v; return v == null || Math.abs(x) <= 1 ? "" : x > 0 ? "h" : "ms"; };      // PROE: throwing more helps everyone but running backs
  const cells = (r, s, line) => { const n = r.length, x = rate(r, s, line); return `<td>${n ? Math.round(x) + "%" : "–"}<span class="pct"><i style="width:${x || 0}%"></i></span></td><td>${n ? `${hitsOf(r, s, line)} of ${n}` : "0"}</td><td>${n1(avg(r.map(q => q[s])))}</td>`; };
  const C = { pass_cmp: "Cmp", pass_att: "Att", pass_yds: "Pass yds", pass_td: "Pass TD", pass_int: "Int", rush_att: "Car", rush_yds: "Rush yds", rr_yds: "R+R yds", tgt: "Tgt", rec: "Rec", rec_yds: "Rec yds", td: "TD", snap: "Snap", proe: "PROE", min: "Min", pts: "Pts", reb: "Reb", ast: "Ast", fg3: "3PM", fg3a: "3PA", fgm: "FGM", fga: "FGA", fta: "FTA", stl: "Stl", blk: "Blk", pra: "PRA" };
  const cols = nba ? ["min", "pts", "reb", "ast", "pra", "fgm", "fga", "fg3", "fg3a", "fta", "stl", "blk"] : pl.p === "QB" ? ["pass_cmp", "pass_att", "pass_yds", "pass_td", "pass_int", "rush_att", "rush_yds", "td", "snap"] : pl.p === "RB" ? ["rush_att", "rush_yds", "tgt", "rec", "rec_yds", "rr_yds", "td", "snap"] : ["tgt", "rec", "rec_yds", "rush_att", "rush_yds", "td", "snap"]; if (!cols.includes(stat)) cols.unshift(stat); if (!nba) cols.splice(pl.p === "QB" ? cols.indexOf("pass_int") + 1 : cols.length, 0, "proe");
  $("#res").innerHTML = `<div class="big"><div><b>${hr == null ? "–" : Math.round(hr) + "%"}</b><small>hit ${lineText(stat, k).replace(/ [A-Z](?=[a-z])/g, m => m.toLowerCase())} in ${h} of ${rows.length} games</small></div>${rung ? `<div><b>${money(ask)}</b><small>Kalshi price</small></div><div>${edgeHTML(e)}<small>Edge, points</small></div>` : ""}<div><b>${n1(avg(v))}</b><small>Average</small></div><div><b>${n1(med(v))}</b><small>Median</small></div></div>
  ${act.length ? `<div class="act">${act.map(([x, t]) => `<button data-x="${x}" aria-label="Remove filter ${esc(t)}">${esc(t)} ×</button>`).join("")}</div>` : ""}
  ${low.length ? `<p class="lede" style="margin:0 0 14px">${esc(names(low))} ${low.length > 1 ? "are" : "is"} also ruled out, but adding ${low.length > 1 ? "them" : "that filter"} would leave fewer than 5 games, so ${low.length > 1 ? "they are" : "it is"} not applied.</p>` : ""}
  ${rows.length && can ? `<div class="lg_"><i></i><i class="m"></i>${can[3]}<label><input type="checkbox" id="gray"${ch ? " checked" : ""}>Show ${can[2]}</label>${ch ? `<span>(${avg(rows.map(r => r[ch[0]]).filter(x => x != null)).toFixed(1)} a game)</span>` : ""}</div>` : ""}${rows.length ? `<div class="chart"><div class="ax" aria-hidden="true">${ticks.map(t => `<span style="bottom:${t / max * 88}%"><b>${t}</b></span>`).join("")}</div><div class="plot">${bars.map((r, i) => `<button class="${r[stat] >= k ? "" : "m"}" data-i="${rows.indexOf(r)}" aria-label="${yr(lg, r.season)} ${when(r)} ${r.home ? "vs" : "at"} ${r.opp}: ${r[stat]}${cv(r) != null ? ` on ${cv(r)} ${ch[1]}` : ""}">${cv(r) != null ? `<u style="height:${cv(r) / max * 88}%"></u>` : ""}${lab ? ch ? `<span class="of" style="bottom:${Math.max(1.5, Math.max(r[stat], cv(r) || 0) / max * 88)}%">${r[stat]}${cv(r) != null ? "/" + cv(r) : ""}</span>` : `<span>${r[stat]}</span>` : ""}<i style="height:${Math.max(1.5, r[stat] / max * 88)}%"></i></button>`).join("")}</div><div class="pl"><div class="thr" style="bottom:${(k - .5) / max * 88}%"><span>${k - .5}</span></div></div>${xl ? `<div class="xl" aria-hidden="true">${bars.map(r => `<span>${r.home ? "" : r.neutral ? "" : "@"}${r.opp}<br>${when(r).replace("wk ", "W")}</span>`).join("")}</div>` : `<div class="xl"><span style="text-align:left;max-width:none">Oldest</span><span style="text-align:right;max-width:none">Latest${rows.length > 40 ? " 40 shown" : ""}</span></div>`}</div>` : `<p class="empty">No games match all of those filters. Remove one to widen the search.</p>`}
  ${p ? moveTag(p, true) : ""}
  ${dr ? nba ? insight(pid, pl, stat, sp.opp, dr, ar) : insightNFL(pid, pl, stat, sp.opp, dr, ar) : ""}
  ${nba ? roleHTML(pid, stat, F.mates) + ooHTML(pid, pl, stat, g) : ""}
  ${p && p.r.length > 1 ? `<h2>Every Kalshi Line</h2><div class="scroll"><table class="splits"><thead><tr><th>Line</th><th>Price</th><th>Hit rate</th><th>Hits</th><th>Edge</th></tr></thead><tbody>${p.r.map(r => { const x = rate(rows, stat, r[0]); return `<tr><td><button data-k="${r[0]}" aria-pressed="${r[0] === k}">${r[0]}+</button></td><td>${money(r[3])}</td><td>${x == null ? "–" : Math.round(x) + "%"}<span class="pct"><i style="width:${x || 0}%"></i></span></td><td>${hitsOf(rows, stat, r[0])} of ${rows.length}</td><td>${edgeHTML(x != null && live(r[3]) ? x - r[3] : null)}</td></tr>`; }).join("")}</tbody></table></div>` : ""}
  ${nba ? "" : redZoneTeam(pid, pl)}
  ${sp ? matchup(lg, pid, pl, stat, k, sp.opp) : ""}
  ${tm.length ? `<h2>With and Without Teammates</h2><p class="lede">${samplesFor(lg).all}, ${lineText(stat, k)}, games for ${esc(pl.t)} only.${nba ? "" : " Tap one to filter the chart and log."}</p><div class="scroll"><table class="splits"><thead><tr><th>Teammate</th><th>Hit rate</th><th>Hits</th><th>Average</th>${nba ? "<th>Min</th><th>Shots</th>" : ""}</tr></thead><tbody>${tm.map(([t, m]) => { const r = filtered(pid, stat, { ...F0(), w: "all", mates: m }); const [i] = Object.keys(m); return `<tr><td>${nba || m === F.mates ? esc(t) : `<button data-mt="${i}" data-w="${m[i]}">${esc(t)}</button>`}</td>${cells(r, stat, k)}${nba ? `<td>${n1(avg(r.map(q => q.min)))}</td><td>${n1(avg(r.map(q => q.fga)))}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>` : ""}
  <h2>Splits for ${lineText(stat, k)}</h2><p class="lede">${samplesFor(lg).all} unless noted${Object.keys(F.mates).length ? ", with your teammate filters applied" : ""}. Tap one to filter the chart and log.</p><div class="scroll"><table class="splits"><thead><tr><th>Split</th><th>Hit rate</th><th>Hits</th><th>Average</th></tr></thead><tbody>${split.filter(x => fits_(x[1])).map(([t, f], i) => `<tr><td><button data-split='${esc(JSON.stringify(f))}'>${t}</button></td>${cells(filtered(pid, stat, { ...F0(), w: "all", mates: F.mates, ...f }), stat, k)}</tr>`).join("")}</tbody></table></div>
  <h2>Game Log</h2><div class="scroll"><table class="log"><thead><tr><th>Game</th><th>Spread</th><th>Result</th>${cols.map(c => `<th>${C[c]}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr><td>${nba ? shortDate(r.date) + "/" + r.date.slice(2, 4) : r.season + " " + when(r)}${nba && r.type !== "REG" ? " " + r.type : ""} ${r.home ? "vs" : r.neutral ? "vs" : "at"} ${r.opp}</td><td>${r.spread == null ? "–" : sgn(r.spread)}</td><td>${r.pf > r.pa ? "W" : r.pf < r.pa ? "L" : "T"} ${r.pf}–${r.pa}</td>${cols.map(c => `<td class="${c === "proe" ? lean(r.proe) : c === stat ? r[c] >= k ? "h" : "ms" : ""}">${c === "proe" ? pct_(r[c]) : c === "snap" ? r[c] == null ? "–" : r[c] + "%" : r[c]}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  $("#res")._rows = rows; $("#res")._stat = stat;
}
const missing = t => { app.innerHTML = `<div class="wrap"><p class="empty">${t}</p><p><a href="#today" style="text-decoration:underline">Go to today’s Schedule</a></p></div>`; redraw = () => {}; };

/* ------------------------------------------------ router + events */
/* ------------------------------------------------ nba on/off court */
/* Each team's file lists every game and five-man lineup with its seconds and what each of the five did (nba_on_off in build.py), so any mix of teammates on or off the court can be added up here. */
const OOK = ["fgm", "fg3", "ftm", "fga", "fg3a", "fta", "reb", "ast", "stl", "blk", "tov"], OOW = { s: "This Season", 15: "Last 15", 5: "Last 5" }, OOMIN = 50;
const OOT = { pts: "Points", reb: "Rebounds", ast: "Assists", pra: "Pts + Reb + Ast", fg3: "Threes", fg3a: "Threes Taken", fga: "Shots", fta: "Free Throws Taken", stl: "Steals", blk: "Blocks", usg: "Usage" };
const ooFiles = {}, ooRows = {}; let OO = { pid: "", m: null, w: "s", all: false, skip: [] };
function ooTeam(t) {       // null while the file is on its way, undefined when there is none
  const h = D.nba.oo?.[t]; if (!h) return;
  const f = ooFiles[t] ??= {};
  if (f.want !== h) { f.want = h; const e = document.createElement("script"); e.src = `onoff/${t}.js?v=${h}`; e.onload = () => { f.ok = true; delete ooRows[t]; e.remove(); ooDraw(); }; e.onerror = () => { f.bad = true; e.remove(); ooDraw(); }; document.head.append(e); }
  const T = window.ONOFF?.[t]; if (!T || !f.ok) return f.bad ? undefined : null;
  return ooRows[t] ??= { g: T.g, r: T.r.map(x => ({ g: parseInt(x.slice(0, 2), 36), p: [...x.slice(2, 7)].map(c => T.p[parseInt(c, 36)]), s: parseInt(x.slice(7, 10), 36) / 10, c: [0, 1, 2, 3, 4].map(i => [...x.slice(10 + i * OOK.length, 10 + (i + 1) * OOK.length)].map(c => parseInt(c, 36))) })) };
}
function ooSum(rows, pid) {      // minutes, and everything per 36 of them; usage is the share of the team's shots, free-throw trips and turnovers while on the court
  const c = OOK.map(() => 0); let s = 0, team = 0; const use = z => z[3] + .44 * z[5] + z[10];
  for (const x of rows) { const i = x.p.indexOf(pid); s += x.s; x.c[i].forEach((v, k) => c[k] += v); for (const z of x.c) team += use(z); }
  const o = { min: s / 60 }; OOK.forEach((k, i) => o[k] = s ? c[i] / s * 2160 : 0); o.pts = 2 * o.fgm + o.fg3 + o.ftm; o.pra = o.pts + o.reb + o.ast; o.usg = team ? use(c) / team * 100 : 0; return o;
}
const ooIs = (x, m) => Object.entries(m).every(([i, v]) => x.p.includes(i) === (v === "on"));
function ooHTML(pid, pl, stat, g) {
  const T = ooTeam(pl.t), P = D.nba.players, head = `<section id="oo"><h2>On/Off Court</h2>`; if (T === undefined) return ooFiles[pl.t]?.bad ? `${head}<p class="lede">The on/off numbers did not load. Reload the page to try again.</p></section>` : "";
  if (T === null) return `${head}<p class="lede" style="min-height:560px">Loading…</p></section>`;
  const all = T.r.filter(x => x.p.includes(pid)); if (!all.length) return `${head}<p class="lede">${esc(pl.n)} has not played for ${esc(pl.t)} this season.</p></section>`;
  const gone = ruledOut("nba", pl, g).filter(i => i !== pid && T.r.some(x => x.p.includes(i)));
  if (OO.pid !== pid) { OO = { pid, m: {}, w: "s", all: false, skip: [] }; for (const i of gone) { const m = { ...OO.m, [i]: "off" }; if (ooSum(all.filter(x => ooIs(x, m)), pid).min >= OOMIN) OO.m = m; else OO.skip.push(i); } }      // start with ruled-out teammates off the court, as the game log filter does
  const base = all.filter(x => OO.w === "s" || x.g >= T.g - OO.w), a = ooSum(base.filter(x => ooIs(x, OO.m)), pid), picks = Object.entries(OO.m), b = ooSum(base.filter(x => !ooIs(x, OO.m)), pid), mins = n => `${Math.round(n).toLocaleString("en-US")} ${Math.round(n) === 1 ? "minute" : "minutes"}`, nm = i => esc(surname(P[i].n));
  const say = v => picks.filter(x => x[1] === v).map(x => nm(x[0])), side = [["off", say("off")], ["on", say("on")]].filter(x => x[1].length).map(([v, n]) => `${andList(n)} ${v}`).join(", "), skip = OO.skip.filter(i => !OO.m[i]);
  const val = (o, k) => k === "usg" ? o.usg.toFixed(1) + "%" : o[k].toFixed(1), keys = [...new Set([stat, "pts", "reb", "ast", "fg3", "fga", "fg3a", "fta", "usg"])], two = picks.length && b.min >= 1;
  const row = k => { const d = Math.round(a[k] * 10) / 10 - Math.round(b[k] * 10) / 10, cut = k === "usg" ? 2 : Math.max(.3, b[k] * .1); return `<tr class="${k === stat ? "hot" : ""}"><td>${OOT[k]}</td><td>${val(a, k)}</td>${two ? `<td>${val(b, k)}</td><td class="${d >= cut ? "up" : d <= -cut ? "dn" : ""}">${d > .04 ? "+" : d < -.04 ? "−" : ""}${Math.abs(d).toFixed(1)}</td>` : ""}</tr>`; };
  const on = {}; for (const x of base) for (const i of x.p) on[i] = (on[i] || 0) + x.s; const ids = [...new Set([...gone, ...picks.map(x => x[0]), ...Object.keys(P).filter(i => i !== pid && on[i] >= 600 && P[i].t === pl.t).sort((x, y) => on[y] - on[x])])], show = OO.all ? ids : ids.filter((i, k) => k < 8 || OO.m[i]);
  const cell = (i, v) => { const o = ooSum(base.filter(x => ooIs(x, { [i]: v })), pid); return `<td>${o.min < 1 && OO.m[i] !== v ? "–" : `<button data-oo="${i}" data-v="${v}" aria-pressed="${OO.m[i] === v}" aria-label="${esc(P[i].n)} ${v} the court: ${val(o, stat)} in ${mins(o.min)}">${o.min < 1 ? "–" : val(o, stat)}<small>${Math.round(o.min).toLocaleString("en-US")} min</small></button>`}</td>`; };
  return `${head}<div class="ctl rw_" role="group" aria-label="Games counted">${["s", 15, 5].map(k => `<button class="tog" data-ow="${k}" aria-pressed="${String(k) === String(OO.w)}">${OOW[k]}</button>`).join("")}</div>
  <p class="rzs"><b>${mins(a.min)}</b> ${side ? `with ${side}` : "with anyone"}${a.min >= 1 && a.min < 100 ? ", a small sample" : ""}${picks.length ? ` <button class="lk" data-oo="">Clear</button>` : ""}</p>${skip.length ? `<p class="lede">${andList(skip.map(nm))} ${skip.length > 1 ? "are" : "is"} also ruled out, but too few minutes would be left.</p>` : ""}
  ${a.min >= 1 ? `<div class="scroll"><table class="splits mu"><thead><tr><th>Per 36 Minutes</th><th>${picks.length ? "Selected" : "All Minutes"}</th>${two ? "<th>Others</th><th>Change</th>" : ""}</tr></thead><tbody>${keys.map(row).join("")}</tbody></table></div>` : `<p class="lede">${esc(surname(pl.n))} has not played with that group.</p>`}
  <table class="splits oot"><thead><tr><th>${OOT[stat]} per 36</th><th>Off Court</th><th>On Court</th></tr></thead><tbody>${show.map(i => `<tr><td>${esc(P[i].n)}${gone.includes(i) ? " " + inj(P[i], 1) : ""}</td>${cell(i, "off")}${cell(i, "on")}</tr>`).join("")}</tbody></table>${ids.length > show.length || OO.all ? `<button class="tog" id="ooall">${OO.all ? "Show Fewer" : "Show All Teammates"}</button>` : ""}</section>`;
}
function ooDraw() { const e = $("#oo"), r = $("#res"); if (e && gctx && lgOf(gctx.pid) === "nba") e.outerHTML = ooHTML(gctx.pid, person(gctx.pid), r._stat, gctx.g); }

/* ------------------------------------------------ nfl red zone report */
const RZ = { w: "s", sort: "n", show: 12 }, RZW = { s: "This Season", 10: "Last 10", 5: "Last 5", 3: "Last 3" };
/* Each player's chances from the 20 or closer, week by week, next to everyone's at the position on that team: carries plus targets for backs,
   targets for receivers and tight ends together. Weeks are the team's games; someone who changed teams only gets the weeks they were with each. */
function redZone(pos, team, w, pid_) {
  const back = pos === "RB", gs = D.nfl.games, P = D.nfl.players, games = {}, all = {}, mine = {};
  for (const [gi, t] of D.nfl.dvp.USE?.rows || []) if (!team || t === team) { (games[t] ??= []).push(gi); all[t + gi] = 0; }
  for (const t in games) games[t].sort((a, b) => gs[a][1] - gs[b][1]);
  const row = (pid, t) => mine[pid + " " + t] ??= { pid, t, by: {} };
  if (pid_ && games[team]) row(pid_, team);
  for (const [pid, t, gi, car, tgt, rtd, ctd, c10, t10] of D.nfl.dvp.RZ || []) {
    if (!games[t] || (P[pid].p === "RB") !== back || !(back || tgt)) continue;
    const n = back ? car + tgt : tgt; all[t + gi] += n; row(pid, t).by[gi] = { n, car, tgt, td: back ? rtd + ctd : ctd, in10: back ? c10 + t10 : t10 };
  }
  return Object.values(mine).filter(x => !pid_ || x.pid === pid_).map(({ pid, t, by }) => {
    const log = P[pid].g.filter(r => gs[r[0]][0] === D.nfl.season && gs[r[0]][2] === "REG"), here = new Set(log.filter(r => r[1] === t).map(r => r[0])), wk = g => gs[g][1], span = [...here].map(wk), moved = log.some(r => r[1] !== t);
    const weeks = games[t].filter(g => !moved || (wk(g) >= Math.min(...span) && (t === P[pid].t || wk(g) <= Math.max(...span)))).slice(w === "s" ? 0 : -w).map(g => ({ gi: g, wk: wk(g), on: here.has(g), all: all[t + g], n: 0, car: 0, tgt: 0, td: 0, in10: 0, ...by[g] }));
    const sum = k => weeks.reduce((a, x) => a + x[k], 0), n = sum("n"), tot = sum("all");
    return { pid, t, weeks, n, all: tot, td: sum("td"), in10: sum("in10"), share: tot ? n / tot * 100 : 0 };
  }).filter(x => pid_ || x.n).sort((a, b) => b.n - a.n || b.share - a.share);
}
const rzTop = xs => Math.max(4, ...xs.flatMap(x => x.weeks.map(w => w.all)));
function rzChart(x, max, big) {
  const back = D.nfl.players[x.pid].p === "RB", step = max > 10 ? 5 : max > 5 ? 2 : 1, H = big ? 86 : 78, ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step), gs = D.nfl.games, pl_ = (n, t) => `${n} ${t}${n === 1 ? "" : "s"}`;
  const tip = w => { const g = gs[w.gi], home = g[7] === x.t; return [w.on ? `${w.n} of ${w.all} (${w.all ? Math.round(w.n / w.all * 100) : 0}%)` : `Did not play, team had ${w.all}`, `Week ${w.wk}, ${home ? "vs" : "at"} ${home ? g[6] : g[7]}`, ...(w.n ? [[back ? pl_(w.car, "carry").replace("carrys", "carries") : "", pl_(w.tgt, "target"), `${w.in10} inside the 10`, w.td ? pl_(w.td, "TD") : ""].filter(Boolean).join(", ")] : [])].join("|"); };
  return `<div class="chart rzc${big ? " tall" : ""}"><div class="ax" aria-hidden="true">${ticks.map(t => `<span style="bottom:${t / max * H}%"><b>${t}</b></span>`).join("")}</div><div class="plot">${x.weeks.map(w => `<button data-rt="${esc(tip(w))}" aria-label="${esc(tip(w).replaceAll("|", ", "))}"><u style="height:${w.all / max * H}%"></u><span class="of" style="bottom:${w.all / max * H}%">${w.on ? "" : "<b>–</b>"}${w.all}</span><i class="${w.n ? rzColor(D.nfl.players[x.pid].p, w.n, w.all) : ""}" style="height:${w.n / max * H}%"></i></button>`).join("")}</div><div class="xl" aria-hidden="true"><em>Wk</em>${x.weeks.map(w => `<span>${w.wk}</span>`).join("")}</div></div>`;
}
const rzWin = () => Object.entries(RZW).sort((a, b) => (b[0] === "s") - (a[0] === "s") || b[0] - a[0]).map(([k, t]) => `<button class="tog" data-rw="${k}" aria-pressed="${k === RZ.w}">${t}</button>`).join("");
const rzSum = x => `<b>${Math.round(x.share)}%</b> ${x.n} of ${x.all}, ${x.in10} inside the 10, ${x.td} ${x.td === 1 ? "TD" : "TDs"}`;
/* Bar color by share of the week's chances. Tight ends get a smaller piece of the pie, so they have their own cutoffs. */
const rzColor = (pos, n, all) => { const p = n / all * 100; return pos === "TE" ? p <= 10 ? "r" : p < 25 ? "o" : "g" : p <= 25 ? "r" : p < 50 ? "o" : "g"; };
const RZKEY = { RB: [["r", "0–25%"], ["o", "25–50%"], ["g", "50%+"]], TE: [["r", "0–10%"], ["o", "10–25%"], ["g", "25%+"]] };
const rzKey = (ps, all) => `<div class="rk_">${ps.map((p, n) => `<div class="lg_">${ps.length > 1 ? `<b>${p}</b>` : ""}${RZKEY[p === "TE" ? "TE" : "RB"].map(([c, t]) => `<span><i class="${c}"></i>${t}</span>`).join("")}${n ? "" : `<span><i class="all"></i>${all}</span>`}</div>`).join("")}</div>`;
const norm_ = s => s.normalize("NFD").replace(/[^a-z ]/gi, "").toLowerCase().trim();
const rzPills = (on, tail = "") => `<nav class="pills scroll" aria-label="Report">${[["rb", "RB", "#nfl-redzone-rb" + tail], ["wr", "WR and TE", "#nfl-redzone-wr" + tail], ["compare", "Compare Players", cmpHash(RZ.cmp)]].map(([k, t, h]) => `<a href="${h}"${k === on ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav>`;
/* Compare up to three players, each keeping one color and marker until removed. The address holds them, so a comparison can be shared. */
RZ.cmp = ["", "", ""]; RZ.q = "";
const cmpHash = c => "#nfl-redzone-compare" + (c.some(Boolean) ? "-" + c.map(i => i || "x").join("-") : ""), CMP = ["#3987e5", "#c98500", "#d55181"];
const mark = (k, x, y, r = 5) => k === 0 ? `<circle cx="${x}" cy="${y}" r="${r}"/>` : k === 1 ? `<rect x="${x - r * .9}" y="${y - r * .9}" width="${r * 1.8}" height="${r * 1.8}"/>` : `<path d="M${x} ${y - r * 1.15}L${x + r * 1.1} ${y + r * .8}H${x - r * 1.1}Z"/>`;
const swatch = k => `<svg class="mk" viewBox="0 0 14 14" fill="${CMP[k]}" aria-hidden="true">${mark(k, 7, 7)}</svg>`;
let rzWeeks_;      // team -> the weeks it has played
function cmpWeeks(pid) {       // one entry per league week so far: played (with the player's chances), out, or bye
  const gs = D.nfl.games, pl = D.nfl.players[pid], back = pl.p === "RB"; if (rzWeeks_?.d !== D) { rzWeeks_ = { d: D, t: {} }; for (const [gi, t] of D.nfl.dvp.USE.rows) (rzWeeks_.t[t] ??= new Map()).set(gs[gi][1], gi); }
  const at = {}, by = {}; for (const r of pl.g) { const g = gs[r[0]]; if (g[0] === D.nfl.season && g[2] === "REG" && rzWeeks_.t[r[1]]?.has(g[1])) at[g[1]] = r[1]; }
  for (const [i, , gi, car, tgt, rtd, ctd, c10, t10] of D.nfl.dvp.RZ) if (i === pid) by[gs[gi][1]] = { n: back ? car + tgt : tgt, td: back ? rtd + ctd : ctd, in10: back ? c10 + t10 : t10 };
  const wks = Object.keys(at).map(Number), out = {}, end = Math.max(...Object.values(rzWeeks_.t).flatMap(m => [...m.keys()]));
  for (let w = 1; w <= end; w++) {
    const before = wks.filter(x => x <= w).pop(), t = at[w] || (before && wks.some(x => x > w) ? at[before] : before ? pl.t : wks.length ? at[wks[0]] : pl.t), m = rzWeeks_.t[t];      // missed weeks count for the team the player was with
    if (at[w]) out[w] = { s: "on", t, gi: m.get(w), n: 0, td: 0, in10: 0, ...by[w] }; else if (m?.has(w)) out[w] = { s: "out", t, gi: m.get(w) }; else if (m && w < Math.max(...m.keys())) out[w] = { s: "bye", t };
  }
  return out;
}
function cmpChart(sel, W) {
  const P = D.nfl.players, data = sel.map(([pid, k]) => ({ pid, k, w: cmpWeeks(pid) })), last = Math.max(...data.flatMap(x => Object.keys(x.w).map(Number))), from = RZ.w === "s" ? 1 : Math.max(1, last - RZ.w + 1), wks = Array.from({ length: last - from + 1 }, (_, i) => from + i);
  const max = Math.max(4, ...data.flatMap(x => wks.map(w => x.w[w]?.n || 0))), step = max > 10 ? 5 : max > 5 ? 2 : 1, H = 230, L = 30, top = 12, cw = (W - L) / wks.length, X = i => L + cw * (i + .5), Y = v => H - v / max * (H - top), nm = pid => surname(P[pid].n), rows = data.filter(x => wks.some(w => x.w[w]?.s !== "on" && x.w[w])), RH = 20, y0 = H + 24, pl_ = (n, t) => `${n} ${t}${n === 1 ? "" : "s"}`;
  const dx = k => data.length > 1 ? (data.findIndex(x => x.k === k) - (data.length - 1) / 2) * Math.min(5, cw * .2) : 0;      // side by side, so equal values do not hide each other
  const line = x => { const p = wks.map((w, i) => x.w[w]?.s === "on" ? [X(i) + dx(x.k), Y(x.w[w].n), i] : null).filter(Boolean); let d = "", gap = ""; p.forEach((a, j) => { const b = p[j - 1]; if (b && a[2] - b[2] === 1) d += `L${a[0]} ${a[1]}`; else { d += `M${a[0]} ${a[1]}`; if (b) gap += `M${b[0]} ${b[1]}L${a[0]} ${a[1]}`; } });
    return `<g style="color:${CMP[x.k]}"><path d="${gap}" class="gp"/><path d="${d}" class="ln"/><g fill="${CMP[x.k]}" class="mks">${p.map(a => mark(x.k, a[0], a[1], cw < 26 ? 4 : 5)).join("")}</g></g>`; };
  const tip = w => [`Week ${w}`, ...data.map(x => { const v = x.w[w]; if (!v) return `${nm(x.pid)}: not played yet`; const g = v.gi == null ? null : D.nfl.games[v.gi], home = g && g[7] === v.t, op = g ? ` (${home ? "vs" : "at"} ${home ? g[6] : g[7]})` : ""; return `${nm(x.pid)}${op}: ${v.s === "bye" ? "bye" : v.s === "out" ? "did not play" : v.n + (v.n ? `, ${v.in10} inside the 10${v.td ? ", " + pl_(v.td, "TD") : ""}` : "")}`; })].join("|");
  const hh = y0 + rows.length * RH + (rows.length ? 6 : 0);
  return `<div class="cmp" style="height:${hh}px"><svg viewBox="0 0 ${W} ${hh}" width="${W}" height="${hh}" aria-hidden="true">${Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map(v => `<path d="M${L - 6} ${Y(v)}H${W}" class="${v ? "gr" : "bs"}"/><text x="${L - 10}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}${wks.map((w, i) => `<text x="${X(i)}" y="${H + 17}" text-anchor="middle" class="wk">${w}</text>`).join("")}<text x="0" y="${H + 17}" class="wk">Wk</text>${data.map(line).join("")}
  ${rows.map((x, r) => { const y = y0 + RH * r + 12; return `<g fill="${CMP[x.k]}">${mark(x.k, 8, y - 1, 4.5)}</g>` + wks.map((w, i) => { const s = x.w[w]?.s, c = X(i); return s === "out" ? `<path d="M${c - 4} ${y - 5}l8 8m0 -8l-8 8" stroke="${CMP[x.k]}" stroke-width="2.2" class="x"/>` : s === "bye" ? `<path d="M${c - 4} ${y - 1}h8" stroke="#8a8a8a" stroke-width="2" class="by"/>` : ""; }).join(""); }).join("")}</svg>
  <div class="cmpcols" style="left:${L}px">${wks.map(w => `<button data-rt="${esc(tip(w))}" aria-label="${esc(tip(w).replaceAll("|", ". "))}"><u></u></button>`).join("")}</div></div>${rows.length ? `<div class="lg_ cmpk">${rows.some(x => wks.some(w => x.w[w]?.s === "out")) ? `<span><svg viewBox="0 0 12 12"><path d="M2 2l8 8m0-8l-8 8" stroke="#ddd" stroke-width="2.2"/></svg>Did Not Play</span>` : ""}${rows.some(x => wks.some(w => x.w[w]?.s === "bye")) ? `<span><svg viewBox="0 0 12 12"><path d="M2 6h8" stroke="#8a8a8a" stroke-width="2"/></svg>Bye Week</span>` : ""}</div>` : ""}`;
}
function comparePage(ids) {
  const P = D.nfl.players, can = i => P[i] && P[i].p !== "QB"; if (ids.length) RZ.cmp = [0, 1, 2].map(k => can(ids[k]) && ids.indexOf(ids[k]) === k ? ids[k] : ""); else RZ.cmp = ["", "", ""];
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>NFL Red Zone</h1>${sub("nfl", 5)}</div><div class="board dvp">${rzPills("compare")}<div id="rzadd"></div><div id="rz"></div></div></div>`;
  const total = {}; for (const [i, , , car, tgt] of D.nfl.dvp.RZ) total[i] = (total[i] || 0) + (P[i].p === "RB" ? car : 0) + tgt;
  redraw = () => {
    const sel = RZ.cmp.map((i, k) => [i, k]).filter(x => x[0]), add = $("#rzadd"), key = norm_(RZ.q), had = document.activeElement?.id === "rz-q";
    add.innerHTML = sel.length < 3 ? `<input id="rz-q" type="search" placeholder="${sel.length ? "Add another player" : "Add a player"}" aria-label="Add a player to compare" autocomplete="off" value="${esc(RZ.q)}"><div id="rz-hits"></div>` : "";
    if (sel.length < 3) { const list = Object.keys(total).filter(i => can(i) && !RZ.cmp.includes(i) && (key ? norm_(P[i].n).includes(key) : !sel.length)).sort((a, b) => total[b] - total[a]).slice(0, 6); $("#rz-hits").innerHTML = key && !list.length ? `<p class="lede">No running back, receiver or tight end with a red-zone chance matches that.</p>` : list.map(i => `<button data-cmp="${i}">${head(i, 32)}<span>${esc(P[i].n)}</span><small>${P[i].t} ${P[i].p}</small></button>`).join(""); if (had) { const q = $("#rz-q"); q.focus(); q.setSelectionRange(RZ.q.length, RZ.q.length); } }
    if (!sel.length) { $("#rz").innerHTML = ""; return; }
    const W = Math.floor($("#rz").clientWidth), chart = cmpChart(sel, W), last = Math.max(...sel.flatMap(([i]) => Object.keys(cmpWeeks(i)).map(Number)));
    const sum = i => { const w = Object.entries(cmpWeeks(i)).filter(([w, x]) => x.s === "on" && (RZ.w === "s" || w > last - RZ.w)).map(x => x[1]), n = w.reduce((a, x) => a + x.n, 0); return `${n} in ${w.length} ${w.length === 1 ? "game" : "games"}${w.length ? `, ${(n / w.length).toFixed(1)} a game` : ""}`; };
    $("#rz").innerHTML = `<div class="cmpl">${sel.map(([i, k]) => `<div>${swatch(k)}<p><a href="#player-${i}-td">${esc(P[i].n)}</a> <small>${P[i].t} ${P[i].p}</small><small class="s">${sum(i)}</small></p><button data-cmpx="${k}" aria-label="Remove ${esc(P[i].n)}">×</button></div>`).join("")}</div><div class="ctl rw_" role="group" aria-label="Weeks shown">${rzWin()}</div><p class="lede">${sel.every(([i]) => P[i].p === "RB") ? "Carries plus targets" : sel.every(([i]) => P[i].p !== "RB") ? "Targets" : "Carries plus targets for running backs, targets for the others,"} from the 20-yard line or closer.</p>${chart}`;
  };
  redraw();
}
function redZonePage(sub_, t_) {
  const back = sub_ !== "wr", team = D.nfl.teams[t_?.toUpperCase()] ? t_.toUpperCase() : "", teams = Object.entries(D.nfl.teams).sort((a, b) => a[1].localeCompare(b[1])), opt = (o, v) => o.map(([k, t]) => `<option value="${k}"${k === v ? " selected" : ""}>${esc(t)}</option>`).join(""), tail = team ? "-" + team.toLowerCase() : "";
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>NFL Red Zone</h1>${sub("nfl", 5)}</div><div class="board dvp">${rzPills(back ? "rb" : "wr", tail)}
  <div class="ctl rzctl"><select id="rz-team" aria-label="Team">${opt([["", "All Teams"], ...teams], team)}</select><select id="rz-sort" aria-label="Sort by">${opt([["n", "Opportunities"], ["share", "Share"], ["in10", "Inside the 10"], ["td", "Touchdowns"]], RZ.sort)}</select></div><div id="rz"></div></div></div>`;
  redraw = () => {
    const xs = redZone(back ? "RB" : "WR", team, RZ.w).sort((a, b) => b[RZ.sort] - a[RZ.sort] || b.n - a.n), max = rzTop(xs);
    $("#rz").innerHTML = `<div class="ctl rw_" role="group" aria-label="Games shown">${rzWin()}</div><p class="lede">${back ? "Carries plus targets" : "Targets"} from the 20-yard line or closer.</p>${rzKey(back ? ["RB"] : ["WR", "TE"], back ? "All RBs" : "All WR/TE")}${xs.length ? `<div class="lg3">${xs.slice(0, RZ.show).map(x => `<section class="rzp"><h3><a href="#player-${x.pid}-td">${esc(D.nfl.players[x.pid].n)}</a> <small>${x.t} ${D.nfl.players[x.pid].p}</small></h3><p>${rzSum(x)}</p>${rzChart(x, max)}</section>`).join("")}</div>${xs.length > RZ.show ? `<button class="tog" id="rzmore">Show More</button>` : ""}` : `<p class="empty">No red-zone chances in those games.</p>`}`;
  };
  redraw();
}
function redZoneTeam(pid, pl) {      // the same chart on a player's page
  if (pl.p === "QB" || !D.nfl.dvp.RZ) return ""; const back = pl.p === "RB", x = redZone(pl.p, pl.t, RZ.w, pid)[0]; if (!x?.weeks.length || !redZone(pl.p, pl.t, "s", pid)[0].n) return "";
  return `<section id="rzp" data-p="${pid}"><h2>Red Zone Opportunities</h2><div class="ctl rw_" role="group" aria-label="Games shown">${rzWin()}</div><p class="rzs">${rzSum(x)}</p>${rzKey([pl.p], `All ${esc(pl.t)} ${back ? "RBs" : "WR/TE"}`)}${rzChart(x, rzTop([x]), true)}<p class="lede"><a href="#nfl-redzone-${back ? "rb" : "wr"}-${pl.t.toLowerCase()}">Compare with teammates</a></p></section>`;
}

/* ------------------------------------------------ defense vs position */
const POSN = { QB: "Quarterbacks", RB: "Running Backs", WR: "Wide Receivers", TE: "Tight Ends", ALL: "All Positions", PG: "Point Guards", SG: "Shooting Guards", SF: "Small Forwards", PF: "Power Forwards", C: "Centers" };
const POSL = { nfl: ["QB", "RB", "WR", "TE"], nba: ["PG", "SG", "SF", "PF", "C"] };
const WINS = { nfl: { s: "This season", " 8": "Last 8 games", " 4": "Last 4 games" }, nba: { s: "This season", " 15": "Last 15 games", " 5": "Last 5 games" } };
const soft = lg => lg === "nba" ? 23 : 24, hard = lg => lg === "nba" ? 8 : 9, nTeams = lg => lg === "nba" ? 30 : 32;
// [label, position, stat, what it is]; a stat is a column, or [top, bottom, scale, decimals] for a rate. The last flag marks stats where more is worse for the offense.
const c_ = (t, st, tip, bad) => pos => [t, pos, st, tip, bad];
const FPX = [c_("FPTS", "fp", "Fantasy points allowed"), c_("xFPTS", "xfp", "Expected fantasy points: what an average player would score on the same chances")];
const RECV = [c_("Targets", "tgt", "Targets"), c_("Rec", "rec", "Receptions"), c_("Rec Yds", "rec_yds", "Receiving yards"), c_("Rec TD", "rec_td", "Receiving touchdowns")];
const DCOLS = {
  QB: [...FPX, c_("Pass Yds", "pass_yds", "Passing yards"), c_("Pass TD", "pass_td", "Passing touchdowns"), c_("Att", "pass_att", "Pass attempts"), c_("Cmp", "pass_cmp", "Completions"), c_("Yds/Att", ["pass_yds", "pass_att", 1, 1], "Yards per attempt"), c_("Exp Pass %", ["big_pass", "pass_att", 100, 1], "Explosive pass rate: completions of 20+ yards, out of all attempts"), c_("INT", "pass_int", "Interceptions thrown", 1), c_("Sacks", "sacks", "Sacks taken", 1), c_("Rush Yds", "rush_yds", "Quarterback rushing yards")],
  RB: [...FPX, c_("Rush Yds", "rush_yds", "Rushing yards"), c_("Carries", "rush_att", "Carries"), c_("Yds/Car", ["rush_yds", "rush_att", 1, 1], "Yards per carry"), c_("Exp Rush %", ["big_rush", "rush_att", 100, 1], "Explosive rush rate: runs of 10+ yards, out of all carries"), c_("Rush TD", "rush_td", "Rushing touchdowns"), ...RECV.slice(1, 3), c_("xTD", "xtd", "Expected touchdowns, from where the chances came"), c_("RZ Opps", "rz", "Red-zone carries and targets, from the 20 or closer")],
  WR: [...FPX, ...RECV, c_("xTD", "xtd", "Expected touchdowns, from where the chances came"), c_("RZ Tgt", "rz", "Red-zone chances, from the 20 or closer"), c_("Yds/Tgt", ["rec_yds", "tgt", 1, 1], "Yards per target"), c_("Exp Pass %", ["big_rec", "tgt", 100, 1], "Explosive pass rate: catches of 20+ yards, out of all targets")]
};
DCOLS.TE = DCOLS.WR;
const NBAC = [c_("PTS", "pts", "Points"), c_("REB", "reb", "Rebounds"), c_("AST", "ast", "Assists"), c_("3PM", "fg3", "Threes made"), c_("PRA", "pra", "Points, rebounds and assists"), c_("STL", "stl", "Steals"), c_("BLK", "blk", "Blocks"), c_("TOV", "tov", "Turnovers"), c_("FPTS", "fp", "DraftKings fantasy points")];
for (const x of ["ALL", ...POSL.nba]) DCOLS[x] = NBAC;
const SHOT = { all: ["All Shots", "Every field goal attempt"], rim: ["At Rim", "Within about 4 feet"], paint: ["Paint", "In the paint, beyond 4 feet"], mid: ["Mid-Range", "Twos outside the paint"], corner3: ["Corner 3", "Corner threes"], arc3: ["Above Break 3", "Threes above the corners"],
  dunk: ["Dunk", "Dunks"], layup: ["Layup", "Layups and finger rolls"], tip: ["Tip-In", "Tip-ins and putbacks"], floater: ["Floater", "Floaters"], hook: ["Hook", "Hook shots"], catch: ["Catch & Shoot", "Standing jump shots, mostly off the catch"], pullup: ["Pull-Up", "Pull-up and running jumpers"], stepback: ["Step-Back", "Step-back jumpers"], fade: ["Fadeaway", "Fadeaway and turnaround jumpers"], drive: ["Drives", "Any shot off a drive"], transition: ["Transition", "Any shot in transition"] };
const AREAL = ["rim", "paint", "mid", "corner3", "arc3"], TYPEL = ["dunk", "layup", "tip", "floater", "hook", "catch", "pullup", "stepback", "fade", "drive", "transition"], MINATT = 25;
const OVER = [["Pass Yds", "QB", "pass_yds", "Passing yards"], ["Pass TD", "QB", "pass_td", "Passing touchdowns"], ["RB Rush", "RB", "rush_yds", "Rushing yards to running backs"], ["RB Rec", "RB", "rec_yds", "Receiving yards to running backs"], ["WR Rec", "WR", "rec_yds", "Receiving yards to wide receivers"], ["TE Rec", "TE", "rec_yds", "Receiving yards to tight ends"], ...["QB", "RB", "WR", "TE"].map(x => [x + " FPTS", x, "fp", "Fantasy points to " + POSN[x].toLowerCase()])];
const V = { adj: true, w: "s", sc: "0.5", ...store.get("dvp2", {}), sort: 0, desc: true, open: "", att: false, beat: false };
let fits = {};
/* Opponent adjustment. Every game is read as: league average + how good that offense is + how giving that defense is. The two sides are solved together,
   NBA games are first turned into production per 48 minutes at the position (240 for the whole team), and weighted by those minutes.
   So a defense is credited for whom it held down, not just for how much. Offenses are pulled slightly to average (two games' worth) so September does not overreact. */
function fit(lg, pos, stat) {
  return fits[lg + pos + stat] ??= (() => {
    const nba = lg === "nba", base = pos === "ALL" ? 240 : 48, { cols, rows } = D[lg].dvp[pos], i = cols.indexOf(stat) + 2, gs = D[lg].games;
    const x = rows.filter(r => r[i] != null).map(r => ({ gi: r[0], off: r[1], def: gs[r[0]][6] === r[1] ? gs[r[0]][7] : gs[r[0]][6], ...(nba ? { y: r[i] / r[2] * base, w: r[2] / base, raw: r[i] } : { y: r[i], w: 1, raw: r[i] }) }));
    const sum = (a, f) => a.reduce((t, r) => t + f(r), 0), mu = sum(x, r => r.y * r.w) / (sum(x, r => r.w) || 1), by = k => { const o = {}; x.forEach(r => (o[r[k]] ??= []).push(r)); return o; }, O = by("off"), F = by("def"), off = {}, def = {};
    for (let n = 0; n < 60; n++) {
      for (const t in O) off[t] = sum(O[t], r => r.w * (r.y - mu - (def[r.def] || 0))) / (sum(O[t], r => r.w) + 2);
      for (const t in F) def[t] = sum(F[t], r => r.w * (r.y - mu - off[r.off])) / sum(F[t], r => r.w);
    }
    return { mu, off, F };
  })();
}
// average allowed over a window, as it happened (raw) and with each offense's strength taken out (adj)
function allowed(lg, pos, stat, team, w = V.w) {
  const one = s => { const f = fit(lg, pos, s), g = (f.F[team] || []).slice(w === "s" ? 0 : -w); if (!g.length) return null; const W = g.reduce((t, r) => t + r.w, 0), m = q => g.reduce((t, r) => t + r.w * q(r), 0) / W; return { raw: avg(g.map(r => r.raw)), rate: m(r => r.y), opp: m(r => f.mu + f.off[r.off]), mu: f.mu, adj: m(r => r.y - f.off[r.off]) }; };
  if (Array.isArray(stat)) { const a = one(stat[0]), b = one(stat[1]); return a && b && b.raw > 0 && b.adj > 0 ? { raw: a.raw / b.raw * stat[2], adj: (stat[0] === "oe" ? a.adj : Math.max(0, a.adj)) / b.adj * stat[2] } : null; }
  const a = one(stat), k = 1 - V.sc, rec = { fp: "rec", xfp: "xrec" }[stat];
  if (lg === "nba" || !a || !k || !rec || pos === "QB") return a;
  const c = one(rec); return c && { raw: a.raw - k * c.raw, adj: a.adj - k * c.adj };
}
const rankOf = (vals, v, bad) => 1 + vals.filter(x => bad ? x > v + 1e-9 : x < v - 1e-9).length;      // 1 = hardest on the offense
function dvpRank(lg, pos, stat, team) { if (!D[lg].dvp?.[pos]?.cols.includes(stat)) return null; const all = Object.keys(D[lg].teams).map(t => allowed(lg, pos, stat, t, "s")?.adj), v = allowed(lg, pos, stat, team, "s")?.adj; return v == null ? null : [v, rankOf(all.filter(x => x != null), v)]; }
const dnum = (v, st) => v == null ? "–" : st[0] === "oe" ? pct_(v) : Array.isArray(st) ? v.toFixed(st[3]) : /td$|int$|sacks|^stl$|^blk$/.test(st) ? v.toFixed(2) : v.toFixed(1);
const tint = (k, lg = "nfl") => k <= hard(lg) ? `background:color-mix(in srgb,var(--miss) ${Math.round(46 - k * 3)}%,transparent)` : k >= soft(lg) ? `background:color-mix(in srgb,var(--hit) ${Math.round((k - soft(lg) + 1) * 4 + 13)}%,transparent)` : "";
const tier = (k, lg = "nba") => k <= hard(lg) ? "bad" : k < soft(lg) ? "mid" : "good", rk = (k, lg = "nba") => k == null ? "" : ` <b class="rk ${tier(k, lg)}" role="img" aria-label="rank ${k} of ${nTeams(lg)}">${k}</b>`;      // the hardest matchups are red, the easiest green, the rest yellow: 8 at each end of 30 NBA teams, 9 at each end of 32 NFL teams
function dvpLog(lg, pos, cols, team) {
  const gs = D[lg].games, ids = [...new Set(cols.flatMap(c => fit(lg, c[1], [].concat(c[2])[0]).F[team] || []).map(r => r.gi))].sort((a, b) => b - a), k = 1 - V.sc;
  const val = (p, st, gi) => { const x = (fit(lg, p, st).F[team] || []).find(r => r.gi === gi); return x && [x.raw, x.y - fit(lg, p, st).mu - fit(lg, p, st).off[x.off]]; };
  const cell = ([, p, st, , bad], gi) => {
    if (Array.isArray(st)) { const a = val(p, st[0], gi), b = val(p, st[1], gi); return `<td>${a && b && b[0] ? dnum(a[0] / b[0] * st[2], st) : "–"}</td>`; }
    let v = val(p, st, gi); if (!v) return "<td>–</td>";
    const rec = { fp: "rec", xfp: "xrec" }[st]; if (lg === "nfl" && rec && k && p !== "QB") { const c = val(p, rec, gi); v = [v[0] - k * c[0], v[1] - k * c[1]]; }
    return `<td class="${(bad ? -v[1] : v[1]) > 0 ? "up" : "dn"}">${/^x|^fp/.test(st) ? v[0].toFixed(1) : n1(v[0])}</td>`;
  };
  const key = { QB: ["pass_yds"], RB: ["rush_yds", "rec_yds"], WR: ["rec_yds"], TE: ["rec_yds"] }[pos] || ["pts"], C = D[lg].cols;
  const best = (gi, off) => { let b = null; for (const [i, p] of Object.entries(D[lg].players)) if (p.p === pos || pos === "ALL") { const x = p.g.find(z => z[0] === gi && z[1] === off); if (x) { const y = key.reduce((a, q) => a + (x[C.indexOf(q) + 2] || 0), 0); if (!b || y > b[1]) b = [i, y, p.n]; } } return b ? `<a href="#player-${i_(b[0], key[0])}">${esc(b[2])}</a> ${b[1]}` : "–"; };
  const i_ = (i, st) => `${i}-${st}`;
  return `<div class="scroll"><table class="dlog"><thead><tr><th>Game</th>${pos ? `<th>${lg === "nba" ? "Top Scorer" : "Top Yardage"}</th>` : ""}${cols.map(c => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody>${ids.map(gi => { const g = gs[gi], home = g[7] === team, off = home ? g[6] : g[7]; return `<tr><td>${g[1] == null ? shortDate(g[3]) : "Wk " + g[1]} ${home ? "vs" : "at"} ${off}</td>${pos ? `<td>${best(gi, off)}</td>` : ""}${cols.map(c => cell(c, gi)).join("")}</tr>`; }).join("")}</tbody></table></div>`;
}
const shotVal = (pos, cat, t, w = V.w) => D.nba.shots?.[pos]?.[cat]?.[String(w).trim()]?.[t];      // [adjusted FG%, actual FG%, adjusted attempts, actual attempts, attempts counted]
function shotRank(pos, cat, t, w, i) { const v = shotVal(pos, cat, t, w); if (!v || v[i] == null || v[4] < MINATT) return null; return rankOf(Object.keys(D.nba.teams).map(x => shotVal(pos, cat, x, w)).filter(x => x && x[i] != null && x[4] >= MINATT).map(x => x[i]), v[i]); }
/* half court, seen from above with the rim at the top; cell(area) gives {k: rank, t: big text, s: small text} */
function court(cell, label) {
  const A = Object.fromEntries(AREAL.map(a => [a, cell(a)])), f = k => k == null ? "#262626" : k <= 8 ? `color-mix(in srgb,var(--miss) ${62 - k * 4}%,#262626)` : k >= 23 ? `color-mix(in srgb,var(--hit) ${(k - 22) * 5 + 18}%,#262626)` : "#262626";
  const t = (a, x, y, c = "middle") => `<text x="${x}" y="${y}" text-anchor="${c}"><tspan class="n">${A[a].t}</tspan><tspan x="${x}" dy="15">${A[a].s}</tspan></text>`;
  return `<svg class="court" viewBox="0 0 500 380" role="img" aria-label="${esc(label)}: ${AREAL.map(a => `${SHOT[a][0]} ${A[a].t}, ${A[a].s}`).join("; ")}">
  <rect width="500" height="380" style="fill:${f(A.arc3.k)}"/><path d="M0 0H30V140H0ZM470 0H500V140H470Z" style="fill:${f(A.corner3.k)}"/>
  <path d="M30 0V140A237 237 0 0 0 470 140V0Z" style="fill:${f(A.mid.k)}"/><rect x="170" width="160" height="190" style="fill:${f(A.paint.k)}"/><path d="M196 0V52A54 54 0 0 0 304 52V0Z" style="fill:${f(A.rim.k)}"/>
  <g class="ln_"><path d="M0 140H30M470 140H500M30 0V140A237 237 0 0 0 470 140V0M170 0V190H330V0M196 0V52A54 54 0 0 0 304 52V0"/><path d="M190 190A60 60 0 0 0 310 190M220 40H280"/><circle cx="250" cy="52" r="8"/></g>
  ${t("rim", 250, 80)}${t("paint", 250, 146)}${t("mid", 100, 130)}${t("arc3", 250, 330)}<g class="cn">${t("corner3", 38, 24, "start")}</g></svg>`;
}
function shotDetail(pos, t) {
  const rows = l => l.map(c => { const v = shotVal(pos, c, t), g = D.nba.shots[pos]?.[c]?.lg; if (!v) return ""; const k = shotRank(pos, c, t, V.w, 0), q = shotRank(pos, c, t, V.w, 2); return `<tr><td title="${esc(SHOT[c][1])}">${SHOT[c][0]}</td><td style="${k ? tint(k, "nba") : ""}">${v[0] == null ? "–" : v[0].toFixed(1) + "%"}<small>${k ?? "–"}</small></td><td>${v[1] == null ? "–" : v[1].toFixed(1) + "%"}</td><td>${g[0].toFixed(1)}%</td><td style="${q ? tint(q, "nba") : ""}">${v[2].toFixed(1)}<small>${q ?? "–"}</small></td><td>${v[3].toFixed(1)}</td><td>${g[1].toFixed(1)}</td></tr>`; }).join("");
  const T = (h, l) => `<div class="scroll"><table class="dt"><thead><tr><th>${h}</th><th>Adj. FG%</th><th>Actual</th><th>NBA</th><th>Adj. Att</th><th>Actual</th><th>NBA</th></tr></thead><tbody>${rows(l)}</tbody></table></div>`;
  return `<div class="shots"><div>${court(a => { const v = shotVal(pos, a, t), k = shotRank(pos, a, t, V.w, 0); return { k, t: v && v[0] != null ? Math.round(v[0]) + "%" : "–", s: k ? "Rank " + k : "Few shots" }; }, D.nba.teams[t] + " shooting allowed by area")}<p class="lede">Adjusted FG% allowed by area.</p></div>${T("Shot Area", ["all", ...AREAL])}</div>${T("Shot Type", TYPEL)}`;
}
function defensePage(lg, sub_, view) {
  const nba = lg === "nba", list = POSL[lg], up = sub_?.toUpperCase(), pos = list.includes(up) ? up : nba ? "ALL" : "", shots = nba && D.nba.shots && (view === "areas" || view === "types") ? view : "";
  const cols = shots ? ["all", ...(shots === "areas" ? AREAL : TYPEL)].map(c => [SHOT[c][0], pos, c, SHOT[c][1]]) : pos ? DCOLS[pos].map(f => f(pos)).filter(c => !(nba && V.beat) || D.nba.beat[pos][c[2]]) : OVER, id = lg + pos + shots;
  if (V.pos !== id) { if (!V.pos?.startsWith(lg)) V.open = ""; V.pos = id; V.sort = 0; V.desc = true; } if (V.sort >= cols.length) V.sort = 0;
  if (!Object.keys(WINS[lg]).some(k => k.trim() === String(V.w).trim())) V.w = "s";
  const opt = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}"${k.trim() === String(v).trim() ? " selected" : ""}>${t}</option>`).join(""), link = (p, v) => `#${lg}-defense${p || v ? "-" + (p || "all").toLowerCase() : ""}${v ? "-" + v : ""}`, cur = x => x ? ' aria-current="page"' : "";
  const tog = (k, t, on) => `<button class="tog" data-dv="${k}" aria-pressed="${on}">${t}</button>`, sel = `<select id="v-w" aria-label="Games counted">${opt(WINS[lg], V.w)}</select>`;
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>${lname(lg)} Defense vs Position</h1>${sub(lg, 2)}</div><div class="board dvp">
  <nav class="pills scroll" aria-label="Position"><a href="${link("", shots)}"${cur(!pos || pos === "ALL")}>${nba ? "All" : "Overview"}</a>${list.map(p => `<a href="${link(p, shots)}"${cur(p === pos)}>${p}</a>`).join("")}</nav>
  ${nba && D.nba.shots ? `<nav class="pills scroll" aria-label="What to show" style="margin-top:12px">${[["", "Stats"], ["areas", "Shot Areas"], ["types", "Shot Types"]].map(([v, t]) => `<a href="${link(pos === "ALL" ? "" : pos, v)}"${cur(v === shots)}>${t}</a>`).join("")}</nav>` : ""}
  <div class="ctl scroll">${tog("adj", nba ? "Adjusted" : "Adjusted for Opponent", V.adj && !(nba && !shots && V.beat))}${nba && !shots ? tog("raw", "Per Game", !V.adj && !V.beat) + tog("beat", "Beat Average", V.beat) : ""}${shots ? `<select id="v-att" aria-label="What to measure">${opt({ "": "FG% allowed", "1": "Attempts allowed" }, V.att ? "1" : "")}</select>` : ""}${sel}${nba ? "" : `<select id="v-sc" aria-label="Fantasy scoring">${opt({ "0.5": "Half PPR", "1.0": "PPR", "0.0": "Standard" }, V.sc)}</select>`}</div>
  <div id="dv"></div></div></div>`;
  redraw = () => {
    for (const b of document.querySelectorAll("[data-dv]")) b.setAttribute("aria-pressed", { adj: V.adj && !(nba && !shots && V.beat), raw: !V.adj && !V.beat, beat: V.beat }[b.dataset.dv]);
    const teams = Object.keys(D[lg].teams), m = V.adj ? "adj" : "raw", beat = nba && !shots && V.beat, si = V.att ? V.adj ? 2 : 3 : V.adj ? 0 : 1, w = String(V.w).trim();
    const get = (t, c) => { if (shots) { const v = shotVal(pos, c[2], t); return v && v[4] >= MINATT ? v[si] : null; } if (beat) { const v = D.nba.beat[pos][c[2]]?.[t]?.[w]; return v && v[1] >= 10 ? v[0] / v[1] * 100 : null; } return allowed(lg, c[1], c[2], t)?.[m] ?? null; };
    const show = (v, c) => shots ? V.att ? v.toFixed(1) : v.toFixed(1) + "%" : beat ? Math.round(v) + "%" : dnum(v, c[2]);
    const data = Object.fromEntries(teams.map(t => [t, cols.map(c => get(t, c))])), vals = cols.map((c, i) => teams.map(t => data[t][i]).filter(v => v != null));
    const val = t => V.sort < 0 ? null : data[t][V.sort], order = teams.sort((a, b) => V.sort < 0 ? (V.desc ? 1 : -1) * D[lg].teams[a].localeCompare(D[lg].teams[b]) : (val(a) == null) - (val(b) == null) || (V.desc ? -1 : 1) * (val(a) - val(b)));
    const th = (i, t, tip) => `<th aria-sort="${V.sort === i ? V.desc && i >= 0 ? "descending" : "ascending" : "none"}"><button data-ds="${i}" title="${esc(tip)}">${t}${V.sort === i ? (V.desc !== i < 0 ? " ↓" : " ↑") : ""}</button></th>`;
    const who = pos === "ALL" ? "all players" : pos ? POSN[pos].toLowerCase() : "", per = pos === "ALL" ? "per 48-minute game" : "per 48 minutes at the position";
    const text = !nba ? `${pos ? `What each defense allows per game to all ${who} on a team combined.` : "What each defense allows per game."} ${V.adj ? "Adjusted for the offenses faced: holding a strong offense to its average counts for more than holding a weak one." : "Actual averages, with no adjustment for who they played."}`
      : shots ? V.att ? `Shots each defense allows to ${who} ${per}. ${V.adj ? "Adjusted for how often the offenses they faced usually take that shot." : "Actual, with no adjustment for who they played."}` : `How often ${who} make each shot against each defense. ${V.adj ? "Adjusted for who took the shots: each shooter’s own accuracy on that shot against everyone else is taken into account." : "Actual percentages, with no adjustment for who took the shots."} Blank means fewer than ${MINATT} shots.`
      : beat ? `How often ${who} beat their own season average against each defense. Counts players who average 15 or more minutes. Around ${Math.round(avg(vals[0]))}% is normal for ${cols[0][0]}, since a few big games lift averages. Blank means fewer than 10 games.`
      : V.adj ? `What each defense allows to ${who} ${per}, measured against what those offenses usually produce. It rates the defense, not its schedule or how many minutes the position played.` : `What each defense actually allows to ${who} per game, all players combined, with no adjustment.`;
    const x = $("#dv .scroll")?.scrollLeft || 0;
    $("#dv").innerHTML = `<p class="lede">${text} Tap a team for ${shots ? "its shot chart" : "its games"}.</p>
    <div class="scroll"><table class="dt"><thead><tr>${th(-1, "Defense", "Sort by team")}<th>Next</th>${cols.map((c, i) => th(i, c[0], c[3])).join("")}</tr></thead><tbody>${order.map(t => {
      const T_ = Object.values(TEAMS).find(z => z.lg === lg && z.t.ab === t), nx = T_?.g.filter(g => g.state !== "post").sort((a, b) => a.utc < b.utc ? -1 : 1)[0], home = nx && nx.home.ab === t, open = V.open === t;
      const inside = () => shots ? shotDetail(pos, t) : `<p class="lede">${note(lg, pos || "RB", cols[Math.max(V.sort, 0)], t)} Actual totals below. Green means more than that offense usually gets${nba ? " for the minutes played" : ""}, red means less.</p>${dvpLog(lg, pos, cols, t)}`;
      return `<tr class="${open ? "on" : ""}"><td><button data-do="${t}" aria-expanded="${open}">${T_ ? logo(lg, T_.t, 26) : ""}<span class="fn">${esc(D[lg].teams[t])}</span><span class="sn">${t}</span></button></td><td>${nx ? `<a href="#game-${nx.id}">${home ? "vs" : "at"} ${esc(home ? nx.away.ab : nx.home.ab)}</a>` : "–"}</td>${cols.map((c, i) => { const v = data[t][i]; if (v == null) return "<td>–</td>"; const k = rankOf(vals[i], v, c[4]); return `<td style="${tint(k, lg)}">${show(v, c)}<small>${k}</small></td>`; }).join("")}</tr>${open ? `<tr class="dx"><td colspan="${cols.length + 2}"><div>${inside()}</div></td></tr>` : ""}`; }).join("")}</tbody></table></div>`;
    $("#dv .scroll").scrollLeft = x;
  };
  redraw();
}
/* NBA: the defense against this position, then the part of the stat that this player leans on and how the defense does there. Shot figures are against all players. */
const WHERE = { rim: "at the rim", paint: "in the paint away from the rim", mid: "from mid-range", corner3: "from the corners", arc3: "from above the break" };
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const limits = (k, lg = "nba") => { const T = nTeams(lg), w = k > T / 2, n = w ? T + 1 - k : k; return `${n > 1 ? "" : "the "}<b class="rk ${tier(k, lg)}">${n > 1 ? nth(n) + "-" : ""}${w ? "worst" : "best"}</b>`; };      // the last rank gives up the most, so it is the worst at limiting them
function allVs(st, team, own) {                      // whole-team totals a game in games against this team, or by this team itself, with the rank (30 = most)
  const by = {}; const c = D.nba.dvp.ALL.cols.indexOf(st) + 2, T = Object.keys(D.nba.teams), gs = D.nba.games;
  for (const x of D.nba.dvp.ALL.rows) { const g = gs[x[0]], t = own ? x[1] : g[6] === x[1] ? g[7] : g[6]; if (T.includes(t)) (by[t] ??= []).push(x[c]); }
  const v = by[team]?.length ? avg(by[team]) : null; return v == null ? null : [v, rankOf(Object.values(by).map(avg), v)];
}
function teamShare(pid, st) {                        // the player's part of the team's total, over the games they played this season
  const T = {}, c = D.nba.dvp.ALL.cols.indexOf(st) + 2; for (const x of D.nba.dvp.ALL.rows) T[x[0] + x[1]] = x[c];
  const i = D.nba.cols.indexOf(st) + 2, g = D.nba.players[pid].g.filter(x => T[x[0] + x[1]] && x[2] > 0); return g.length < 5 ? null : g.reduce((a, x) => a + x[i], 0) / g.reduce((a, x) => a + T[x[0] + x[1]], 0) * 100;
}
function insight(pid, pl, stat, opp, dr, ar) {
  const me = esc(surname(pl.n)), them = "the " + esc(opp.name), The = "The " + esc(opp.name), pos = POSN[pl.p].toLowerCase(), out = [], pc = x => Math.round(x) + "%";
  const noun = { pts: "points", reb: "rebounds", ast: "assists", fg3: "threes", pra: "combined points, rebounds and assists", stl: "steals", blk: "blocks" };
  out.push(`${The} allow ${dr[0].toFixed(1)} ${noun[stat]} a game to opposing ${pos}${rk(dr[1])}${ar ? `. Adjusted for minutes and schedule, that is ${dnum(ar[0], stat)} per 48 minutes${rk(ar[1])}` : ""}.`);
  const at = c => pl.s?.[D.nba.shotcats.indexOf(c)] || [0, 0], shot = (c, i) => shotVal("ALL", c, opp.ab, "s")?.[i], sr = c => shotRank("ALL", c, opp.ab, "s", 2);
  if (D.nba.shots && (stat === "fg3" || stat === "pts")) {
    const areas = stat === "fg3" ? ["corner3", "arc3"] : AREAL, tot = areas.reduce((a, c) => a + at(c)[0], 0), top = [...areas].sort((a, b) => at(b)[0] - at(a)[0]).filter((c, i) => !i || at(c)[0] / tot >= .2).slice(0, 2);
    if (tot >= 20) {
      out.push(...top.map((c, i) => { const [a, m] = at(c), k = sr(c);
        return `${i ? "Another" : me + " takes"} ${pc(a / tot * 100)}${i ? " come" : stat === "fg3" ? " of threes" : " of shots"} ${WHERE[c]}${k ? `, where ${them} are ${limits(k)} in the league at limiting attempts (${shot(c, 2).toFixed(1)} a game)` : ""}.${a >= 10 ? ` ${me} makes ${pc(m / a * 100)} there.` : ""}`; }));
    }
  } else if (stat === "reb" || stat === "ast") {
    const sh = teamShare(pid, stat), v = allVs(stat, opp.ab);
    if (sh != null) out.push(`${me} ${stat === "reb" ? "grabs" : "has"} ${pc(sh)} of the team’s ${noun[stat]} in games played.`);
    if (v) out.push(`Teams facing ${them} ${stat === "reb" ? "pull down" : "finish with"} ${v[0].toFixed(1)} ${noun[stat]} a game${rk(v[1])}.`);
    if (stat === "ast" && sr("catch") && sr("rim")) out.push(`On the shots passes often set up, ${them} are ${limits(sr("catch"))} in the league at limiting catch-and-shoot jumpers (${shot("catch", 2).toFixed(1)} a game) and ${limits(sr("rim"))} at limiting shots at the rim (${shot("rim", 2).toFixed(1)}).`);
  } else if (stat === "pra") {
    const g = pl.g.filter(x => D.nba.games[x[0]][0] === D.nba.season && x[2] > 0), sum = st => g.reduce((a, x) => a + x[D.nba.cols.indexOf(st) + 2], 0), parts = ["pts", "reb", "ast"].map(st => [st, sum(st)]).sort((a, b) => b[1] - a[1]), tot = parts.reduce((a, x) => a + x[1], 0);
    if (g.length >= 5 && tot) out.push(`${me} gets ${parts.map(([st, x]) => `${pc(x / tot * 100)} from ${noun[st]}`).join(", ").replace(/, ([^,]*)$/, " and $1")}. Against ${pos}, ${them} rank ${parts.map(([st]) => [noun[st], dvpRank("nba", pl.p, st, opp.ab)]).filter(x => x[1]).map(x => `${rk(x[1][1])} in ${x[0]}`).join(", ").replace(/, ([^,]*)$/, " and $1")}.`);
  } else if (stat === "stl") {
    const v = allVs("tov", opp.ab, true); if (v) out.push(`${The} turn the ball over ${v[0].toFixed(1)} times a game${rk(v[1])}, and turnovers are where steals come from.`);
  } else if (stat === "blk") {
    const v = allVs("blk", opp.ab); if (v) out.push(`Across all positions, ${them} have ${v[0].toFixed(1)} shots blocked a game${rk(v[1])}.`);
  }
  return `<div class="fact ins">${out.map(t => `<p>${t}</p>`).join("")}<p class="key">${/^(pts|fg3|ast)$/.test(stat) && D.nba.shots ? "Attempts are to all positions, adjusted for the offenses faced." : ""} <a href="#nba-defense-${pl.p.toLowerCase()}">Defense vs Position</a></p></div>`;
}
/* NFL: the same idea. Where this player's chances come from (depth of target, direction of the run, the red zone) and how well the defense limits them there. */
const DEEP = { behind: "throws behind the line", short: "short throws", mid: "intermediate throws", deep: "deep throws" };
const RUNS = { inside: "up the middle", tackle: "off tackle", end: "around the end" }, QBRUN = { scramble: "scrambles", design: "designed" };
const pct_ = v => v == null ? "–" : (v >= .05 ? "+" : v <= -.05 ? "−" : "") + Math.abs(v).toFixed(1) + "%", epa_ = v => (v >= .005 ? "+" : v <= -.005 ? "−" : "") + Math.abs(v).toFixed(2);
const surname_ = n => n.split(" ").at(-1), cap_ = t => t[0].toUpperCase() + t.slice(1);
/* Sentences come in several shapes. Which one a player gets depends only on the player and the prop, so the text reads differently from card to card but never changes on its own. */
const shapes = key => { let h = 7; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return a => a[(h = (h * 1103515245 + 12345) >>> 0, h >>> 16) % a.length]; };
/* How a defense ranks, in words: "9th-most", "fewest", "middle of the pack", "only two defenses". Colors as everywhere else: green is easy, red is hard. */
const tag_ = (k, t) => `<b class="rk ${tier(k, "nfl")}">${t}</b>`, gives_ = k => k > 16, far = k => gives_(k) ? 33 - k : k, midPack = k => far(k) > 13;
const most = (k, hi = "most", lo = "fewest") => tag_(k, `${far(k) > 1 ? nth(far(k)) + "-" : ""}${gives_(k) ? hi : lo}`);
const cap1 = t => t.replace(/>([a-z])/, (_, c) => ">" + c.toUpperCase());
const only = (k, what = "") => `${tag_(k, ["no defense", "only one defense", "only two defenses"][far(k) - 1])} allow${far(k) < 3 ? "s" : ""} ${gives_(k) ? "more" : "fewer"}${what}`;
/* Sentence shapes by name. A card does not use one twice while another is left. */
const fresh = pick => { const used = new Set(); return o => { const a = Object.keys(o).filter(k => o[k]), b = a.filter(k => !used.has(k)), k = pick(b.length ? b : a); used.add(k); return o[k]; }; };
function proeText(team, opp, run) {      // rank 32 = passes most, or runs most when the prop is a rushing one
  const P = D.nfl.dvp.PROE, k = (t, i) => { const a = Object.values(P).map(x => x[i]).filter(x => x != null), v = P[t][i]; return rk(1 + a.filter(x => run ? x > v : x < v).length, "nfl"); };
  if (P?.[team]?.[0] == null || P[opp.ab]?.[1] == null) return "";
  const us = esc(surname_(D.nfl.teams[team])), them = esc(opp.name), a = pct_(P[team][0]) + k(team, 0), b = pct_(P[opp.ab][1]) + k(opp.ab, 1);
  return `PROE: ${us} ${a}<br>${them}’ opponents ${b}`;
}
/* The field by depth and side. AREA has what each offense did in 12 cells; a name is a depth ("deep"), a side ("left") or one cell ("deep_left"). */
const inArea = (c, a) => c === a || c.startsWith(a + "_") || c.endsWith("_" + a), cellsOf = (a, k) => D.nfl.dvp.AREA.cols.filter(c => c[0] === k && inArea(c.slice(2), a));
const areaName = a => { const [d, s] = /_/.test(a) ? a.split("_") : a in DEEP ? [a] : ["", a]; return `${{ short: "short ", mid: "intermediate ", deep: "deep " }[d] || ""}throws${d === "behind" ? " behind the line" : ""}${{ left: " to the left", middle: " over the middle", right: " to the right" }[s] || ""}`; };
function areaVs(a, k, ab) {      // allowed there a game, adjusted for the offenses faced: [value, rank, league average]. k: "y" yards, "a" attempts
  const cs = cellsOf(a, k), all = fits["area" + a + k] ??= Object.fromEntries(Object.keys(D.nfl.teams).map(t => [t, cs.reduce((s, c) => s + (allowed("nfl", "AREA", c, t, "s")?.adj ?? NaN), 0)]));
  const avg_ = fits["mean" + a + k] ??= (() => { const { cols, rows } = D.nfl.dvp.AREA, I = cs.map(c => cols.indexOf(c) + 2); return rows.reduce((s, r) => s + I.reduce((t, i) => t + r[i], 0), 0) / rows.length; })();
  return Number.isNaN(all[ab]) ? null : [all[ab], rankOf(Object.values(all), all[ab]), avg_];
}
/* What sets a quarterback apart, picked in build.py (passing_charts) */
function factText(me, [m, a, v, , k, up], pick, int) {
  const N = areaName(a), goes = a === "middle" ? "go over the middle" : /^(left|right)$/.test(a) ? "go to the " + a : "are " + N, no = nth(k), one = k === 1, near = k <= 8, side = { left: "middle or right", right: "left or middle", middle: "left or right" }[a];
  if (m === "share") { const s = Math.round(v) + "%";
    return up > 0 ? one ? pick([`No quarterback leans on ${N} more: ${s} of passes`, `${s} of ${me}’s passes ${goes}, the highest share of any quarterback`, `${me} leads all quarterbacks in share of ${N}: ${s}`, `${me} goes to ${N} more than any other quarterback, on ${s} of passes`])
      : near ? pick([`${me} has the ${no}-highest share of ${N}: ${s}`, `${s} of ${me}’s passes ${goes}, ${no}-most among quarterbacks`, `Only ${["one quarterback goes", "two quarterbacks go"][k - 2] || k - 1 + " quarterbacks go"} to ${N} more often than ${me} (${s} of passes)`]) : `${me} leans on ${N}: ${s} of passes`
      : side ? pick([`${100 - Math.round(v)}% of ${me}’s passes go ${side}; the other ${s} is the ${one ? "" : no + "-"}lowest share ${a === "middle" ? "over the middle" : "to the " + a} of any quarterback`, `${me} ${one ? "uses" : "rarely uses"} the ${a === "middle" ? a : a + " side"}${one ? " less than any quarterback" : ""}: ${s} of passes${one ? "" : `, ${no}-lowest`}`])
      : one ? pick([`No quarterback uses ${N} less: ${s} of passes`, `${me} has the lowest share of ${N} of any quarterback: ${s}`]) : `${me} has the ${no}-lowest share of ${N}: ${s}`; }
  if (m === "yards") { const s = v.toFixed(1) + " yards/game";
    return up > 0 ? one ? pick([`${me} leads the NFL on ${N}: ${s}`, `Nobody gains more on ${N}: ${s} for ${me}`, `${me} gains a league-high ${s} on ${N}`]) : pick([`${me} ranks ${no} in yards on ${N}: ${s}`, `${me} gains ${s} on ${N}, ${no}-most in the NFL`, `${cap_(N)} are a big part of ${me}’s game: ${s}, ${no}-most in the NFL`])
      : pick([`${me} gains only ${s} on ${N}, ${one ? "the fewest" : no + "-fewest"} in the NFL`, `${me} gets little from ${N}: ${s}, ${one ? "the fewest" : no + "-fewest"} in the NFL`]); }
  const s = epa_(v) + " EPA/pass", q = `<b class="rk ${tier(up > 0 !== !!int ? 33 - k : k, "nfl")}">${one ? "" : no + "-"}${up > 0 ? "best" : "worst"}</b>`, on = a === "middle" ? "over the middle" : /^(left|right)$/.test(a) ? "throwing to the " + a : "on " + N;
  return near ? pick([`${me} ${up > 0 ? pick(["excels", "thrives"]) : "struggles"} ${on}: ${s}, ${q} in the NFL`, `${me} ${up > 0 ? pick(["excels", "has been at home"]) : "has had trouble"} ${on}, with the NFL’s ${q} EPA (${epa_(v)}/pass)`, `${me} has the NFL’s ${q} EPA ${on} at ${epa_(v)}/pass`]) : `${me} ranks ${q} in EPA on ${N}: ${s}`;
}
/* How a player plays (build.py, traits): [as a sentence, as a label, decimals, unit, word for the high end, word for the low end, sentence for the low end if it differs] */
const TRAIT = {
  ttt: ["holds the ball # before throwing", "Time to throw", 2, " seconds", "longest", "quickest", "gets rid of the ball in #"], adot: ["throws # downfield on average", "Average depth of target", 1, " yards", "deepest", "shortest"],
  tight: ["throws into tight coverage on # of passes", "Tight-window throws", 1, "%", "most", "fewest"], bad: ["makes a bad throw on # of passes", "Bad throws", 1, "%", "most", "fewest"],
  cpoe: ["completes # more passes than expected", "Completion rate vs expected", 1, "%", "best", "worst", "completes # fewer passes than expected"], press: ["is pressured on # of dropbacks", "Pressured", 1, "% of dropbacks", "most", "fewest"],
  scr: ["scrambles on # of dropbacks", "Scrambles", 1, "% of dropbacks", "most", "fewest"], qyac: ["gets # after the catch per completion", "Yards after catch", 1, " yards/completion", "most", "fewest"],
  sep: ["averages # of separation", "Separation", 1, " yards", "most", "least"], cush: ["lines up with # of cushion on average", "Cushion at the snap", 1, " yards", "most", "least"],
  radot: ["is targeted # downfield on average", "Average depth of target", 1, " yards", "deepest", "shortest"], air: ["has # of the team’s air yards", "Share of team air yards", 1, "%", "most", "least"], yac: ["averages # after the catch", "Yards after catch", 1, " yards/catch", "most", "fewest"],
  tlos: ["takes # to reach the line", "Time to the line", 2, " seconds", "longest", "quickest", "reaches the line in #"], box: ["faces 8+ defenders in the box on # of carries", "8+ defenders in the box", 1, "% of carries", "most", "fewest"], ryoe: ["gains # more than expected", "Yards vs expected", 1, "/carry", "best", "worst", "gains # less than expected"] };
const PLURAL = { QB: "quarterbacks", RB: "running backs", WR: "wide receivers", TE: "tight ends" };
function traitText(me, pl, [k, v, , r, up], pick) {
  const [hiSay, name, d, unit, hi, lo, loSay] = TRAIT[k], sign = /cpoe|ryoe/.test(k), num = v => (sign ? v > 0 ? "+" : "−" : "") + Math.abs(v).toFixed(d), pc = unit[0] === "%" ? "%" : "";
  const at = `${r === 1 ? "" : nth(r) + "-"}${up > 0 ? hi : lo} among ${PLURAL[pl.p]}`, low = sign ? v < 0 : up < 0;
  if (/^(ttt|r?adot|sep|cush|q?yac|tlos)$/.test(k) && pick([0, 0, 1])) return `${me}’s ${name.replace("Average", "average").replace(/^[A-Z]/, c => c.toLowerCase())} (${num(v)}${unit}) ${k === "qyac" || k === "yac" ? "ranks" : "is the"} ${at}`;
  return pick([0, 1, 0]) ? `${name}: ${num(v)}${unit}, ${at}` : `${me} ${(low && loSay || hiSay).replace("#", Math.abs(v).toFixed(d) + (k === "ryoe" ? " yards/carry" : pc || unit.replace(/\/.*/, "")))}, ${at}`;
}
/* Which points make the card. Every point has a score: how unusual the player is (standard deviations from average, less for stats that don't repeat),
   plus up to 1 for how good or bad this defense is at the same thing, times how much it matters for the prop (FIT).
   First the best point about the player, then the best about the matchup, then the best one left if it scores 1 or more. No two cover the same part of the
   field, and a second point of a kind already used loses .5. */
const FIT = { pass_yds: { adot: 1.2, qyac: 1.2, yards: 1.2 }, pass_td: { epa: 1.2, adot: 1.1, deep: 1.2 }, pass_att: { share: 1.2, press: 1.1, epa: .7, adot: .8, cpoe: .6, qyac: .5, bad: .7 }, pass_cmp: { cpoe: 1.5, bad: 1.3, adot: 1.2, tight: 1.2, share: 1.1 },
  pass_int: { bad: 2, tight: 1.6, press: 1.5, adot: 1.1, qyac: .4 }, rec_yds: { radot: 1.2, air: 1.2, yac: 1.2 }, rec: { sep: 1.2, radot: 1.1, air: .9, yac: .7 }, rush_yds: { ryoe: 1.2 }, rush_att: { ryoe: .6, tlos: .7 } };
function choose(pts, stat) {
  const fit = p => p.s * (FIT[stat]?.[p.key] ?? 1), got = [], same = (a, b) => a && b && (a === b || inArea(a, b) || inArea(b, a) || a === "depth" && b in DEEP || b === "depth" && a in DEEP);
  const next = (ok, least) => { const p = pts.filter(p => ok(p) && !got.includes(p) && !got.some(g => same(g.area, p.area) || g.only && g.only === p.only)).map(p => [fit(p) - (got.some(g => g.kind === p.kind) ? .5 : 0), p]).sort((a, b) => b[0] - a[0])[0]; if (p && p[0] >= least) got.push(p[1]); };
  next(p => p.kind !== "matchup", -9); next(p => p.kind === "matchup", -9); next(() => true, got.length < 2 ? -9 : 1);
  return got;
}
function insightNFL(pid, pl, stat, opp, dr, ar) {
  const me = esc(surname(pl.n)), nick = esc(opp.name), them = "the " + nick, The = "The " + nick, pos = POSN[pl.p].toLowerCase(), qb = pl.p === "QB", out = [], pc = x => Math.round(x) + "%", R = k => rk(k, "nfl"), use = D.nfl.dvp.USE, pick = shapes(pid + stat), say_ = fresh(pick), passing = /^pass/.test(stat);
  const noun = { pass_yds: "passing yards", pass_td: "passing touchdowns", pass_att: "pass attempts", pass_cmp: "completions", pass_int: "interceptions", rush_yds: "rushing yards", rush_att: "carries", rec_yds: "receiving yards", rec: "catches", td: "touchdowns" };
  const at = z => pl.u?.[z] || [0, 0], sum = Z => Object.keys(Z).reduce((a, z) => a + at(z)[0], 0), per = z => D.nfl.dvp.RUN?.[z]?.[opp.ab], perText = (v, u) => `${v[0].toFixed(1).replace("-", "−")} yards/${u}${R(v[1])} and ${epa_(v[2])} EPA/${u}${R(v[3])}`;
  let areas = false, carry = false, ranked = false, tracked = false; const pts = [], edge = k => Math.abs(k - 16.5) / 15.5, facts = qb && passing && D.nfl.dvp.AREA ? (pl.f || []).filter(f => f[0] !== "yards" || !/att|int/.test(stat)) : [];
  const main = Z => { const tot = sum(Z); return Object.keys(Z).sort((a, b) => at(b)[0] - at(a)[0]).filter((z, i) => !i || at(z)[0] / tot >= .2 || passing && at(z)[0] >= 10).slice(0, 2); };
  // which part of the field those throws go to, and what the defense gives up over the middle and toward the sidelines
  const middle = z => { const c = use.cols.indexOf(z + "_m") + 2, n = at(z + "_m")[0], all = n + at(z + "_o")[0], m = dvpRank("nfl", "USE", z + "_m", opp.ab), o = dvpRank("nfl", "USE", z + "_o", opp.ab); if (c < 2 || all < 10 || !m || !o) return "";
    const L = use.rows.reduce((a, x) => a + x[c], 0) / use.rows.reduce((a, x) => a + x[c] + x[c + 1], 0) * 100, s = pc(n / all * 100); if (Math.abs(m[1] - o[1]) < 10 && Math.abs(n / all * 100 - L) < 8) return "";
    const M = m[1], O = o[1], but = gives_(M) === gives_(O) ? "and" : "but", strange = Math.abs(n / all * 100 - L) >= 8;
    return " " + say_({ mid1: !strange && `${The} allow the ${most(M)} over the middle ${but} the ${most(O)} toward the sidelines.`, mid2: `${s} of those go over the middle, where ${them} allow the ${most(M)}; toward the sidelines, it’s the ${most(O)}.`,
      mid3: !strange && Math.abs(M - O) >= 10 && `${The} are ${M < O ? "tougher" : "softer"} over the middle (${most(M)}) than toward the sidelines (${most(O)}).`, mid4: `Middle throws: ${s} of those, and ${them} allow the ${most(M)}. Sideline throws: the ${most(O)}.` }); };
  // how far from normal a share is for the position, in standard deviations
  const odd = (Z, z, least) => { const [m, sd] = fits["odd" + pl.p + z] ??= (() => { const a = Object.values(D.nfl.players).filter(p => p.p === pl.p && p.u).map(p => { const t = Object.keys(Z).reduce((s, k) => s + (p.u[k]?.[0] || 0), 0); return t >= least ? (p.u[z]?.[0] || 0) / t : null; }).filter(v => v != null), m = a.reduce((s, v) => s + v, 0) / a.length; return [m, Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length) || 1]; })(); return Math.abs(at(z)[0] / sum(Z) - m) / sd; };
  const depths = least => { const tot = sum(DEEP); if (!use || tot < least) return; const unit = qb ? "passes" : "targets", did = qb ? "completed" : "caught";
    main(DEEP).forEach(z => {
      const [n, x] = at(z), s = pc(n / tot * 100), ok = n >= 10, r = pc(x / n * 100), w = DEEP[z], v = dvpRank("nfl", "USE", z, opp.ab);
      const j = facts.findIndex(f => f[0] === "share" && f[1] === z), f = j < 0 ? null : facts.splice(j, 1)[0], tag = f ? `, ${f[4] === 1 ? "" : nth(f[4]) + "-"}${f[5] > 0 ? "highest" : "lowest"} among quarterbacks` : "";
      pts.push({ kind: f ? "area" : "matchup", key: f ? "share" : z, area: z, depth: 1, s: (f ? f[6] * .7 : .5 * odd(DEEP, z, least) + .5 * n / tot - (n / tot < .2 ? 1 : 0)) + (v ? edge(v[1]) : 0), say: after => { if (v) areas = true; if (f) ranked = true;
        const C = cap_(w), does = qb ? "completes" : "catches", goes = qb ? "goes to" : "sees"; if (!v) return `${s} of ${me}’s ${unit} are ${w}${tag}.`;
        const k = v[1], g = v[0].toFixed(1) + "/game", mid = midPack(k), pack = `${them} are ${tag_(k, "middle of the pack")} in attempts allowed`, M = `the ${most(k)}`, but = gives_(k) ? "and" : "but", x3 = far(k) < 4;
        const main_ = say_(after ? { where: !mid && `Another ${s} are ${w}${tag}, where ${them} allow ${M} attempts.`, allow: !mid && `${C} add another ${s}${tag}, ${but} ${them} allow ${M} in the NFL.`, rate: ok && !mid && `${me} also ${does} ${r} of ${w} (${s} of ${unit}${tag}); ${them} allow ${M}.`,
            count: `${C}: ${s}${tag}${ok ? `, ${r} ${did}` : ""}. ${The} allow ${g}, ${most(k)} in the NFL.`, only: x3 && `Another ${s} are ${w}${tag}, and ${only(k)}.`, pack: mid && `Another ${s} are ${w}${tag}, where ${pack}.`, pack2: mid && ok && `${me} also ${does} ${r} of ${w} (${s} of ${unit}${tag}); ${pack}.` }
          : { where: !mid && `${s} of ${me}’s ${unit} are ${w}${tag}, where ${them} allow ${M} attempts.`, allow: !mid && `${C} make up ${s} of ${me}’s ${unit}${tag}, ${but} ${them} allow ${M} in the NFL.`, rate: ok && !mid && `${me} ${does} ${r} of ${w}, which make up ${s} of ${unit}${tag}. ${The} allow ${M} in the NFL.`,
            faces: ok && !mid && `${me} has ${did} ${r} of ${w} (${s} of ${unit}${tag}) and now faces a defense that allows ${M}.`, count: `${C} account for ${s} of ${me}’s ${unit}${tag}${ok ? `, with ${r} ${did}` : ""}. ${The} allow ${g}, ${most(k)} in the NFL.`,
            tough: k <= 9 && `${me} ${goes} ${w} on ${s} of ${unit}${tag}, but ${them} limit them, allowing ${M}.`, fit: k >= 24 && stat !== "pass_int" && `${me} ${goes} ${w} on ${s} of ${unit}${tag}, a good fit against ${them}, who allow ${M}.`,
            only: x3 && `${me} ${goes} ${w} on ${s} of ${unit}${tag}. Against ${them}, that matters: ${only(k)}.`, pack: mid && `${s} of ${me}’s ${unit} are ${w}${tag}, where ${pack}.`, pack2: mid && ok && `${me} ${does} ${r} of ${w}, which make up ${s} of ${unit}${tag}; ${pack}.` }), mid_ = middle(z);
        return main_ + (main_.includes(`. ${The} allow`) ? mid_.replace(The, "They").replace(them, "they") : mid_); } });
    }); };
  const runs = least => { const Z = qb ? QBRUN : RUNS, tot = sum(Z); if (!use || tot < least) return;
    main(Z).forEach(z => { const [n, x] = at(z), s = pc(n / tot * 100), u = qb ? "run" : "carry", avg_ = n >= 10 ? `${(x / n).toFixed(1).replace("-", "−")} yards/${u}` : "", d = per(z)?.[0] != null ? per(z) : null, go = qb ? "are" : "go";
      pts.push({ kind: "matchup", key: z, area: z, depth: 1, s: .5 * odd(Z, z, least) + .5 * n / tot + (d ? (edge(d[1]) + edge(d[3])) / 2 : 0), say: after => { if (d) carry = true; const Zn = Z[z] + (z === "design" ? " runs" : ""), par = avg_ ? ` (${avg_})` : "", mine = qb ? "runs" : "carries", lead = after ? `Another ${s} ${go} ${Zn}${par}` : `${s} of ${me}’s ${mine} ${go} ${Zn}${par}`; if (!d) return lead + ".";
        const k = d[1], e = d[3], mid = midPack(k), M = `the ${most(k)} yards/${u}`, but = gives_(k) ? "and" : "but", there = qb ? "on those" : "there", pack = `${them} are ${tag_(k, "middle of the pack")} in yards/${u} allowed`, when = qb ? `on ${Zn}` : Zn;
        return say_({ rwhere: !mid && `${lead}, where ${them} allow ${M}.`, rallow: !mid && `${lead}, ${but} ${them} allow ${M} ${there}.`, rboth: `${lead}; ${them} allow ${perText(d, u)} ${there}.`, repa: !midPack(e) && `${lead}, where ${them} allow the ${most(e, "highest", "lowest")} EPA.`,
          ravg: avg_ && !mid && `${me} ${after ? "also " : ""}averages ${avg_} ${when} (${s} of ${mine}); ${them} allow ${M} ${there}.`, rpack: mid && `${lead}, where ${pack}.` }); } }); }); };
  // what makes this quarterback different by area, and the areas where the passer and this defense line up best (or worst) for yards
  const unique = () => { const k = /att|int/.test(stat) ? "a" : "y", unit = k === "a" ? "throws" : "yards";
    for (const f of facts) { const v = areaVs(f[1], k, opp.ab); pts.push({ kind: "area", key: f[0], area: f[1], s: f[6] * .7 + (v ? edge(v[1]) : 0), say: () => { ranked = areas = true; const head = factText(me, f, pick, stat === "pass_int"); if (!v) return head + "."; const k_ = v[1], mid = midPack(k_), up = f[5] > 0, but = up === gives_(k_) ? "and" : "but", M = `the ${most(k_)} ${unit}`;
        return head + say_({ there: !mid && `, ${but} ${them} allow ${M} there.`, there2: !mid && `. ${The} allow ${M} in that area.`, tcount: `. ${The} allow ${v[0].toFixed(1)} ${unit}/game there, ${most(k_)} in the NFL.`, tsoft: k_ >= 24 && `. That’s a soft spot for ${them}, who allow ${M} there.`,
          taway: k_ <= 9 && `. ${The} take that away, allowing ${M} there.`, tonly: far(k_) < 4 && `. ${cap1(only(k_, " " + unit))} there.`, tpack: mid && `. ${The} are ${tag_(k_, "middle of the pack")} there.` }); } }); }
    if (!pl.f || !pl.c || !/yds|td/.test(stat)) return;
    const [g, Y] = pl.c; D.nfl.dvp.AREA.cols.filter(c => c[0] === "y").map(c => c.slice(2)).forEach((a, i) => { const v = areaVs(a, "y", opp.ab), q = Y[i] / g; if (!v || /^behind/.test(a) || !(q > v[2] && v[1] >= 24 || q < v[2] && v[1] <= 9)) return;
      const e = q * v[0] / v[2] - v[2]; pts.push({ kind: "matchup", key: "spot", only: "spot", area: a, s: Math.min(1.5, Math.abs(e) / 10) + .5 * edge(v[1]), say: () => { const N = areaName(a), x = q.toFixed(1) + " yards/game", y = v[0].toFixed(1) + R(v[1]); areas = true;
        const M = `the ${most(v[1])}`, good = e > 0;
        return say_({ s1: `${good ? "Best" : "Toughest"} matchup: ${N}. ${me} gains ${x}, ${them} allow ${y}.`, s2: `${good ? "Area to watch" : "Tough area"}: ${N}, where ${me} gains ${x} and ${them} allow ${M}.`,
          s3: `${The} allow ${M} yards on ${N}, where ${me} gains ${good ? "" : "just "}${q.toFixed(1)}/game.`, s4: `${me} gains ${good ? "" : "only "}${x} on ${N}, and ${them} allow ${M} in the NFL.` }); } }); }); };
  // how the player plays, and for a quarterback under pressure, how often this defense gets there
  const style = () => { const use_ = stat === "td" ? /^$/ : qb ? passing ? /^(?!scr$)/ : /^(scr|press)$/ : /^rush/.test(stat) ? /^(tlos|box|ryoe)$/ : stat === "rr_yds" || /^rec/.test(stat) ? pl.p === "RB" && stat !== "rr_yds" ? /^$/ : /./ : /^$/;
    for (const t of (pl.q || []).filter(t => use_.test(t[0]))) { const P = t[0] === "press" && D.nfl.dvp.PRESS?.[opp.ab], pr = P && R(stat === "pass_int" ? 33 - P[1] : P[1]), hurry = k => tag_(stat === "pass_int" ? 33 - k : k, `${far(k) > 1 ? nth(far(k)) + "-" : ""}${gives_(k) ? "lowest" : "highest"}`);
      pts.push({ kind: "style", key: t[0], area: /adot/.test(t[0]) && qb ? "depth" : "", s: t[5] + (P ? edge(P[1]) : 0), say: () => { if (qb) ranked = true; else tracked = true; return traitText(me, pl, t, pick) + "." + (P ? " " + pick([`The ${nick} pressure quarterbacks on ${P[0].toFixed(1)}% of dropbacks${pr}.`, `The ${nick} get pressure at the ${hurry(P[1])} rate in the NFL.`, `The ${nick} have the ${hurry(P[1])} pressure rate in the NFL (${P[0].toFixed(1)}%).`]) : ""); } }); } };
  const reg = pl.g.filter(x => { const g = D.nfl.games[x[0]]; return g[0] === D.nfl.season && g[2] === "REG"; }), total = st => reg.reduce((a, x) => a + (x[D.nfl.cols.indexOf(st) + 2] || 0), 0), two = [["rush_yds", "rushing yards"], ["rec_yds", "receiving yards"]];
  const each = /^rush|^rr/.test(stat) && per(qb ? "qb" : "rb")?.[0] != null ? (carry = true, ` The ${nick} also allow ${perText(per(qb ? "qb" : "rb"), qb ? "run" : "carry")}.`) : "";
  if (stat === "rr_yds") {
    const v = two.map(([st, t]) => [t, defRank("nfl", D.nfl.season, pl.p, st, opp.ab), dvpRank("nfl", pl.p, st, opp.ab)]);
    out.push(`${The} allow ${v.map(([t, a]) => `${a[0].toFixed(1)} ${t}/game${R(a[1])}`).join(" and ")} to ${pos}${v.every(x => x[2]) ? `; adjusted, ${v.map(x => dnum(x[2][0], "") + R(x[2][1])).join(" and ")}` : ""}.${each}`);
    const [a, b] = two.map(x => total(x[0])); if (a + b >= 100 && a >= 0 && b >= 0) pts.push({ kind: "split", key: "split", s: 1, say: () => `${me}’s yards: ${pc(a / (a + b) * 100)} rushing, ${pc(b / (a + b) * 100)} receiving.` });
  } else { const a = dr[0].toFixed(1), n = noun[stat], int = stat === "pass_int", b = ar && dnum(ar[0], stat) + R(ar[1]);
    out.push(pick([`${The} ${int ? "force" : "allow"} ${a} ${n}/game ${int ? "from" : "to"} ${pos}${R(dr[1])}${b ? `; adjusted, ${b}` : ""}.`, `Opposing ${pos} ${int ? "throw" : pl.p === "QB" ? "average" : "combine for"} ${a} ${n}/game against ${them}${R(dr[1])}${b ? `, or ${b} adjusted` : ""}.`, `${nick} vs ${pos}: ${a} ${n}/game${R(dr[1])}${b ? `; ${b} adjusted` : ""}.`]) + each); }
  style();
  if (/^pass_(yds|att|cmp)$/.test(stat)) { depths(50); unique(); }
  else if (/^rec/.test(stat)) depths(15);
  else if (/^rush|^rr/.test(stat)) runs(qb ? 15 : 25);
  else if (stat === "pass_td") { const t = total("pass_td"), z = at("rzpass")[1], v = use && dvpRank("nfl", "USE", "rzpass", opp.ab); if (use && t >= 5) { pts.push({ kind: "matchup", key: "rz", s: 1 + (v ? edge(v[1]) : 0), say: () => { areas ||= !!v; return `${z} of ${me}’s ${t} touchdown passes came from the red zone${v ? pick([`, where ${them} allow the ${most(v[1])} passes`, `; ${them} allow ${v[0].toFixed(1)} red-zone passes/game, ${most(v[1])} in the NFL`, `, ${gives_(v[1]) ? "and" : "but"} ${them} allow the ${most(v[1])} passes there`]) : ""}.`; } }); } depths(50); unique(); }
  else if (stat === "pass_int") { const n = total("pass_att"), x = total("pass_int"), lg = Object.values(D.nfl.defense[D.nfl.season].QB.pass_int).reduce((a, v) => a + v[0], 0) / Object.values(D.nfl.defense[D.nfl.season].QB.pass_att).reduce((a, v) => a + v[0], 0) * 100; if (n >= 50) pts.push({ kind: "rate", key: "rate", s: 1.2 + Math.abs(x / n * 100 - lg), say: () => `${me} is intercepted on ${(x / n * 100).toFixed(1)}% of passes.` }); depths(50); unique(); }
  else if (stat === "td" && use) {      // carries for a quarterback; for everyone else, their share of the position's chances, as in the Red Zone report
    const tds = n => `${n} ${n === 1 ? "touchdown" : "touchdowns"}`;
    if (qb) {
      const I = use.cols.indexOf("rzrun") + 2, T = {}; for (const x of use.rows) T[x[0] + x[1]] = x[I];
      const all = reg.reduce((a, x) => a + (T[x[0] + x[1]] || 0), 0), [n, made] = at("rzrun");
      if (reg.length >= 3 && all) out.push(!n ? `${me} has no red-zone carries this season.` : `${me} gets ${pc(n / all * 100)} of the team’s red-zone carries in games played: ${tds(made)} on ${n}.`);
    } else { const z = redZone(pl.p, pl.t, "s"), x = z.find(x => x.pid === pid), rb = pl.p === "RB";
      if (z.length) out.push(!x ? `${me} has no red-zone ${rb ? "carries or targets" : "targets"} for this team this season.` : `${me} has ${pc(x.share)} of the ${rb ? "running backs’ red-zone carries and targets" : "receivers’ and tight ends’ red-zone targets"} (${x.n} of ${x.all}), with ${tds(x.td)}.`); }
    const v = qb ? dvpRank("nfl", "USE", "rzrun", opp.ab) : dvpRank("nfl", pl.p, "rz", opp.ab);
    if (v) { const what = qb ? "red-zone carries" : { RB: "red-zone carries and targets to running backs", WR: "red-zone chances to wide receivers", TE: "red-zone chances to tight ends" }[pl.p], n = v[0].toFixed(1);
      out.push(pick([`${The} allow the ${most(v[1])} ${what}.`, `${The} allow the ${most(v[1])} ${what}, ${n}/game.`, `${The} allow ${n} ${what.replace(/( to .*)?$/, "/game$1")}, ${most(v[1])} in the NFL.`])); }
  }
  let last = 0; for (const p of choose(pts, stat)) { out.push([p.say(last && p.depth), p.key]); last = p.depth; }
  if (/^(pass|rec|rush)/.test(stat) && !(qb && /^rush/.test(stat))) out.push(proeText(pl.t, opp, /^rush/.test(stat)));
  const note = [areas ? "Areas cover all positions. Adjusted numbers and areas account for opponents faced." : "Adjusted numbers account for opponents faced.", ranked ? "Quarterback ranks need 10+ throws/week." : tracked ? `Ranked among ${D.nfl.dvp.POOL[pl.p]} ${PLURAL[pl.p]} with enough ${pl.p === "RB" ? "carries" : "targets"}.` : ""].filter(Boolean).join(" ");
  return `<div class="fact ins">${out.filter(Boolean).map(t => Array.isArray(t) ? `<p data-pt="${t[1]}">${t[0]}</p>` : `<p>${t}</p>`).join("")}<p class="key">${ar || areas || carry || tracked ? note : ""} <a href="#nfl-defense-${pl.p.toLowerCase()}">Defense vs Position</a></p></div>`;
}
/* a player's own shots beside what the opponent gives up there */
function shotMatch(pid, pl, opp) {
  if (!D.nba.shots || !pl.s) return ""; const at = c => pl.s[D.nba.shotcats.indexOf(c)], tot = at("all")[0]; if (tot < 30) return "";
  const pct = c => at(c)[0] / tot * 100, k = c => shotRank("ALL", c, opp.ab, "s", 0);
  const row = c => { const [a, m] = at(c), v = shotVal("ALL", c, opp.ab, "s"), r = k(c), q = shotRank("ALL", c, opp.ab, "s", 2); return `<tr><td title="${esc(SHOT[c][1])}">${SHOT[c][0]}</td><td>${Math.round(pct(c))}%</td><td>${a >= 10 ? (m / a * 100).toFixed(1) + "%" : "–"}</td><td style="${r ? tint(r, "nba") : ""}">${v && v[0] != null ? v[0].toFixed(1) + "%" : "–"}<small>${r ?? "–"}</small></td><td style="${q ? tint(q, "nba") : ""}">${v ? v[2].toFixed(1) : "–"}<small>${q ?? "–"}</small></td></tr>`; };
  const by = l => l.filter(c => at(c)[0]).sort((a, b) => at(b)[0] - at(a)[0]), T = (h, l) => `<div class="scroll"><table class="splits dt"><thead><tr><th>${h}</th><th>Share</th><th>FG%</th><th>Opp FG%</th><th>Opp Att</th></tr></thead><tbody>${by(l).map(row).join("")}</tbody></table></div>`;
  return `<h2>Shot Profile vs ${esc(opp.name)}</h2><p class="lede">Where ${esc(pl.n)} shoots from this season, next to how ${esc(opp.full)} defend those shots against all players. Opp FG% and Opp Att are what the defense allows per game, adjusted for the shooters and offenses faced, with the rank beside them.</p>
  <div class="shots">${court(a => ({ k: k(a), t: Math.round(pct(a)) + "%", s: k(a) ? "Rank " + k(a) : "" }), `Share of ${pl.n}'s shots by area and the defense's rank there`)}${T("Shot Area", AREAL)}</div><p class="lede">On the court: share of ${esc(pl.n)}’s shots, and the defense’s rank in that area.</p>${T("Shot Type", TYPEL)}<p class="lede" style="margin-top:8px">Drives and Transition overlap the other shot types.</p>`;
}
function note(lg, pos, c, t) {
  if (lg === "nba") { const v = allowed(lg, c[1], c[2], t); if (!v) return ""; const f = x => dnum(x, c[2]), d = v.rate - v.opp, all = pos === "ALL";
    return `${esc(D.nba.teams[t])}, ${esc(c[3])}: they allow ${f(v.raw)} a game${all ? "" : ` to ${POSN[pos].toLowerCase()}`}, which is ${f(v.rate)} per 48 minutes. Those offenses usually get ${f(v.opp)}, so that is ${f(Math.abs(d))} ${d < 0 ? "less" : "more"} than usual. Added to the NBA average of ${f(v.mu)}, the adjusted number is ${f(v.adj)}.`; }
  const v = allowed(lg, c[1], c[2], t); if (!v) return ""; const d = v.adj - v.raw, same = Math.abs(d) < Math.abs(v.raw) * .02;
  return `${esc(D[lg].teams[t])}, ${esc(c[3].split(":")[0].toLowerCase())}: ${dnum(v.raw, c[2])} actual, ${dnum(v.adj, c[2])} adjusted. ${same ? "Their schedule has been about average." : d > 0 ? "The offenses they faced are weaker than average here, so the adjustment raises it." : "The offenses they faced are stronger than average here, so the adjustment lowers it."}`;
}

// the opponent's rank for one prop. Touchdown props use expected touchdowns, which are steadier than the few that were scored
let pranks = {};
const propStats = (pos, s) => s === "td" ? pos === "QB" ? ["rush_td"] : ["xtd"] : s === "rr_yds" ? ["rush_yds", "rec_yds"] : [s];
function propRank(lg, pos, s, team) {
  const cols = D[lg].dvp?.[pos]?.cols, st = propStats(pos, s); if (!cols || !st.every(x => cols.includes(x))) return null;
  const all = pranks[lg + pos + s] ??= Object.fromEntries(Object.keys(D[lg].teams).map(t => { const v = st.map(x => allowed(lg, pos, x, t, "s")?.adj); return [t, v.some(x => x == null) ? null : v.reduce((a, b) => a + b)]; }));
  return all[team] == null ? null : rankOf(Object.values(all).filter(x => x != null), all[team]);      // for a prop, "easiest" always means the stat happens most, interceptions included
}
/* The opponent's side of a prop, on the player's page */
function matchup(lg, pid, pl, stat, k, opp) {
  const pos = pl.p, C = D[lg].cols, gs = D[lg].games; if (!D[lg].dvp?.[pos] || !D[lg].teams[opp.ab]) return "";
  const hot = propStats(pos, stat), teams = Object.keys(D[lg].teams), nba = lg === "nba", has = c => hot.some(h => c[2] === h) || (stat === "td" && /_td$|^rz$/.test(c[2]) && c[2] !== "pass_td");
  const row = c => {
    const st = c[2], all = teams.map(t => allowed(lg, c[1], st, t, "s")).filter(Boolean), v = allowed(lg, c[1], st, opp.ab, "s"), l4 = allowed(lg, c[1], st, opp.ab, nba ? 15 : 4); if (!v) return "";
    const rk = rankOf(all.map(x => x.adj), v.adj, c[4]);
    return `<tr class="${has(c) ? "hot" : ""}"><td title="${esc(c[3])}">${c[0]}</td><td style="${tint(rk, lg)}">${dnum(v.adj, st)}</td><td style="${tint(rk, lg)}">${rk}</td><td>${dnum(v.raw, st)}</td><td>${l4 ? dnum(l4.adj, st) : "–"}</td><td>${dnum(avg(all.map(x => x.adj)), st)}</td></tr>`;
  };
  const cols = DCOLS[pos].map(f => f(pos)), order = [...cols.filter(has), ...cols.filter(c => !has(c))];
  // how much teams pass against them. Fewer passes is the easier matchup for a rushing prop, so its rank turns around there
  if (D[lg].dvp.POE) order.push(["PROE", "POE", ["oe", "plays", 1, 1], "Pass rate over expectation by teams facing this defense", pos === "RB" ? !/^rec/.test(stat) : pos !== "QB" && /^rush/.test(stat)]);
  // who led that position against them lately, by workload, so the pick does not depend on who had a big game
  const use = ({ QB: ["pass_att"], RB: ["rush_att", "tgt"], WR: ["tgt"], TE: ["tgt"] }[pos] || ["min"]).map(x => C.indexOf(x) + 2), many = pos === "WR" ? 2 : 1, load_ = x => use.reduce((a, i) => a + (x[i] || 0), 0);
  const recent = (fit(lg, pos, D[lg].dvp[pos].cols[nba ? 1 : 0]).F[opp.ab] || []).slice(-5).reverse(), faced = [];
  for (const q of recent) {
    const l = Object.entries(D[lg].players).filter(([i, x]) => x.p === pos).map(([i, x]) => [i, x, x.g.find(z => z[0] === q.gi && z[1] === q.off)]).filter(x => x[2] && load_(x[2])).sort((a, b) => load_(b[2]) - load_(a[2])).slice(0, many);
    for (const [i] of l) { const log = gameLog(i), me = log.find(z => z.gi === q.gi), sea = log.filter(z => z.season === D[lg].season); if (me) faced.push([i, me, avg(sea.map(z => z[stat]))]); }
  }
  const hit = faced.filter(f => f[1][stat] >= k).length, what = { QB: "starting QB", RB: "lead RB", WR: "top two WRs", TE: "top TE" }[pos] || pos + " who played the most";
  return `<h2>Matchup: ${esc(opp.full)} vs ${pos}s</h2><p class="lede">${nba ? `What they allow to ${POSN[pos].toLowerCase()} this season.` : `What they allow per game to all ${POSN[pos].toLowerCase()} on a team combined this season.`} ${nba ? "" : `Fantasy points are ${{ 1: "PPR", .5: "half PPR", 0: "standard" }[+V.sc]}. `}<a href="#${lg}-defense-${pos.toLowerCase()}">See all defenses</a></p>
  <div class="scroll"><table class="splits mu"><thead><tr><th>Stat</th><th>Adjusted</th><th>Rank</th><th>${nba ? "Per Game" : "Actual"}</th><th>Last ${nba ? 15 : 4}</th><th>${nba ? "NBA" : "NFL"} Avg</th></tr></thead><tbody>${order.map(row).join("")}</tbody></table></div>
  <p class="lede" style="margin-top:8px">${nba ? "Adjusted, Last 15 and NBA Avg are per 48 minutes at the position. Adjusted and Last 15 also account for the offenses faced." : "Adjusted and Last 4 account for the offenses faced."}</p>${nba ? shotMatch(pid, pl, opp) : ""}
  ${faced.length ? `<h2>Recent ${pos}s vs ${esc(opp.name)}</h2><p class="lede">The ${what}${nba ? "" : " by workload"} in each of their last ${recent.length} games. ${hit} of ${faced.length} reached ${stat === "td" ? "the end zone" + (k > 1 ? ` ${k}+ times` : "") : lineText(stat, k).toLowerCase()}.</p><div class="scroll"><table class="splits"><thead><tr><th>Player</th><th>Game</th><th>${stat === "td" ? "TDs" : S[stat][0]}</th><th>Season Avg</th></tr></thead><tbody>${faced.map(([i, z, a]) => `<tr><td><a href="#player-${i}-${slug(stat)}">${esc(D[lg].players[i].n)}</a></td><td>${esc(z.team)} ${when(z).replace("wk ", "W")}</td><td class="${z[stat] >= k ? "up" : "dn"}">${z[stat]}</td><td>${n1(a)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
}

let last = null;
function route() {
  if (!D) { app.innerHTML = `<div class="wrap"><p class="empty">No data yet. Run <code>python build.py</code> to create data.js, then reload.</p></div>`; return; }
  const h = location.hash.slice(1), a = h.split("-"); let lg; redraw = () => {};
  if (a[0] === "game") { lg = G[a[1]]?.lg; gamePage(a[1]); }
  else if (a[0] === "player") { const m = h.match(/^player-(\d+(?:-\d+)?)-?([a-z].*)?$/); const pid = m?.[1]; lg = person(pid) ? lgOf(pid) : "nfl"; playerPage(pid, m?.[2]); }
  else { lg = LG().includes(a[0]) ? a[0] : defaultLeague(); a[1] === "implied" && lg === "nfl" && D.fan ? impliedPage() : a[1] === "redzone" && lg === "nfl" && D.nfl.dvp.RZ ? a[2] === "compare" ? comparePage(a.slice(3)) : redZonePage(a[2], a[3]) : a[1] === "lineups" && lg === "nba" && D.lineups ? lineupsPage() : a[1] === "defense" && D[lg]?.dvp ? defensePage(lg, a[2], a[3]) : a[1] === "props" && lg in CATS ? propsPage(lg, a.slice(2).join("-")) : schedule(lg); }
  $("#leagues").innerHTML = D.leagues.map(([k, n]) => { const c = count(k, today()); return `<a href="#${k}"${k === lg ? ' aria-current="page"' : ""}>${n}${c ? `<small>${c}<span class="vh"> games today</span></small>` : ""}</a>`; }).join("");
  const old = (Date.now() - new Date(D.built)) / 36e5;
  $("#stamp").innerHTML = `Odds as of ${new Date(D.built).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${old > 6 ? ` <b>(${Math.round(old)} hours old, run the build again for current prices)</b>` : ""}. NFL stats through ${dayName(D.nfl.through, { month: "short", day: "numeric" })}, NBA through ${dayName(D.nba.through, { month: "short", day: "numeric" })}.`;
  if (last !== h && last !== null && !(h.startsWith("player-") && last.startsWith(h.split("-").slice(0, 3).join("-"))) && !(a[1] === "props" && last.includes("-props")) && !(a[1] === "defense" && last.includes("-defense")) && !(a[1] === "redzone" && last.includes("-redzone"))) { scrollTo(0, 0); app.focus({ preventScroll: true }); }
  last = h;
}
let lastScroll = 0; addEventListener("scroll", () => lastScroll = Date.now(), { passive: true }); const scrolling = () => Date.now() - lastScroll < 600;
const settled = f => scrolling() ? setTimeout(settled, 300, f) : f();      // automatic redraws wait until the visitor stops scrolling
/* what the visitor is looking at, so it can be put back in the same spot if something above it grew or shrank */
const spots = () => { const n = $("#news"), t = n?.getBoundingClientRect().top; if (t >= 0 && t < innerHeight) return [["#news", 0, t]];
  const seen = {}, out = []; for (const e of app.querySelectorAll("a[href]")) { if (n?.contains(e)) continue; const h = `a[href="${CSS.escape(e.getAttribute("href"))}"]`, k = seen[h] = (seen[h] ?? -1) + 1, y = e.getBoundingClientRect().top; if (y >= 0 && y < innerHeight) out.push([h, k, y]); } return out; };
const rerender = () => { const y = scrollY, at = y > 0 ? spots() : [], x = [...app.querySelectorAll(".scroll")].map(e => e.scrollLeft); route(); const now = app.querySelectorAll(".scroll"); if (now.length === x.length) now.forEach((e, i) => e.scrollLeft = x[i]); if (scrollY !== y) scrollTo(0, y);
  for (const [q, k, top] of at) { const e = [...app.querySelectorAll(q)].filter(e => q === "#news" || !e.closest("#news"))[k]; if (e) { const d = e.getBoundingClientRect().top - top; if (Math.abs(d) >= 1) scrollBy(0, d); break; } } };
const saveV = () => { store.set("dvp2", { adj: V.adj, w: V.w, sc: V.sc, att: V.att, beat: V.beat }); redraw(); };
const saveB = () => { store.set("board", B); redraw(); };
app.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if ("day" in d) { pick[location.hash.slice(1).split("-")[0] in CATS || LG().includes(location.hash.slice(1)) ? location.hash.slice(1).split("-")[0] : defaultLeague()] = d.day; rerender(); }
  else if ("cbb" in d) { cbbf = d.cbb; rerender(); }
  else if ("game" in d) { if (!d.game) picked.clear(); else if (!picked.delete(d.game)) picked.add(d.game); redraw(); }
  else if ("slot" in d) { const on = b.getAttribute("aria-pressed") === "true"; picked.clear(); if (!on) d.slot.split(" ").forEach(i => picked.add(i)); redraw(); }
  else if ("dv" in d) {
    const k = d.dv, nbaStats = !!$('[data-dv="raw"]');
    if (k === "beat") V.beat = true; else if (k === "raw") { V.adj = false; V.beat = false; } else if (k === "adj") { V.adj = nbaStats ? true : !V.adj; if (nbaStats) V.beat = false; }
    if (nbaStats) { V.sort = 0; rerender(); } saveV();
  }
  else if ("oo" in d) { const m = { ...OO.m }; if (!d.oo) OO.m = {}; else { if (m[d.oo] === d.v) delete m[d.oo]; else m[d.oo] = d.v; OO.m = m; } OO.skip = []; ooDraw(); if (!e.detail && d.oo) $(`[data-oo="${d.oo}"][data-v="${d.v}"]`)?.focus({ preventScroll: true }); }
  else if ("ow" in d) { OO.w = d.ow === "s" ? "s" : +d.ow; ooDraw(); if (!e.detail) $(`[data-ow="${d.ow}"]`)?.focus({ preventScroll: true }); }
  else if (b.id === "ooall") { OO.all = !OO.all; ooDraw(); }
  else if ("cmp" in d) { const c = [...RZ.cmp]; c[c.indexOf("")] = d.cmp; RZ.q = ""; location.hash = cmpHash(c); }
  else if ("cmpx" in d) { const c = [...RZ.cmp]; c[d.cmpx] = ""; location.hash = cmpHash(c); }
  else if ("rw" in d) { RZ.w = d.rw; const z = $("#rzp"); if (z) z.outerHTML = redZoneTeam(z.dataset.p, D.nfl.players[z.dataset.p]); else redraw(); if (!e.detail) $(`[data-rw="${RZ.w}"]`)?.focus({ preventScroll: true }); }
  else if (b.id === "rzmore") { RZ.show += 12; redraw(); }
  else if ("ds" in d) { const i = +d.ds; if (V.sort === i) V.desc = !V.desc; else { V.sort = i; V.desc = i >= 0; } redraw(); }
  else if ("do" in d) { V.open = V.open === d.do ? "" : d.do; redraw(); $(`[data-do="${d.do}"]`)?.focus({ preventScroll: true }); }
  else if ("cat" in d) { gcat = d.cat; redraw(); }
  else if ("stat" in d) { B.stat = d.stat; saveB(); }
  else if ("tog" in d) { B[d.tog] = !B[d.tog]; saveB(); }
  else if ("k" in d) { K.k = +d.k; redraw(); }
  else if ("split" in d) { F = { ...F0(), w: "all", mates: F.mates, ...JSON.parse(d.split) }; syncF(); redraw(); $("#lines").scrollIntoView({ block: "start" }); }
  else if ("qb" in d) setMate(d.qb, F.mates[d.qb] === "without" ? "" : "without");
  else if ("mt" in d) { setMate(d.mt, d.w); $("#lines").scrollIntoView({ block: "start" }); }
  else if ("mm" in d) { setMate(d.mm, F.mates[d.mm] === "with" ? "without" : "with"); }
  else if (b.id === "custom") pickGames();
  else if (b.id === "newsmore" && !(N.key in CATS)) { N.open = !N.open; rerender(); if (!N.open && $("#news").getBoundingClientRect().top < 0) $("#news").scrollIntoView({ block: "start" }); }
  else if (b.id === "newsmore") { const o = N.open = $("#news").classList.toggle("open"); b.setAttribute("aria-expanded", o); b.textContent = o ? "Show Less" : "Show More News"; newsShow(); }
  else if ("news" in d) { if (d.news === "pause") { const off = N.off || still.matches && !N.go; N.off = !off; N.go = off; nwait = 0; store.set("newsoff", N.off); newsShow(); } else newsShow(d.news === "next" ? 1 : -1); }
  else if (b.id === "outs") { const { use } = outFilter(gctx.pid, gctx.g), on = b.getAttribute("aria-pressed") === "true", m = { ...F.mates }; for (const i in use) if (on) delete m[i]; else m[i] = "without"; F.mates = m; redraw(); }
  else if ("x" in d) { if (/^m\d/.test(d.x)) { setMate(d.x.slice(1), ""); } else { F[d.x] = ""; syncF(); redraw(); } }
  else if (b.id === "fopen") { const o = $("#filt").classList.toggle("open"); b.setAttribute("aria-expanded", o); b.textContent = o ? "Hide Filters" : "Show Filters"; }
  else if (b.id === "clear") { F = F0(); syncF(); redraw(); }
  else if (b.id === "same") { const on = b.getAttribute("aria-pressed") === "true", t = b.textContent.toLowerCase(); F.venue = on ? "" : t.includes("home") ? "home" : t.includes("away") ? "away" : ""; F.role = on ? "" : t.includes("favorite") ? "fav" : t.includes("underdog") ? "dog" : ""; if (!on) F.w = "all"; syncF(); redraw(); }
});
const syncF = () => { for (const k in F) { const el = $("#f-" + k); if (el) el.value = F[k]; } };
app.addEventListener("input", e => {
  const { id, value } = e.target;
  if (id === "rz-q") { RZ.q = value; redraw(); return; }
  if (id === "b-q") { bq = value; redraw(); const q = $("#b-q"); q.focus(); q.setSelectionRange(bq.length, bq.length); }
  else if (id === "rz-team") location.hash = `nfl-redzone-${location.hash.includes("redzone-wr") ? "wr" : "rb"}${value ? "-" + value.toLowerCase() : ""}`;
  else if (id === "rz-sort") { RZ.sort = value; redraw(); }
  else if (id === "gray") { const s = $("#res")._stat; gray = { ...gray, [s]: e.target.checked }; store.set("gray", gray); redraw(); $("#gray")?.focus({ preventScroll: true }); }
  else if (id === "k") { if (value !== "" && +value >= 0) { K.k = Math.round(+value); redraw(); } }
  else if (id.startsWith("v-")) { V[id.slice(2)] = value.trim(); if (id === "v-att") V.sort = 0; saveV(); }
  else if (id.startsWith("b-")) { B[id.slice(2)] = value; saveB(); }
  else if (id === "mateadd") { const i = value.trim(); e.target.value = ""; if (i) setMate(i, "without"); }
  else if (id.startsWith("f-")) { F[id.slice(2)] = value.trim(); if (id === "f-w") F.wide = false; redraw(); }
});
const tip = $("#tip"), showTip = e => {
  const b = e.target.closest?.("[data-i],[data-rt]"); if (!b) { tip.hidden = true; return; }
  if (b.dataset.rt) tip.innerHTML = b.dataset.rt.split("|").map((t, i) => i ? esc(t) : `<b>${esc(t)}</b>`).join("<br>");
  else {
  const r = $("#res")._rows[b.dataset.i], s = $("#res")._stat; if (!r) return;
  tip.innerHTML = `<b>${r[s]} ${s === "td" ? "TDs" : S[s][0].toLowerCase()}${r.lg === "nba" && gray[s] && chances(r, s) != null ? ` on ${chances(r, s)} ${CHANCES[s][1]}` : ""}</b><br>${r.lg === "nba" ? dayName(r.date, { month: "short", day: "numeric", year: "numeric" }) : `${r.season} ${r.type === "REG" ? "week " + r.wk : r.type}`}, ${r.home ? "vs" : r.neutral ? "vs" : "at"} ${r.opp}<br>${r.pf > r.pa ? "Won" : r.pf < r.pa ? "Lost" : "Tied"} ${r.pf}–${r.pa}${r.spread == null ? "" : `, spread ${sgn(r.spread)}`}<br>${[r.pass_att ? r.pass_att + " attempts" : "", r.rush_att ? r.rush_att + " carries" : "", r.tgt ? r.tgt + " targets" : "", r.snap != null ? r.snap + "% of snaps" : "", r.min ? r.min + " minutes" : "", r.fga ? r.fga + " shots" : ""].filter(Boolean).join(", ")}`;
  }
  tip.hidden = false; const q = b.querySelector(b.dataset.rt ? "u" : "i").getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, q.left + q.width / 2 - w / 2)) + "px"; tip.style.top = Math.max(8, q.top - hh - 26) + "px";
};
for (const t of ["pointerover", "focusin", "click"]) document.addEventListener(t, showTip);
addEventListener("scroll", () => tip.hidden = true, { passive: true });

const q = $("#q"), hits = $("#hits");
function search() {
  const t = q.value.trim().toLowerCase(); if (t.length < 2 || !D) { hits.hidden = true; return; }
  const score = n => n.toLowerCase().startsWith(t) ? 0 : n.toLowerCase().split(" ").some(w => w.startsWith(t)) ? 1 : n.toLowerCase().includes(t) ? 2 : 9;
  const pl = [...Object.entries(D.nfl.players), ...Object.entries(D.nba.players)].map(([i, p]) => [score(p.n) - (PBY[i] ? .5 : 0), i, p]).filter(x => x[0] < 9 && x[0] !== 8.5).sort((a, b) => a[0] - b[0]).slice(0, 7);
  const tm = Object.values(TEAMS)
    .map(x => [Math.min(score(x.t.full), score(x.t.name), score(x.t.loc)), x]).filter(x => x[0] < 9)      // city or nickname, pro leagues ahead of college
    .sort((a, b) => a[0] - b[0] || LG().indexOf(a[1].lg) - LG().indexOf(b[1].lg) || a[1].t.full.localeCompare(b[1].t.full)).slice(0, 10);
  const exact = tm.some(([, x]) => [x.t.name, x.t.loc, x.t.full].some(n => n.toLowerCase() === t));      // a full team name puts teams above players
  const ph = pl.map(([, i, p]) => `<a href="#player-${i}">${head(i, 36)}${esc(p.n)}<small>${esc(p.t)} ${esc(p.p)}</small></a>`).join(""), th = tm.map(([, x]) => { const g = x.g.find(g => g.state !== "post") || x.g.at(-1); return `<a href="#game-${g.id}">${logo(x.lg, x.t, 30)}${esc(x.t.full)}<small>${lname(x.lg)}</small></a>`; }).join("");
  hits.innerHTML = (exact ? th + ph : ph + th) || `<p>No matches.</p>`; hits.hidden = false;
}
q.addEventListener("input", search); q.addEventListener("focus", search);
q.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const a = hits.querySelector("a"); if (a && !hits.hidden) { location.hash = a.getAttribute("href"); done(); } } if (e.key === "Escape") done(); });
const done = () => { hits.hidden = true; q.value = ""; }; hits.addEventListener("click", done);
document.addEventListener("click", e => { if (!e.target.closest(".search")) hits.hidden = true; });
$("#fmt").value = fmt; $("#fmt").addEventListener("change", e => { fmt = e.target.value; store.set("fmt", fmt); D && rerender(); });
addEventListener("hashchange", route);

/* ------------------------------------------------ staying fresh (skipped on claude.ai, which blocks outside requests) */
const idle = () => !document.hidden && !/INPUT|SELECT/.test(document.activeElement?.tagName);
async function scores() {
  if (document.hidden) return; let changed = false;
  for (const [lg, , path, qs] of D.leagues) {
    const live = D.games.filter(g => g.lg === lg && g.state !== "post" && new Date(g.utc) - Date.now() < 9e5 && Date.now() - new Date(g.utc) < 432e5);
    for (const t of new Set(live.map(g => g.et))) try { const j = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${t.replace(/-/g, "")}&limit=300${qs}`)).json();
      for (const e of j.events || []) { const g = G[e.id], c = e.competitions[0]; if (!g) continue; const was = JSON.stringify([g.state, g.status, g.away.score, g.home.score, g.away.win, g.home.win]); g.state = c.status.type.state; g.status = c.status.type.shortDetail;
        for (const x of c.competitors) { g[x.homeAway].score = g.state === "pre" ? null : x.score; g[x.homeAway].win = !!x.winner; }
        if (was !== JSON.stringify([g.state, g.status, g.away.score, g.home.score, g.away.win, g.home.win])) changed = true; } } catch {}
  }
  for (const g of D.games) {                       // starters go up about 30 minutes before tip; look once a minute until both teams are in
    const m = (new Date(g.utc) - Date.now()) / 6e4; if (!hasLineup(g) || m > 40 || m < -60 || fiveOf(g, "away")?.c && fiveOf(g, "home")?.c) continue;
    for (const s of ["away", "home"]) if (!fiveOf(g, s)?.c) try { const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/${g.id}/competitions/${g.id}/competitors/${g[s].id}/roster`)).json();
      const p = (j.entries || []).filter(e => e.starter).map(e => String(e.playerId)), at = i => POSL.nba.indexOf(D.nba.players[i].p);
      if (p.length === 5 && p.every(i => D.nba.players[i])) { (posted[g.id] ??= {})[s] = p.sort((a, b) => at(a) - at(b)); changed = true; } } catch {}
  }
  if (changed) settled(() => idle() && !location.hash.startsWith("#player") && rerender());
}
function odds() { if (!idle()) return; const s = document.createElement("script"), b = D.built; s.src = "data.js?" + Date.now(); s.onload = () => { s.remove(); if (window.DATA.built !== b) settled(() => { load(); if (!location.hash.startsWith("#player")) rerender(); }); }; s.onerror = () => s.remove(); document.head.append(s); }
if (window.DATA) load();
route();
if (D && !/claude/.test(location.host)) { scores(); setInterval(scores, 6e4); setInterval(odds, 3e5); }
}
