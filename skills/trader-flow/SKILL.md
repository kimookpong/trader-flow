---
name: trader-flow
description: Read Trader Flow's live money-flow board for US stocks (S&P 500), Thai stocks (SET100) and crypto perpetuals, and explain it. Use when the user asks what the market is doing, where money is flowing, which sectors lead, for bullish or bearish setups, about one ticker's flow, support/resistance or forecast range, or for HALAL-screened stocks. Works through the Trader Flow MCP tools when connected, otherwise through its public JSON API at https://traderflow.thasala.dev.
---

# Trader Flow

Trader Flow puts every name of a market on one board: each starts at 0% at the
start of a window and ends **bullish** (above the floor), **bearish** (below it)
or **rangebound**. For each name it reads whether real participation backs the
move (build-up), five conviction checks, support and resistance, and a forecast
range. It is information, not investment advice: say so whenever you suggest
anything a user might trade on.

## How to read the data

Prefer the MCP tools if they are available (`get_market_board`, `find_setups`,
`get_symbol`, `get_forecast`, `compare_symbols`, `get_track_record`, `get_status`). Otherwise use the
API with any HTTP tool; all endpoints are GET, public, no key:

| Need | MCP tool | API |
|---|---|---|
| Market brief (breadth, sectors, strongest names) | `get_market_board` | `/api/flow/{market}?format=text` |
| Filtered setups | `find_setups` | `/api/flow/{market}?side=bullish&minChecks=4&fresh=true&limit=10` |
| One name in full | `get_symbol` | `/api/flow/{market}/{SYMBOL}?format=text` (JSON without `format`) |
| Forecast range | `get_forecast` | `forecast` field of `/api/flow/{market}/{SYMBOL}` |
| Several names side by side | `compare_symbols` | one `/api/flow/{market}/{SYMBOL}` per name |
| How past ranges and readings did (stocks) | `get_track_record` | `/api/track/{us\|th}` |
| Freshness, market open? | `get_status` | `/api/health` |

Base URL: `https://traderflow.thasala.dev`. Markets: `us`, `th`, `crypto`.

Query options for `/api/flow/{market}`:
- `window`: stocks `day` (since the previous close, default), `1h`, `15m`; crypto `24h` (default), `4h`, `1h`, `15m`.
- `universe`: US `top50`, `top100`, `sp500` (default), `all`; Thai `set50`, `set100`; crypto `top20`, `top40`, `top80`.
- Filters: `side` (bullish, bearish, rangebound), `minChecks` (0–5), `buildUp` (comma list of codes), `sector`, `fresh=true`, `halal=true`, `limit`.

Freshness: US and Thai stocks refresh **hourly** while their market is open,
Monday to Friday, plus a final round after the close (prices can be up to an hour
old; Yahoo data itself may lag up to 15 minutes). Crypto is live. Check
`asOf` / `marketOpen` and tell the user when the board shows a closed session.

## Reading a name

**Side** comes from the move over the window against a floor: stocks day ±0.5%,
1h ±0.25%, 15m ±0.12%; crypto 24h ±1%, 4h ±0.5%, 1h ±0.25%. Smaller moves are
rangebound. Rank is by size of move within its side.

**Build-up** says who moved price:
- Stocks (price vs relative volume, RVOL = volume vs that name's usual for this time of day):
  `ACCUMULATION` up on heavy volume (fresh buying) · `DRIFT_UP` up on light volume ·
  `DISTRIBUTION` down on heavy volume (fresh selling) · `DRIFT_DOWN` down on light volume.
- Crypto (price vs open interest): `LONG_BUILD` up + OI up (new longs) · `SHORT_COVER` up + OI down ·
  `SHORT_BUILD` down + OI up (new shorts) · `LONG_UNWIND` down + OI down.
- "Fresh" build-ups (ACCUMULATION, DISTRIBUTION, LONG_BUILD, SHORT_BUILD) carry more weight than drifts or covering.

**Conviction checks** (held / counted; a check that cannot be measured is not counted):
1. participation moved with price (RVOL ≥ 1, or OI build-up in the same direction)
2. the shorter window agrees
3. flow agrees (US: call/put volume vs the board's median; crypto: taker buy share)
4. the benchmark (SPY, SET50, BTC) moves the same way
5. the sector's median moves the same way

**Levels**: support and resistance are option walls (largest put OI below, call OI
above; US options and BTC/ETH) or volume shelves (dense traded prices). `zone` is
where positions were added in the direction of the move.

**Forecast** is a volatility range, **not a direction call**: `movePct` (1σ),
`range68`, `range95`, and the odds of touching support / resistance before the
horizon (`close` = today's close, `session` = next full session, `4h` for crypto).
Stocks exclude overnight gaps. Use it to size expectations ("a ±3% day is
normal for this name"), never to say price will go up or down.

**Track record** (`get_track_record`, US and Thai stocks): each logged session
scored against the next one. Forecast coverage should be near 68% / 95% (judge
the open-to-close figure; the close-to-close one includes overnight gaps). Touch
odds are calibrated when "actual" tracks "predicted". Readings show how often a
bullish or bearish call kept going the next session, overall, by build-up and by
checks held, alone and against SPY / SET50. Quote the sample size; under ~30 is
too few to judge. Past results do not promise future ones.

**HALAL** (stocks): `halal` passes a business-activity screen; `doubtful` needs a
closer look; debt and interest-income ratios are not checked. It is a first
screen, not a religious ruling: say so when you use it.

## Workflows

**"What is the market doing?"** Call the board brief. Report breadth (bullish /
rangebound / bearish counts), the benchmark's move, the 2–3 leading and lagging
sectors, then the strongest names on each side with their build-up and checks.
Mention if the market is closed.

**"Find me setups."** Filter: `side`, `minChecks` 4+, `fresh=true` (add
`halal=true` if asked). For each result give move, build-up, checks held, the
nearest level and its distance, and the forecast range. If nothing matches, say
why (often the benchmark is moving the other way, which fails check 4) and relax
one filter.

**"Tell me about NVDA / PTT / BTC."** Read the name in full. Explain in order:
side and rank, build-up in plain words, which checks hold and which fail, support
and resistance with distances, then the forecast range and touch odds.

**Comparisons.** Line names up on the same fields; point out which has fresh
participation, more checks, and room to the next level relative to its usual
move (distance to level ÷ `movePct`).

## Style

- Answer in the user's language (the board's own labels are Thai; translate them if the user writes English).
- Numbers from the data only; never invent prices or levels. Round sensibly.
- Close trading-related answers with: information only, not investment advice.
