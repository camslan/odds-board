#!/usr/bin/env python3
"""Build the odds dashboard data.

  python build.py                 refresh everything once, then open site/index.html
  python build.py --serve         refresh, serve http://localhost:8000, keep odds fresh
  python build.py --auto          for the scheduled job: fresh odds, stats reloaded every 6 hours, no stale odds
  python build.py --odds-only     reuse cached nflverse stats, refresh schedule + Kalshi

Sources
  Schedules, scores, DraftKings lines, logos, headshots : ESPN public JSON
  Game odds and player props                            : Kalshi public market data
  NFL game logs, snaps, injuries, historical spreads    : nflverse (nflreadpy)
  NBA game logs                                         : sportsdataverse data releases
  NBA closing spreads, rosters, injuries                : ESPN public JSON
"""
import argparse, datetime as dt, gzip, hashlib, http.server, io, json, os, re, threading, time, unicodedata
import urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path
from zoneinfo import ZoneInfo

import implied as imp

ROOT = Path(__file__).resolve().parent
SITE, CACHE = ROOT / "site", ROOT / "cache"
ET = ZoneInfo("America/New_York")
DAYS_AHEAD = 7
NFL_SEASONS_BACK = 2          # this season plus two before it
KALSHI = "https://api.elections.kalshi.com/trade-api/v2"
ESPN = "https://site.api.espn.com/apis/site/v2/sports"
CDN = "https://a.espncdn.com"

LEAGUES = {  # order here is the order the site falls through when picking today's default
    "nfl": dict(name="NFL", path="football/nfl", q="", game="KXNFLGAME", spread="KXNFLSPREAD", total="KXNFLTOTAL"),
    "nba": dict(name="NBA", path="basketball/nba", q="", game="KXNBAGAME", spread="KXNBASPREAD", total="KXNBATOTAL", team="KXNBATEAMTOTAL"),
    "mlb": dict(name="MLB", path="baseball/mlb", q="", game="KXMLBGAME", spread="KXMLBSPREAD", total="KXMLBTOTAL"),
    "cfb": dict(name="CFB", path="football/college-football", q="&groups=80", game="KXNCAAFGAME", spread="KXNCAAFSPREAD", total="KXNCAAFTOTAL"),
    "cbb": dict(name="CBB", path="basketball/mens-college-basketball", q="&groups=50", game="KXNCAAMBGAME", spread="KXNCAAMBSPREAD", total="KXNCAAMBTOTAL"),
}
PROPS = {
    "nfl": {"pass_yds": "KXNFLPASSYDS", "pass_td": "KXNFLPASSTDS", "pass_att": "KXNFLPASSATT", "pass_cmp": "KXNFLPASSCOMP",
            "pass_int": "KXNFLPASSINT", "rush_yds": "KXNFLRSHYDS", "rush_att": "KXNFLRSHATT", "rec_yds": "KXNFLRECYDS",
            "rec": "KXNFLREC", "rr_yds": "KXNFLRRYDS", "td": "KXNFLTD"},
    "nba": {"pts": "KXNBAPTS", "ast": "KXNBAAST", "reb": "KXNBAREB", "fg3": "KXNBA3PT", "pra": "KXNBAPRA", "stl": "KXNBASTL", "blk": "KXNBABLK"},
}
# ESPN / Kalshi abbreviations that differ from nflverse
NFL_ABBR = {"LAR": "LA", "WSH": "WAS", "JAC": "JAX"}


def log(*a): print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------------------------------------------------------------- http
def fetch(url, tries=10, timeout=30):
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", "User-Agent": "odds-dashboard/1.0"})
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                b = r.read()
            return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or i == tries - 1: raise
            wait = e.headers.get("Retry-After") or ""
            time.sleep(min(30, float(wait)) if wait.isdigit() else min(12, 1.5 + i * 1.5))
        except OSError as e:
            if isinstance(getattr(e, "reason", e), OSError) and "403" in str(e): raise
            if i >= 2: raise
            time.sleep(1 + i)


def get_json(url): return json.loads(fetch(url))


def cached(name, hours, fn, strict=False):
    """Small JSON file cache; falls back to a stale copy if the source is down."""
    p = CACHE / f"{name}.json"
    if p.exists() and time.time() - p.stat().st_mtime < hours * 3600: return json.loads(p.read_text())
    try:
        v = fn()
    except Exception as e:
        if strict or not p.exists(): raise
        log(f"! {name}: {e}; using cached copy"); return json.loads(p.read_text())
    p.write_text(json.dumps(v)); return v


# ---------------------------------------------------------------- names
def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\bst\.?$", "state", s.strip())
    s = re.sub(r"\((\w+)\)", r"\1", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def pname(s): return re.sub(r" (jr|sr|ii|iii|iv|v)$", "", norm(s)).replace(" ", "")


# ---------------------------------------------------------------- ESPN schedule
def american(v):
    try: return int(str(v).replace("+", "")) if str(v).upper() not in ("EVEN", "OFF", "NONE") else (100 if str(v).upper() == "EVEN" else None)
    except ValueError: return None


TEAM_TK = {"tt": "KXNFLTEAMTOTAL", "sack": "KXNFLTEAMSACK"}      # team points and sacks, for fantasy defenses and kickers

def parse_event(lg, e):
    c = e["competitions"][0]
    when = dt.datetime.fromisoformat(e["date"].replace("Z", "+00:00"))
    st = c["status"]["type"]
    g = dict(id=e["id"], lg=lg, utc=when.strftime("%Y-%m-%dT%H:%MZ"), day=when.astimezone(ET).strftime("%Y-%m-%d"),
             tbd=not c.get("timeValid", True), state=st["state"], status=st.get("shortDetail") or "", tv=c.get("broadcast") or "",
             neutral=bool(c.get("neutralSite")), venue=(c.get("venue") or {}).get("fullName", ""),
             city=", ".join(x for x in [(c.get("venue") or {}).get("address", {}).get(k) for k in ("city", "state")] if x),
             note=next((n.get("headline", "") for n in c.get("notes") or []), ""))
    if lg in ("nfl", "cfb"): g["_v"] = [str((c.get("venue") or {}).get("id") or ""), (c.get("venue") or {}).get("indoor"), e.get("weather") or {}]
    if lg == "nfl": g["wk"] = f"{(e.get('season') or {}).get('type', 2)}-{(e.get('week') or {}).get('number', 0)}"
    for x in c["competitors"]:
        t = x["team"]
        ab = t.get("abbreviation", "")
        rank = (x.get("curatedRank") or {}).get("current", 99)
        g[x["homeAway"]] = dict(id=t["id"], ab=NFL_ABBR.get(ab, ab) if lg == "nfl" else ab, loc=t.get("location", ""), name=t.get("name", ""),
                                short=t.get("shortDisplayName") or t.get("displayName", ""), full=t.get("displayName", ""),
                                color=t.get("color", "444444"), rec=next((r["summary"] for r in x.get("records") or [] if r.get("type") == "total"), ""),
                                score=x.get("score") if st["state"] != "pre" else None, rank=rank if lg in ("cfb", "cbb") and 0 < rank <= 25 else None,
                                win=bool(x.get("winner")))
    o = next((o for o in c.get("odds") or [] if o), None)
    if o:
        def close(k, side, f):
            return (((o.get(k) or {}).get(side) or {}).get("close") or {}).get(f)
        g["dk"] = dict(book=(o.get("provider") or {}).get("name", ""), ml=[american(close("moneyline", s, "odds")) for s in ("away", "home")],
                       spread=o.get("spread"), total=o.get("overUnder"))
    return g


def load_schedule():
    today = dt.datetime.now(ET).date()
    days = [today + dt.timedelta(d) for d in range(-1, DAYS_AHEAD + 1)]
    jobs = [(lg, d) for lg in LEAGUES for d in days]

    def one(job):
        lg, d = job; L = LEAGUES[lg]
        return lg, get_json(f"{ESPN}/{L['path']}/scoreboard?dates={d:%Y%m%d}&limit=300{L['q']}")
    games, nxt = {}, {}
    with ThreadPoolExecutor(5) as ex:
        for lg, d in ex.map(one, jobs):
            for e in d.get("events", []):
                g = parse_event(lg, e)
                if "home" in g and "away" in g: games[g["id"]] = g
            for x in (d.get("leagues") or [{}])[0].get("calendar") or []:
                if isinstance(x, str) and x[:10] > str(days[-1]) and x[:10] < nxt.get(lg, "9999"): nxt[lg] = x[:10]
    log("schedule:", {lg: sum(g["lg"] == lg for g in games.values()) for lg in LEAGUES})
    return sorted(games.values(), key=lambda g: g["utc"]), nxt, [str(d) for d in days]


# ---------------------------------------------------------------- weather
# ESPN venue id -> latitude, longitude, roof, compass bearing of the field's long side (None if unknown).
# Bearings: github.com/ThompsonJamesBliss/WeatherData. Buffalo's stadium is newer than that list.
VENUE = {"3970": (33.528, -112.263, "retract", 330), "5348": (33.7556, -84.4, "retract", 70.9), "3814": (39.2781, -76.6228, "", 289.5), "11938": (42.7738, -78.787, "", None),
         "3628": (35.2258, -80.8528, "", 322.4), "3933": (41.8623, -87.6167, "", 353.9), "3874": (39.095, -84.516, "", 320.6), "3679": (41.5061, -81.6994, "", 56.1),
         "3687": (32.7478, -97.0928, "retract", 68), "3937": (39.7439, -105.02, "", 0), "3727": (42.34, -83.0456, "dome", None), "3798": (44.5014, -88.0622, "", 0),
         "3891": (29.6847, -95.4108, "retract", 358.2), "3812": (39.7601, -86.1628, "retract", 26.6), "3712": (30.3239, -81.6375, "", 16.7), "3622": (39.0489, -94.4839, "", 316.3),
         "7065": (33.9535, -118.3392, "cover", 338.2), "6501": (36.0908, -115.1837, "dome", None), "3948": (25.9581, -80.2389, "", 302.1), "5239": (44.9739, -93.2581, "dome", None),
         "3738": (42.091, -71.264, "", 343), "3493": (29.9508, -90.0811, "dome", None), "3839": (40.8135, -74.0744, "", 345.5), "3806": (39.9008, -75.1675, "", 351),
         "3752": (40.4467, -80.0158, "", 333.9), "3673": (47.5952, -122.3316, "", 0), "4738": (37.403, -121.97, "", 330), "3886": (27.9758, -82.5033, "", 0),
         "3810": (36.1664, -86.7714, "", 334.6), "3719": (38.9078, -76.8644, "", 295), "5534": (51.6044, -.0664, "", 0), "2455": (51.5558, -.2797, "", 90)}
WX = "temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability,precipitation,snowfall,weather_code,is_day"
# College stadiums, bowl and neutral sites in the same shape. Locations: CollegeFootballData. Bearings: measured from OpenStreetMap field outlines.
VENUE = {**json.loads((ROOT / "seed" / "cfb_venues.json").read_text()), **VENUE}

def forecasts(need):
    """Hourly forecast for the stadiums in use, 60 per request. venue id -> {hour: [values in WX order]}"""
    out = {}
    for n in range(0, len(need), 60):
        ids = need[n:n + 60]
        d = get_json(f"https://api.open-meteo.com/v1/forecast?latitude={','.join(str(VENUE[i][0]) for i in ids)}&longitude={','.join(str(VENUE[i][1]) for i in ids)}&hourly={WX}"
                     "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timeformat=unixtime&timezone=GMT&past_days=1&forecast_days=10")
        for i, x in zip(ids, d if isinstance(d, list) else [d]): out[i] = dict(zip(map(str, x["hourly"]["time"]), zip(*(x["hourly"][k] for k in WX.split(",")))))
    return dict(at=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), v=out)


def attach_weather(games):
    need = sorted({g["_v"][0] for g in games if "_v" in g and g["_v"][0] in VENUE and VENUE[g["_v"][0]][2] != "dome"}); fc = {}
    if need:
        try:
            fc = cached("weather", .7, lambda: forecasts(need))
            if set(need) - set(fc["v"]) or any(len(r) < 10 for r in list(fc["v"][need[0]].values())[:1]): fc = cached("weather", 0, lambda: forecasts(need))     # a new stadium came up
        except Exception as e: log(f"! weather: {e!r}")
    for g in games:
        if "_v" not in g: continue
        vid, indoor, espn = g.pop("_v"); V = VENUE.get(vid); roof = V[2] if V else "dome" if indoor else ""
        w = dict(roof=roof)
        if roof != "dome":
            if espn.get("temperature") is not None: w["e"] = [espn["temperature"], espn.get("displayValue") or ""]
            if V:
                w["az"] = V[3]
                H = fc.get("v", {}).get(vid) or {}; k = int(dt.datetime.fromisoformat(g["utc"].replace("Z", "+00:00")).timestamp()) // 3600 * 3600; rows = []
                for t in range(k - 3600, k + 3 * 3600 + 1, 3600):
                    a, b = H.get(str(t)), H.get(str(t + 3600))      # rain, snow and their chance are reported for the hour that just ended
                    if a and b and None not in a[:5] and b[5] is not None: rows.append([t, round(a[0]), round(a[1]), round(a[2]), round(a[3]), round(a[4]), round(b[5]), round(b[6] or 0, 2), round(b[7] or 0, 1), b[8], a[9]])
                if len(rows) == 5 and not g["tbd"]: w["h"], w["at"] = rows, fc["at"]
        g["wx"] = w
    log("weather:", sum("h" in g.get("wx", {}) for g in games), "game forecasts")


# ---------------------------------------------------------------- Kalshi
def kalshi_series(ticker):
    out, cur = [], ""
    while True:
        d = get_json(f"{KALSHI}/markets?series_ticker={ticker}&status=open&limit=1000&cursor={cur}")
        for m in d["markets"]:
            f = lambda k: float(m.get(k) or 0)
            out.append(dict(t=m["ticker"], ev=m["event_ticker"], sub=m.get("yes_sub_title") or "", k=m.get("floor_strike"),
                            bid=f("yes_bid_dollars"), ask=f("yes_ask_dollars"), last=f("last_price_dollars"), vol=round(f("volume_fp")), ty=m.get("strike_type")))
        cur = d.get("cursor")
        if not cur or not d["markets"]: return out
        time.sleep(.25)


def price(m):
    """[ticker, bid, ask, last, volume] in whole cents; ask 0/100 means nobody is offering."""
    c = lambda v: round(v * 100, 1)
    return [m["t"], c(m["bid"]), c(m["ask"]), c(m["last"]), m["vol"]]


def mid(p):
    _, b, a, last, _ = p
    if b > 0 and 0 < a < 100 and a - b <= 25: return (a + b) / 2
    if last > 0: return last
    return (a + b) / 2 if 0 < a < 100 else None


def team_names(t): return {norm(x) for x in (t["loc"], t["short"], t["full"], t["ab"], t["loc"].replace("State", "St.")) if x}


ALIASES = {"miami fl": "miami", "los angeles l": "los angeles lakers", "los angeles c": "la clippers", "los angeles r": "los angeles rams",
           "new york g": "new york giants", "new york j": "new york jets", "ole miss": "ole miss", "miami oh": "miami ohio"}


def side_score(label, team):
    n = norm(label); names = team_names(team)
    if n in names or ALIASES.get(n) in names: return 1.0
    nick = f"{team['loc']} {team['name'][:1]}"            # Kalshi: "Los Angeles C"
    if n == norm(nick): return 1.0
    a, b = set(n.split()), set(norm(team["full"]).split())
    return .8 * len(a & b) / len(a) if a else 0


def ticker_day(suffix):
    m = re.match(r"(\d\d)([A-Z]{3})(\d\d)", suffix)
    try: return dt.datetime.strptime(m.group(0).title(), "%y%b%d").date() if m else None
    except ValueError: return None


def attach_game_odds(games, lg, mk):
    """Match Kalshi events to ESPN games by date plus both team names. Returns event-suffix -> game."""
    evs, sfx = {}, {}
    for m in mk["game"]: evs.setdefault(m["ev"], []).append(m)
    pool = [g for g in games if g["lg"] == lg]
    for ev, ms in evs.items():
        s = ev.split("-", 1)[1]; day = ticker_day(s)
        teams = [m for m in ms if norm(m["sub"]) not in ("tie", "draw")]
        if not day or len(teams) != 2: continue
        best, pick = 0, None
        for g in pool:
            if abs((dt.date.fromisoformat(g["day"]) - day).days) > (0 if lg in ("nba", "mlb") else 1): continue
            for a, h in (teams, teams[::-1]):
                x, y = side_score(a["sub"], g["away"]), side_score(h["sub"], g["home"])
                score = x + y - (.05 if g["day"] != str(day) else 0)
                if min(x, y) >= .4 and max(x, y) >= .75 and score > best: best, pick = score, (g, a, h)
        if not pick: continue
        g, a, h = pick
        g["k"] = dict(ml=[price(a), price(h)], ev=ev); sfx[s] = g
        g["_code"] = {a["t"].rsplit("-", 1)[1]: "away", h["t"].rsplit("-", 1)[1]: "home"}
    for kind in ("spread", "total", "team"):         # team = points scored by one team
        rows = {}
        for m in mk.get(kind) or []:
            g = sfx.get(m["ev"].split("-", 1)[1])
            if not g or m["k"] is None: continue
            if kind == "total": row = [m["k"], *price(m)]
            else:
                side = g["_code"].get(re.sub(r"\d+$", "", m["t"].rsplit("-", 1)[1]))
                if not side: continue
                row = [side, m["k"], *price(m)]
            rows.setdefault(g["id"], (g, []))[1].append(row)
        for g, r in rows.values(): g["k"][kind] = sorted(r, key=lambda x: x[0] if kind == "total" else x[:2])
    log(f"kalshi {lg}: matched {len(sfx)} of {len(evs)} game events")
    return sfx


# ---------------------------------------------------------------- nflverse
LOG = ["pass_yds", "pass_td", "pass_att", "pass_cmp", "pass_int", "rush_yds", "rush_att", "rush_td", "rec_yds", "rec", "tgt", "rec_td", "td", "snap"]
SRC = dict(pass_yds="passing_yards", pass_td="passing_tds", pass_att="attempts", pass_cmp="completions", pass_int="passing_interceptions",
           rush_yds="rushing_yards", rush_att="carries", rush_td="rushing_tds", rec_yds="receiving_yards", rec="receptions", tgt="targets", rec_td="receiving_tds")
SKILL = ["QB", "RB", "FB", "WR", "TE"]


def proe(season):
    """Pass rate over expected by team and game: {game: {team: [points, plays]}}. nflverse gives each play an expected chance of a pass from down, distance,
    score, clock and field position. pass_oe is 100 if it was a dropback (sacks and scrambles included), 0 if not, minus that chance.
    Every first-half play counts. After halftime, only plays where the offense had a 15% to 85% chance to win (wp, before the snap)."""
    import nflreadpy as nfl
    p = nfl.load_pbp([season]).select(["game_id", "posteam", "pass_oe", "wp", "qtr"]).to_pandas().dropna()
    p = p[(p.qtr <= 2) | p.wp.between(.15, .85)]
    out = {}
    for (g, t), x in p.groupby(["game_id", "posteam"]).pass_oe: out.setdefault(g, {})[t] = [round(float(x.sum()), 3), len(x)]
    return out


def build_nfl():
    import nflreadpy as nfl, pandas as pd
    season = nfl.get_current_season()
    seasons = list(range(season - NFL_SEASONS_BACK, season + 1))
    log("nflverse: loading", seasons)

    def each(fn):  # a new season's file may not exist yet in September
        out = []
        for y in seasons:
            try: out.append(fn([y]).to_pandas())
            except Exception as e: log(f"! {fn.__name__} {y}: {e}")
        return pd.concat(out, ignore_index=True) if out else pd.DataFrame()
    st, sn, inj = each(nfl.load_player_stats), each(nfl.load_snap_counts), each(nfl.load_injuries)
    pl, sch = nfl.load_players().to_pandas(), nfl.load_schedules(seasons).to_pandas()

    # Two-way players are filed under defense in the box scores; use the roster's offensive position instead
    try:
        ros = nfl.load_rosters([season]).to_pandas(); ros = ros[ros.position.isin(SKILL)].drop_duplicates("gsis_id").set_index("gsis_id").position
        for t, k in ((st, "player_id"), (pl, "gsis_id")): t["position"] = t.position.where(t.position.isin(SKILL), t[k].map(ros).fillna(t.position))
    except Exception as e: log(f"! rosters: {e}")

    # games table: every log row points at one of these
    sch = sch[sch.away_score.notna()].sort_values(["gameday", "gametime"]).reset_index(drop=True)
    gi = {g: i for i, g in enumerate(sch.game_id)}
    num = lambda v: None if pd.isna(v) else (int(v) if float(v).is_integer() else float(v))
    G = [[r.season, r.week, r.game_type, r.gameday, r.weekday, r.gametime, r.away_team, r.home_team, num(r.away_score), num(r.home_score),
          num(r.spread_line), num(r.total_line), r.roof if isinstance(r.roof, str) else None, int(r.div_game or 0), num(r.away_rest), num(r.home_rest),
          1 if r.location == "Neutral" else 0, num(r.temp), num(r.wind)] for r in sch.itertuples()]
    PO = {}
    for y in seasons:      # a finished season does not change
        try: PO.update(cached(f"nfl_proe3_{y}", 0 if y == season else 24 * 60, partial(proe, y)))
        except Exception as e: log(f"! pass rate over expected {y}: {e!r}")
    for row, r in zip(G, sch.itertuples()): row += [round(x[0] / x[1], 1) if x else None for x in (PO.get(r.game_id, {}).get(t) for t in (r.away_team, r.home_team))]

    st = st[st.position.isin(SKILL) & st.game_id.isin(gi)].copy()
    for k, c in SRC.items(): st[k] = st[c].fillna(0)
    # Any touchdown the player personally scored (passing TDs do not count)
    st["td"] = st[["rushing_tds", "receiving_tds", "special_teams_tds", "fumble_recovery_tds", "def_tds"]].fillna(0).sum(axis=1)

    # Snap counts give snap share, and catch players who played but recorded no stat (a real 0, not a missing game)
    pfr = pl.dropna(subset=["pfr_id", "gsis_id"]).set_index("pfr_id").gsis_id.to_dict()
    sn = sn[sn.position.isin(SKILL) & (sn.offense_snaps > 0) & sn.game_id.isin(gi)].copy()
    sn["player_id"] = sn.pfr_player_id.map(pfr)
    sn = sn.dropna(subset=["player_id"]).drop_duplicates(["player_id", "game_id"])
    cols = ["player_id", "game_id", "team"] + LOG[:-1]
    al = st[cols].merge(sn[["player_id", "game_id", "team", "offense_pct"]], on=["player_id", "game_id"], how="outer", suffixes=("", "_s"))
    al["team"] = al.team.fillna(al.team_s)
    al["snap"] = (al.offense_pct * 100).round()
    al["g"] = al.game_id.map(gi)
    al = al.merge(sch[["game_id", "season", "away_team", "home_team", "game_type"]], on="game_id")
    al[LOG[:-1]] = al[LOG[:-1]].fillna(0)

    pl = pl[pl.position.isin(SKILL) & pl.gsis_id.notna()].drop_duplicates("gsis_id").set_index("gsis_id")
    cur = al[al.season == season].groupby("player_id").size()
    keep = [p for p in al.player_id.unique() if p in pl.index and cur.get(p, 0) >= 1]
    maxwk = inj[inj.season == season].week.max() if len(inj) else None
    ij = {r.gsis_id: [int(r.week), r.report_status, r.report_primary_injury if isinstance(r.report_primary_injury, str) else ""]
          for r in inj[(inj.season == season) & (inj.week == maxwk)].itertuples() if isinstance(r.report_status, str)} if maxwk == maxwk and maxwk else {}
    players = {}
    for pid, d in al[al.player_id.isin(keep)].sort_values("g").groupby("player_id"):
        p = pl.loc[pid]
        players[pid[3:]] = dict(  # drop the constant "00-" so ids are safe in links
            n=p.display_name, p=p.position if p.position != "FB" else "RB", t=p.latest_team, no=num(p.jersey_number), e=str(p.espn_id).split(".")[0] if p.espn_id == p.espn_id and p.espn_id else None,
            inj=ij.get(pid), g=[[int(r.g), r.team] + [num(getattr(r, k)) for k in LOG] for r in d.itertuples()])

    # What each defense allows per game to each position, with 1 = stingiest
    al["pos"] = al.player_id.map(pl.position).replace("FB", "RB")
    al["opp"] = al.away_team.where(al.team == al.home_team, al.home_team)
    reg = al[al.game_type == "REG"]; D = {}
    al_stats = ["pass_yds", "pass_td", "pass_att", "pass_cmp", "pass_int", "rush_yds", "rush_att", "rec_yds", "rec", "td"]
    ng = reg.groupby(["season", "opp"]).game_id.nunique()
    tot = reg.groupby(["season", "pos", "opp"])[al_stats].sum().reset_index()
    for (y, pos), d in tot.groupby(["season", "pos"]):
        d = d.set_index("opp"); n = ng.loc[y]
        for s in al_stats:
            avg = d[s] / n.reindex(d.index)
            for opp, a, r in zip(d.index, avg, avg.rank(method="min")): D.setdefault(str(y), {}).setdefault(pos, {}).setdefault(s, {})[opp] = [round(a, 1), int(r)]
    try: xp = nfl.load_ff_opportunity([season]).to_pandas()
    except Exception as e: log(f"! expected fantasy points: {e}"); xp = pd.DataFrame()
    try: pbp = nfl.load_pbp([season]).select(["game_id", "yardline_100", "two_point_attempt", "play_type_nfl", "rush_attempt", "pass_attempt", "sack", "rusher_player_id", "receiver_player_id",
                                          "posteam", "passer_player_id", "air_yards", "pass_location", "run_location", "run_gap", "qb_scramble", "qb_kneel", "qb_spike", "complete_pass", "pass_touchdown", "rush_touchdown", "rushing_yards", "passing_yards", "epa"]).to_pandas()
    except Exception as e: log(f"! play by play: {e}"); pbp = pd.DataFrame()
    dvp = defense_vs_position(st, xp, pbp, sch, gi, season)
    if len(pbp):
        try: usage(pbp, sch, gi, season, players, dvp)
        except Exception as e: log(f"! usage: {e!r}")
    # this season's pass rate over expected, by play: {team: [its own, teams facing it]}
    tot = {}
    for r in sch[(sch.season == season) & (sch.game_type == "REG")].itertuples():
        for t, foe in ((r.away_team, r.home_team), (r.home_team, r.away_team)):
            s, n = PO.get(r.game_id, {}).get(t, (0, 0))
            for k, side in ((t, 0), (foe, 1)): x = tot.setdefault(k, [[0, 0], [0, 0]])[side]; x[0] += s; x[1] += n
    dvp["POE"] = dict(cols=["oe", "plays"], rows=[[gi[r.game_id], t, *PO[r.game_id][t]] for r in sch[(sch.season == season) & (sch.game_type == "REG")].itertuples() for t in (r.away_team, r.home_team) if t in PO.get(r.game_id, {})])
    dvp["PROE"] = {t: [s / n if n else None for s, n in x] for t, x in tot.items()}
    tm = nfl.load_teams().to_pandas()
    teams = {r.team_abbr: r.team_name for r in tm.itertuples()}
    log(f"nflverse: {len(players)} players, {sum(len(p['g']) for p in players.values())} game logs, through {sch.gameday.max()}")
    return json.loads(json.dumps(dict(season=int(season), through=sch.gameday.max(), cols=LOG, games=G, players=players, defense=D, dvp=dvp, teams={k: teams.get(k, k) for k in sorted(set(sch[sch.season == season].home_team))}), default=lambda o: o.item()))


DVP = dict(QB=["fp", "xfp", "pass_yds", "pass_td", "pass_att", "pass_cmp", "pass_int", "sacks", "rush_yds", "rush_att", "rush_td", "big_pass"],
           RB=["fp", "xfp", "rush_yds", "rush_att", "rush_td", "tgt", "rec", "rec_yds", "rec_td", "xrec", "xtd", "rz", "big_rush"],
           WR=["fp", "xfp", "tgt", "rec", "rec_yds", "rec_td", "xrec", "xtd", "rz", "big_rec"])
DVP["TE"] = DVP["WR"]

def defense_vs_position(st, xp, pbp, sch, gi, season):
    """One row per offense, game and position group: [game, offense, *stats]. The page averages these and adjusts them for opponent."""
    import pandas as pd
    st = st[st.season == season].copy(); st["pos"] = st.position.replace("FB", "RB")
    st["fp"], st["sacks"] = st.fantasy_points_ppr.fillna(0), st.sacks_suffered.fillna(0)
    if len(xp):
        xp = xp.assign(xfp=xp.total_fantasy_points_exp, xrec=xp.receptions_exp, xtd=xp.rec_touchdown_exp.fillna(0) + xp.rush_touchdown_exp.fillna(0))
        st = st.merge(xp[["player_id", "game_id", "xfp", "xrec", "xtd"]].drop_duplicates(["player_id", "game_id"]), on=["player_id", "game_id"], how="left")
        ready = set(xp.game_id)                       # expected points can arrive a little after the box scores
    else: st[["xfp", "xrec", "xtd"]], ready = 0.0, set()
    if len(pbp):      # carries and targets from the 20 or closer
        z = pbp[(pbp.yardline_100 <= 20) & (pbp.two_point_attempt != 1) & (pbp.play_type_nfl != "PENALTY")]
        ids = pd.concat([z[z.rush_attempt == 1][["game_id", "rusher_player_id"]].set_axis(["game_id", "player_id"], axis=1), z[(z.pass_attempt == 1) & (z.sack != 1)][["game_id", "receiver_player_id"]].set_axis(["game_id", "player_id"], axis=1)]).dropna()
        st = st.merge(ids.groupby(["game_id", "player_id"]).size().rename("rz").reset_index(), on=["game_id", "player_id"], how="left")
        zready = set(pbp.game_id)
        # explosive plays: runs of 10+ yards and completed passes of 20+ yards
        z = pbp[(pbp.two_point_attempt != 1) & (pbp.play_type_nfl != "PENALTY")]; run, far = z[(z.rush_attempt == 1) & (z.rushing_yards >= 10)], z[(z.complete_pass == 1) & (z.passing_yards >= 20)]
        for k, x, who in (("big_rush", run, "rusher_player_id"), ("big_pass", far, "passer_player_id"), ("big_rec", far, "receiver_player_id")):
            st = st.merge(x.dropna(subset=[who]).groupby(["game_id", who]).size().rename(k).rename_axis(["game_id", "player_id"]).reset_index(), on=["game_id", "player_id"], how="left")
    else: st[["rz", "big_rush", "big_pass", "big_rec"]], zready = 0.0, set()
    reg = sch[(sch.season == season) & (sch.game_type == "REG") & sch.game_id.isin(set(st.game_id))]
    out = {}
    for pos, cols in DVP.items():
        t = st[st.pos == pos].groupby(["game_id", "team"])[cols].sum()
        t = t.reindex(pd.MultiIndex.from_tuples([(g.game_id, x) for g in reg.itertuples() for x in (g.away_team, g.home_team)], names=["game_id", "team"]), fill_value=0)
        out[pos] = dict(cols=cols, rows=[[gi[g], tm] + [None if (c[0] == "x" and g not in ready) or ((c == "rz" or c[:4] == "big_") and g not in zready) else round(float(v), 2) for c, v in zip(cols, vals)] for (g, tm), vals in zip(t.index, t.values)])
    return out


ZONES = ["behind", "short", "mid", "deep", "inside", "tackle", "end", "scramble", "design", "rzpass", "rzrun", "short_m", "short_o", "mid_m", "mid_o", "deep_m", "deep_o"]      # _m over the middle, _o toward either sideline

def usage(pbp, sch, gi, season, players, dvp):
    """Where the ball goes: targeted passes by depth, carries by direction, quarterback runs by kind, and red-zone chances.
    dvp["USE"] has one row per offense and game. Each player gets u = {zone: [chances, result]}: passes completed (thrown for a quarterback,
    caught for everyone else), yards for runs, touchdowns in the red zone."""
    import pandas as pd
    reg = sch[(sch.season == season) & (sch.game_type == "REG") & sch.game_id.isin(set(pbp.game_id))]
    p = pbp[pbp.game_id.isin(set(reg.game_id)) & (pbp.two_point_attempt != 1) & (pbp.play_type_nfl != "PENALTY")]
    qb = {k for k, v in players.items() if v["p"] == "QB"}; sid = lambda c: c.str[3:]
    t = p[(p.pass_attempt == 1) & (p.sack != 1) & (p.qb_spike != 1) & p.receiver_player_id.notna() & p.air_yards.notna()].copy()
    t["z"] = pd.cut(t.air_yards, [-99, -1, 9, 19, 99], labels=ZONES[:4]).astype(str)
    try: passing_charts(t[t.pass_location.notna()].assign(y=t.passing_yards.fillna(0)), reg, gi, players, dvp)
    except Exception as e: log(f"! passing charts: {e!r}")
    try: traits(season, p, reg, players, dvp)
    except Exception as e: log(f"! player traits: {e!r}")
    side = t[(t.z != "behind") & t.pass_location.notna()].copy(); side["z"] = side.z + side.pass_location.eq("middle").map({True: "_m", False: "_o"})
    c = p[(p.rush_attempt == 1) & (p.qb_kneel != 1) & p.rusher_player_id.notna()].copy(); c["who"] = sid(c.rusher_player_id); c["yd"] = c.rushing_yards.fillna(0)
    d = c[(c.qb_scramble != 1) & c.run_location.notna()].copy()
    d["z"] = d.run_gap.map({"tackle": "tackle", "end": "end"}).fillna("inside")
    q = c[c.who.isin(qb)].copy(); q["z"] = q.qb_scramble.map(lambda x: "scramble" if x == 1 else "design")
    rt, rc = t[t.yardline_100 <= 20].assign(z="rzpass"), c[c.yardline_100 <= 20].assign(z="rzrun")
    team = pd.concat([x[["game_id", "posteam", "z"]] for x in (t, side, d, q, rt, rc)]).groupby(["game_id", "posteam", "z"]).size().unstack(fill_value=0)
    team = team.reindex(pd.MultiIndex.from_tuples([(g.game_id, x) for g in reg.itertuples() for x in (g.away_team, g.home_team)]), fill_value=0).reindex(columns=ZONES, fill_value=0)
    dvp["USE"] = dict(cols=ZONES, rows=[[gi[g], tm, *map(int, v)] for (g, tm), v in zip(team.index, team.values)])
    one = lambda x, who, res: x.assign(w=who, r=x[res].fillna(0))[["w", "z", "r"]]
    passes = [one(t, sid(t.passer_player_id), "complete_pass"), one(side, sid(side.passer_player_id), "complete_pass"), one(rt, sid(rt.passer_player_id), "pass_touchdown")]
    caught = [one(t, sid(t.receiver_player_id), "complete_pass"), one(side, sid(side.receiver_player_id), "complete_pass"), one(rt, sid(rt.receiver_player_id), "pass_touchdown")]
    passes, caught = [pd.concat(x) for x in (passes, caught)]
    every = pd.concat([passes[passes.w.isin(qb)], caught[~caught.w.isin(qb)], one(d, d.who, "yd"), one(q, q.who, "yd"), one(rc, rc.who, "rush_touchdown")])
    for (w, z), x in every.groupby(["w", "z"]).r:
        if w in players: players[w].setdefault("u", {})[z] = [int(len(x)), int(x.sum())]
    # How well each defense holds up per carry: {kind: {team: [yards, rank, EPA, rank, carries]}}. 1 = allows least. Running backs only, or quarterbacks only.
    back = c[c.who.isin({k for k, v in players.items() if v["p"] == "RB"})]; foe = {(g.game_id, x): y for g in reg.itertuples() for x, y in ((g.away_team, g.home_team), (g.home_team, g.away_team))}
    kinds = dict(rb=back, **{z: d[d.who.isin(set(back.who)) & (d.z == z)] for z in ("inside", "tackle", "end")}, qb=q, **{z: q[q.z == z] for z in ("scramble", "design")})
    dvp["RUN"] = {k: per_carry(x, foe) for k, x in kinds.items()}
    # Red-zone chances by player and game: [player, team, game, carries, targets, rushing TDs, receiving TDs, carries inside the 10, targets inside the 10]
    far = p[(p.pass_attempt == 1) & (p.sack != 1) & (p.qb_spike != 1) & p.receiver_player_id.notna() & (p.yardline_100 <= 20)]
    rz = pd.concat([pd.DataFrame(dict(w=rc.who, tm=rc.posteam, g=rc.game_id, a=1, b=0, c=(rc.rush_touchdown == 1) * 1, d=0, e=(rc.yardline_100 <= 10) * 1, f=0)),
                    pd.DataFrame(dict(w=sid(far.receiver_player_id), tm=far.posteam, g=far.game_id, a=0, b=1, c=0, d=(far.pass_touchdown == 1) * 1, e=0, f=(far.yardline_100 <= 10) * 1))]).groupby(["w", "tm", "g"]).sum()
    dvp["RZ"] = [[w, tm, gi[g], *map(int, v)] for (w, tm, g), v in zip(rz.index, rz.values) if w in players and players[w]["p"] != "QB"]


CELLS = [f"{d}_{s}" for d in ZONES[:4] for s in ("left", "middle", "right")]

def passing_charts(t, reg, gi, players, dvp):
    """The field in 12 cells: four depths by left, middle and right. dvp["AREA"] has attempts (a_) and yards (y_) in each cell by offense and game.
    Each quarterback gets c = [games, yards by cell], from games with 10 or more throws, and f = up to two facts that set them apart."""
    import pandas as pd
    t = t.assign(cell=t.z + "_" + t.pass_location)
    idx = pd.MultiIndex.from_tuples([(g.game_id, x) for g in reg.itertuples() for x in (g.away_team, g.home_team)])
    by = t.groupby(["game_id", "posteam", "cell"]).y
    a, y = (v.unstack(fill_value=0).reindex(idx, fill_value=0).reindex(columns=CELLS, fill_value=0) for v in (by.size(), by.sum()))
    dvp["AREA"] = dict(cols=["a_" + c for c in CELLS] + ["y_" + c for c in CELLS], rows=[[gi[g], tm, *map(int, v), *map(int, w)] for (g, tm), v, w in zip(a.index, a.values, y.values)])

    who = t.passer_player_id.str[3:]; t = t[who.isin({k for k, v in players.items() if v["p"] == "QB"})].assign(who=who)
    n = t.groupby("who").size(); full = t[t.groupby(["who", "game_id"]).y.transform("size") >= 10]; games = full.groupby("who").game_id.nunique()      # leaves out games with only a few throws
    A, Y, E = (v.unstack(fill_value=0).reindex(columns=CELLS, fill_value=0) for v in (t.groupby(["who", "cell"]).size(), full.groupby(["who", "cell"]).y.sum(), t.assign(epa=t.epa.fillna(0)).groupby(["who", "cell"]).epa.sum()))
    for w in games.index: players[w]["c"] = [int(games[w]), [int(v) for v in Y.loc[w]]]
    weeks = int(reg.week.max()); ok = n[n >= 10 * weeks].index      # enough throws to be ranked: 10 for every week so far
    if weeks < 4 or len(ok) < 20: return
    teams, least = len(idx), max(12, 1.6 * weeks)
    area = {**{d: [c for c in CELLS if c.startswith(d + "_")] for d in ZONES[:4]}, **{s: [c for c in CELLS if c.endswith("_" + s)] for s in ("left", "middle", "right")}, **{c: [c] for c in CELLS if not c.startswith("behind")}}
    found = {w: [] for w in ok}
    for k, cs in area.items():
        att, yds, epa = A.loc[ok, cs].sum(axis=1), Y.loc[ok, cs].sum(axis=1), E.loc[ok, cs].sum(axis=1); lg = E[cs].values.sum() / A[cs].values.sum(); cell = "_" in k
        # Where a quarterback throws holds up from week to week; EPA in one area does not, so it is pulled toward the average by 50 throws and counts for less.
        # (metric, value shown, value judged, league average, trust, enough throws)
        for m, v, j, avg, trust, good in (("share", att / n[ok] * 100, None, A[cs].values.sum() / A.values.sum() * 100, 1, None), ("yards", yds / games[ok], None, y[cs].values.sum() / teams, .9, None),
                                          ("epa", epa / att.clip(lower=1), (epa + 50 * lg) / (att + 50), lg, .8, att >= least)):
            j = v if j is None else j; z = (j - j.mean()) / (j.std() or 1); pool = good[good].index if good is not None else ok
            for w in pool:
                if (cell and z[w] < 0) or (m == "share" and avg < 4): continue      # in a single cell, only more than usual is worth saying
                up = z[w] > 0; rank = 1 + int((v[pool] > v[w]).sum() if up else (v[pool] < v[w]).sum())
                found[w].append((abs(z[w]) * trust + (.5 if rank == 1 else .25 if rank <= 3 else 0), m, k, round(float(v[w]), 3), round(float(avg), 3), rank, 1 if up else -1))
    for w, f in found.items():
        f.sort(key=lambda x: -x[0]); one = f[0]; same = lambda x: x[2] == one[2] or set(area[x[2]]) <= set(area[one[2]]) or set(area[one[2]]) <= set(area[x[2]])
        two = next((x for x in f if x[1] != one[1] and not same(x) and x[5] <= 8), None)
        players[w]["f"] = [[*x[1:], round(float(x[0]), 2)] for x in (one, two) if x]


# How a player plays: (name, column, trust, family). Trust is how well the number repeats, from comparing half of a season with the other half and one season
# with the next. Drop rate, yards after contact and broken tackles did not repeat, so they are left out. Only one trait per family is shown.
TRAITS = {"QB": [("ttt", "avg_time_to_throw", .6, "time"), ("adot", "avg_intended_air_yards", .47, "depth"), ("tight", "aggressiveness", .36, "tight"), ("bad", "bad_throw_pct", .4, "aim"),
                 ("cpoe", "completion_percentage_above_expectation", .28, "aim"), ("press", "pressure_pct", .5, "press"), ("scr", "scramble_pct", .75, "scr"), ("qyac", "pass_yards_after_catch_per_completion", .6, "yac")],
          "WR": [("sep", "avg_separation", .55, "sep"), ("cush", "avg_cushion", .35, "cush"), ("radot", "avg_intended_air_yards", .7, "depth"), ("air", "percent_share_of_intended_air_yards", .7, "air"), ("yac", "avg_yac", .5, "yac")],
          "TE": [("sep", "avg_separation", .4, "sep"), ("cush", "avg_cushion", .38, "cush"), ("radot", "avg_intended_air_yards", .25, "depth"), ("air", "percent_share_of_intended_air_yards", .5, "air"), ("yac", "avg_yac", .5, "yac")],
          "RB": [("tlos", "avg_time_to_los", .6, "time"), ("box", "percent_attempts_gte_eight_defenders", .26, "box"), ("ryoe", "rush_yards_over_expected_per_att", .15, "ryoe")]}

def load_traits(season):
    """Season numbers from Next Gen Stats and Pro Football Reference, through nflverse: {position: {player: {column: value, n: throws, targets or carries}}},
    the last week covered, and pressures by defense and game."""
    import nflreadpy as nfl
    ids = nfl.load_players().to_pandas().dropna(subset=["pfr_id", "gsis_id"]).set_index("pfr_id").gsis_id.to_dict(); out, num = {}, lambda v: None if v is None or v != v else float(v)
    for kind, count, pos in (("passing", "attempts", ("QB",)), ("receiving", "targets", ("WR", "TE")), ("rushing", "rush_attempts", ("RB",))):
        d = nfl.load_nextgen_stats([season], stat_type=kind).to_pandas(); d = d[d.season_type == "REG"]; weeks = int(d.week.max()); d = d[(d.week == 0) & d.player_gsis_id.notna()]
        for p in pos: out[p] = {r["player_gsis_id"][3:]: {**{c: num(r[c]) for _, c, _, _ in TRAITS[p] if c in r}, "n": int(r[count])} for r in d[d.player_position == p].to_dict("records")}
        if kind == "passing": out["weeks"] = weeks
    d = nfl.load_pfr_advstats([season], stat_type="pass", summary_level="season").to_pandas().sort_values("pass_attempts", ascending=False).drop_duplicates("pfr_id")      # a traded player's total row is the biggest
    for r in d.to_dict("records"):
        x = out["QB"].get(ids.get(r["pfr_id"], "")[3:])
        if x is None or not r["pressure_pct"]: continue
        x.update({c: num(r[c]) for c in ("bad_throw_pct", "pressure_pct", "pass_yards_after_catch_per_completion")}, scramble_pct=num(r["scrambles"] * r["pressure_pct"] / r["times_pressured"]))      # dropbacks = pressures / pressure rate
    w = nfl.load_pfr_advstats([season], stat_type="pass", summary_level="week").to_pandas(); w = w[w.game_type == "REG"]
    out["pressed"] = [[g, t, int(n)] for (g, t), n in w.groupby(["game_id", "team"]).times_pressured.sum().items()]
    return out


def traits(season, p, reg, players, dvp):
    """Each player who ranks gets q = [[name, value, average, rank, 1 high or -1 low, weight], ...], most unusual first. dvp["PRESS"] is how often each defense
    pressures the passer, [percent, rank] with 1 the most, and dvp["POOL"] how many players are ranked at each position."""
    T = cached("nfl_traits", 5, partial(load_traits, season)); dvp["POOL"] = {}
    foe = {(g.game_id, a): b for g in reg.itertuples() for a, b in ((g.away_team, g.home_team), (g.home_team, g.away_team))}
    db = p[((p.pass_attempt == 1) & (p.qb_spike != 1)) | (p.qb_scramble == 1)].groupby(["game_id", "posteam"]).size().to_dict(); hit, all_ = {}, {}
    for g, t, n in T["pressed"]:
        if (g, t) in db: o = foe[g, t]; hit[o] = hit.get(o, 0) + n; all_[o] = all_.get(o, 0) + db[g, t]
    rate = {t: hit[t] / all_[t] * 100 for t in hit}
    if T["weeks"] < 4: return
    if len(rate) == 32: dvp["PRESS"] = {t: [round(v, 1), 1 + sum(x > v for x in rate.values())] for t, v in rate.items()}
    for pos, stats in TRAITS.items():
        pool = {w: x for w, x in T[pos].items() if w in players and players[w]["p"] == pos and (pos != "QB" or x["n"] >= 10 * T["weeks"])}; found = {}; dvp["POOL"][pos] = len(pool)
        if len(pool) < 12: continue
        few = 8 if pos == "QB" else max(3, round(len(pool) * .12))
        for name, col, trust, fam in stats:
            v = {w: x[col] for w, x in pool.items() if x.get(col) is not None}
            if len(v) < 12: continue
            m = sum(v.values()) / len(v); sd = (sum((a - m) ** 2 for a in v.values()) / (len(v) - 1)) ** .5 or 1; avg = sum(a * pool[w]["n"] for w, a in v.items()) / sum(pool[w]["n"] for w in v)
            for w, a in v.items():
                up = a > m; rank = 1 + sum(b > a if up else b < a for b in v.values())
                if name == "bad" and not (up and rank <= 8): continue      # bad throws are only worth a mention for the 8 who make the most
                found.setdefault(w, []).append((abs(a - m) / sd * trust ** .5, fam, [name, round(a, 3), round(avg, 3), rank, 1 if up else -1]))
        for w, f in found.items():
            f.sort(key=lambda x: -x[0]); keep = []
            for z, fam, x in f:
                if (x[3] <= few or (pos == "QB" and not keep)) and fam not in [k[0] for k in keep]: keep.append((fam, x + [round(z, 2)]))
            if keep: players[w]["q"] = [x for _, x in keep]


def per_carry(x, foe):
    """Yards and EPA allowed per carry, adjusted for the offenses faced: league + offense + defense, weighted by carries, with offenses pulled in by two games."""
    import numpy as np
    g = x.assign(ep=x.epa.fillna(0)).groupby(["game_id", "posteam"]).agg(n=("yd", "count"), yd=("yd", "sum"), ep=("ep", "sum")).reset_index()
    de = [foe[k] for k in zip(g.game_id, g.posteam)]; T = sorted(set(foe.values())); at = {t: i for i, t in enumerate(T)}; o, e = np.array([at[t] for t in g.posteam]), np.array([at[t] for t in de])
    w = g.n.values.astype(float); N = np.bincount(e, w, len(T)); out = {t: [] for t in T}
    for col, dec in (("yd", 1), ("ep", 2)):
        rate = g[col].values / w; mu = np.average(rate, weights=w); fo, fd = np.zeros(len(T)), np.zeros(len(T))
        for _ in range(60):
            fo = np.bincount(o, w * (rate - mu - fd[e]), len(T)) / (np.bincount(o, w, len(T)) + 2 * w.mean())
            fd = np.bincount(e, w * (rate - mu - fo[o]), len(T)) / np.maximum(N, 1)
        v = mu + fd; ok = N >= 15
        for t, i in at.items(): out[t] += [round(float(v[i]), dec), int(1 + (v[ok] < v[i] - 1e-9).sum())] if ok[i] else [None, None]
    return {t: v + [int(N[at[t]])] for t, v in out.items()}


# ---------------------------------------------------------------- props
def attach_props(games_by_sfx, stat, markets, find):
    out, missed = {}, set()
    for m in markets:
        g = games_by_sfx.get(m["ev"].split("-", 1)[1])
        mt = re.match(r"(.+?):\s*(\d+)\+", m["sub"])
        if not g or not mt: continue
        tail = m["t"].split("-")[2]
        code = next((c for c in sorted(g["_code"], key=len, reverse=True) if tail.startswith(c)), None)
        side = g["_code"].get(code)
        pid = find(mt.group(1), g[side] if side else None, g)
        if not pid: missed.add(mt.group(1)); continue
        out.setdefault((pid, g["id"]), []).append([int(mt.group(2)), *price(m)])
    if missed: log(f"  {stat}: no player match for", sorted(missed)[:8])
    return {k: sorted(v) for k, v in out.items()}


def nfl_finder(players):
    by = {}
    for pid, p in players.items(): by.setdefault(pname(p["n"]), []).append(pid)

    def find(name, team, g):
        teams = [team["ab"]] if team else [g["away"]["ab"], g["home"]["ab"]]
        c = [i for i in by.get(pname(name), []) if players[i]["t"] in teams]
        if c: return c[0]
        w = norm(re.sub(r" (Jr\.?|Sr\.?|I+|IV|V)$", "", name)).split()      # nickname / initials: last name on that team
        c = [i for i, p in players.items() if p["t"] in teams and norm(re.sub(r" (Jr\.?|Sr\.?|I+|IV|V)$", "", p["n"])).split()[-1] == w[-1] and p["n"][:1] == name[:1]]
        return c[0] if len(c) == 1 else None
    return find


def load_nba_rosters():
    def one(i):
        d = get_json(f"{ESPN}/basketball/nba/teams/{i}/roster")
        return [dict(id=a["id"], n=a["displayName"], p=(a.get("position") or {}).get("abbreviation", ""), t=d["team"]["abbreviation"], tid=str(i), no=a.get("jersey")) for a in d.get("athletes", [])]
    with ThreadPoolExecutor(5) as ex: return [p for r in ex.map(one, range(1, 31)) for p in r]


# ---------------------------------------------------------------- NBA stats (same shape as the NFL block, so the page treats them alike)
NBA_FILES = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_nba_player_boxscores/player_box_{}.parquet"
NBA_PBP = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_nba_pbp/play_by_play_{}.parquet"
NBA_SRC = dict(min="minutes", pts="points", reb="rebounds", ast="assists", fg3="three_point_field_goals_made", fg3a="three_point_field_goals_attempted",
               fga="field_goals_attempted", fta="free_throws_attempted", stl="steals", blk="blocks", tov="turnovers", st="starter", fgm="field_goals_made")
NBA_TEAMS = range(1, 31)      # leaves out All-Star teams


def nba_lines(ids):
    """Closing [home spread, total] for past games, one ESPN page each. Finished games never change, so each is fetched once."""
    p, seed = CACHE / "nba_lines.json", ROOT / "seed" / "nba_lines.json"
    have = {**(json.loads(seed.read_text()) if seed.exists() else {}), **(json.loads(p.read_text()) if p.exists() else {})}
    todo = [i for i in ids if i not in have]

    def one(i):
        try: d = get_json(f"{ESPN}/basketball/nba/summary?event={i}")
        except Exception as e: return i, e
        o = next((x for x in d.get("pickcenter") or [] if x.get("spread") is not None), None)
        return i, [o.get("spread"), o.get("overUnder")] if o else None
    with ThreadPoolExecutor(8) as ex: got = list(ex.map(one, todo))
    bad = [i for i, v in got if isinstance(v, Exception)]
    have.update({i: v for i, v in got if not isinstance(v, Exception)})
    if todo: log(f"nba: looked up {len(todo)} closing lines" + (f", {len(bad)} failed and will be retried" if bad else ""))
    p.write_text(json.dumps(have, separators=(",", ":"))); return have


def nba_positions():
    """Player id -> PG/SG/SF/PF/C: the slot where he sits highest on his team's ESPN depth chart."""
    def one(i): return get_json(f"{ESPN}/basketball/nba/teams/{i}/depthcharts")
    with ThreadPoolExecutor(5) as ex: teams = list(ex.map(one, NBA_TEAMS))
    best = {}
    for t in teams:
        for chart in t.get("depthchart") or []:
            for slot, v in chart["positions"].items():
                for i, a in enumerate(v["athletes"]):
                    if a["id"] not in best or i < best[a["id"]][0]: best[a["id"]] = (i, slot.upper())
    if len(best) < 300: raise ValueError(f"only {len(best)} players on depth charts")
    return {k: v[1] for k, v in best.items() if v[1] in NBA_POS}


NBA_POS = ["PG", "SG", "SF", "PF", "C"]
AREAS = ["rim", "paint", "mid", "corner3", "arc3"]
TYPES = ["dunk", "layup", "tip", "floater", "hook", "catch", "pullup", "stepback", "fade"]
EXTRA = ["drive", "transition"]                                  # these overlap the types above
SHOTS = ["all"] + AREAS + TYPES + EXTRA

def nba_shots(season, box):
    """Shooting allowed by area and type. box: this season's regular-season player rows with gid, pid, pos, team, opp, minutes.
    fg  = make rate allowed; adjusted = league rate + (actual - expected), where expected uses each shooter's own accuracy on that shot against everyone else
    att = attempts per 48 minutes at the position; adjusted takes out how often those offenses usually take that shot"""
    import numpy as np, pandas as pd
    p = pd.read_parquet(io.BytesIO(fetch(NBA_PBP.format(season))), columns=["game_id", "is_field_goal", "is_made_shot", "points_attempted", "coordinate_x_raw", "coordinate_y_raw", "type_text", "shot_family", "shooter_player_id", "is_driving", "is_transition"])
    p = p[(p.is_field_goal == True) & (p.shot_family != "heave") & p.shooter_player_id.notna()].copy()
    p["gid"], p["pid"] = p.game_id.astype(int).astype(str), p.shooter_player_id.astype(int).astype(str)
    p = p.merge(box[["gid", "pid", "pos", "team", "opp"]], on=["gid", "pid"])
    x, y, three, tt = (p.coordinate_x_raw - 25).abs(), p.coordinate_y_raw, p.points_attempted == 3, p.type_text
    dist = np.hypot(x, y)                                        # feet from the rim, which sits at (25, 0)
    p["area"] = np.select([three & (y <= 8.75), three, dist <= 4.5, (x <= 8) & (y <= 13.75)], ["corner3", "arc3", "rim", "paint"], "mid")
    has = lambda w: tt.str.contains(w, case=False)
    p["type"] = np.select([has("tip|putback"), p.shot_family == "dunk", p.shot_family == "layup", has("float"), p.shot_family == "hook", has("step back"), has("fade|turnaround"), has("pullup") | has("driving|running")],
                          ["tip", "dunk", "layup", "floater", "hook", "stepback", "fade", "pullup"], "catch")
    p["made"], p["pts"] = (p.is_made_shot == True).astype(int), (p.is_made_shot == True) * p.points_attempted
    long = pd.concat([p.assign(cat="all"), p.assign(cat=p.area), p.assign(cat=p.type), p[p.is_driving == True].assign(cat="drive"), p[p.is_transition == True].assign(cat="transition")], ignore_index=True)
    # expected makes: the shooter's rate on that shot against other teams, pulled toward his position's average by 50 shots
    lg = long.groupby(["cat", "pos"]).made.mean().rename("lg")
    tot, vs = long.groupby(["cat", "pid"]).made.agg(["sum", "count"]), long.groupby(["cat", "pid", "opp"]).made.agg(["sum", "count"])
    k = long[["cat", "pid", "opp", "pos"]].join(tot, on=["cat", "pid"]).join(vs, on=["cat", "pid", "opp"], rsuffix="_v").join(lg, on=["cat", "pos"])
    long["x"] = (k["sum"] - k["sum_v"] + 50 * k["lg"]) / (k["count"] - k["count_v"] + 50)
    order = box.drop_duplicates("gid").set_index("gid").date.sort_values(kind="stable")
    teams, games = sorted(box.opp.unique()), {g: i for i, g in enumerate(order.index)}
    T = {t: i for i, t in enumerate(teams)}; out = {}
    for pos in ["ALL"] + NBA_POS:
        b, l = (box, long) if pos == "ALL" else (box[box.pos == pos], long[long.pos == pos])
        m = b.groupby(["gid", "team", "opp"]).minutes.sum().reset_index(); base = 240 if pos == "ALL" else 48
        off, de, w, gn = m.team.map(T).values, m.opp.map(T).values, m.minutes.values / base, m.gid.map(games).values
        windows = {"s": np.ones(len(m), bool)}
        for n in (15, 5):
            keep = np.zeros(len(m), bool)
            for d in range(len(teams)):
                idx = np.where(de == d)[0]; keep[idx[np.argsort(gn[idx])[-n:]]] = True
            windows[str(n)] = keep
        c = l.groupby(["cat", "gid", "team"]).agg(a=("made", "count"), m=("made", "sum"), x=("x", "sum"))
        res = {}
        for cat in SHOTS:
            v = c.loc[cat].reindex(pd.MultiIndex.from_arrays([m.gid, m.team]), fill_value=0) if cat in c.index.get_level_values(0) else None
            if v is None: continue
            a, mk, ex = v.a.values.astype(float), v.m.values.astype(float), v.x.values
            rate = a / w; mu = a.sum() / w.sum(); fo, fd = np.zeros(len(T)), np.zeros(len(T))
            for _ in range(60):                                  # league + offense + defense, weighted by minutes; offenses pulled in by two games
                fo = np.bincount(off, w * (rate - mu - fd[de]), len(T)) / (np.bincount(off, w, len(T)) + 2)
                fd = np.bincount(de, w * (rate - mu - fo[off]), len(T)) / np.maximum(np.bincount(de, w, len(T)), 1e-9)
            lgfg = mk.sum() / a.sum(); res[cat] = dict(lg=[round(lgfg * 100, 1), round(mu, 2)])
            for name, keep in windows.items():
                q = keep.astype(float); A, M, X, W = (np.bincount(de, q * z, len(T)) for z in (a, mk, ex, w)); adj = np.bincount(de, q * w * (rate - fo[off]), len(T)) / W
                res[cat][name] = {t: [round((lgfg + (M[i] - X[i]) / A[i]) * 100, 1) if A[i] else None, round(M[i] / A[i] * 100, 1) if A[i] else None, round(adj[i], 2), round(A[i] / W[i], 2), int(A[i])] for t, i in T.items()}
        out[pos] = res
    mine = long.groupby(["pid", "cat"]).made.agg(["count", "sum"])
    shooter = {}
    for (pid, cat), z in mine.iterrows(): shooter.setdefault(pid, {})[cat] = [int(z["count"]), int(z["sum"])]
    log(f"nba shots: {len(p)} shots, {p.gid.nunique()} games")
    return out, {pid: [v.get(c, [0, 0]) for c in SHOTS] for pid, v in shooter.items()}


NBA_DVP = ["min", "pts", "reb", "ast", "fg3", "pra", "stl", "blk", "tov", "fp"]

OO = ["fgm", "fg3", "ftm", "fga", "fg3a", "fta", "reb", "ast", "stl", "blk", "tov"]     # what each player did in each lineup; points follow from the first three

def b36(n, w):
    s = ""
    while n: n, k = divmod(n, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[k] + s
    return s.rjust(w, "0")


def nba_on_off(season, box):
    """Who was on the court for every second, rebuilt from the starters and the substitutions in the play by play. box: this season's regular-season player rows.
    Returns {team: {p: [player ids], g: number of games, r: [row, ...]}}, one row per game and five-man lineup, in base 36: game (2), the five players (1 each),
    tenths of a second (3), then each player's OO counts (1 each). Free throws belong to the lineup that was out there for the foul, as in official plus/minus.
    A team's game is left out if anyone's rebuilt minutes or plus/minus do not agree with the box score."""
    import pandas as pd
    from collections import Counter
    c = ["game_id", "type_text", "period_number", "clock_minutes", "clock_seconds", "home_team_id", "home_score", "away_score", "athlete_id_1", "sub_in_player_id", "sub_out_player_id", "is_free_throw", "is_field_goal", "is_made_shot",
         "points_attempted", "scoring_play", "shot_family", "shooter_player_id", "assist_player_id", "block_player_id", "steal_player_id", "rebound_player_id", "turnover_player_id"]
    p = pd.read_parquet(io.BytesIO(fetch(NBA_PBP.format(season))), columns=c); p["gid"] = p.game_id.astype(int).astype(str); p["clock"] = pd.to_numeric(p.clock_minutes) * 60 + pd.to_numeric(p.clock_seconds)
    who = [x for x in c if x.endswith("player_id") or x == "athlete_id_1"]; p[who] = p[who].astype(float).fillna(0).astype(int)
    day = box.drop_duplicates("gid").set_index("gid").date; plays = {g: x for g, x in p[p.gid.isin(set(day.index))].groupby("gid", sort=False)}
    rows, left = {}, 0
    for gid in day.sort_values(kind="stable").index:
        if gid not in plays: continue
        bx, x = box[box.gid == gid], plays[gid]; team = dict(zip(bx.pid.astype(int), bx.team)); home = int(x.home_team_id.iloc[0]); home = bx.team[bx.team_id == home].iloc[0]
        on = {t: set(z.pid[z.starter == True].astype(int)) for t, z in bx.groupby("team")}
        if len(on) != 2 or any(len(v) != 5 for v in on.values()): left += 2; continue
        now = lambda: {t: tuple(sorted(v)) for t, v in on.items()}
        five = foul = now(); sec, did, pm = Counter(), Counter(), Counter(); per, clk, hs, as_ = 1, 720, 0, 0
        def run(s):
            if s > 0:
                for t, v in five.items(): sec[t, v] += s
        def add(pid, k, at=None):
            t = team.get(pid)
            if t is None: return
            for v in (at, five) if at else (five,):
                if pid in v[t]: did[t, v[t], pid, k] += 1; return
        for q in x.itertuples():
            if q.period_number != per: run(clk); per, clk = q.period_number, 720 if q.period_number <= 4 else 300
            if q.clock < clk: run(clk - q.clock); clk = q.clock
            ft = q.is_free_throw == True
            if "Foul" in q.type_text or ("Technical" in q.type_text and not ft): foul = five
            up = q.home_score - hs - q.away_score + as_; hs, as_ = q.home_score, q.away_score
            if up:
                for t, v in (foul if ft else five).items():
                    for i in v: pm[i] += up if t == home else -up
            if q.type_text == "Substitution":
                i, o = q.sub_in_player_id, q.sub_out_player_id; t = team.get(i) or team.get(o)
                if t: on[t].discard(o); on[t].add(i); five = now()
                continue
            if ft:
                add(q.athlete_id_1, "fta", foul)
                if q.scoring_play == True: add(q.athlete_id_1, "ftm", foul)
            elif q.is_field_goal == True:
                made, three = q.is_made_shot == True, q.points_attempted == 3
                if made or q.shot_family != "heave":      # a missed heave at the buzzer is charged to the team, not the player
                    for k, ok in (("fga", 1), ("fg3a", three), ("fgm", made), ("fg3", made and three)):
                        if ok: add(q.shooter_player_id, k)
                if made: add(q.assist_player_id, "ast")
                add(q.block_player_id, "blk")
            for k, i in (("reb", q.rebound_player_id), ("stl", q.steal_player_id), ("tov", q.turnover_player_id)):
                if i: add(i, k)
        run(clk); mine = Counter()
        for (t, v), s in sec.items():
            for i in v: mine[i] += s
        for t, z in bx.groupby("team"):
            if any(len(v) != 5 for (u, v) in sec if u == t) or any(abs(mine[int(i)] / 60 - m) > 1.01 or abs(pm[int(i)] - float(d or 0)) > 3 for i, m, d in zip(z.pid, z.minutes, z.plus_minus)): left += 1; continue
            T = rows.setdefault(t, dict(p=[], g=0, r=[]))
            for u, v in dict.fromkeys([*sec, *(k[:2] for k in did)]):      # a lineup can be there for a free throw and no time at all
                if u != t or len(v) != 5: continue
                s = sec[u, v]
                for i in v:
                    if str(i) not in T["p"]: T["p"].append(str(i))
                T["r"].append(b36(T["g"], 2) + "".join(b36(T["p"].index(str(i)), 1) for i in v) + b36(round(s * 10), 3) + "".join(b36(min(did[t, v, i, k], 35), 1) for i in v for k in OO))
            T["g"] += 1
    log(f"nba on/off: {sum(t['g'] for t in rows.values())} team games, {left} left out")
    return rows


def nba_dvp(b, season):
    """Box score side: one row per offense, game and position, plus how often players beat their own average against each defense."""
    r = b[(b.season == season) & (b.season_type == 2)].copy()
    r["fp"] = r.pts + .5 * r.fg3 + 1.25 * r.reb + 1.5 * r.ast + 2 * r.stl + 2 * r.blk - .5 * r.tov      # DraftKings, without the double-double bonus
    out = {}
    for pos in ["ALL"] + NBA_POS:
        x = r if pos == "ALL" else r[r.pos == pos]
        t = x.groupby(["g", "team"])[NBA_DVP].sum()
        out[pos] = dict(cols=NBA_DVP, rows=[[int(g), tm] + [round(float(v), 1) for v in vals] for (g, tm), vals in zip(t.index, t.values)])
    # each player against his average in his other games; only players who average 15+ minutes with 5+ games, and games he played 10+ minutes
    n = r.groupby("pid").g.transform("count"); q = r[(n >= 5) & (r.groupby("pid")["min"].transform("mean") >= 15) & (r["min"] >= 10)].sort_values("g")
    beat = {}
    for s in ["pts", "reb", "ast", "fg3", "pra"]:
        q = q.assign(o=(q[s] > (r.groupby("pid")[s].transform("sum") - r[s]).loc[q.index] / (n.loc[q.index] - 1)).astype(int))
        for pos in ["ALL"] + NBA_POS:
            for opp, x in (q if pos == "ALL" else q[q.pos == pos]).groupby("opp"):
                gs = sorted(x.g.unique())
                beat.setdefault(pos, {}).setdefault(s, {})[opp] = {w: [int(v.o.sum()), len(v)] for w, v in (("s", x), ("15", x[x.g.isin(gs[-15:])]), ("5", x[x.g.isin(gs[-5:])]))}
    return out, beat


def build_nba():
    import pandas as pd
    now = dt.datetime.now(ET); last = now.year + (now.month >= 10)
    parts = []
    for y in (last - 1, last):
        try: parts.append(pd.read_parquet(io.BytesIO(fetch(NBA_FILES.format(y)))))
        except Exception as e: log(f"! nba {y}: {e}")
    b = pd.concat(parts, ignore_index=True); season = int(b.season.max())
    b = b[b.season_type.isin([2, 3, 5]) & b.team_id.isin(NBA_TEAMS) & b.opponent_team_id.isin(NBA_TEAMS)].copy()
    b["date"] = b.game_date.astype(str); b["gid"] = b.game_id.astype(str)
    t = b.drop_duplicates(["gid", "team_id"]).sort_values(["date", "gid"])
    d = pd.to_datetime(t.date)
    rest = dict(zip(zip(t.gid, t.team_id), d.groupby([t.season, t.team_id]).diff().dt.days))      # 1 = second night of a back-to-back
    lines = nba_lines(list(dict.fromkeys(t.gid)))
    num = lambda v: None if v is None or pd.isna(v) else (int(v) if float(v).is_integer() else round(float(v), 1))
    G, gi = [], {}
    for gid, x in t.groupby("gid", sort=False):
        s = {q.home_away: q for q in x.itertuples()}
        if len(s) != 2: continue
        a, h = s["away"], s["home"]; sp, tot = lines.get(gid) or (None, None)
        gi[gid] = len(G)
        G.append([int(h.season), None, {2: "REG", 3: "PO", 5: "PI"}[h.season_type], h.date, "", None, a.team_abbreviation, h.team_abbreviation, num(a.team_score), num(h.team_score),
                  -sp if sp else sp, tot, None, 0, num(rest[gid, a.team_id]), num(rest[gid, h.team_id]), 0, None, None])
    b = b[(b.minutes > 0) & b.gid.isin(gi)].drop_duplicates(["gid", "athlete_id"]).copy()          # sat out = not a game, same as the NFL side
    cols = list(NBA_SRC); b["g"] = b.gid.map(gi); b["pid"] = b.athlete_id.astype(int).astype(str)
    for k, c in NBA_SRC.items(): b[k] = b[c].fillna(0).astype(int)
    slots = cached("nba_positions", 20, nba_positions); coarse = b.athlete_position_abbreviation.fillna("").str[-1:].map({"G": "SG", "F": "SF", "C": "C"}).fillna("SF")
    b["pos"] = b.pid.map(slots).fillna(coarse); b["team"], b["opp"] = b.team_abbreviation, b.opponent_team_abbreviation
    logs = {pid: [[int(q.g), q.team_abbreviation] + [int(getattr(q, k)) for k in cols] for q in x.itertuples()] for pid, x in b.sort_values("g").groupby("pid")}
    b["pra"] = b.pts + b.reb + b.ast; D = {}; stats = ["pts", "reb", "ast", "fg3", "pra", "stl", "blk"]
    reg = b[b.season_type == 2]; ng = reg.groupby(["season", "opponent_team_abbreviation"]).gid.nunique()
    for (y, pos), x in reg.groupby(["season", "pos"]):
        tot = x.groupby("opponent_team_abbreviation")[stats].sum(); n = ng.loc[y].reindex(tot.index)
        for s in stats:
            v = tot[s] / n
            for opp, a, k in zip(v.index, v, v.rank(method="min")): D.setdefault(str(y), {}).setdefault(pos, {}).setdefault(s, {})[opp] = [round(float(a), 1), int(k)]
    dvp, beat = nba_dvp(b, season)
    try: shots, shooters = nba_shots(season, b[(b.season == season) & (b.season_type == 2)])
    except Exception as e: log(f"! nba shots: {e!r}"); shots, shooters = None, {}
    try: pot = potential_assists(season, b)
    except Exception as e: log(f"! nba potential assists: {e!r}"); pot = {}
    try: onoff = nba_on_off(season, b[(b.season == season) & (b.season_type == 2)])
    except Exception as e: log(f"! nba on/off: {e!r}"); onoff = {}
    for pid, rows in logs.items():
        for x in rows: x.append(pot.get((pid, x[0])))
    cols = cols + ["past"]
    names = b[b.season == season].drop_duplicates("team").set_index("team")
    log(f"nba: {len(logs)} players, {len(b)} game logs, {sum(g[10] is not None for g in G)} of {len(G)} games with a spread, through {t.date.max()}")
    return dict(season=season, through=t.date.max(), cols=cols, games=G, logs=logs, defense=D, dvp=dvp, beat=beat, shots=shots, shotcats=SHOTS, shooters=shooters, onoff=onoff, slots={**b.drop_duplicates("pid").set_index("pid").pos.to_dict(), **slots},
                teams={t: f"{r.team_location} {r.team_name}" for t, r in names.sort_index().iterrows()})


PASSING = "gabriel1200/site_Data"                                 # public copy of the NBA's passing totals, saved most mornings

def potential_assists(season, b):
    """Potential assists by game: {(player, game): count}. The source only has season totals, so each game is one morning's total minus the last.
    Kept only when exactly one game was added, it lines up with one box score, and the assists agree."""
    import csv, subprocess, tempfile
    path, store = f"{season}/player_tracking/passing.csv", CACHE / "nba_passing.json"
    old = json.loads(store.read_text()) if store.exists() else {}
    try:
      with tempfile.TemporaryDirectory() as d:
        run = lambda *a: subprocess.run(["git", *a], check=True, capture_output=True, text=True, timeout=120, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}).stdout
        run("clone", "-q", f"--shallow-since={season - 1}-10-01", "--filter=blob:none", "--no-checkout", f"https://github.com/{PASSING}", d + "/r")
        saves = [x.split() for x in run("-C", d + "/r", "log", "--format=%H %ct", "--", path).splitlines()]
    except Exception as e:                                        # source unreachable: keep going with the saves already here
        saves = old.get("saves", []); log(f"! nba passing saves: {e!r}; using {len(saves)} already here")
    def one(sha):
        n = lambda v: int(float(v or 0))
        return {q["PLAYER_ID"]: [q["PLAYER"], n(q["GP"]), n(q["AST"]), n(q["PotentialAST"])] for q in csv.DictReader(io.StringIO(fetch(f"https://raw.githubusercontent.com/{PASSING}/{sha}/{path}").decode())) if q.get("PLAYER_ID")}
    with ThreadPoolExecutor(8) as ex: snaps = dict(zip([s for s, _ in saves], ex.map(lambda s: old.get("snaps", {}).get(s) or one(s), [s for s, _ in saves])))
    store.write_text(json.dumps(dict(saves=saves, snaps=snaps)))
    names, box, hist, out = {}, {}, {}, {}
    now = b[(b.season == season) & (b.season_type == 2)]
    for q in now.sort_values("date").itertuples(): names.setdefault(pname(q.athlete_display_name), set()).add(q.pid); box.setdefault(q.pid, []).append((q.date, int(q.g), int(q.ast)))
    for sha, ts in sorted(saves, key=lambda x: int(x[1])):
        day = dt.datetime.fromtimestamp(int(ts), ET).strftime("%Y-%m-%d")
        for k, v in snaps[sha].items(): hist.setdefault(k, []).append((day, *v))
    for h in hist.values():
        ids = names.get(pname(h[-1][1]), ())
        if len(ids) != 1: continue
        pid = next(iter(ids)); prev, last = ("", "", 0, 0, 0), None
        for q in h:
            if q[2] == prev[2]:                                  # same games, new count: a correction to the latest one
                if last and 0 < abs(q[4] - prev[4]) <= 3: out[last] += q[4] - prev[4]
                prev = (prev[0], *q[1:]); continue                # keep the date: a game can be posted a day late
            games, ast, pot = [x for x in box[pid] if prev[0] <= x[0] < q[0]], q[3] - prev[3], q[4] - prev[4]
            if q[2] - prev[2] == 1 and len(games) == 1 and games[0][2] == ast and pot >= max(0, ast - 3): last = (pid, games[0][1]); out[last] = pot      # a pass counts only if the shot comes within one dribble, so it can fall a little short of assists
            else: last = None
            prev = q
    tot = {}                                                      # both teams together run near 1.8 per assist; a game far from that was counted wrong at the source
    for (pid, g), v in out.items(): t = tot.setdefault(g, [0, 0]); t[0] += v
    for q in now.itertuples():
        if (q.pid, int(q.g)) in out: tot[int(q.g)][1] += int(q.ast)
    out = {k: v for k, v in out.items() if tot[k[1]][1] < 15 or 1.2 <= tot[k[1]][0] / tot[k[1]][1] <= 2.8}
    log(f"nba potential assists: {len(out)} of {len(now)} games, {len(saves)} saves")
    return out


def nba_injuries():
    out = {}
    for t in get_json(f"{ESPN}/basketball/nba/injuries").get("injuries", []):
        for i in t.get("injuries", []):
            m = next((re.search(r"/id/(\d+)", l.get("href", "")) for l in i["athlete"].get("links", []) if "/id/" in l.get("href", "")), None)
            if m and i.get("status") in ("Out", "Day-To-Day", "Doubtful", "Questionable"): out[m.group(1)] = [None, i["status"], (i.get("details") or {}).get("type") or "", (i.get("details") or {}).get("returnDate")]
    return out


def write_on_off(teams):
    """One small file per team, which a player's page loads only when it is opened. Returns {team: fingerprint} so the page knows which files exist and when one changed."""
    out = SITE / "onoff"; out.mkdir(exist_ok=True); marks = {}
    for t, v in teams.items():
        s = json.dumps(v, separators=(",", ":")); marks[t] = hashlib.md5(s.encode()).hexdigest()[:8]
        (out / f"{t}.js").write_text(f'(window.ONOFF??={{}})["{t}"]={s};\n')
    return marks


# ---------------------------------------------------------------- nba starting lineups
def project_five(hist, avail, pos):
    """Most likely starters. hist: the team's games this season, oldest first, as {player: (started, minutes)}; avail: who can play; pos: player -> 1 (PG) to 5 (C).
    Recent games count most, and so do games missing the same starters as now. The five also has to look like the team's usual mix of positions.
    On this season's games through Dec 30, 2026 it had 4.6 of 5 starters right on average, and all five in two of three games."""
    from itertools import combinations
    n = len(hist); started = [{p for p in g if g[p][0]} for g in hist]; regs = set().union(*started)
    w = [.75 ** (n - 1 - k) * .3 ** (len(started[k] - avail) + sum(p not in g for p in avail & regs)) for k, g in enumerate(hist)]; W = sum(w) / n; score = {}
    for p in avail:
        q = [(x, g[p]) for x, g in zip(w, hist) if p in g]; t = sum(x for x, _ in q)
        if t: score[p] = sum(x * v[0] for x, v in q) / (t + .02 * W) + .6 * sum(x * v[1] for x, v in q) / t / 48
    top = sorted(score, key=lambda p: -score[p])[:8]
    if len(top) < 5: return []
    P = lambda p: pos.get(p, 3); last = [[P(p) for p in s] for s in started[-10:]]; size = sum(map(sum, last)) / len(last); big = sum(5 in x for x in last) * 2 >= len(last)
    return list(max(combinations(top, 5), key=lambda z: sum(score[p] for p in z) - .04 * abs(sum(map(P, z)) - size) - (.1 if big and all(P(p) != 5 for p in z) else 0)))


NBA_ABBR = {"SAS": "SA", "NOP": "NO", "NYK": "NY", "GSW": "GS", "UTA": "UTAH", "WAS": "WSH"}      # NBA.com -> ESPN

def nba_fives(day, by):
    """The NBA's own daily file: {team: ([ids, PG to C], confirmed)}. Starters are Expected during the day and Confirmed once teams hand them in."""
    out = {}
    try: games = json.loads(fetch(f"https://stats.nba.com/js/data/leaders/00_daily_lineups_{day.replace('-', '')}.json", tries=2, timeout=12) or "{}").get("games", [])
    except ValueError: return out                                 # a day that is not posted yet sends you to a web page
    except Exception as e: log(f"! nba.com lineups {day}: {e!r}"); return out
    for g in games:
        for t in (g["homeTeam"], g["awayTeam"]):
            ab = NBA_ABBR.get(t["teamAbbreviation"], t["teamAbbreviation"]); five = {p["position"]: p for p in t.get("players", []) if p.get("position")}
            ids = [by.get((pname(five[x]["playerName"]), ab)) if x in five else None for x in ("PG", "SG", "SF", "PF", "C")]
            if all(ids): out[ab] = ids, int(all(p["lineupStatus"] == "Confirmed" for p in five.values()))
            elif five: log(f"! nba.com lineup for {ab} not matched: {[p['playerName'] for p in five.values()]}")
    return out


def espn_fives(g):
    """Backup for the official starters: ESPN's game rosters mark them shortly before tip-off."""
    out = {}
    for s in ("away", "home"):
        try: five = [str(e["playerId"]) for e in get_json(f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{g['id']}/competitions/{g['id']}/competitors/{g[s]['id']}/roster").get("entries", []) if e.get("starter")]
        except Exception as e: log(f"! espn starters {g['id']}: {e!r}"); continue
        if len(five) == 5: out[s] = five
    return out


def build_lineups(games, nba, hurt, logs, G, cols, season, slots):
    """{game: {"away"/"home": {p: starters, c: confirmed, t: when this five was first seen, log: [[when, in, out], ...]}}} for games today and tomorrow.
    Confirmed starters first, then the NBA's expected five, then our own projection, which also steps in when someone in the expected five has been ruled out."""
    keep = CACHE / "nba_lineups.json"
    try: old = json.loads(keep.read_text())
    except Exception: old = {}
    st, mn = cols.index("st") + 2, cols.index("min") + 2; now = dt.datetime.now(dt.timezone.utc); stamp = now.strftime("%Y-%m-%dT%H:%MZ"); out = {}
    hist = {}
    for pid, rows in logs.items():
        for x in rows:
            if G[x[0]][0] == season: hist.setdefault(x[1], {}).setdefault(x[0], {})[pid] = (x[st], x[mn])
    pos = {k: {"PG": 1, "SG": 2, "SF": 3, "PF": 4, "C": 5}.get(v, 3) for k, v in slots.items()}
    by, daily = {(pname(p["n"]), p["t"]): p["id"] for p in nba}, {}
    for g in games:
        tip = dt.datetime.fromisoformat(g["utc"].replace("Z", "+00:00")); mins = (tip - now).total_seconds() / 60
        if g["lg"] != "nba" or not -900 < mins < 2160: continue
        was = old.get(g["id"], {}); res = {}; day = tip.astimezone(ET).strftime("%Y-%m-%d")
        if not all(was.get(s, {}).get("c") for s in ("away", "home")):
            if day not in daily: daily[day] = nba_fives(day, by)
            real = {s: daily[day][g[s]["ab"]] for s in ("away", "home") if g[s]["ab"] in daily[day]}
            if mins < 45 and sum(c for _, c in real.values()) < 2: real |= {s: (sorted(v, key=lambda p: (pos.get(p, 3), p)), 1) for s, v in espn_fives(g).items() if not (s in real and real[s][1])}
        for s in ("away", "home"):
            o = was.get(s)
            if o and o["c"]: res[s] = o; continue
            gone = {p for p, i in hurt.items() if i[1] in ("Out", "Doubtful") and not (i[1] == "Out" and i[3] and i[3] <= day)}
            if s in real and (real[s][1] or not gone & set(real[s][0])): five, conf = real[s]
            elif g["state"] != "pre": five, conf = (o or {}).get("p", []), 0
            else:
                avail = {p["id"] for p in nba if p["tid"] == g[s]["id"]} - gone; h = hist.get(g[s]["ab"], {})
                five, conf = project_five([h[k] for k in sorted(h)], avail, pos) if h else [], 0
                five = sorted(five, key=lambda p: (pos.get(p, 3), p))
            if len(five) != 5: continue
            n = dict(p=five, c=conf, t=stamp, log=(o or {}).get("log", []))
            if o and set(o["p"]) == set(five): n["t"] = o["t"]
            elif o: n["log"] = [[stamp, [p for p in five if p not in o["p"]], [p for p in o["p"] if p not in five]]] + n["log"][:3]
            res[s] = n
        if res: out[g["id"]] = res
    keep.write_text(json.dumps(out)); log(f"nba lineups: {len(out)} games, {sum(x['c'] for v in out.values() for x in v.values())} teams confirmed")
    return out


# ---------------------------------------------------------------- implied fantasy stats
def sleeper_ids():
    """Sleeper player id -> [name, position, team, nflverse id without its 00-, ESPN id]. nflverse carries most ids; Sleeper's own list fills the gaps."""
    import nflreadpy as nfl
    r = nfl.load_rosters([nfl.get_current_season()]).to_pandas(); r = r[r.position.isin(SKILL + ["K"])]; ok = lambda v: isinstance(v, str) and v
    out = {x.sleeper_id: [x.full_name, "RB" if x.position == "FB" else x.position, x.team, x.gsis_id[3:] if ok(x.gsis_id) else None, x.espn_id if ok(x.espn_id) else None] for x in r.itertuples() if ok(x.sleeper_id)}
    try:
        by, es = {v[3]: v for v in out.values() if v[3]}, {x.espn_id: x for x in r.itertuples() if ok(x.espn_id)}
        nm = {(pname(x.full_name), x.team): x for x in r.itertuples()}
        for k, p in get_json("https://api.sleeper.app/v1/players/nfl").items():
            if p.get("position") not in SKILL + ["K"] or not p.get("team"): continue
            t = NFL_ABBR.get(p["team"], p["team"]); n = p.get("full_name") or f"{p.get('first_name', '')} {p.get('last_name', '')}".strip()
            x = es.get(str(p.get("espn_id"))) or nm.get((pname(n), t)); old = out.get(k)
            gs = old[3] if old else x.gsis_id[3:] if x is not None and ok(x.gsis_id) else None
            out[k] = [n, "RB" if p["position"] == "FB" else p["position"], t, gs, (old and old[4]) or (str(p["espn_id"]) if p.get("espn_id") else None)]
    except Exception as e: log(f"! sleeper player list: {e!r}")
    return out


def build_fan(games, props, mk, nfl, sfx, auto):
    """What Kalshi's prices imply for every NFL player, kicker and defense. Numbers freeze at kickoff, so they stay a pre-game prediction."""
    keep = CACHE / "nfl_implied.json"
    try: old = json.loads(keep.read_text())
    except Exception: old = {}
    G = {g["id"]: g for g in games if g["lg"] == "nfl"}; now = time.time(); lad = {}
    live = {i for i, g in G.items() if g["state"] == "pre" and when(g["utc"]) > now}
    for p in props:
        if p["lg"] == "nfl" and p["gid"] in live: lad.setdefault((p["gid"], p["pid"]), {})[p["s"]] = [(r[0], r[2], r[3]) for r in p["r"]]
    team = {}
    def rungs(kind, markets, side_of, line):
        for m in markets:
            g = sfx.get(m["ev"].split("-", 1)[1]); s = side_of(m, g) if g else None; k = line(m)
            if s and k is not None: team.setdefault((g["id"], s, kind), []).append((k, m["bid"] * 100, m["ask"] * 100))
    code = lambda m, g: g["_code"].get(re.sub(r"\d+$", "", m["t"].rsplit("-", 1)[1]))
    for kind, tk in TEAM_TK.items():
        try: rungs(kind, cached(tk, 0, partial(kalshi_series, tk), auto), code, lambda m: None if m["k"] is None else m["k"] + .5)
        except Exception as e: log(f"! {tk}: {e!r}")
    dst = lambda m, g: next((s for c, s in g["_code"].items() if m["t"].split("-")[2].startswith(c)), None) if "D/ST" in m["sub"] else None
    rungs("td", mk["nfl", "td"], dst, lambda m: int(x[1]) if (x := re.search(r":\s*(\d+)\+", m["sub"])) else None)
    new = {}
    for (gid, pid), L in lad.items():
        r = imp.player(nfl["players"][pid], L, nfl["cols"], nfl["games"], nfl["season"])
        if r: new.setdefault(gid, {})[pid] = r
    for gid in live:
        g = G[gid]; dk = g.get("dk") or {}; tot, sp = dk.get("total"), dk.get("spread")
        T = {s: imp.total(team.get((gid, s, "tt")), None if tot is None or sp is None else tot / 2 + (-sp if s == "home" else sp) / 2) for s in ("away", "home")}
        for s, o in (("away", "home"), ("home", "away")):
            for k, r in imp.side(T[s], T[o], team.get((gid, s, "sack")), team.get((gid, s, "td"))).items(): new.setdefault(gid, {})[f"{k}:{g[s]['ab']}"] = r
    out = {g: v for g, v in old.items() if g not in live and now - when(v["utc"]) < 8 * 86400}
    for gid in live: out[gid] = dict(utc=G[gid]["utc"], wk=G[gid]["wk"], away=G[gid]["away"]["ab"], home=G[gid]["home"]["ab"], p=new.get(gid, {}))
    keep.write_text(json.dumps(out))
    log(f"implied stats: {sum(len(v['p']) for v in out.values())} players and defenses in {len(out)} games")
    return out


# ---------------------------------------------------------------- news and what it did to the lines
UTC = dt.timezone.utc
def when(z): return dt.datetime.fromisoformat(z.replace("Z", "+00:00")).timestamp()
def iso(ts): return dt.datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
KIND = {"Out": "out", "Injured Reserve": "out", "Suspension": "out", "Physically Unable to Perform": "out", "Doubtful": "doubt", "Questionable": "quest", "Day-To-Day": "quest"}
IS_NEWS = re.compile(r"\b(rul\w* out|(?:is|are|be|remains?) out|out (?:for|vs|against|at least|until|with|indefinitely|\d)|sits?|injur\w*|trad(?:e|es|ed|ing)|acquir\w*|sign(?:s|ed|ing)?|waiv\w*|releas\w*|suspend\w*|return\w*|questionable|doubtful|sidelined|activat\w*|IR|surgery|MRI|sprain\w*|strain\w*|fractur\w*|torn|concussion|debut|start(?:s|er|ing)?|bench\w*|miss(?:es|ing)?|rest)\b", re.I)
SAYS_OUT = re.compile(r"\b(out|miss\w*|sit\w*|sidelined|IR|injured reserve|suspend\w*|doubtful|surgery|rest)\b", re.I)
IS_TRADE = re.compile(r"\b(trad(?:e|es|ed)|acquir\w*|lands?|ships?|deal(?:s|t)?)\b", re.I)
NOT_NEWS = re.compile(r"fantasy|\bodds\b|\bbets?\b|betting|rankings?|\bpicks\b|sued|lawsuit|\bfine[ds]?\b|how to watch|where to watch|power|mock|grades?|coach|\bGM\b|buzz|latest on|calls out|scores? \d+|in style|reaction|preview|takeaways|proposals|\?$|^why |^what |^how ", re.I)

def injury_feed(path):
    out = {}
    for t in get_json(f"{ESPN}/{path}/injuries").get("injuries", []):
        for i in t.get("injuries", []):
            m = next((re.search(r"/id/(\d+)", l.get("href", "")) for l in i["athlete"].get("links", []) if "/id/" in l.get("href", "")), None)
            if m: out[m.group(1)] = dict(s=i.get("status") or "", d=i["date"], ty=(i.get("details") or {}).get("type") or "")
    return out


def implied(rungs):
    """Where a ladder of (line, price) crosses 50 cents, or None if it never does."""
    rungs = sorted(rungs)
    for (k0, p0), (k1, p1) in zip(rungs, rungs[1:]):
        if p0 >= 50 >= p1 and p0 > p1: return round(k0 + (p0 - 50) / (p0 - p1) * (k1 - k0) - .5, 1)      # 20+ means over 19.5


def candles(tickers, a, b):
    """Kalshi's price history, one entry per minute that changed: ticker -> [(time, mid)]. Only two-sided quotes no wider than 12 cents count."""
    out = {}
    for i in range(0, len(tickers), 50):
        d = get_json(f"{KALSHI}/markets/candlesticks?market_tickers={','.join(tickers[i:i + 50])}&start_ts={int(a)}&end_ts={int(b)}&period_interval=1&include_latest_before_start=true")
        for m in d.get("markets", []):
            c = []
            for x in m.get("candlesticks", []):
                lo, hi = (float((x.get(k) or {}).get("close_dollars") or 0) * 100 for k in ("yes_bid", "yes_ask"))
                if lo > 0 and hi < 100 and hi - lo <= 12: c.append((x["end_period_ts"], (lo + hi) / 2))
            out[m["market_ticker"]] = c
        time.sleep(.3)
    return out


BEFORE, AFTER, CHECK = 15 * 60, 45 * 60, 60 * 60
def impact(ev, props, games, now, nxt):
    """Compare each teammate's prices 15 minutes before the news with 45 minutes after. A move is credited to the news only when it is
    4 cents or more and at least twice whatever the price had drifted in the hour before that."""
    g = games.get(ev["gid"])
    if not g: return None
    t0 = when(ev["t"]) - BEFORE; t1 = min(when(ev["t1"]) + AFTER, now, when(g["utc"]), nxt or 1e12)
    if t1 <= when(ev["t"]): return None
    at = lambda c, t: next((v for ts, v in reversed(c) if ts <= t), None)
    want = [p for p in props if p["gid"] == ev["gid"] and p["team"] == ev["team"] and p["pid"] not in ev["p"]]
    side = 0 if g["away"]["ab"] == ev["team"] else 1
    near = {id(p): sorted(p["r"], key=lambda r: abs((r[2] + r[3]) / 2 - 50))[:5] for p in want}
    ml, tot = ((g.get("k") or {}).get("ml") or [None, None])[side], sorted((g.get("k") or {}).get("total") or [], key=lambda r: abs((r[2] + r[3]) / 2 - 50))[:4]
    tk = [r[1] for p in want for r in near[id(p)]] + ([ml[0]] if ml else []) + [r[1] for r in tot]
    if not tk: return None
    C = candles(list(dict.fromkeys(tk)), t0 - CHECK, t1); moves = []
    for p in want:
        L = [(r[0], *(at(C.get(r[1], []), t) for t in (t0 - CHECK, t0, t1))) for r in near[id(p)]]; L = [x for x in L if x[2] is not None and x[3] is not None]
        if not L: continue
        mid3 = sorted(L, key=lambda x: abs(x[2] - 50))[:3]; med = lambda v: sorted(v)[len(v) // 2]
        d, drift = med([x[3] - x[2] for x in mid3]), med([x[2] - x[1] if x[1] is not None else 0 for x in mid3]); k, _, b, a = mid3[0]
        if abs(d) >= 4 and abs(d) >= 2 * abs(drift) and (a - b) * d > 0:
            moves.append(dict(pid=p["pid"], s=p["s"], k=k, b=round(b), a=round(a), lb=implied([(x[0], x[2]) for x in L]), la=implied([(x[0], x[3]) for x in L]), d=round(d, 1)))
    out = dict(frm=iso(t0), to=iso(t1), moves=sorted(moves, key=lambda m: -abs(m["d"])))
    if ml:
        b, a = (at(C.get(ml[0], []), t) for t in (t0, t1))
        if b is not None and a is not None: out["win"] = [round(b), round(a)]; out["w0"] = round(b, 1)
    b, a = (implied([(r[0] + .5, v) for r in tot if (v := at(C.get(r[1], []), t)) is not None]) for t in (t0, t1))
    if b and a: out["tot"] = [b, a]
    return out


def build_news(lg, players, props, games, stats, state, now):
    """players: page id -> dict(n, t, e). Returns the feed, newest first. state is kept between runs so only changes count as news."""
    path = LEAGUES[lg]["path"]; feed, by = injury_feed(path), {v["e"]: k for k, v in players.items() if v.get("e")}
    st = state.setdefault(lg, {}); old, events = st.get("seen"), st.setdefault("events", []); G = {g["id"]: g for g in games if g["lg"] == lg}
    cur = {e: v for e, v in feed.items() if e in by}
    ci, si = stats["cols"].index("min" if lg == "nba" else "snap") + 2, stats["season"]
    recent = {}
    for i, g in enumerate(stats["games"]):
        for t in (g[6], g[7]): recent[t] = i
    def role(pid):      # average minutes or snap share this season
        v = [r[ci] or 0 for r in players[pid]["g"] if stats["games"][r[0]][0] == si]; return sum(v) / len(v) if v else 0
    def add(pid, kind, t, ty):
        if any(pid in e["p"] and e["kind"] == kind and abs(when(e["t"]) - when(t)) < 12 * 3600 for e in events): return
        events.append(dict(kind=kind, t=t, t1=t, p=[pid], ty={pid: ty}, team=players[pid]["t"]))
    floor = dict(out=12, doubt=12, quest=28, back=15) if lg == "nba" else dict(out=25, doubt=25, quest=55, back=30)
    for e, v in cur.items():
        kind, pid = KIND.get(v["s"]), by[e]; was = KIND.get(old[e]["s"]) if old and e in old else None
        if not kind or now - when(v["d"]) > 36 * 3600 or role(pid) < floor[kind]: continue
        # with no earlier state to compare, "out" is news only if he played in his team's last game
        fresh = kind != was if old is not None else kind != "quest" and any(r[0] == recent.get(players[pid]["t"]) for r in players[pid]["g"][-1:])
        if fresh: add(pid, kind, v["d"], v["ty"])
    for e, v in (old or {}).items():
        if KIND.get(v["s"]) and not KIND.get(cur.get(e, {}).get("s")) and e in by and len(feed) > 20 and role(by[e]) >= floor["back"]:
            z = cur.get(e, {}).get("d"); add(by[e], "back", z if z and now - when(z) < 6 * 3600 else iso(now), v["ty"])
    st["seen"] = cur; st["events"] = events = [e for e in events if now - when(e["t"]) < 48 * 3600]

    # same team, same kind of news, within an hour = one item
    groups = []
    for e in sorted(events, key=lambda e: e["t"]):
        g = next((x for x in groups if x["team"] == e["team"] and x["kind"] == e["kind"] and when(e["t"]) - when(x["t1"]) < 3600), None)
        if g: g["p"] += [q for q in e["p"] if q not in g["p"]]; g["ty"].update(e["ty"]); g["t1"] = e["t"]
        else: groups.append(json.loads(json.dumps(e)))
    done = st.setdefault("done", {})
    for g in groups:
        nx = sorted((x for x in G.values() if g["team"] in (x["away"]["ab"], x["home"]["ab"]) and when(x["utc"]) > when(g["t"])), key=lambda x: x["utc"])
        g["gid"] = nx[0]["id"] if nx else None; g["id"] = f"{g['team']}-{g['kind']}-{g['t']}-{len(g['p'])}"
        if g["id"] in done and (done[g["id"]][2] or not nx or now > when(G[done[g["id"]][1]]["utc"] if done[g["id"]][1] in G else nx[0]["utc"])):
            g["imp"], g["gid"] = done[g["id"]][:2]; continue      # settled, or the game has started and its markets are closing
        if g["kind"] == "quest" or not g["gid"]: continue
        later = [when(x["t"]) - BEFORE for x in groups if x["team"] == g["team"] and when(x["t"]) > when(g["t1"])]
        try:
            g["imp"] = impact(g, props, G, now, min(later) if later else None)
            done[g["id"]] = [g["imp"], g["gid"], now > when(g["t1"]) + AFTER + 300]
        except Exception as e: log(f"! {lg} line moves {g['team']}: {e!r}")
    st["done"] = {k: v for k, v in done.items() if any(k == g["id"] for g in groups)}

    # ESPN headlines: attach to the matching item, or stand alone. The feed is only about a day deep, so they are remembered between runs.
    heads = st.get("heads"); first = heads is None; heads = heads or {}
    def read(url):
        for a in get_json(url).get("articles", []):
            h, t = a.get("headline") or "", a.get("published")
            if a.get("type") != "HeadlineNews" or not t or NOT_NEWS.search(h): continue
            trade = bool(IS_TRADE.search(h)); cats = a.get("categories", [])
            if not trade and not IS_NEWS.search(h): continue
            who = list(dict.fromkeys(by[str(c["athleteId"])] for c in cats if c.get("type") == "athlete" and str(c.get("athleteId")) in by))
            if who: heads[str(a.get("id") or h)] = dict(h=h, t=t, u=((a.get("links") or {}).get("web") or {}).get("href"), trade=trade, who=who)
    read(f"{ESPN}/{path}/news?limit=50")
    if first:            # a cold start also reads each team's page, which goes back further
        def quiet(u):
            try: read(u)
            except Exception as e: log("! team news:", repr(e)[:80])
        with ThreadPoolExecutor(5) as ex: list(ex.map(quiet, [f"{ESPN}/{path}/news?team={i}&limit=30" for i in (range(1, 31) if lg == "nba" else [*range(1, 31), 33, 34])]))
    st["heads"] = heads = {k: a for k, a in heads.items() if now - when(a["t"]) < 72 * 3600}
    alone = []
    for a in sorted(heads.values(), key=lambda a: a["t"], reverse=True):
        m = None if a["trade"] else next((g for g in groups if g["kind"] != "back" and (g["kind"] == "quest" or SAYS_OUT.search(a["h"])) and set(g["p"]) & set(a["who"]) and abs(when(g["t"]) - when(a["t"])) < 8 * 3600), None)
        if m:
            if "h" not in m: m["h"], m["u"], m["who"] = a["h"], a["u"], a["who"]
        elif a["trade"]:
            if not any(x["kind"] == "trade" and set(x["p"]) & set(a["who"]) for x in alone): alone.append(dict(kind="trade", t=a["t"], h=a["h"], u=a["u"], p=a["who"][:4]))
        elif now - when(a["t"]) < 36 * 3600 and not any(x["p"][:1] == a["who"][:1] for x in alone): alone.append(dict(kind="news", t=a["t"], h=a["h"], u=a["u"], p=a["who"][:3]))
    # a player whose team changed since the last run, and trades ESPN logged without a headline
    was = st.get("teams") or {}; moved = st.setdefault("moved", [])
    for k, v in players.items():
        if was.get(k) and v["t"] and was[k] != v["t"] and role(k) >= floor["out"]: moved.append(dict(kind="trade", t=iso(now), p=[k], h=f"{v['n']} moves from {stats['teams'].get(was[k], was[k])} to {stats['teams'].get(v['t'], v['t'])}"))
    st["teams"] = {k: v["t"] for k, v in players.items()}; st["moved"] = moved = [x for x in moved if now - when(x["t"]) < 72 * 3600]
    extra = list(moved)
    try:
        for x in get_json(f"{ESPN}/{path}/transactions?limit=100").get("transactions", []):
            de = x["description"]; who = [k for k, v in players.items() if v["n"] in de]
            if who and now - when(x["date"]) < 72 * 3600 and re.search(r"\btraded\b|\bacquired\b.* (from|in exchange)", de, re.I): extra.append(dict(kind="trade", t=x["date"], day=1, h=f"{x['team']['displayName']}: {de}", p=who[:4]))
    except Exception as e: log(f"! {lg} transactions: {e!r}")
    for x in extra:
        if not any(y["kind"] == "trade" and set(x["p"]) & set(y["p"]) for y in alone): alone.append(x)
    for g in groups:     # someone the same headline names may have moved on his own news
        if lg == "nba" and g.get("imp"):      # in basketball a move matters only if the implied line itself shifted by 1.5 or more (0.7 for the low-count stats)
            shift = lambda m: round(abs(m["la"] - m["lb"]), 1) if m["la"] is not None and m["lb"] is not None else 0
            g["imp"] = dict(g["imp"], moves=sorted((m for m in g["imp"]["moves"] if shift(m) >= (.7 if m["s"] in ("reb", "ast", "fg3") else 1.5)), key=lambda m: -shift(m)))
        for m in (g.get("imp") or {}).get("moves", []): m["own"] = int(m["pid"] in g.get("who", []))
        g.pop("who", None)
    trades = [x for x in alone if x["kind"] == "trade"][:4]; keep = trades + [x for x in alone if x["kind"] == "news"][:6]
    out = sorted(groups + keep, key=lambda x: x.get("t1", x["t"]), reverse=True)[:18]
    for g in out: g.pop("id", None)
    log(f"{lg} news: {len(out)} items, {sum(len((g.get('imp') or {}).get('moves', [])) for g in out)} line moves")
    return out


# ---------------------------------------------------------------- images
def sprite(name, urls, w, h, pad=False):
    """Pack many small pictures into one WebP sheet. urls: {key: url}. Returns {key: index}."""
    from PIL import Image
    store = CACHE / "img"; store.mkdir(exist_ok=True)
    blocked = []

    def one(kv):
        k, u = kv; f = store / (re.sub(r"\W+", "_", u) + ".png")
        if f.exists(): return k, f if f.stat().st_size else None
        if blocked: return k, None
        try: f.write_bytes(fetch(u, 3)); return k, f
        except urllib.error.HTTPError as e:
            if e.code == 404: f.write_bytes(b"")
            return k, None
        except OSError as e: blocked.append(str(e)); return k, None
    with ThreadPoolExecutor(12) as ex: got = [(k, f) for k, f in ex.map(one, sorted(urls.items())) if f]
    if blocked: log(f"! {name}: image host unreachable ({blocked[0][:80]}); the page will link to images instead")
    if not got: return None
    out, memo = SITE / "img" / f"{name}.webp", store / f"{name}.json"
    keys = [[k, f.name] for k, f in got]                # same pictures as last time: keep the sheet
    if out.exists() and memo.exists():
        m = json.loads(memo.read_text())
        if m["keys"] == keys: return m["sheet"]
    n = 20; sheet = Image.new("RGBA", (n * w, -(-len(got) // n) * h)); idx = {}
    for i, (k, f) in enumerate(got):
        try: im = Image.open(f).convert("RGBA")
        except Exception: continue
        im.thumbnail((w, h), Image.LANCZOS)
        sheet.paste(im, (i % n * w + (w - im.width) // 2, i // n * h + (h - im.height) // (2 if pad else 1))); idx[k] = i
    (SITE / "img").mkdir(exist_ok=True)
    sheet.save(out, quality=82, method=4)
    res = dict(src=f"img/{name}.webp", n=n, rows=sheet.height // h, at=idx)
    memo.write_text(json.dumps(dict(keys=keys, sheet=res))); return res


def img(path, w, h): return f"{CDN}/combiner/i?img={path}&w={w}&h={h}"


def build_sprites(games, nfl, nba):
    out = {}
    LOGO = {"nfl": "nfl", "nba": "nba", "mlb": "mlb", "cfb": "ncaa", "cbb": "ncaa"}
    for grp, lgs in (("logos_pro", ("nfl", "nba", "mlb")), ("logos_ncaa", ("cfb", "cbb"))):
        u = {}
        for g in games:
            if g["lg"] in lgs:
                for s in ("away", "home"):
                    t = g[s]; f = LOGO[g["lg"]]
                    key = t["id"] if f == "ncaa" else {"LA": "lar", "WAS": "wsh"}.get(t["ab"], t["ab"]).lower() if f == "nfl" else t["ab"].lower()
                    t["logo"] = f"/i/teamlogos/{f}/500/{key}.png"
                    u[f"{'ncaa' if f == 'ncaa' else g['lg']}:{t['id']}"] = img(t["logo"], 72, 72)
        out[grp] = sprite(grp, u, 72, 72, pad=True) if u else None
    ids = {p["e"]: img(f"/i/headshots/nfl/players/full/{p['e']}.png", 132, 96) for p in nfl["players"].values() if p["e"]}
    out["nfl"] = sprite("heads_nfl", ids, 132, 96)
    out["nba"] = sprite("heads_nba", {p["id"]: img(f"/i/headshots/nba/players/full/{p['id']}.png", 132, 96) for p in nba}, 132, 96)
    return {k: v for k, v in out.items() if v}


# ---------------------------------------------------------------- build
def build(odds_only=False, auto=False):
    t0 = time.time(); CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(5) as ex:
        f_nfl = ex.submit(cached, "nfl_dvp13", 1e9 if odds_only else 6 if auto else 0, build_nfl)
        f_nba = ex.submit(cached, "nba_rosters", 0, load_nba_rosters)
        f_nbas = ex.submit(cached, "nba_dvp4", 1e9 if odds_only else 3 if auto else 0, build_nba)
        f_ids = ex.submit(cached, "sleeper_ids", 20, sleeper_ids)
        f_nbai = ex.submit(cached, "nba_injuries", 0, nba_injuries)
        games, nxt, days = load_schedule(); attach_weather(games)
        mk = {}
        active = {g["lg"] for g in games}
        for lg, L in LEAGUES.items():
            if lg not in active: continue
            for kind in ("game", "spread", "total"): mk[lg, kind] = cached(L[kind], 0, partial(kalshi_series, L[kind]), auto)
            if "team" in L:
                try: mk[lg, "team"] = cached(L["team"], 0, partial(kalshi_series, L["team"]))
                except Exception as e: mk[lg, "team"] = []; log(f"! {L['team']}: {e!r}")
            for s, tk in PROPS.get(lg, {}).items(): mk[lg, s] = cached(tk, 0, partial(kalshi_series, tk), auto)
        nfl, nba, nbas = f_nfl.result(), f_nba.result(), f_nbas.result()
        try: ids = f_ids.result()
        except Exception as e: ids = {}; log("! sleeper ids:", e)
        try: hurt = f_nbai.result()
        except Exception as e: hurt = {}; log("! nba injuries:", e)
    props = []
    for lg in LEAGUES:
        if lg not in active: continue
        sfx = attach_game_odds(games, lg, {k: mk.get((lg, k)) for k in ("game", "spread", "total", "team")})
        if lg == "nfl": find = nfl_finder(nfl["players"]); nfl_sfx = sfx
        elif lg == "nba":
            by = {(pname(p["n"]), p["tid"]): p["id"] for p in nba}
            find = lambda n, t, g: next((by[pname(n), x["id"]] for x in ([t] if t else [g["away"], g["home"]]) if (pname(n), x["id"]) in by), None)
        else: continue
        for s in PROPS[lg]:
            props += [dict(lg=lg, s=s, pid=pid, gid=gid, r=r) for (pid, gid), r in attach_props(sfx, s, mk[lg, s], find).items()]
    fan = None
    if "nfl" in active:
        try: fan = dict(ids=ids, games=build_fan(games, props, mk, nfl, nfl_sfx, auto))
        except Exception as e: log(f"! implied stats: {e!r}")
    for g in games: g.pop("_code", None)
    log(f"props: {len(props)} player lines")
    sprites = build_sprites(games, nfl, nba)
    used, logs, slots, shooters = {p["pid"] for p in props if p["lg"] == "nba"}, nbas.pop("logs"), nbas.pop("slots"), nbas.pop("shooters")
    nbas["oo"] = write_on_off(nbas.pop("onoff", {}))
    lineups = {}
    if "nba" in active:
        try: lineups = build_lineups(games, nba, hurt, logs, nbas["games"], nbas["cols"], nbas["season"], slots); used |= {p for v in lineups.values() for x in v.values() for p in x["p"]}
        except Exception as e: log(f"! nba lineups: {e!r}")
    nbas["players"] = {p["id"]: dict(n=p["n"], p=slots.get(p["id"]) or {"G": "SG", "C": "C"}.get(p["p"][-1:], "SF"), s=shooters.get(p["id"]), t=p["t"], tid=p["tid"], no=p["no"], e=p["id"], inj=hurt.get(p["id"]), g=logs.get(p["id"], []))
                       for p in nba if p["id"] in used or any(nbas["games"][r[0]][0] == nbas["season"] for r in logs.get(p["id"], []))}
    news, now = {}, time.time(); keep = CACHE / "news.json"
    try: state = json.loads(keep.read_text())
    except Exception: state = {}
    for lg, S in (("nfl", nfl), ("nba", nbas)):
        if lg not in active: continue
        try: news[lg] = build_news(lg, S["players"], [dict(p, team=S["players"][p["pid"]]["t"]) for p in props if p["lg"] == lg and p["pid"] in S["players"]], games, S, state, now)
        except Exception as e: log(f"! {lg} news: {e!r}")
    keep.write_text(json.dumps(state))
    data = dict(built=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), days=days, next=nxt, leagues=[[k, v["name"], v["path"], v["q"]] for k, v in LEAGUES.items()],
                games=games, props=props, news=news, lineups=lineups, fan=fan, nfl=nfl, nba=nbas, sprites=sprites, cdn=CDN)
    tmp = SITE / "data.js.tmp"
    tmp.write_text("window.DATA=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/") + ";\n"); tmp.replace(SITE / "data.js")
    log(f"wrote site/data.js ({(SITE / 'data.js').stat().st_size / 1e6:.1f} MB) in {time.time() - t0:.0f}s")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--serve", action="store_true"); ap.add_argument("--odds-only", action="store_true")
    ap.add_argument("--auto", action="store_true"); ap.add_argument("--port", type=int, default=8000); ap.add_argument("--every", type=int, default=10, metavar="MIN", help="odds refresh interval while serving")
    a = ap.parse_args(); build(a.odds_only, a.auto)
    if not a.serve: return log("open site/index.html")

    def loop():
        day = dt.date.today()
        while True:
            time.sleep(max(3, a.every) * 60)
            try: build(odds_only=dt.date.today() == day); day = dt.date.today()
            except Exception as e: log("! refresh failed, keeping last data:", e)
    threading.Thread(target=loop, daemon=True).start()
    log(f"serving http://localhost:{a.port}")
    http.server.ThreadingHTTPServer(("127.0.0.1", a.port), partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))).serve_forever()


if __name__ == "__main__": main()
