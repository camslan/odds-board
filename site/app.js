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
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());   // US sports day
const dayDate = d => new Date(d + "T12:00:00");
const dayName = (d, o) => dayDate(d).toLocaleDateString("en-US", o);
const longDay = d => d === today() ? "Today, " + dayName(d, { month: "long", day: "numeric" }) : dayName(d, { weekday: "long", month: "long", day: "numeric" });
const clock = g => g.tbd ? "Time TBD" : new Date(g.utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

let D, G, P, PBY, TEAMS;
function load() {
  D = window.DATA; G = Object.fromEntries(D.games.map(g => [g.id, g]));
  P = D.props; PBY = {}; for (const p of P) (PBY[p.pid] ??= []).push(p);
  TEAMS = {}; for (const g of D.games) for (const s of ["away", "home"]) (TEAMS[g.lg + g[s].id] ??= { t: g[s], lg: g.lg, g: [] }).g.push(g);
  logs = {}; played = {}; outs = {};
}
const LG = () => D.leagues.map(l => l[0]);
const lname = k => D.leagues.find(l => l[0] === k)[1];

/* ------------------------------------------------ prices (whole cents) */
let fmt = store.get("fmt", "c");
const live = p => p != null && p > 0 && p < 100;
const money = p => { if (!live(p)) return "–"; if (fmt === "p") return Math.round(p) + "%"; if (fmt === "c") return n1(p) + "¢"; const o = p >= 50 ? -p / (100 - p) * 100 : (100 - p) / p * 100; return (o > 0 ? "+" : "−") + Math.abs(Math.round(o)); };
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
    const [season, wk, type, date, wd, time, away, home, as, hs, spread, total, roof, div, ar, hr, neutral] = games[r[0]];
    const h = r[1] === home, o = { gi: r[0], season, wk, type, date, wd, team: r[1], opp: h ? away : home, home: h && !neutral, away: !h && !neutral, neutral, pf: h ? hs : as, pa: h ? as : hs, total, roof, div, rest: h ? hr : ar,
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
  return { p, pl, r, g, sp, rows, lack, hr, ask, e, k: r[0], avg: avg(rows.map(x => x[p.s])), l5: rate(all.slice(0, 5), p.s, r[0]), team: pl.t };
}
const rowHTML = x => { const { p, pl, rows, k } = x, h = hitsOf(rows, p.s, k);
  return `<a class="row" href="#player-${p.pid}-${slug(p.s)}">${head(p.pid)}
  <div class="who"><p><strong>${esc(pl.n)}</strong> <small class="w">${esc(pl.t)} ${esc(pl.p)}</small>${inj(pl, 1)}</p><div class="ln"><span>${lineText(p.s, k).replace("yards", "yds").replace("attempts", "att").replace("Pts + Reb + Ast", "PRA")}</span><small>${money(x.ask)}</small></div><p><small><span class="nw">${esc(pl.t)} ${esc(pl.p)} </span>${x.sp.me === "home" ? "vs" : "at"} ${esc(x.sp.opp.ab)}${x.sp.sp != null ? ", " + sgn(x.sp.sp) : ""}${x.lack.length ? `, <span class="wo">w/o ${x.lack.length === 1 ? esc(surname(person(x.lack[0]).n)) : x.lack.length + " out"}</span>` : ""}</small></p></div>
  <div class="st"><small>Edge</small>${edgeHTML(x.e)}</div>
  <div class="st x"><small>Hit rate</small><b>${x.hr == null ? "–" : Math.round(x.hr) + "%"}</b></div>
  <div class="st x"><small>Last 5</small><b>${x.l5 == null ? "–" : Math.round(x.l5) + "%"}</b></div>
  <div class="st x"><small>Average</small><b>${n1(x.avg)}</b></div>
  <div class="mini">${rows.length ? mini(rows, p.s, k) : ""}<small>${rows.length ? `${h}/${rows.length}, avg ${n1(x.avg)}` : "No matching games"}</small></div></a>`; };
const inj = (pl, short) => { const i = pl.inj; if (!i) return ""; if (i[0] == null) return ` <small class="inj">${short ? (i[1] === "Day-To-Day" ? "DTD" : esc(i[1])) : esc(i[1] === "Day-To-Day" ? "Day to day" : i[1]) + (i[2] ? ", " + esc(i[2]) : "")}</small>`; return ` <small class="inj" title="Week ${i[0]} injury report">${short ? `${i[1] === "Questionable" ? "Q" : i[1] === "Doubtful" ? "D" : "Out"} wk ${i[0]}` : `${esc(i[1])}, ${esc(i[2] || "undisclosed")} (week ${i[0]} report)`}</small>`; };

/* ------------------------------------------------ the props board, shared by the Props page and each game page */
const B = store.get("board", { w: "10", sort: "", pos: "", group: false, venue: false, role: false }); B.outs ??= true; let bq = "", bgame = "";
function board(lg, cat, gid, wide) {
  const stats = CATS[lg][cat], have = stats.filter(s => P.some(p => p.lg === lg && p.s === s && (!gid || p.gid === gid)));
  const stat = have.includes(B.stat) ? B.stat : have[0]; const td = stat === "td";
  let ps = P.filter(p => p.lg === lg && p.s === stat && G[p.gid] && (!gid || p.gid === gid));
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
  <p class="lede">Edge is the hit rate minus Kalshi’s price, in points. ${B.venue || B.role ? `Only counting past games ${[B.venue && "at the same venue type (home or away)", B.role && "in the same role (favorite or underdog)"].filter(Boolean).join(" and ")} as this one.` : "Tap a player for every line, splits and filters."}${lg === "nba" && B.outs ? " Only counting games each player’s ruled-out teammates missed." : ""}${gone.size ? ` Hidden because they are ruled out: ${esc([...gone].join(", "))}.` : ""}</p>
  <div class="${wide ? "wide" : ""}" style="margin-top:10px">${list}</div>`;
}

/* ------------------------------------------------ schedule */
const count = (lg, d) => D.games.filter(g => g.lg === lg && g.day === d).length;
const defaultLeague = () => LG().find(l => count(l, today())) || LG().map(l => [l, D.games.find(g => g.lg === l && g.day > today())?.day || "9"]).sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)[0][0];
let pick = {}, cbbf = "";
function odd(main, sub, fav) { return `<div class="odd${fav ? " fav" : ""}">${main}${sub ? `<small${fav ? ' style="color:inherit"' : ""}>${sub}</small>` : ""}</div>`; }
function gameCard(g) {
  const l = lines(g), fav = l.mid && l.mid[0] !== l.mid[1] ? (l.mid[0] > l.mid[1] ? 0 : 1) : -1, inplay = g.state === "in", done = g.state === "post";
  const row = (s, i) => { const t = g[s];
    return `<div class="team${done && !t.win && (g.away.win || g.home.win) ? " lost" : ""}">${logo(g.lg, t)}<div><strong>${t.rank ? `<sup>${t.rank}</sup>` : ""}${esc(t.short)}</strong><small>${esc(t.rec)}</small></div>${t.score != null ? `<em>${esc(t.score)}</em>` : ""}</div>
    ${odd(money(l.ml[i]), "", i === fav)}${l.sp ? odd(sgn(l.sp[i][0]), money(l.sp[i][1])) : odd("–")}${l.tot ? odd((i ? "U " : "O ") + l.tot[i][0], money(l.tot[i][1])) : odd("–")}`; };
  const dk = g.dk && g.dk.spread != null ? `${esc(g.dk.book)}: ${g.dk.spread === 0 ? "PK" : esc((g.dk.spread < 0 ? g.home : g.away).ab) + " −" + Math.abs(g.dk.spread)}${g.dk.total ? `, total ${g.dk.total}` : ""}` : "";
  const np = P.filter(p => p.gid === g.id).length;
  return `<a class="game" href="#game-${g.id}"><div class="gt"><div class="h${inplay ? " live" : ""}">${g.state === "pre" ? `<b style="color:var(--ink)">${clock(g)}</b>${g.tv ? " · " + esc(g.tv) : ""}` : esc(g.status)}</div><div class="h">Win</div><div class="h">Spread</div><div class="h">Total</div>${row("away", 0)}${row("home", 1)}</div>
  <div class="gf">${g.note ? `<span>${esc(g.note)}</span>` : ""}${dk ? `<span>${dk}</span>` : ""}${np ? `<span style="color:var(--ink);font-weight:600">${np} Player Props</span>` : ""}</div></a>`;
}
function sub(lg, on) { return lg in CATS ? `<div class="sub"><a href="#${lg}"${on ? "" : ' aria-current="page"'}>Schedule</a><a href="#${lg}-props"${on ? ' aria-current="page"' : ""}>Player Props</a></div>` : ""; }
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
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>${lname(lg)} Schedule</h1>${sub(lg)}</div>${strip}${note}${rail ? `<div class="cols"><div>${body}</div>${rail}</div>` : body}</div>`;
  scrollTo0(".days", "[aria-pressed=true]");
}
const scrollTo0 = (box, sel) => { const b = $(box), s = b?.querySelector(sel); if (s) b.scrollLeft = s.offsetLeft - b.offsetLeft - 40; };

/* ------------------------------------------------ props page */
function propsPage(lg, cat) {
  const cats = Object.keys(CATS[lg]); cat = cats.includes(cat) ? cat : cats.find(c => P.some(p => p.lg === lg && CATS[lg][c].includes(p.s))) || cats[0];
  const gs = [...new Set(P.filter(p => p.lg === lg).map(p => p.gid))].map(i => G[i]).filter(Boolean).sort((a, b) => a.utc < b.utc ? -1 : 1);
  if (bgame && !gs.some(g => g.id === bgame)) bgame = "";
  app.innerHTML = `<div class="wrap"><div class="pagehead"><h1>${lname(lg)} Player Props</h1>${sub(lg, 1)}</div><div class="board">
  <nav class="pills scroll" aria-label="Prop type">${cats.map(c => `<a href="#${lg}-props-${c}"${c === cat ? ' aria-current="page"' : ""}>${catName(c)}</a>`).join("")}</nav>
  <div class="gchips scroll"><button class="all" data-game="" aria-pressed="${!bgame}">All games<small>${gs.length} listed</small></button>${gs.map(g => `<button data-game="${g.id}" aria-pressed="${bgame === g.id}">${logo(lg, g.away, 20)}<span>${esc(g.away.ab)}</span><time>${g.day === today() ? "Today" : dayName(g.day, { weekday: "short" })}<br>${clock(g)}</time>${logo(lg, g.home, 20)}<span>${esc(g.home.ab)}</span></button>`).join("")}</div>
  <div id="bd">${board(lg, cat, bgame, true)}</div></div></div>`;
  redraw = () => { $("#bd").innerHTML = board(lg, cat, bgame, true); };
}
let redraw = () => {};

/* ------------------------------------------------ game page */
let gcat = "";
function gamePage(id) {
  const g = G[id]; if (!g) return missing("That game is no longer on the board.");
  const l = lines(g), pr = prob(g), done = g.state !== "pre", dk = g.dk, cats = g.lg in CATS ? Object.keys(CATS[g.lg]).filter(c => P.some(p => p.gid === id && CATS[g.lg][c].includes(p.s))) : [];
  const tm = s => `<div>${logo(g.lg, g[s], 100)}<h2>${g[s].rank ? g[s].rank + " " : ""}${esc(g[s].full)}</h2><small>${esc(g[s].rec)}</small></div>`;
  const dsp = i => dk?.spread == null ? "–" : sgn(i ? dk.spread : -dk.spread);
  const trs = ["away", "home"].map((s, i) => `<tr><td>${esc(g[s].ab)}</td><td>${money(l.ml[i])}</td><td>${dk ? am(dk.ml[i]) : "–"}</td><td>${l.sp ? `${sgn(l.sp[i][0])} <span style="color:var(--mute)">${money(l.sp[i][1])}</span>` : "–"}</td><td>${dsp(i)}</td><td>${l.tot ? `${i ? "U" : "O"} ${l.tot[i][0]} <span style="color:var(--mute)">${money(l.tot[i][1])}</span>` : "–"}</td><td>${dk?.total ? (i ? "U " : "O ") + dk.total : "–"}</td></tr>`).join("");
  const sr = near(g.k?.spread, 2), tr = near(g.k?.total, 1);
  const spread = [...(g.k?.spread || [])].sort((a, b) => a[0] === b[0] ? (a[0] === "away" ? b[1] - a[1] : a[1] - b[1]) : a[0] === "away" ? -1 : 1);
  app.innerHTML = `<section class="hero" style="--ca:#${esc(g.away.color)};--ch:#${esc(g.home.color)}"><div class="wrap"><a class="back" href="#${g.lg}">‹ ${lname(g.lg)} Schedule</a>
  <div class="vs">${tm("away")}<div class="mid">${done ? `<strong class="sc">${esc(g.away.score)} – ${esc(g.home.score)}</strong>${esc(g.status)}` : `<strong>${clock(g)}</strong>${longDay(g.day)}`}<br>${esc(g.tv)}${g.venue ? `<br>${esc(g.venue)}` : ""}${g.note ? `<br>${esc(g.note)}` : ""}</div>${tm("home")}</div>
  ${pr != null && g.state !== "post" ? `<div class="prob"><p><span>${Math.round(pr)}%</span><span>${100 - Math.round(pr)}%</span></p><div><i style="width:${pr}%;background:#${esc(g.away.color)}"></i><i style="width:${100 - pr}%;background:#${esc(g.home.color)}"></i></div><small>Kalshi chance to win, from ${Math.round(g.k.ml[0][4] + g.k.ml[1][4]).toLocaleString("en-US")} contracts traded</small></div>` : ""}</div></section>
  <div class="wrap">
  <section class="sect"><h2>Game Odds</h2>${g.k || dk ? `<div class="scroll"><table><thead><tr><th></th><th>Win, Kalshi</th><th>${esc(dk?.book || "Book")}</th><th>Spread, Kalshi</th><th>${esc(dk?.book || "Book")}</th><th>Total, Kalshi</th><th>${esc(dk?.book || "Book")}</th></tr></thead><tbody>${trs}</tbody></table></div>` : `<p class="empty">No odds are posted for this game yet.</p>`}</section>
  ${cats.length ? `<section class="sect"><h2>Player Props</h2><div class="board"><nav class="pills scroll" aria-label="Prop type">${cats.map(c => `<button data-cat="${c}">${catName(c)}</button>`).join("")}</nav><div id="bd"></div></div></section>` : g.lg in CATS && g.state === "pre" ? `<section class="sect"><h2>Player Props</h2><p class="empty" style="padding:0">Kalshi has not listed player markets for this game yet. They usually appear closer to the start.</p></section>` : ""}
  ${sr || tr ? `<section class="sect"><h2>Every Spread and Total on Kalshi</h2><div class="mk">${spread.length ? `<div class="lad"><table><thead><tr><th>Spread</th><th>Buy</th><th>Last</th><th>Volume</th></tr></thead><tbody>${spread.map(r => `<tr class="${r === sr ? "on" : ""}"><td>${esc(g[r[0]].ab)} −${r[1]}</td><td>${money(r[4])}</td><td>${money(r[5])}</td><td>${r[6].toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>` : ""}${g.k.total ? `<div class="lad"><table><thead><tr><th>Total</th><th>Over</th><th>Under</th><th>Volume</th></tr></thead><tbody>${g.k.total.map(r => `<tr class="${r === tr ? "on" : ""}"><td>${r[0]}</td><td>${money(r[3])}</td><td>${money(noAsk(r.slice(1)))}</td><td>${r[5].toLocaleString("en-US")}</td></tr>`).join("")}</tbody></table></div>` : ""}</div></section>` : ""}</div>`;
  redraw = () => { if (!cats.length) return; const c = cats.includes(gcat) ? gcat : cats[0]; document.querySelectorAll("[data-cat]").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === c)); $("#bd").innerHTML = board(g.lg, c, id, true); };
  redraw();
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
const gamesOf = (lg, id) => played[id] ??= new Map(D[lg].players[id].g.map(x => [x[0], x[1]]));      // game -> team he played it for
function withMates(rows, pl, mates) {
  const ids = Object.keys(mates || {}); if (!ids.length || !rows.length) return rows;
  // seasons before a teammate first played here say nothing about life without him
  const from = ids.map(i => { const { players, games } = D[rows[0].lg], q = players[i].g.find(z => z[1] === pl.t); return q ? games[q[0]][0] : 0; });
  return rows.filter(x => x.team === pl.t && from.every(y => x.season >= y) && ids.every(i => (gamesOf(x.lg, i).get(x.gi) === x.team) === (mates[i] === "with")));
}
const isOut = (pl, g) => !!pl.inj && pl.inj[0] == null && pl.inj[1] === "Out" && !(g && pl.inj[3] && pl.inj[3] <= g.day);      // expected back by game day = not ruled out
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
  const mopt = f => mates.filter(([, x]) => f(x)).map(([i, x]) => `<option value="${i} ">${esc(x.n)} (${esc(x.p)})</option>`).join(""), grp = (t, h) => h ? `<optgroup label="${t}">${h}</optgroup>` : "", ro = ruledOut(lg, pl, g).filter(i => i !== pid)
  const opps = [...new Set(all.map(r => r.opp))].sort(), acts = nba ? { min: 1, fga: 1, fg3a: 1, fta: 1 } : { rush_att: all.some(r => r.rush_att > 2), tgt: all.some(r => r.tgt > 1), pass_att: pl.p === "QB", snap: true };
  const sel = (id, label, o, v, any = "Any") => `<label>${label}<select id="f-${id}">${any ? `<option value="">${any}</option>` : ""}${Object.entries(o).map(([k, t]) => `<option value="${k}"${k === String(v) ? " selected" : ""}>${esc(Array.isArray(t) ? t[0] : t)}</option>`).join("")}</select></label>`;
  app.innerHTML = `<div class="pp"><div class="wrap" style="padding-top:18px"><a class="back" href="#${g ? "game-" + g.id : lg + "-props"}">‹ ${g ? `${esc(g.away.ab)} at ${esc(g.home.ab)}` : "Player Props"}</a>
  <div class="phead">${head(pid, 120)}<div><h1>${esc(pl.n)}</h1><p>${esc(pl.t)} ${esc(pl.p)}${pl.no != null ? ` #${pl.no}` : ""}${g ? `. ${sp.me === "home" ? "Home vs" : "Away at"} ${esc(sp.opp.full)}, ${g.day === today() ? "today" : dayName(g.day, { weekday: "short", month: "short", day: "numeric" })} ${clock(g)}${sp.sp != null ? `, ${sgn(sp.sp)}` : ""}${g.dk?.total ? `, total ${g.dk.total}` : ""}` : ""}</p>${pl.inj ? `<p>${inj(pl)}</p>` : ""}</div></div>
  <nav class="pills scroll" id="stats" aria-label="Stat">${used.map(s => `<a href="#player-${pid}-${slug(s)}"${s === stat ? ' aria-current="page"' : ""}>${S[s][0]}</a>`).join("")}</nav>
  <div class="lines scroll" id="lines">${p ? p.r.map(r => `<button data-k="${r[0]}">${r[0]}+<small>${money(r[3])}</small></button>`).join("") : ""}<label>${p ? "Or any number" : "No Kalshi line. Set your own"} <input type="number" id="k" min="0" step="1" inputmode="numeric"></label></div>
  <div class="pgrid board"><div id="res"></div><aside class="filt" id="filt"><h2>Filter Games<span><button id="fopen" aria-expanded="false" aria-controls="fg">Show Filters</button><button id="clear">Clear All</button></span></h2>
  ${sp && (sp.fav != null || sp.home || sp.away) ? `<button class="tog" id="same" aria-pressed="false">Match ${nba ? "This Game" : "This Week"}<small>${[sp.home ? "Home" : sp.away ? "Away" : "", sp.fav == null ? "" : sp.fav ? "favorite" : "underdog"].filter(Boolean).join(", ")}</small></button>` : ""}
  <div class="fg" id="fg">${sel("w", "Sample", samplesFor(lg), F.w, "").replace("<label>", '<label class="full">')}${Object.entries(FILTERS[lg]).map(([k, [t, o]]) => sel(k, t, o, F[k])).join("")}
  ${Object.entries(MINS).filter(([k]) => acts[k]).map(([k, t]) => `<label>${t}<input id="f-${k}" type="number" min="0" inputmode="numeric" placeholder="Any" value="${F[k]}"></label>`).join("")}
  ${sel("opp", "Opponent", Object.fromEntries(opps.map(o => [o, o])), F.opp)}</div>
  <div class="mates"><h3>Teammates</h3>${ro.length ? `<button class="tog" id="outs" aria-pressed="false">Without Ruled-Out Teammates<small>${ro.map(i => esc(D[lg].players[i].n)).join(", ")}</small></button>` : nba && g ? `<p>No regulars on ${esc(pl.t)} are ruled out for this game.</p>` : ""}<div id="mlist"></div>
  <label>Add a Teammate<select id="mateadd"><option value="">Choose a player</option>${grp("Ruled out", mopt(x => x.t === pl.t && nba && isOut(x, g)))}${grp("On the team", mopt(x => x.t === pl.t && !(nba && isOut(x, g))))}${grp("No longer on the team", mopt(x => x.t !== pl.t))}</select></label></div></aside></div></div></div>`;
  gctx = { pid, g }; redraw = () => playerResults(pid, pl, stat, p, g, sp); redraw(); scrollTo0("#lines", "[aria-pressed=true]"); scrollTo0("#stats", "[aria-current]");
}
function playerResults(pid, pl, stat, p, g, sp) {
  const lg = lgOf(pid), nba = lg === "nba", FL = FILTERS[lg];
  const k = K.k, rows = filtered(pid, stat, F), v = rows.map(r => r[stat]), h = hitsOf(rows, stat, k), hr = rate(rows, stat, k), rung = p?.r.find(r => r[0] === k), ask = rung?.[3], e = hr != null && live(ask) ? hr - ask : null;
  document.querySelectorAll("[data-k]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.k === k)); if (document.activeElement?.id !== "k") $("#k").value = k;
  const same = $("#same"), on = sp && F.venue === (sp.home ? "home" : sp.away ? "away" : "") && F.role === (sp.fav == null ? "" : sp.fav ? "fav" : "dog"); same?.setAttribute("aria-pressed", !!on);
  const act = [...Object.keys(FL).filter(x => F[x]).map(x => [x, FL[x][1][F[x]][0] + (x === "def" ? " defenses" : "")]), ...Object.keys(MINS).filter(x => F[x] !== "").map(x => [x, MINS[x].replace(", at least", "") + ` ${F[x]}+`]), ...(F.opp ? [["opp", "vs " + F.opp]] : []), ...Object.entries(F.mates).map(([i, m]) => ["m" + i, `${m === "with" ? "With" : "Without"} ${D[lg].players[i].n}`])];
  const of = outFilter(pid, g), want = Object.keys(of.use), low = of.skip.filter(i => !(i in F.mates)), names = a => a.map(i => D[lg].players[i].n).join(" and ");
  $("#outs")?.setAttribute("aria-pressed", want.length > 0 && want.every(i => F.mates[i] === "without"));
  $("#mlist").innerHTML = Object.entries(F.mates).map(([i, m]) => `<div class="mate"><span>${esc(D[lg].players[i].n)}${inj(D[lg].players[i], 1)}</span><button data-mm="${i}" aria-label="Change to ${m === "with" ? "without" : "with"} ${esc(D[lg].players[i].n)}">${m === "with" ? "With" : "Without"}</button><button data-x="m${i}" aria-label="Remove ${esc(D[lg].players[i].n)}">×</button></div>`).join("");
  const bars = rows.slice(0, 40).reverse(), max = Math.max(1, k * 1.15, ...bars.map(r => r[stat])) * 1.08, cw = $("#res").clientWidth, lab = cw / bars.length >= 21, xl = cw / bars.length >= 34;
  const dr = g && defRank(lg, D[lg].season, pl.p, stat, sp.opp.ab);
  const split = [["Last 5", { w: "5" }], ["Last 10", { w: "10" }], ["This season", { w: "s" }], ["Home", { venue: "home" }], ["Away", { venue: "away" }], ["Favorite", { role: "fav" }], ["Underdog", { role: "dog" }], ["Wins", { res: "w" }], ["Losses", { res: "l" }], ["Top 10 defenses", { def: "tough" }], ["Bottom 10 defenses", { def: "soft" }], ...(nba ? [["Back-to-back", { when: "b2b" }], ["Two or more days off", { when: "long" }], ["30+ minutes", { min: "30" }]] : pl.p === "RB" ? [["15+ carries", { rush_att: "15" }]] : pl.p === "QB" ? [["35+ attempts", { pass_att: "35" }]] : [["7+ targets", { tgt: "7" }]])];
  const tid = [...new Set([...Object.keys(F.mates), ...want, ...low])], tm = tid.flatMap(i => [["Without " + D[lg].players[i].n, { [i]: "without" }], ["With " + D[lg].players[i].n, { [i]: "with" }]]);
  if (Object.keys(F.mates).length > 1) tm.unshift(["Your teammate filters together", F.mates]);
  const cells = (r, s, line) => { const n = r.length, x = rate(r, s, line); return `<td>${n ? Math.round(x) + "%" : "–"}<span class="pct"><i style="width:${x || 0}%"></i></span></td><td>${n ? `${hitsOf(r, s, line)} of ${n}` : "0"}</td><td>${n1(avg(r.map(q => q[s])))}</td>`; };
  const C = { pass_cmp: "Cmp", pass_att: "Att", pass_yds: "Pass yds", pass_td: "Pass TD", pass_int: "Int", rush_att: "Car", rush_yds: "Rush yds", rr_yds: "R+R yds", tgt: "Tgt", rec: "Rec", rec_yds: "Rec yds", td: "TD", snap: "Snap", min: "Min", pts: "Pts", reb: "Reb", ast: "Ast", fg3: "3PM", fg3a: "3PA", fga: "FGA", fta: "FTA", stl: "Stl", blk: "Blk", pra: "PRA" };
  const cols = nba ? ["min", "pts", "reb", "ast", "pra", "fg3", "fg3a", "fga", "fta", "stl", "blk"] : pl.p === "QB" ? ["pass_cmp", "pass_att", "pass_yds", "pass_td", "pass_int", "rush_att", "rush_yds", "td", "snap"] : pl.p === "RB" ? ["rush_att", "rush_yds", "tgt", "rec", "rec_yds", "rr_yds", "td", "snap"] : ["tgt", "rec", "rec_yds", "rush_att", "rush_yds", "td", "snap"]; if (!cols.includes(stat)) cols.unshift(stat);
  $("#res").innerHTML = `<div class="big"><div><b>${hr == null ? "–" : Math.round(hr) + "%"}</b><small>hit ${lineText(stat, k).replace(/ [A-Z](?=[a-z])/g, m => m.toLowerCase())} in ${h} of ${rows.length} games</small></div>${rung ? `<div><b>${money(ask)}</b><small>Kalshi price</small></div><div>${edgeHTML(e)}<small>Edge, points</small></div>` : ""}<div><b>${n1(avg(v))}</b><small>Average</small></div><div><b>${n1(med(v))}</b><small>Median</small></div></div>
  ${act.length ? `<div class="act">${act.map(([x, t]) => `<button data-x="${x}" aria-label="Remove filter ${esc(t)}">${esc(t)} ×</button>`).join("")}</div>` : ""}
  ${low.length ? `<p class="lede" style="margin:0 0 14px">${esc(names(low))} ${low.length > 1 ? "are" : "is"} also ruled out, but adding ${low.length > 1 ? "them" : "that filter"} would leave fewer than 5 games, so ${low.length > 1 ? "they are" : "it is"} not applied.</p>` : ""}
  ${rows.length ? `<div class="chart"><div class="plot">${bars.map((r, i) => `<button class="${r[stat] >= k ? "" : "m"}" data-i="${rows.indexOf(r)}" aria-label="${yr(lg, r.season)} ${when(r)} ${r.home ? "vs" : "at"} ${r.opp}: ${r[stat]}">${lab ? `<span>${r[stat]}</span>` : ""}<i style="height:${Math.max(1.5, r[stat] / max * 88)}%"></i></button>`).join("")}</div><div class="pl"><div class="thr" style="bottom:${(k - .5) / max * 88}%"><span>${k - .5}</span></div></div>${xl ? `<div class="xl" aria-hidden="true">${bars.map(r => `<span>${r.home ? "" : r.neutral ? "" : "@"}${r.opp}<br>${when(r).replace("wk ", "W")}</span>`).join("")}</div>` : `<div class="xl"><span style="text-align:left;max-width:none">Oldest</span><span style="text-align:right;max-width:none">Latest${rows.length > 40 ? " 40 shown" : ""}</span></div>`}</div>` : `<p class="empty">No games match all of those filters. Remove one to widen the search.</p>`}
  ${dr && !["pass_int"].includes(stat) ? `<p class="fact">${esc(sp.opp.full)} ${dr[1] <= 10 ? "are tough here" : dr[1] >= (nba ? 21 : 23) ? "are soft here" : "are about average here"}: they allow ${dr[0]} ${(stat === "pra" ? "combined points, rebounds and assists" : stat === "rr_yds" ? "rush yards" : stat === "td" ? "touchdowns" : S[stat][0].replace("TDs", "touchdowns")).toLowerCase()} a game to opposing ${nba ? { G: "guard", F: "forward", C: "center" }[pl.p] : pl.p}s, ranked ${dr[1]} of ${nba ? 30 : 32} (1 allows the fewest).</p>` : ""}
  ${p && p.r.length > 1 ? `<h2>Every Kalshi Line</h2><div class="scroll"><table class="splits"><thead><tr><th>Line</th><th>Price</th><th>Hit rate</th><th>Hits</th><th>Edge</th></tr></thead><tbody>${p.r.map(r => { const x = rate(rows, stat, r[0]); return `<tr><td><button data-k="${r[0]}" aria-pressed="${r[0] === k}">${r[0]}+</button></td><td>${money(r[3])}</td><td>${x == null ? "–" : Math.round(x) + "%"}<span class="pct"><i style="width:${x || 0}%"></i></span></td><td>${hitsOf(rows, stat, r[0])} of ${rows.length}</td><td>${edgeHTML(x != null && live(r[3]) ? x - r[3] : null)}</td></tr>`; }).join("")}</tbody></table></div>` : ""}
  ${tm.length ? `<h2>With and Without Teammates</h2><p class="lede">${samplesFor(lg).all}, ${lineText(stat, k)}, games for ${esc(pl.t)} only.</p><div class="scroll"><table class="splits"><thead><tr><th>Teammate</th><th>Hit rate</th><th>Hits</th><th>Average</th></tr></thead><tbody>${tm.map(([t, m]) => `<tr><td>${esc(t)}</td>${cells(filtered(pid, stat, { ...F0(), w: "all", mates: m }), stat, k)}</tr>`).join("")}</tbody></table></div>` : ""}
  <h2>Splits for ${lineText(stat, k)}</h2><p class="lede">${samplesFor(lg).all} unless noted${Object.keys(F.mates).length ? ", with your teammate filters applied" : ""}. Tap one to filter the chart and log.</p><div class="scroll"><table class="splits"><thead><tr><th>Split</th><th>Hit rate</th><th>Hits</th><th>Average</th></tr></thead><tbody>${split.map(([t, f], i) => `<tr><td><button data-split='${esc(JSON.stringify(f))}'>${t}</button></td>${cells(filtered(pid, stat, { ...F0(), w: "all", mates: F.mates, ...f }), stat, k)}</tr>`).join("")}</tbody></table></div>
  <h2>Game Log</h2><div class="scroll"><table class="log"><thead><tr><th>Game</th><th>Spread</th><th>Result</th>${cols.map(c => `<th>${C[c]}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr><td>${nba ? shortDate(r.date) + "/" + r.date.slice(2, 4) : r.season + " " + when(r)}${nba && r.type !== "REG" ? " " + r.type : ""} ${r.home ? "vs" : r.neutral ? "vs" : "at"} ${r.opp}</td><td>${r.spread == null ? "–" : sgn(r.spread)}</td><td>${r.pf > r.pa ? "W" : r.pf < r.pa ? "L" : "T"} ${r.pf}–${r.pa}</td>${cols.map(c => `<td class="${c === stat ? r[c] >= k ? "h" : "ms" : ""}">${c === "snap" ? r[c] == null ? "–" : r[c] + "%" : r[c]}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  $("#res")._rows = rows; $("#res")._stat = stat;
}
const missing = t => { app.innerHTML = `<div class="wrap"><p class="empty">${t}</p><p><a href="#today" style="text-decoration:underline">Go to today’s Schedule</a></p></div>`; redraw = () => {}; };

/* ------------------------------------------------ router + events */
let last = null;
function route() {
  if (!D) { app.innerHTML = `<div class="wrap"><p class="empty">No data yet. Run <code>python build.py</code> to create data.js, then reload.</p></div>`; return; }
  const h = location.hash.slice(1), a = h.split("-"); let lg; redraw = () => {};
  if (a[0] === "game") { lg = G[a[1]]?.lg; gamePage(a[1]); }
  else if (a[0] === "player") { const m = h.match(/^player-(\d+(?:-\d+)?)-?([a-z].*)?$/); const pid = m?.[1]; lg = person(pid) ? lgOf(pid) : "nfl"; playerPage(pid, m?.[2]); }
  else { lg = LG().includes(a[0]) ? a[0] : defaultLeague(); a[1] === "props" && lg in CATS ? propsPage(lg, a.slice(2).join("-")) : schedule(lg); }
  $("#leagues").innerHTML = D.leagues.map(([k, n]) => { const c = count(k, today()); return `<a href="#${k}"${k === lg ? ' aria-current="page"' : ""}>${n}${c ? `<small>${c}<span class="vh"> games today</span></small>` : ""}</a>`; }).join("");
  const old = (Date.now() - new Date(D.built)) / 36e5;
  $("#stamp").innerHTML = `Odds as of ${new Date(D.built).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${old > 6 ? ` <b>(${Math.round(old)} hours old, run the build again for current prices)</b>` : ""}. NFL stats through ${dayName(D.nfl.through, { month: "short", day: "numeric" })}, NBA through ${dayName(D.nba.through, { month: "short", day: "numeric" })}.`;
  if (last !== h && last !== null && !(h.startsWith("player-") && last.startsWith(h.split("-").slice(0, 3).join("-"))) && !(a[1] === "props" && last.includes("-props"))) { scrollTo(0, 0); app.focus({ preventScroll: true }); }
  last = h;
}
const rerender = () => { const y = scrollY; route(); scrollTo(0, y); };
const saveB = () => { store.set("board", B); redraw(); };
app.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if ("day" in d) { pick[location.hash.slice(1).split("-")[0] in CATS || LG().includes(location.hash.slice(1)) ? location.hash.slice(1).split("-")[0] : defaultLeague()] = d.day; rerender(); }
  else if ("cbb" in d) { cbbf = d.cbb; rerender(); }
  else if ("game" in d) { bgame = d.game; const x = $(".gchips").scrollLeft; rerender(); $(".gchips").scrollLeft = x; }
  else if ("cat" in d) { gcat = d.cat; redraw(); }
  else if ("stat" in d) { B.stat = d.stat; saveB(); }
  else if ("tog" in d) { B[d.tog] = !B[d.tog]; saveB(); }
  else if ("k" in d) { K.k = +d.k; redraw(); }
  else if ("split" in d) { F = { ...F0(), w: "all", mates: F.mates, ...JSON.parse(d.split) }; syncF(); redraw(); $("#lines").scrollIntoView({ block: "start" }); }
  else if ("mm" in d) { F.mates = { ...F.mates, [d.mm]: F.mates[d.mm] === "with" ? "without" : "with" }; redraw(); }
  else if (b.id === "outs") { const { use } = outFilter(gctx.pid, gctx.g), on = b.getAttribute("aria-pressed") === "true", m = { ...F.mates }; for (const i in use) if (on) delete m[i]; else m[i] = "without"; F.mates = m; redraw(); }
  else if ("x" in d) { if (/^m\d/.test(d.x)) { const m = { ...F.mates }; delete m[d.x.slice(1)]; F.mates = m; } else F[d.x] = ""; syncF(); redraw(); }
  else if (b.id === "fopen") { const o = $("#filt").classList.toggle("open"); b.setAttribute("aria-expanded", o); b.textContent = o ? "Hide Filters" : "Show Filters"; }
  else if (b.id === "clear") { F = F0(); syncF(); redraw(); }
  else if (b.id === "same") { const on = b.getAttribute("aria-pressed") === "true", t = b.textContent.toLowerCase(); F.venue = on ? "" : t.includes("home") ? "home" : t.includes("away") ? "away" : ""; F.role = on ? "" : t.includes("favorite") ? "fav" : t.includes("underdog") ? "dog" : ""; if (!on) F.w = "all"; syncF(); redraw(); }
});
const syncF = () => { for (const k in F) { const el = $("#f-" + k); if (el) el.value = F[k]; } };
app.addEventListener("input", e => {
  const { id, value } = e.target;
  if (id === "b-q") { bq = value; redraw(); const q = $("#b-q"); q.focus(); q.setSelectionRange(bq.length, bq.length); }
  else if (id === "k") { if (value !== "" && +value >= 0) { K.k = Math.round(+value); redraw(); } }
  else if (id.startsWith("b-")) { B[id.slice(2)] = value; saveB(); }
  else if (id === "mateadd") { const i = value.trim(); if (i) F.mates = { ...F.mates, [i]: "without" }; e.target.value = ""; redraw(); }
  else if (id.startsWith("f-")) { F[id.slice(2)] = value.trim(); redraw(); }
});
const tip = $("#tip"), showTip = e => {
  const b = e.target.closest?.("[data-i]"); if (!b) { tip.hidden = true; return; }
  const r = $("#res")._rows[b.dataset.i], s = $("#res")._stat; if (!r) return;
  tip.innerHTML = `<b>${r[s]} ${s === "td" ? "TDs" : S[s][0].toLowerCase()}</b><br>${r.lg === "nba" ? dayName(r.date, { month: "short", day: "numeric", year: "numeric" }) : `${r.season} ${r.type === "REG" ? "week " + r.wk : r.type}`}, ${r.home ? "vs" : r.neutral ? "vs" : "at"} ${r.opp}<br>${r.pf > r.pa ? "Won" : r.pf < r.pa ? "Lost" : "Tied"} ${r.pf}–${r.pa}${r.spread == null ? "" : `, spread ${sgn(r.spread)}`}<br>${[r.pass_att ? r.pass_att + " attempts" : "", r.rush_att ? r.rush_att + " carries" : "", r.tgt ? r.tgt + " targets" : "", r.snap != null ? r.snap + "% of snaps" : "", r.min ? r.min + " minutes" : "", r.fga ? r.fga + " shots" : ""].filter(Boolean).join(", ")}`;
  tip.hidden = false; const q = b.querySelector("i").getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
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
  if (document.hidden) return; const t = today(); let changed = false;
  for (const [lg, , path, qs] of D.leagues) {
    if (!D.games.some(g => g.lg === lg && g.day === t && g.state !== "post" && new Date(g.utc) - Date.now() < 9e5)) continue;
    try { const j = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${t.replace(/-/g, "")}&limit=300${qs}`)).json();
      for (const e of j.events || []) { const g = G[e.id], c = e.competitions[0]; if (!g) continue; g.state = c.status.type.state; g.status = c.status.type.shortDetail; changed = true;
        for (const x of c.competitors) { g[x.homeAway].score = g.state === "pre" ? null : x.score; g[x.homeAway].win = !!x.winner; } } } catch {}
  }
  if (changed && idle() && !location.hash.startsWith("#player")) rerender();
}
function odds() { if (!idle()) return; const s = document.createElement("script"), b = D.built; s.src = "data.js?" + Date.now(); s.onload = () => { s.remove(); if (window.DATA.built !== b) { load(); if (!location.hash.startsWith("#player")) rerender(); } }; s.onerror = () => s.remove(); document.head.append(s); }
if (window.DATA) load();
route();
if (D && !/claude/.test(location.host)) { scores(); setInterval(scores, 6e4); setInterval(odds, 3e5); }
}
