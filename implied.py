"""Turn a ladder of Kalshi prices ("50+ yards 60 cents, 60+ yards 48 cents, ...") into the expected value it implies.

Each rung is the market's chance of reaching that number. A smooth curve is fitted through the rungs, trusting tight quotes more
than wide ones, and the expected value is the area under it. Yards and big counts use a Weibull curve, touchdowns and
interceptions a Poisson. Checked against past weeks in backtest: see README."""
import math

SHAPE = {"pass_yds": 3.6, "rush_yds": 1.5, "rec_yds": 1.45, "rr_yds": 1.8, "rec": 1.9, "pass_att": 5.0, "pass_cmp": 4.2, "rush_att": 2.4, "tt": 2.4}      # used alone when there are too few rungs
COUNT = {"td", "pass_td", "pass_int", "sack"}


def points(rungs, widest=45):
    """[(line, chance, weight)] from [(line, bid, ask)] in cents. A quote with nobody on one side, or a very wide one, says little and is skipped."""
    out = []
    for k, b, a in sorted(rungs):
        if a - b > widest or a >= 100 or (b <= 0 and a > 12): continue
        # with a floor of 1 cent, long shots quoted 1/9 are worth nearer the bid than the middle
        m = (b + a) / 2 if b >= 10 or a - b <= 3 else b + (a - b) * .35 if b < 10 else (b + a) / 2
        out.append((k, min(.985, max(.004, m / 100)), 1 / (2 + a - b) ** 1.0))
    return out


def poisson_sf(k, lam):          # chance of k or more
    p = q = math.exp(-lam)
    for i in range(1, k): p *= lam / i; q += p
    return max(0.0, 1 - q)


def golden(f, a, b, n=40):
    r = (math.sqrt(5) - 1) / 2; c, d = b - r * (b - a), a + r * (b - a); fc, fd = f(c), f(d)
    for _ in range(n):
        if fc < fd: b, d, fd = d, c, fc; c = b - r * (b - a); fc = f(c)
        else: a, c, fc = c, d, fd; d = a + r * (b - a); fd = f(d)
    return (a + b) / 2


def fit(stat, rungs):
    """dict(mean, sf) where sf(k) is the chance of k or more; None if the ladder says nothing."""
    P = points(rungs)
    if not P: return None
    if stat in COUNT:
        lam = golden(lambda l: sum(w * (poisson_sf(int(k), l) - p) ** 2 for k, p, w in P), .001, 9)
        return dict(mean=lam, sf=lambda k: poisson_sf(int(math.ceil(k)), lam), n=len(P))
    if not any(.12 <= p <= .9 for _, p, _ in P): return None
    top, s0 = max(k for k, _, _ in P), SHAPE[stat]
    S = lambda x, l, s: math.exp(-(max(x - .5, 0) / l) ** s)
    def best(s):
        l = golden(lambda l: sum(w * (S(k, l, s) - p) ** 2 for k, p, w in P), .3, top * 4 + 5)
        return sum(w * (S(k, l, s) - p) ** 2 for k, p, w in P) + .0004 * sum(w for *_, w in P) * math.log(s / s0) ** 2 * 4 / len(P), l, s      # a light pull to the usual shape
    _, lam, s = min(best(s0 * m) for m in ((1,) if len(P) < 3 else (.55, .65, .75, .85, .92, 1, 1.1, 1.2, 1.35, 1.5, 1.7)))
    return dict(mean=lam * math.gamma(1 + 1 / s), sf=lambda k: S(k, lam, s), n=len(P))


# ---------------------------------------------------------------- one record per player
# Where each number comes from: 0 a Kalshi ladder for that stat, 1 worked out from another Kalshi ladder, 2 the player's own recent average
RATE = {"QB": dict(ypc=4.6, ypr=8, cr=0), "RB": dict(ypc=4.3, ypr=7.4), "WR": dict(ypc=5.5, ypr=12.6), "TE": dict(ypc=4, ypr=10.6)}
RUSH_TD = {"QB": (1, .98), "RB": (3, .82), "WR": (3, .06), "TE": (3, .02)}       # (weight in touchdowns, usual share scored on the ground)
SACKS, INTS, FUMS = 2.4, .75, .5                                                 # league averages for a defense, per game
XP = lambda tt: max(.4, .157 * tt - 1.33); FGM = 1.78                             # fitted to this season's kicking against closing team totals; field goals barely depend on it


def averages(p, cols, games, season, n=8):
    rows = [r for r in p["g"] if games[r[0]][0] == season]
    last = rows[-n:]; i = {c: k + 2 for k, c in enumerate(cols)}
    avg = lambda c: sum(r[i[c]] or 0 for r in last) / len(last) if last else None
    ssum = lambda c: sum(r[i[c]] or 0 for r in rows)
    return avg, ssum


def player(p, ladders, cols, games, season):
    """ladders: stat -> [(line, bid, ask)]. Returns dict(v={stat: [mean, source]}, b={bonus chances}) or None."""
    pos = p["p"] if p["p"] in RATE else "WR"; F = {s: f for s, r in ladders.items() if (f := fit(s, r))}
    if not F or (pos == "QB" and "pass_yds" not in F and "pass_td" not in F): return None
    avg, tot = averages(p, cols, games, season); v = {s: [f["mean"], 0] for s, f in F.items() if s != "rr_yds"}
    ratio = lambda a, b, usual, w: (tot(a) + usual * w) / (tot(b) + w)
    def put(s, x, src):
        if s not in v and x is not None: v[s] = [max(0, x), src]
    ypr, ypc = ratio("rec_yds", "rec", RATE[pos]["ypr"], 15), ratio("rush_yds", "rush_att", RATE[pos]["ypc"], 40)
    if "rr_yds" in F:
        if "rush_yds" in v: put("rec_yds", F["rr_yds"]["mean"] - v["rush_yds"][0], 1)
        elif "rec_yds" in v: put("rush_yds", F["rr_yds"]["mean"] - v["rec_yds"][0], 1)
    if pos != "QB":
        if "rec" in v: put("rec_yds", v["rec"][0] * ypr, 1)
        put("rec_yds", avg("rec_yds"), 2)
        if v.get("rec_yds"): put("rec", v["rec_yds"][0] / ypr if v["rec_yds"][1] < 2 else avg("rec"), v["rec_yds"][1] or 1)
    if "rush_att" in v: put("rush_yds", v["rush_att"][0] * ypc, 1)
    put("rush_yds", avg("rush_yds"), 2)
    if v.get("rush_yds"): put("rush_att", v["rush_yds"][0] / ypc if v["rush_yds"][1] < 2 else avg("rush_att"), v["rush_yds"][1] or 1)
    if pos == "QB":
        ypa, cr = ratio("pass_yds", "pass_att", 7.1, 150), ratio("pass_cmp", "pass_att", .645, 150)
        put("pass_yds", avg("pass_yds"), 2)
        if v.get("pass_yds"):
            put("pass_att", v["pass_yds"][0] / ypa, 1); put("pass_cmp", v["pass_att"][0] * cr, 1); put("pass_int", v["pass_att"][0] * ratio("pass_int", "pass_att", .023, 300), 1)
            put("pass_td", v["pass_yds"][0] * ratio("pass_td", "pass_yds", .0062, 2500), 1)
    if "td" not in v and avg("td") is not None: v["td"] = [avg("td"), 2]
    if "td" in v:
        w, u = RUSH_TD[pos]; sh = (tot("rush_td") + w * u) / (tot("rush_td") + tot("rec_td") + w); x, src = v.pop("td")
        v["rush_td"], v["rec_td"] = [x * sh, src], [x * (1 - sh), src]
    b = {}
    for s, marks in (("pass_yds", (300, 400)), ("rush_yds", (100, 200)), ("rec_yds", (100, 200))):
        if s in v and v[s][0] > 1:
            f = F[s]["sf"] if s in F else (lambda k, l=v[s][0] / math.gamma(1 + 1 / SHAPE[s]), z=SHAPE[s]: math.exp(-(k / l) ** z))
            b[s] = [round(f(k), 3) for k in marks]
    return dict(v={s: [round(x, 3), src] for s, (x, src) in v.items() if x > .004}, b=b)


def side(own, opp, sacks, dst):
    """Kicker and defense for one team, from the two teams' point totals. own/opp: (mean, sf) or None."""
    out = {}
    if own: out["K"] = dict(v=dict(fgm=[FGM, 1], xpm=[round(XP(own["mean"]), 3), 1], tt=[round(own["mean"], 1), own["src"]]), b={})
    if opp:
        s, t = fit("sack", sacks) if sacks else None, fit("td", dst) if dst else None
        out["DEF"] = dict(v=dict(pa=[round(opp["mean"], 1), opp["src"]], sack=[round(s["mean"] if s else SACKS, 2), 0 if s else 2], int=[INTS, 2], fum_rec=[FUMS, 2], def_td=[round(t["mean"] if t else .08, 3), 0 if t else 2]),
                          b=dict(pa=[round(opp["sf"](k), 3) for k in (1, 7, 14, 21, 28, 35)]))
    return out


def total(rungs, backup):
    """A team's points: from its own ladder, or from the game's spread and total."""
    f = fit("tt", rungs) if rungs else None
    if f: return dict(mean=f["mean"], sf=f["sf"], src=0)
    if not backup: return None
    l = backup / math.gamma(1 + 1 / SHAPE["tt"]); return dict(mean=backup, sf=lambda k: math.exp(-(max(k - .5, 0) / l) ** SHAPE["tt"]), src=1)
