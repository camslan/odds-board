# Odds board

A static HTML sports odds dashboard: daily schedule, Kalshi prices, and NFL and NBA player props with hit rates and filters.

    pip install -r requirements.txt
    python build.py --serve        # http://localhost:8000, odds refresh every 10 minutes

`python build.py` alone refreshes once; then open `site/index.html`. `--odds-only` skips the nflverse reload.
The first run downloads images and takes a few minutes. Kalshi rate-limits, so the script waits and retries.

| What | Where from |
|---|---|
| Schedules, scores, DraftKings lines, logos, headshots | ESPN public JSON (unofficial) |
| Win, spread, total and player prop prices | Kalshi public market data, no key needed |
| NBA game logs | sportsdataverse data releases |
| NBA closing spreads, rosters, injuries | ESPN public JSON; past spreads are saved in `seed/nba_lines.json` |
| NFL game logs, snaps, injuries, past spreads | nflverse, through `nflreadpy` |

- `build.py` writes `site/data.js` and the picture sheets in `site/img/`.
- `site/app.js` and `site/style.css` are plain files with no build step.
- League order, the days shown and seasons of history are constants at the top of `build.py`.

## Hosted refresh
`.github/workflows/refresh.yml` rebuilds the site about every 10 minutes and deploys it to GitHub Pages. In the
repository settings, Pages source must be "GitHub Actions". Each run starts the next one about 10
minutes later; GitHub's own schedule is only a backup that restarts the chain. To stop, disable the workflow on the
Actions tab. To restart, enable it and press "Run workflow".

## Definitions
- **The line**: the Kalshi threshold priced closest to 50%. Every other threshold is on the player page.
- **Price**: the cost to buy Yes now (the ask), before fees.
- **Edge**: hit rate minus price, in points. It describes the past; it is not a projection.
- **Games counted**: any NBA game with a minute played, or NFL game with an offensive snap, so a player who played without a catch counts as 0.
- **Filters**: applied before the sample. "Last 10" plus "Home" means the last 10 home games.
- **Favorite / underdog**: closing spread from nflverse for past games.
- **Picking games**: on the Player Props pages any number of games can be picked, one by one, in the Custom window, or by a start time that two or more games share (one start time at a time; picking one replaces the current picks). No pick means all games.
- **Gray bars** are off until "Show Attempts" or "Show Potential Assists" is checked above the chart. Each choice is remembered in that browser.
- **Threes chart**: the gray bar behind each colored one is threes attempted; the colored bar is threes made.
- **Assists chart**: the gray bar is potential assists, the NBA's count of passes a teammate shot off within one dribble. A few assists come after
  more dribbles, so it can be slightly below assists; those games show no gray bar but still count in the average. NBA.com publishes season totals; a public GitHub copy (`gabriel1200/site_Data`) is saved most
  mornings, and each game is one save minus the one before. A game is left without a gray bar when a save was missed or wrong, or the assists do not match ESPN.
  This season only.
- **Chart axis**: ticks are whole numbers in even steps, and the top tick is at or above the tallest bar shown.
- **Defense ranks**: per-game average allowed to that position over the whole regular season, 1 = fewest.

NBA props cover this season and last. ESPN has no spreads for October and November 2025, so those games drop out when
filtering by favorite, underdog or total.

## Ruled-out teammates (NBA)

- ESPN's injury report and all 30 rosters are read again on every refresh. "Out" counts as ruled out; day to day does not.
  A player whose expected return date is on or before game day is not treated as out, even if still listed "Out".
- Player pages and the props board only count games that ruled-out teammates missed. This covers teammates averaging 15+
  minutes for the team, added in order of minutes, and skips any that would leave fewer than 5 games (8 for Hottest Props).
- "Team" means today's roster, so a traded player stops counting as ruled out for the old team at the next refresh.
- "Without" ignores seasons before that teammate first played for the team.
- Props for players who are out themselves are hidden.

## Without a quarterback (NFL)

- Running back, receiver and tight end pages list the team's quarterbacks this season.
  Tapping one filters everything on the page. If that leaves under 5 games this season, the sample widens to every season loaded.
- A quarterback counts as playing only with half the offensive snaps or more, so a game they left early counts as without them.
- Nothing is applied automatically: the page has no source yet for who is ruled out in the NFL.

## Starting lineups (NBA)

- **Source**: NBA.com's daily lineup file. It lists each team's expected five during the day and marks them Confirmed once the team hands in its
  starters, about 30 minutes before tip-off. ESPN's game rosters are the backup, and an open page checks those every minute from 40 minutes before tip.
- **Our own projection** fills in for tomorrow's games, when NBA.com cannot be reached, or when ESPN has ruled out someone in the expected five.
  It uses this season's box scores, today's rosters and the injury report. Recent games count most, and so do games the same starters missed.
  The five also has to match the team's usual mix of positions.
- Tested on 694 team games this season, using only earlier games and who played that night: 4.6 of 5 starters right on average, and all five in
  two of three. Repeating the last lineup got 4.5 and 55%. Real projections will do a little worse, since who plays is not known ahead.
- "Out" and "Doubtful" players are left out, unless ESPN expects them back by game day. Day-to-day players can be included and are marked DTD.
- When a lineup changes, the page shows who came in and who dropped out for 24 hours.

## Role changes and team totals (NBA)

- **Role Without** compares a player's averages in the games all of the teammates filtered out missed with his other games for
  the same team. It uses this season once there are 5 such games, otherwise both seasons. Under 3 games on either side shows
  no table. Color marks a change of 2+ minutes, 1.5+ shots, 1+ threes or free throws taken, or 10% in the stat.
- **Team totals** are Kalshi's KXNBATEAMTOTAL markets: points scored by one team. The line shown is the one priced closest to 50%.

## NBA matchup box on a player's page

- Ranks are out of 30, where 1 is the toughest matchup: 1 to 8 red, 9 to 22 yellow, 23 to 30 green. All NBA tables use the same cutoffs.
  The NFL box and tables work the same way out of 32: 1 to 9 red, 10 to 23 yellow, 24 to 32 green.
- **Threes and points**: the player's most used shot area (and the next one, at 20% or more) with their accuracy, and how the defense ranks
  at limiting attempts there, against all positions, adjusted. The most attempts allowed is "worst". Left out under 20 attempts.
- **Rebounds and assists**: the player's share of the team's total in games played, and the total of every team that faced this defense.
- **PRA**: how it splits into its three parts and the defense's adjusted rank in each. **Steals**: the opponent's own turnovers.
  **Blocks**: how often the opponent's shots are blocked.

## NFL matchup box on a player's page

- Counted from nflverse play by play, regular season only (`usage` in `build.py`), leaving out sacks, spikes, kneels and two-point tries.
  Defense ranks are attempts allowed there per game to all positions, adjusted for the offenses faced.
- **Passing and receiving**: targeted passes by depth (behind the line, 0 to 9, 10 to 19, 20+ yards), the player's top one or two, with catch or
  completion rate. **Rushing**: up the middle (center and guards), off tackle, around the end; quarterbacks split into scrambles and designed runs.
  Rushing props rate the defense on yards and EPA allowed per carry (to running backs, or to quarterbacks on their own pages), adjusted for the
  offenses faced and weighted by carries. EPA is expected points added, so a negative number means the defense came out ahead.
- **Two or three points a card** (`choose`): every possible point has a score, which is how unusual the player is (standard deviations from average, less
  for stats that do not repeat) plus up to 1 for how good or bad this defense is at the same thing, times how much it matters for the prop (`FIT`). The card
  shows the best point about the player, the best about the matchup, and then the best one left if it scores 1 or more. No two cover the same part of the
  field, and a second point of a kind already used loses .5. The opening line and PROE are always there. Bad throws count only for the 8 who make the most.
- **Wording**: each point has several sentence shapes, modeled on how matchup previews join a player and a defense ("where", "but", "only two defenses
  allow more"). `most` turns a defense's rank into words, and ranks 14 to 19 can read "middle of the pack". "But" is used when the player and the defense
  point in different directions. The player and prop decide the shape, so a card never changes its wording by itself, and no shape repeats on a card while another is left.
- **Middle or sideline**: the share of throws at that depth that go over the middle (nflverse `pass_location`), and how the defense
  ranks there and toward the sidelines. Shown only when those ranks are 10+ apart or the share is 8+ points from average, with 10+ throws or targets.
- **What sets a quarterback apart** (`passing_charts`): the field in 12 cells, four depths by left, middle and right. For every depth, side and cell it
  compares share of passes, yards a game (games with 10+ throws) and EPA a pass with other quarterbacks who have 10+ throws for every week so far,
  and keeps the one or two furthest from normal. Share is trusted most because it holds up best from game to game; EPA is pulled toward average by 50
  throws and needs about 25. Starts in week 4. The opponent's yards (or attempts) allowed there are adjusted for the offenses faced.
- **How a player plays** (`traits`): Next Gen Stats and Pro Football Reference season numbers, through nflverse. Quarterbacks: time to throw, depth of
  target, throws into tight coverage, bad throws, completion rate vs expected, pressure, scrambles, yards after catch. Receivers and tight ends:
  separation, cushion, depth of target, share of air yards, yards after catch. Running backs: time to the line, 8+ defenders in the box, yards vs expected.
  Each card shows the one or two furthest from normal, weighted by how well the stat repeats (`TRAITS`). Drop rate, yards after contact and broken tackles
  did not repeat, so they are left out. A quarterback's pressure rate comes with how often this opponent gets pressure. Starts in week 4.
- **Best or toughest matchup**: the cell where the passer and the defense are both above (rank 24+) or both below (rank 9 or under) average for yards.
- **PROE** (pass rate over expectation): dropbacks minus nflverse's expected chance of a pass on each play, from down, distance, score, clock and
  field position. Every first-half play counts; after halftime (overtime included), only plays where the
  offense had a 15% to 85% chance to win (nflverse `wp`). In the matchup text (by play, regular season), the game log and the last row of the Matchup table, where it is what teams
  do against that defense, adjusted like the other rows. Not a filter or split, since it cannot be known before a game. It describes the player's team.
- **Splits** leave out venue, role and defense rows that do not describe this week's game.
- **Passing touchdowns** add the share thrown from the red zone. **Interceptions** add the player's rate next to the league's; the rank there
  runs 1 = fewest forced, 32 = most, so green still means the prop is easier to hit. **Anytime TD** uses the player's share
  from the Red Zone report (quarterbacks: share of the team's red-zone carries in games played) and what the defense allows to that position.
- Areas are left out under 50 passes, 25 carries, 15 targets or 15 quarterback runs.

- **Compare Players** puts up to three players' weekly chances on one line chart (running backs: carries plus targets; others: targets). The address
  holds the players, so it can be shared. A solid line joins weeks played in a row and a dotted one crosses missed weeks. Under the chart, × is a game
  the player missed and a dash is a bye.

## On/Off Court (NBA)

- `nba_on_off` in `build.py` follows the starters and every substitution through ESPN's play by play to know the five on the court at each moment.
  Free throws count for the lineup that was out there for the foul, the rule official plus/minus uses. A team's game is left out if anyone's rebuilt
  minutes (over 1 off) or plus/minus (over 3 off) disagree with the box score, about 2% of games.
- `site/onoff/TEAM.js` holds one row per game and lineup. A player's page loads only that team's file, and adds up any mix of teammates on or off.
- Regular season games of the current season with the player's current team. Usage is the share of the team's shots, free throws (times 0.44) and
  turnovers while the player is on the court. Ruled-out teammates start as off, as long as 50 minutes are left.

## Red Zone report (NFL)

- Chances from the opponent's 20 or closer, regular season. Running backs: carries plus targets, out of all those to the team's running backs.
  Receivers and tight ends: targets, out of all those to the team's receivers and tight ends together. Fullbacks count as running backs.
- One bar per team game: gray is everyone's chances at the position, the colored part is the player's. Running backs
  and receivers: red up to 25% of that week's chances, orange up to 50%, green from 50%. Tight ends: red up to 10%, orange up to 25%,
  green from 25%. A dash means the player did not play (no offensive snaps).
- Shares are out of the team's total over the games shown, including games the player missed. A traded player is charted per team, only for the weeks
  they were with it. Every chart in the report shares one scale.

## Defense vs Position (NFL)

- Regular season games of the current season, from nflverse box scores. Expected fantasy points and touchdowns come from
  nflverse's ff_opportunity model (what an average player would score on the same chances).
- Each number is the total for everyone at that position on a team, per game. Fullbacks count as running backs.
- RZ Opps / RZ Tgt: carries and targets from the 20-yard line or closer, from nflverse play by play.
- **Exp Pass % / Exp Rush %** (explosive plays): passes of 20+ yards out of attempts (QB) or targets (WR, TE), and runs of 10+ yards out of carries (RB),
  from nflverse play by play. Also in the Matchup table on player pages.
- **Adjusted for Opponent**: each game = league average + offense strength + defense effect, solved for all 32 teams at once.
  A defense's adjusted figure is its average after taking out how strong the offenses it faced are. Offense strength is
  pulled toward average by two games' worth so early weeks do not overreact. Playoffs are not counted.
- Rank 1 is the hardest matchup for the offense, 32 the easiest (for interceptions and sacks, 1 = forces the most).
- Player pages show the opponent's numbers for that position, and how the players with the biggest workload (attempts, carries
  plus targets, or targets) did in its last five games. Def Rank in the prop lists is the season-long adjusted rank for that
  stat; Anytime TD uses expected touchdowns (rushing touchdowns for quarterbacks).

## Defense vs Position (NBA)

- **Positions**: the slot where a player sits highest on his team's ESPN depth chart today, applied to all of his games.
- **Adjusted** stats: production per 48 minutes at the position (240 for all players), minus what those offenses usually produce,
  plus the league average. Offenses and defenses are solved together, weighted by minutes. **Per Game** is the actual total.
- **Beat Average**: how often players averaging 15+ minutes beat their average from their other games, in games of 10+ minutes.
- **Shots** come from ESPN play by play (sportsdataverse), leaving out heaves. At Rim is within 4.5 feet, Paint is the rest of the lane,
  Corner 3 is within 8.75 feet of the rim's depth. Shot types come from the play description; Drives and Transition overlap them.
- **Adjusted FG%** = league rate + (actual - expected). Expected uses each shooter's rate on that shot against every other team,
  pulled toward the position's average by 50 shots. Fewer than 25 shots shows no rank.
- FPTS is DraftKings scoring without the double-double bonus. Regular season only. Rank 30 is the easiest matchup, 1 the hardest.

## Breaking news and line moves

- **News** comes from ESPN's injury report (with its timestamps), headlines and transactions. An injury is news when a regular's status changes between refreshes. The state is kept in `cache/news.json`; with no state, "out" counts only for someone who played in the team's last game. A changed team on the roster counts as a trade.
- **Line moves** compare Kalshi's own price history 15 minutes before the news with 45 minutes after (or until now, tip-off, or the same team's next news). A teammate's prop is listed only if it moved at least 4 cents and at least twice its drift in the hour before. Quotes wider than 12 cents are ignored. NBA props must also shift the implied line by at least 1.5, or 0.7 for rebounds, assists and threes.
- On the schedule, one team per game can have its win price colored. The current price is compared with the price 15 minutes before that game's first injury news of the day (the visitor's own date). Red means it is down 2 cents or more and the team has someone ruled out today, green that it is up and someone was cleared. It clears if the price recovers, and at the end of the day.
- The **implied line** is where the ladder of Kalshi prices crosses 50 cents.
- Attribution is by timing. Players ruled out within an hour of each other are one item, so their effects are not separated.

## Implied fantasy points

- `implied.py` fits a smooth curve through each player's ladder of Kalshi prices (Weibull for yards, catches and attempts; Poisson for touchdowns, interceptions and sacks). The expected stat is the area under it. Tight quotes count more than wide ones.
- Stats with no ladder are worked out from one that exists (catches from receiving yards, for example) or, failing that, taken from the player's last 8 games. The page marks both with ~. Kickers and defenses use Kalshi's team points and sacks plus league averages.
- Numbers are kept in `cache/nfl_implied.json` and stop changing at kickoff.
- The page calls Sleeper's public read-only API from the visitor's browser and scores with the league's own settings. The build uses Sleeper's player list only to match ids.
- Checked against 2,620 player games from week 6 of 2025 through week 16 of 2026 (a random sample of older games, every game in recent weeks), using prices from up to an hour or so before kickoff. Half-PPR points averaged 9.00 implied and 8.80 actual, with an average miss of 4.58 points against 4.89 for the player's season average. In close start/sit calls the higher implied total was right 61% of the time against 55%. Tight ends showed no real gain.

## Dates

- "Today", the day a game is listed under and the clock times all follow the visitor's device. A game with no set time stays on its Eastern date. ESPN score lookups and injury return dates still use the Eastern date (`g.et`).

## Breaking News panel

- Moves to the next page every 10 seconds (`NEWS_SECONDS` in `site/app.js`) and starts over from the newest item when fresh news arrives.
  It waits while the mouse or keyboard is on it, when paused or opened up, and for visitors whose device asks for less motion.
- The panel keeps one height, waits while it is off screen or the page is being scrolled, and never re-measures unless the width changes.
  Automatic redraws wait for scrolling to stop and put whatever the visitor was looking at back in the same spot.

## Weather

- NFL and college football games at stadiums without a fixed roof get an hourly forecast from [Open-Meteo](https://open-meteo.com/) (free for non-commercial use, credit required), refreshed about every 45 minutes. The game page shows the hour before kickoff through three hours after.
- Impact labels are this site's own cutoffs, counted from kickoff on. Major: wind 20+ mph, gusts 35+, a 60%+ chance with at least .15 inches of rain (or .05 with snow), or 10 degrees or colder. Some: wind 15+, gusts 25+, a 40%+ chance with at least .02 inches, 20 degrees or colder, or 90 or hotter. Stadiums with a retractable or covering roof are not rated.
- Wind is along the field within 22.5 degrees of its long side, a crosswind within 22.5 degrees of straight across, and quartering in between. Field bearings come from [ThompsonJamesBliss/WeatherData](https://github.com/ThompsonJamesBliss/WeatherData). Buffalo's new stadium is not in it, so its wind has no field direction.
- College stadiums, bowl and neutral sites are in `seed/cfb_venues.json`: locations from [CollegeFootballData](https://collegefootballdata.com/), bearings measured from field outlines in [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL). It covers Division I home fields and sites used in 2025 and 2026. A stadium not in the list shows ESPN's one-line forecast.
