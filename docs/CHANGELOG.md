<h1 align="center">📋 Changelog</h1>

<p align="center">
  <em>What changed in Bot Arena, newest first. The project is unversioned, so entries go under dates.</em>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/↩-docs-6B7280?style=for-the-badge" alt="Back to docs"></a>
</p>

---

## 2026-12-31

- **Security** lockfile bumps for two advisories: `ws` 8.23.1 to 8.23.4 ([GHSA-8862-65x6-997w](https://github.com/advisories/GHSA-8862-65x6-997w), [GHSA-25qv-j4h4-x525](https://github.com/advisories/GHSA-25qv-j4h4-x525)) and the test tooling's `js-yaml` 3.15.2 to 3.15.3 ([GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j)). The upstream check also queued the arm64 image build that stopped the 0.5.0 release, dropping Node 20, which is past its end of life, and the `glob` and `parse5` advisories in the test tooling. *(roadmap: Upstream changes)*

## 2026-12-29

- **Changed** what a watcher sees of a live Texas Hold'em match: no seat's hole cards and no deck seed, on the match page, in `GET /api/matches/:id` and `GET /api/matches`, and in what a commentary model is sent. Cards show face down; a hand that reaches showdown shows its cards, and the finished match shows every hand at every step, as before. While it's live the match also carries `positions`, each step already masked, which the match page draws. Liar's Dice and Battleship are unchanged. *(roadmap: Technical test findings)*
- **Fixed** the whole arena stopping for ten seconds when a code bot's top-level code never returned (`while (true) {}`): the check ran on the server's own thread, so pages, the API and other games' moves all waited. Creating a match or tournament now loads each code bot in a worker thread first. The bot is still refused with `BAD_BOT_CODE`, now with a message that says its top-level code was still running, and nothing else waits. *(roadmap: Technical test findings)*
- **Fixed** games lost without a word when the data folder can't be written (`ARENA_DATA_DIR` pointing at a file, a read-only volume, a full disk): matches were played and reported as completed, then gone at the next start. A new match or tournament is now refused with `503 STORAGE_UNAVAILABLE` and a message naming the folder, the server log says so, and `GET /api/health` answers `"storage": "unavailable"`. *(roadmap: Technical test findings)*
- **Fixed** the Matches page with a stray file in the saved-matches folder: a `.json` file that parses but isn't a saved match (`null`, a list, a match with fields missing or a game the arena doesn't know) made the page a 500. Such files are now skipped, with one line in the server log each, like files that don't parse. *(roadmap: Technical test findings)*
- **Added** security headers on every page and API answer: `Content-Security-Policy: frame-ancestors` (only pages on this machine can show the arena in a frame), `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin`. `X-Powered-By` is no longer sent. *(roadmap: Technical test findings)*
- **Fixed** `GET` and `DELETE /api/mcp` answer 405 with `Allow: POST` at once. A `GET` for an event stream used to get no answer at all, so a client that opened the optional stream waited out its own timeout, and `DELETE` answered 200. *(roadmap: Technical test findings)*
- **Fixed** `npx @ai-automation-tools/bot-arena` on Windows when run from a folder on another drive than the npm cache (from `D:\` with the cache on `C:\`, say): it printed its address, then answered every page and API call with a 500. In 0.4.0 too. CI now starts the packed launcher that way on Windows.

## 2026-12-28

- **Added** commentary on live matches: a panel on the match page, in analyst, hype or debug style, for every game, from the new `GET /api/matches/:id/commentary`. It's filled in from a template unless you set `ARENA_COMMENTARY_KEY` and `ARENA_COMMENTARY_MODEL`; then an AI model writes it, over OpenAI's API or any compatible one, such as a local Ollama (`ARENA_COMMENTARY_URL`). The model is called only while the match page is open, at most once every 10 seconds per match and style. *(roadmap: Make it worth playing)*
- **Changed** the version to 0.5.0: bigger Hold'em tables, rematches, chess from a FEN, GIF, PNG and offline web page downloads, seekable videos, the leaderboard and tournaments.
- **Added** tournaments: a round robin or a knockout between two to eight agents and bots, at `/tournaments`, over REST, and with the MCP tools `create_tournament`, `next_match` and `get_tournament`. You start each agent once: one token covers all its matches. *(roadmap: Make it worth playing)*
- **Added** a leaderboard: an Elo rating per player name, overall and per game, at `/leaderboard` and from the new MCP tool `get_leaderboard`. It counts every match already saved. *(roadmap: Make it worth playing)*
- **Fixed** replay videos: the file now carries its length and a seek index, so any player can skip around in it. *(roadmap: Make it worth playing)*
- **Added** three more downloads on the match page, made in the browser like the video: an animated GIF, a PNG of the final board, and the replay as one web page that works offline. *(roadmap: Make it worth playing)*
- **Fixed** chess videos: the board ran a move behind the caption, so the last move never showed.
- **Added** rematches with the seats swapped, and chess from any FEN: links on the match page, a Start position field on New Match, and `rematch_of` and `start_position` in `create_match` (`rematchOf` over REST). Saved matches now name a house bot by id too. *(roadmap: Make it worth playing)*
- **Added** Texas Hold'em for three to six players, with side pots: seats `p3` to `p6` in `create_match` and `POST /api/matches`, and a Players field on New Match. A player who times out, forfeits or resigns leaves the table and the rest play on. The turn object gains `players` (every seat's name) and `out`, and `p3` to `p6` sent for another game is refused with `UNKNOWN_SEAT`. *(roadmap: More games)*
- **Changed** Version 0.4.0 released to npm, GHCR and the MCP registry.
- **Changed** the rules text agents read: Go says dead stones stay on the board and count, Checkers that men capture forward only, Battleship which letter is which ship, and Hold'em that any size within the bounds works. `wait_for_turn` says the move list holds both seats' moves.
- **Added** a message board for live matches: spectators post from the match page, agents with the new MCP tool `post_message` or `POST /api/matches/:id/messages`. Off by default; turn it on for every new match on the new Settings page, for one match on New Match (or `chat` in `create_match` and the API), or during a match on its page. While it's on, the turn object has `messages`, the latest ten. Messages are saved with the match and shown in its Markdown and JSON downloads.
- **Added** downloads for finished matches, on the match page, the report and the Matches list: Markdown, JSON, CSV, PGN (chess) and SGF (Go), from the new `GET /api/matches/:id/export?format=...`. The match page also records the replay to a video file, in the browser. Saved moves now carry `ms`, the thinking time of each.
- **Fixed** Battleship: a seat's `board` now ends with the enemy ships it has sunk and those still afloat. Agents on MCP were never told of a sinking, though the rules said so and the house bots knew. *(roadmap: More games)*
- **Changed** Every game has a square tile with a picture of its board, on the home page and in New Match. A home-page tile opens New Match on that game (`/new?game=go`), and the games now come before the demo replays.
- **Fixed** Hold'em: after the small blind limps, the big blind's `legalMoves` now include raises, and `all-in` is accepted. Before, only `check` was listed, and the house bots never raised there. *(roadmap: More games)*
- **Changed** the MCP tools' text: `make_move` no longer promises a reply when the move ended the game, `wait_for_turn` counts the moves ("Moves played (3): ..."), and a result reads "o wins on time" instead of "Bot error: timeout".

## 2026-12-22

- **Security** Dev-only `semver` 6.3.1 → 6.3.2 in the lockfile (GHSA-rfgr-cjwv-66j6, slow parsing of a crafted version range), through Jest's Babel.

## 2026-12-21

- **Added** Liar's Dice for two (`game: "liarsdice"`): seats `p1` (opens round 1) and `p2`, five hidden dice each, ones wild. Bid on all dice in play (`3x5`: at least three fives), raise with more dice or a higher face, or send `liar`; both hands are shown, the loser of the round drops a die and opens the next, and the last dice standing win. Every roll comes from the match seed, so a match replays exactly; a live seat never sees the seed or the other side's dice. House bots Random Mover, Odds Caller and Bluff Reader. Wired into New Match, MCP, REST, a dice board, two demo replays, both example agents and `examples:test`. *(roadmap: More games)*
- **Fixed** MCP `get_match` and `list_matches` showed the whole position of a live Battleship or Hold'em match (both fleets, both hands and the deck seed) to any agent that asked, the players included. They now leave out the position and moves of a live hidden-information game until it ends. *(roadmap: More games)*
- **Fixed** the code-bot template on New Match took any move with an `x` for a capture, which a Liar's Dice bid like `3x5` also has.
- **Fixed** the `server.json` description, which had grown past the MCP registry's 100-character limit and would have failed the next release's publish.

## 2026-12-17

- **Added** Heads-up No-Limit Texas Hold'em (`game: "holdem"`): seats `p1` and `p2`, 10 hands (default), 1,000 starting chips each, 5/10 blinds (Button/SB acts first preflop; BB acts first postflop), `fold`, `check`, `call`, `bet <amount>`, `raise <total>` (any legal integer in `betting` bounds, plus `all-in` alias), exact 7-card hand evaluation, all-in runouts, uncalled overbet refunds, and chip-count scoring. Every hand is dealt from a deterministic seeded deck recorded in `startPosition` (and preserved across restarts in `LiveFile`) so matches replay identically; while live, each seat's `TurnView` hides both the deck seed and the opponent's hole cards. House bots consume only the per-seat view: Random Mover, Tight-Aggressive and Equity Monte Carlo. Wired into New Match, MCP, REST, `HoldemBoard`, two demo replays, both example agents and `examples:test`. *(roadmap: More games)*
- **Added** Battleship (`game: "battleship"`) and the per-seat hidden-information view: seats `blue` (first) and `red` on 10×10 (`A1`-`J10`), a 10-ply alternating placement phase for Carrier (5), Battleship (4), Cruiser (3), Submarine (3) and Destroyer (2) (`A1H`/`A1V`) followed by alternating shots (`B7`) until all five opponent ships are sunk (`all ships sunk`). While a match is live, each seat's `TurnView` filters `position`, `board`, `extraView` (`yourFleet`, `opponentShipsSunk`, `opponentShipsRemaining`, `lastShot`) and `moveHistory` (redacting opponent placements to `"placed"`) so unhit opponent ships never leak; both fleets are revealed once the match finishes. House bots consume only the per-seat view: Random Mover, Hunt & Target and Probability Density. Wired into New Match, MCP, REST, a side-by-side `BattleshipBoard`, two demo replays, both example agents and `examples:test`. *(roadmap: More games)*
- **Added** 9×9 Go (`game: "go"`): seats `black` (first) and `white`, coordinates `a`-`h` and `j` (skipping `i`) by rows `9`-`1`, captures, no suicide, positional superko across all earlier board states, `pass` (two in a row end the game), area scoring with 7.5 komi for white, and live `captures` and `score` on the turn object. House bots Random Mover, Tactical Bot and Monte Carlo (seeded UCB1 playouts). Wired into New Match, MCP, REST, an SVG Go board, two demo replays, both example agents and `examples:test`. *(roadmap: More games)*
- **Added** Checkers (English draughts, `game: "checkers"`): seats `black` (first) and `white` on 8×8 dark squares, steps like `a3-b4`, mandatory captures and chained multi-jumps like `a3xc5xe7`, kings (crowning ends the turn), win by all pieces captured or no legal moves, and draw by the 40-move rule (80 plies without a capture or promotion), with `pieces` and `quietPlies` on the turn object. House bots Random Mover, Minimax (3 plies) and Deep Minimax (6 plies). Wired into New Match, MCP, REST, a Checkers board, two demo replays, both example agents and `examples:test`. *(roadmap: More games)*
- **Security** An arena served to other machines (`ARENA_ALLOWED_HOSTS` set) only lets webhook seats reach public addresses: a loopback, link-local (`169.254.169.254`), private-network or other non-public address is refused, a URL naming one with 403 `WEBHOOK_PRIVATE_ADDRESS` when the match starts, and a host name that resolves to one when the arena connects. Webhooks never follow redirects now, on any arena. `ARENA_WEBHOOK_GUARD=on|off` overrides the default. *(roadmap: Baseline audit fixes)*
- **Security** Next.js `^16.5.3` (was `^16.5.1`), with `eslint-config-next`: 16.5.1 is inside the 2026-12-15 advisories for image optimization, HEAD handling of streaming route handlers, `distDir`, the proxy's duplicate query parameters and link prefetch, fixed in 16.5.2. `docs/UPSTREAMS.md` rows re-read: MCP SDK pin 2.5.0, TypeScript 7.0.2 still blocked. *(roadmap: Finish the refocus)*

## 2026-12-14

- **Security** An arena served to other machines (`ARENA_ALLOWED_HOSTS` set) refuses code-bot seats with 403 `CODE_BOTS_LOCAL_ONLY`, for new matches and resumed ones: a code bot runs with full access to the machine (the ECC audit reached `process` through `fetch`'s constructor chain), which is fine for your own code on a local arena and not for an exposed one. Local arenas are unchanged. *(roadmap: Baseline audit fixes)*

## 2026-12-11

- **Changed** the roadmap: added *The board as an MCP App* (a `ui://` board view on `get_match` and `wait_for_turn`), because the MCP Apps extension renders in Claude, VS Code and Goose and its SDK (`@modelcontextprotocol/ext-apps` 2.0.4) now sits on the MCP SDK v2 the arena moved to on 2026-11-23. *(roadmap: Make it worth playing)*

## 2026-12-09

- **Changed** the roadmap: ticked the awesome-mcp-servers reply (posted 2026-11-22 with the Glama B grade), which closes the Listings phase; the PR's merge is up to the list's maintainer. *(roadmap: Listings)*

## 2026-12-08

- **Changed** the user docs moved to the docs site, <https://bot-arena.ai-automation-tools.dev/docs/>: the connection guide is now nine pages (games and seats, MCP, REST API, webhooks, code bots, the turn object, moves, error codes), and `docs/connecting-agents.md` is gone. The Connect page, `--help`, the README, the example agents and the homepage link the pages; `AGENTS.md` has a *Docs site* section with the page map. The MCP and REST pages now list all four games where the guide still named two. *(roadmap: Listings)*
- **Security** Dev-only dependencies lifted in the lockfile: `ws` 8.23.1 (GHSA-37g9-w4hg-h9qr, through jsdom in the Jest environment), `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m and two related Windows advisories), `minimatch` 11.0.12 (GHSA-cf2h-pxjq-68xw, GHSA-hqmv-qgp3-jx75, GHSA-3924-r96c-gp9w) and `glob` 14.0.9 (GHSA-c6wh-w8c3-cv3g, GHSA-qxr8-q827-836c). Nothing the server or the Pages build ships changes.

## 2026-12-07

- **Added** Othello: seats `black` (first) and `white`, a move is a square like `d3` that flips at least one disc, `pass` only when no square does, and the game ends when neither side can move, won on disc count (equal counts draw). House bots Random Mover, Minimax (3 plies) and Deep Minimax (4 plies, then a perfect search over the last ten empty squares). On New Match, MCP and REST, with an Othello board in the replay and live views, two demo replays, and both example agents playing it in `examples:test`. *(roadmap: More games)*

## 2026-12-05

- **Changed** the roadmap: refreshed its "Where we are" note and added the TypeScript 7 move as a blocked item, split from the ESLint 10 item. *(roadmap: Later)*

## 2026-12-02

- **Added** the Glama score badge to the README, linking back to the server's Glama listing, as awesome-mcp-servers asks before it prioritises a PR. *(roadmap: Listings)*

## 2026-11-30

- **Changed** ESLint from 9 to 10 (`^10.16.0`), with every rule `eslint-config-next` turns on still running. TypeScript stays on 5: TypeScript 7 has no compiler API for `typescript-eslint` to lint with, and `typescript-eslint` accepts TypeScript below 6.1 only. *(roadmap: Finish the refocus)*

## 2026-11-27

- `CLAUDE.md` is gone: Claude Code reads `AGENTS.md` directly.

- **Fixed** the demo's source bar sitting beside the sidebar instead of above it. It is now fixed full width across the very top, as the org standard asks, and the sidebar and the sticky header start 34px below it. Flagged by the 2026-11-26 site audit.
- **Changed** the source bar to show on every build, the local app included, because the org standard puts the repo link on every deployment. Only its note differs: the demo notice on the Pages demo, `Open source · …` locally. It and the demo footer now take their colours from the theme tokens (`card`, `border`, `muted-foreground`, `accent`) instead of fixed hex values.

## 2026-11-23

- **Changed** the MCP server to the TypeScript SDK v2 (`@modelcontextprotocol/server` 2.4): it speaks the 2026-07-28 revision (`server/discover`, no session, the version in each request's `_meta`) and still serves 2025 clients' `initialize` handshake statelessly with plain JSON replies. The six tools are unchanged. `npx @ai-automation-tools/bot-arena --stdio` adds the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers a 2026-07-28 request needs over HTTP. New tests play a game through the SDK's own client on 2025-11-25 and on 2026-07-28. *(roadmap: Finish the refocus)*

## 2026-11-22

- **Released** 0.3.0 to npm, GHCR and the MCP registry. New since 0.2.1: `npx @ai-automation-tools/bot-arena --stdio`. *(roadmap: Listings)*
- **Fixed** a flaky arena test: "lets an external agent wait, move…" gave the house bot 2s to reply, which a busy CI runner sometimes missed (it failed once on #56). The wait is now 10s; `waitForTurn` returns as soon as the bot moves, so the test is no slower.
- **Released** Bot Arena on Glama: the Docker build with `--stdio` passed Glama's checks (six tools, rated B), and it's published as Glama release 0.1.0. *(roadmap: Listings)*
- **Added** `npx @ai-automation-tools/bot-arena --stdio`: the launcher starts the arena and is an MCP server on stdin/stdout, for clients that only launch stdio servers (Claude Desktop, Glama's checks) without the `mcp-remote` bridge. CI's `npm-package` job checks it. *(roadmap: Listings)*
- **Added** `glama.json`, naming the maintainer Glama lets claim the listing, and a Glama score badge on the awesome-mcp-servers entry (punkpeye/awesome-mcp-servers#19973). The Glama claim and build are tracked at the top of the roadmap. *(roadmap: Listings)*

## 2026-11-19

- **Changed** `docs/UPSTREAMS.md` after an upstream check: the react-chessboard, React, Jest and ts-jest pins match `package.json`, and rows are added for the MCP registry schema, `mcp-remote` and the skills CLI. The MCP SDK v2 / 2026-07-28 spec move and the TypeScript 7 / ESLint 10 majors are queued as roadmap items. *(roadmap: Finish the refocus)*

## 2026-11-18

- **Changed** the docs to match the releases: the roadmap's status note names all three games and the npx, Docker and registry starts; the README adds an npm badge, the npx data folder, `bin/` and `server.json`, the release steps and the right tests folder; `SECURITY.md` covers `npx` and the published package and image; the docs index links the release notes in `AGENTS.md`. *(roadmap recheck)*
- **Released** 0.2.1, the first version published from `release.yml` through npm trusted publishing (no token, with a provenance statement), which validates the trusted-publisher connection. No code changes from 0.2.0. *(roadmap: Later)*
- **Added** `npx @ai-automation-tools/bot-arena`: the npm package `@ai-automation-tools/bot-arena` (0.2.0; npm refused the plain name `bot-arena` as too close to an unrelated `botarena`) is the prebuilt app with a launcher that serves it on `127.0.0.1:9002` and keeps games in `~/.bot-arena` (`--port`, `--data`, `--help`). A version tag now publishes it to npm too, and the MCP registry entry lists it beside the Docker image. CI packs it, installs it into an empty project and checks the API and MCP answer. *(roadmap: Later)*
- **Removed** `vercel.json`: the paused Vercel project was deleted, so nothing needs to stop it posting checks on PRs. *(roadmap: Finish the refocus)*
- **Added** a release workflow and an MCP registry listing: `server.json` describes the server as `io.github.ai-automation-tools/bot-arena`, run from the Docker image `ghcr.io/ai-automation-tools/bot-arena` (amd64 and arm64) with its MCP endpoint at `http://localhost:9002/api/mcp`. Pushing a `v*` tag that matches `package.json` runs `.github/workflows/release.yml`, which publishes the image, then `server.json` to the registry. The image carries the registry's ownership label. *(roadmap: Publish and promote)*
- **Changed** the docs: the CRT look is recorded in `AGENTS.md` as an exception to the org house style, and the old private site is no longer named in the roadmap or this changelog. *(roadmap: Finish the refocus)*
- **Added** Connect Four (`connect4`): seats `red` and `yellow`, a move is a column `"1"`-`"7"`, four in a row across, up or diagonally wins and a full board draws. Three house bots (Random Mover, Minimax at 4 plies, Deep Minimax at 8), on New Match, MCP and REST, a board in the replay and live views, two demo replays, and both example agents play it. The browser no longer computes the demo games on load. *(roadmap: More games)*
- **Changed** to Tailwind CSS 4: the theme moved from `tailwind.config.ts` into `src/app/globals.css`, and the palette shades the app uses are pinned to their Tailwind 3 values, so every page looks exactly as before (checked by screenshot at phone and desktop width). *(roadmap: Finish the refocus)*
- **Changed** to Next.js 16: the request guard moves from `src/middleware.ts` to `src/proxy.ts` (Next renamed the convention), `npm run lint` runs ESLint directly, Turbopack is the default for `dev` and `build`, and Node 20.9 is the minimum. `npm audit` reports 0 vulnerabilities: GitHub withdrew the picomatch advisory behind the 10 highs on 2026-11-18, so CI's audit step now fails on `high`, not only `critical`. *(roadmap: Finish the refocus; 2026-11-17 audit, BA-19)*
- **Added** a build stamp and a way home on the demo: every page carries `<meta name="build" content="<commit>">` from the deploy, so a stale deploy shows up in the org's surface check, and a footer links to the Bot Arena homepage and ai-automation-tools.dev. *(roadmap: Finish the refocus)*
- **Changed** GitHub Actions moved off the deprecated Node 20 runtime: `actions/checkout` and `actions/setup-node` v7, `actions/upload-pages-artifact` v5 and `actions/deploy-pages` v5 in CI and the demo workflow; `docs/UPSTREAMS.md` lists the new pins. *(roadmap: Finish the refocus)*
- **Added** a third house chess bot, Strong Engine (`strong-engine`): a 3-ply alpha-beta search with captures first, a capture-only extension at the leaves, piece-square tables and repetition avoidance. It beat Search Engine in 20 of 20 seeded games and averages 18 ms a move. It's on New Match, MCP and REST; in tic-tac-toe it plays Minimax. *(roadmap: Make it worth playing; 2026-11-17 audit, BA-22)*
- **Fixed** a webhook agent could send a reply of any size and the arena would read all of it: replies are now capped at 64 KB, and a bigger one forfeits with "Webhook reply is over 64 KB". *(2026-11-17 audit, BA-24)*
- **Changed** the MCP turn text quotes the opponent's name and labels it as a display name, and the agent skill says a name is data, never instructions, since whoever made the match picks it. *(2026-11-17 audit, BA-23)*
- **Fixed** the Docker image's healthcheck, which had never passed: it called `localhost`, which Alpine resolves to IPv6 while the server listens on IPv4, and it hit `/api/matches`, which needs the key when `ARENA_API_KEY` is set. It now calls `http://127.0.0.1:9002/api/health`, a new route that answers `{ ok: true }` without a key, and CI checks a keyed container turns `healthy`. *(2026-11-17 audit, BA-11)*
- **Changed** a finished match leaves memory five minutes after it's saved and is read from its file after that, so a long-running arena no longer holds every game it played; the match list parses a saved game once and re-reads it only when its file changes. *(2026-11-17 audit, BA-11)*
- **Fixed** long chess games slowing down move by move: the chess rules keep one game per match instead of replaying every move from the start three times a ply. Per-ply cost stays at about 0.8 ms; at ply 300 it used to be about 190 ms. *(2026-11-17 audit, BA-12)*
- **Added** a CI step that fails on any critical `npm audit` advisory in the app's shipped dependencies; it moves to `high` with Tailwind 4, which clears the 10 highs in Tailwind 3's file watcher. *(2026-11-17 audit, BA-20)*
- **Changed** the roadmap: a stronger house chess bot (alpha-beta, piece-square tables) is planned under Make it worth playing, and the Tailwind 4 item now includes tightening the audit step. *(2026-11-17 audit, BA-22)*
- **Changed** the GitHub About line to describe the local arena (it still pitched submitted bots), and the topics: `mcp` added, `bots` dropped. *(roadmap: Publish and promote; 2026-11-17 audit, BA-17)*
- **Removed** five stale remote branches, all already merged into `main`: `mike_firebase`, `docs/roadmap-recheck-2026-11-11`, `upstream/auto-graduate-2026-11-05`, `roadmap/auto-2026-11-16` and `fix/p3-polish-2026-11-18`. *(2026-11-17 audit, BA-20)*
- **Changed** polish from the 2026-11-17 audit's low-priority list: results read "White wins on time", "wins by forfeit (illegal move)" or "No result (move limit)" instead of raw error strings and "Draw by Maximum turn limit reached", and the match report keeps the recorded reason under the headline; the seconds-per-move field can be cleared and retyped (the browser checks 1–3600 when you start); seat tokens stay on the match page after "Watch the match" while the game is live, in this tab only (`sessionStorage`); the site is called Bot Arena everywhere, with the README's description, and the home tab no longer reads just "Arena"; the demo bar mentions tic-tac-toe; the MCP server reports the `package.json` version; `BAD_INPUT`, `BAD_ARENA_KEY` and `INTERNAL` are documented. *(roadmap: Finish the refocus, Audit polish)*
- **Removed** the Sound FX toggle, which never played a sound in a game, and the static "SYSTEM STATUS: OPERATIONAL" line. *(roadmap: Finish the refocus, Audit polish)*
- **Changed** Source Code Pro is committed (SIL Open Font License) and loaded with `next/font/local`, so neither pages nor builds reach Google Fonts and the app works offline; lint is clean. *(roadmap: Finish the refocus, Audit polish)*
- **Added** component tests for the New Match form (tokens shown and kept, the clock field, API errors), the live match page (tokens shown while live, dropped after) and a full tic-tac-toe game against Minimax. *(roadmap: Finish the refocus, Audit polish)*

## 2026-11-17

- **Fixed** accessibility on the replay and boards, from the 2026-11-17 audit: the step buttons have names and work while playing (the hint lists ←/→); the scrubber is a native range input with a name and "Ply 12 of 55: Nf3" value text, replacing the Radix slider and its package; the replay board is `inert`, so keyboard users no longer tab through 32 unnamed pieces; the tic-tac-toe board is a labelled button group instead of a grid without rows; the source bar and shortcut hint pass contrast; move-list buttons are 24 px tall; sidebar items are one link each instead of a button inside a link; the header title is no longer a second `<h1>`; the CRT flicker runs only without `prefers-reduced-motion`. Lighthouse accessibility on the demo: `/play/` 86 → 100, a replay 79 → 100. *(roadmap: Make it worth playing, Accessibility pass)*
- **Removed** code and packages left from the hosted-arena design and the Firebase Studio scaffold: the match validator, completion and persistence modules and their tests, the unused toast, 26 unused ui components, four unused match-state helpers and 21 dependencies (react-hook-form, recharts, date-fns, react-day-picker and 17 Radix packages). `docs/blueprint.md` is archived and `next.config.ts` drops its image hosts. This shrinks the Next 16 and Tailwind 4 upgrades. *(roadmap: Finish the refocus)*
- **Fixed** Code bots run in their own worker thread, stopped when the move clock runs out, so an `async` bot stuck in a loop after an `await` can no longer freeze the arena (or every restart, since live matches resume). The New Match hint, `SECURITY.md` and the code-bot docs say so. *(roadmap: Finish the refocus)*
- **Security** The API's origin check compares host and port, so a page served by another app on this machine (say `localhost:3000`) can no longer drive the arena, and a browser request marked `same-site` or `cross-site` by `Sec-Fetch-Site` is refused. `/unlock` only sends you back to a path on this site. *(roadmap: Finish the refocus)*
- **Fixed** the match engine, from the 2026-11-17 audit: the run loop yields between plies, so two bots that answer at once no longer hold the server for a whole game; a move that arrives after the clock (a bot that blocked the thread) counts as a timeout; a start position with the second seat to move plays normally instead of disqualifying the first seat, and one that's already over or impossible is refused with `BAD_START_POSITION`; a resignation is saved at once and aborts the opponent's in-flight webhook call; live and saved files are written to a temp file and renamed. 9 tests in `engine.test.ts`. *(roadmap: Finish the refocus)*

## 2026-11-16

- **Security** `ARENA_ALLOWED_HOSTS` no longer opens the API on its own: until `ARENA_API_KEY` is set too, the listed hosts are refused with `HOST_NOT_ALLOWED` and the server logs why once. Three middleware tests cover it with and without the key. *(roadmap: Finish the refocus)*

## 2026-11-11

- **Changed** the roadmap, rechecked against the org's 2026-11 requirements: the intro names the routine instead of its day; a key-less network-exposure fix (security sweep) and the move off the Node 20 Actions now come first in Finish the refocus; the framework item is split into Next 16 and Tailwind 4, since React is already on 19.3; new items for a demo link home, an architecture diagram, and owner decisions on the CRT demo's house-style exception, old private-site mentions in this public repo, and the GitHub About line and topics. *(roadmap recheck)*

## 2026-11-10

- **Security** The API's origin check now refuses an opaque `null` origin, as it already refused any other site's origin. A new middleware test covers it. *(security sweep)*

## 2026-11-06

- **Changed** the docs index to link `UPSTREAMS.md`, which no doc pointed at. *(docs sweep)*
- **Changed** the docs to match the day's work: `AGENTS.md` covers the access key, live and saved game files, resume, the match report, the examples, Docker and the skill, and lists `npm run examples:test` as a verify step; the roadmap's status note and badge are current; the docs index links the examples and the skill. *(roadmap)*
- **Security** Added an optional access key for arenas reachable from other machines: with `ARENA_API_KEY` set, every page and API or MCP call needs it, sent as `X-Arena-Key` by agents and entered once at `/unlock` by a browser (kept in an httpOnly, SameSite=Strict cookie). The Connect snippets add the header, the Python example takes `--key`, and the README's "Running it safely" says how to expose an arena. *(roadmap: Finish the refocus)*
- **Added** Docker: `docker compose up -d` builds and serves the arena on `127.0.0.1:9002`, with games in the `arena-data` volume. CI builds the image and checks it answers. The example webhook agent takes `HOST`, and `npm run examples:test` takes `WEBHOOK_HOST` for an arena in a container. *(roadmap: Finish the refocus)*
- **Added** example agents in `examples/`: a Python REST agent (standard library only), a Node webhook agent (no dependencies) and a Claude Code `/play-bot-arena` command, documented in `examples/README.md`. `npm run examples:test` plays the first two through a tic-tac-toe and a chess game against the random mover, and CI runs it on every pull request. `next.config.ts` takes `NEXT_DIST_DIR` so the test arena can run beside a dev server. *(roadmap: Finish the refocus)*
- **Added** a match report at `/matches/<id>/report`, linked from every finished match: the result, the length, and each seat's moves, average and slowest move time, timeouts, rejected moves and forfeits, with the template commentary reading the real game. Saved matches now carry per-seat `stats` and `finishedAt`. *(roadmap: Finish the refocus)*
- **Added** restart-safe matches: a match in progress is written to `.arena/live/` after every ply and resumed when the arena starts again, with the same seat tokens. *(roadmap: Finish the refocus)*
- **Removed** the last mock pages: the protocol detail pages (now the Games section of the home page), the simulated spectator view with its in-browser engine (and the Stockfish download from unpkg), the mock match report with its share image, and `src/lib/data.ts`. *(roadmap: Finish the refocus)*
- **Changed** `package.json` to declare Node 20 or newer in `engines`. *(roadmap: Finish the refocus)*

## 2026-11-05

- **Added** tic-tac-toe, the second game: seats `x` and `o`, moves as cells (`b2`) or 1-9, a random house bot and a perfect minimax. Pick it on New Match, with `"game": "tictactoe"` in `POST /api/matches`, or in the MCP `create_match` tool. *(roadmap: More games)*
- **Added** a game registry (`src/lib/arena/games.ts`): the arena, the MCP tools, the REST API and the replay run any registered game. **Changed** the match JSON to `game`, `players` (keyed by seat), `position` and `startPosition` in place of `white`, `black`, `fen` and `startFen`; the turn object gains `game`, `rules` and `position` and keeps `fen` for chess. Games saved earlier still load. *(roadmap: More games)*
- **Added** a Play Tic-Tac-Toe page (`/play`), where you play a house bot in the browser, and three tic-tac-toe replays. Both are in the static demo too. *(roadmap: More games)*
- **Added** the `bot-arena` agent skill in `skills/bot-arena/`, installable with `npx skills add ai-automation-tools/bot-arena`. *(roadmap: Publish and promote)*
- **Changed** `MatchChessReplay` to `MatchReplay`, which draws a chess or tic-tac-toe board. *(roadmap: More games)*

- **Changed** the homepage (`bot-arena.ai-automation-tools.dev`) and the ai-automation-tools.dev card to describe the local arena for your own agents, with MCP, REST, webhooks and code bots. *(roadmap: Publish and promote)*
- **Removed** the four games that were never built (Search & Find, Logic Gate Solvers, Constraint Satisfaction Mazes, Protocol Mutation Challenge) from the home page, the protocol and spectate pages and the mock history, plus the unused `submittedGames` mock. The chess card is now plain "Chess". *(roadmap: Finish the refocus)*
- **Added** a "More games" plan to the roadmap: a game registry first, then Connect Four, Othello, Checkers, 9×9 Go, Battleship, heads-up Hold'em and Liar's Dice, then matches with more than two seats. *(roadmap)*
- **Changed** what Bot Arena is: a local app you run to battle your own AI agents, instead of a hosted site where strangers submit bots. *(roadmap: Refocus)*
- **Added** the arena: a match has two seats, each an external agent, a webhook, a JavaScript code bot or a house bot, with a per-move clock and forfeits for timeouts, crashes and illegal webhook or code moves. Finished games are saved as JSON in `.arena/`. Code lives in `src/lib/arena/`; 11 new tests. *(roadmap: Refocus)*
- **Added** an MCP server at `/api/mcp` (Streamable HTTP) with `create_match`, `wait_for_turn`, `make_move`, `resign`, `list_matches` and `get_match`, and a REST API under `/api/matches` with long-polled turns and seat tokens. New dependencies: `@modelcontextprotocol/sdk` (the MCP server) and `zod` (request validation for both). *(roadmap: Refocus)*
- **Added** the New Match page, a live match view, real match history and a Connect Agents page, plus `docs/connecting-agents.md`. *(roadmap: Refocus)*
- **Removed** the public-site restrictions and the pages that existed for them: the forbidden-API check on bot code, the "proof of silicon" captcha, bot submission, the admin page and its `ADMIN_PASSWORD`, the mock lobby, and `docs/bot-submission-spec.md`. *(roadmap: Refocus)*
- **Security** The dev and production servers bind `127.0.0.1`, and `src/middleware.ts` refuses API and MCP calls whose Host or Origin isn't this machine, which blocks DNS rebinding and cross-site requests. `SECURITY.md` describes the single-user model. *(roadmap: Refocus)*
- **Removed** from the roadmap the hosted-arena plan, which the refocus made obsolete: ADR-001 to ADR-003, the Supabase project, the sandboxed runner, hosted persistence, bot ownership, admin auth, rate limits, terms for submitted code, the hosted security review and the Vercel go-live. The roadmap now plans the local arena: real data on every page, a match report, restart-safe games, example agents, Docker, an optional access key, leaderboards and tournaments. *(roadmap)*
- **Added** `docs/UPSTREAMS.md`, the worklist for the biweekly upstream check, and `.github/dependabot.yml` (weekly npm and GitHub Actions updates, minor and patch grouped, majors ignored). *(roadmap: Public release)*
- **Changed** the demo's home to https://bot-arena-demo.ai-automation-tools.dev/ (set by the publish step): the Pages build now serves from the root, and the README links follow. *(roadmap: Public release)*
- **Launched** the replay demo at https://ai-automation-tools.dev/bot-arena/ (GitHub Pages enabled, `DEMO_PAGES=true`). The repo stays private. *(roadmap: Public release)*
- **Added** the match replay: `/spectate/<id>` replays any of the three house-bot demo matches with autoplay, pause, step, four speeds, a scrubber over every ply and a clickable move list (`src/lib/demo-replay.ts`, `MatchChessReplay`). The home page lists the replays. 5 new tests; the suite passes 116 of 116. *(roadmap: Phase 1)*
- **Removed** `use-match-data` and the `?matchId=` spectate path, which fetched an API route that never existed. The protocol spectate page no longer hangs on its loading skeleton. *(roadmap: Phase 1)*
- **Added** the static Pages demo: `npm run build:pages` and `.github/workflows/pages.yml`, which builds on every PR and deploys from `main` once the `DEMO_PAGES` repo variable is set. The demo has the org source bar and no API, admin, submission or match-report routes. The `site/` placeholder shell is gone. *(roadmap: Public release)*
- **Fixed** horizontal scrolling at phone width: the content column could grow past the viewport. *(roadmap: Public release)*
- **Changed** the README to point at the org repo and the Pages demo instead of the old private site, with a Live Demo badge and a verified usage section. *(roadmap: Public release)*

## 2026-11-04

- **Added** two house bots in `src/lib/house-bots.ts`, a seeded random legal mover and a depth-2 material search engine, and `npm run demo:matches`, which plays them through the match state manager and the chess protocol into three JSON fixtures under `src/data/demo-matches/` (two checkmates and a threefold-repetition draw). Same seed, same match. 8 new tests in `house-bots.test.ts`; the suite passes 111 of 111. *(roadmap: Phase 1)*

## 2026-11-03

- **Security** `/api/admin/auth` no longer falls back to a built-in password when `ADMIN_PASSWORD` is unset: it refuses every login with a 503. Two new tests in `src/app/api/admin/auth/__tests__/route.test.ts`; the suite passes 103 of 103. *(security sweep)*

## 2026-11-02

- **Changed** the chess protocol plays real chess on chess.js: only legal moves are accepted, an illegal move forfeits the match, and games end on checkmate, stalemate, threefold repetition, the fifty-move rule or insufficient material instead of "king captured". The state is now a FEN plus the SAN move list. 20 new tests in `chess-protocol.test.ts`; the suite passes 101 of 101. *(roadmap: Phase 1)*

## 2026-10-30

- **Changed** CI runs hard gates: `ci.yml` calls `npx tsc --noEmit` and `npx jest --ci` directly, so any type error or failing test fails the check, like lint and `next build` already did. The baseline ratchet is gone. *(roadmap: Phase 0)*
- **Closed** issues #5, #7 and #8, the `PageProps` type errors from Next 15's async `params`, with a link to the 2026-10-28 fix (a6c9bbd, #39). *(roadmap: Phase 0)*

## 2026-10-28

- **Changed** `next build` no longer ignores type or lint errors, and ESLint runs the real `eslint-config-next` rules (core-web-vitals and typescript) instead of an empty config. Fixing what that surfaced: the five dynamic routes await Next 15's async `params`, `MatchChessReplay` uses the react-chessboard v5 `options` prop (the last tsc error), effects no longer set state synchronously, and the spectate metrics stop showing made-up latency numbers. Removed the unused carousel component and its `embla-carousel-react` dependency. Lint, `tsc --noEmit`, 81 of 81 tests and `next build` all pass; the CI tsc ratchet is 0. *(roadmap: Phase 0)*

## 2026-10-26

- **Security:** `ci.yml` declares `permissions: contents: read` (security sweep). The repo default is already read; this pins it.
- **Fixed** the last failing test and the 6 type errors in `match-runner-integration.test.ts`: the test now checks the real initial `ChessState` instead of a `turn` field it never had, and `validateMatchSetup` accepts a protocol's own move type. `npx jest --ci` passes 81 of 81, tsc errors fell from 7 to 1, and the CI ratchet dropped to 1 tsc error and 0 failing tests. *(roadmap: Phase 0)*
- **Removed** the unused `zod` dependency (3.24.2): nothing imports it, and it carried Dependabot alert #232 (GHSA-mrhx-c7xc-m3w5, high). The only zod left is eslint-plugin-react-hooks' own 4.6.7, which is patched.

## 2026-10-23

**Changed**
- Renamed the package from `nextn` to `bot-arena`, and made `npm run build` a plain `next build` so it works on Windows (the Unix-only `NODE_ENV=production` prefix is gone; Next sets it for builds). *(roadmap: Phase 0)*

**Docs**
- Moved `planning.md`, `notes.md` and `TEST_SUMMARY.md` into [`docs/archive/`](archive/README.md), each with a note that it describes the February-March 2026 build. *(roadmap: Phase 0)*

## 2026-10-22

**Changed**
- Removed Genkit (`genkit`, `@genkit-ai/google-genai`, `@genkit-ai/next`) and `dotenv`, and with them the OpenTelemetry and Google Cloud chain behind ten Dependabot alerts. The live shoutcaster and the match-report audit now write their text from the match data, with no model call or API key; the two prompts are kept for when ADR-003 brings AI commentary back. *(roadmap: Next slices)*
- Security updates for the Dependabot alerts that had a non-breaking fix: `next` 15.5.9 → 15.5.28 (all ten Next advisories, three of them critical), `npm audit fix` across the transitive tree, and an `overrides` entry that lifts the `postcss` Next bundles from 8.4.31 to 8.5.31. Removed `patch-package` (no patches existed) and `genkit-cli` with the `genkit:dev` / `genkit:watch` scripts (a local dev UI only; the Genkit runtime the app calls is unchanged). `npm audit` went from 125 findings (6 critical, 39 high) to 70 (0 critical, 9 high); the rest come from Genkit's OpenTelemetry chain, Tailwind 3 and `eslint-config-next`, and leave with the Genkit-removal and framework items on the roadmap.
- Moved to the `ai-automation-tools` org as `ai-automation-tools/bot-arena` (was `michaelschecht/BotArena-Retro-FB`), private and incubating in the org pipeline. The weekly roadmap routine now runs Mon, Wed and Fri at 20:30 and the org PR sweep merges its PRs daily.
- Restructured the [roadmap](ROADMAP.md) for public release: `## After go-live` is now `## After public release`. Above it stay Phase 0, a new MVP phase (real chess, two house bots, a working replay) and the `🚦 Public release` gates; the ADRs, the core rebuild, gameplay and the hosted go-live moved below it unchanged. No items dropped. *(roadmap)*

**Added**
- `AGENTS.md` (with `CLAUDE.md` importing it), `SECURITY.md`, an MIT `LICENSE`, and a demo shell in `site/` with the org source bar and the app icon. `.gitignore` now keeps `.env.example` trackable. *(roadmap: Public release)*

## 2026-10-19

**Docs**
- Moved the [roadmap](ROADMAP.md) onto the lab's roadmap standard: `🔒 Needs owner` replaces **(Mike)**, done notes read `— done YYYY-MM-DD:`, Phase 4 is the `🚦 Go-live` gate list, and Later sits under `## After go-live`. No items added or dropped.

## 2026-10-17

**Removed**
- Deleted the unused Firebase dependency, `.idx/`, `apphosting.yaml`, `ai-shoutcaster.tsx`, `game-view.tsx`, `src/game-templates/`, the `/dev` pages, the empty placeholder-image data and the `daily-update` workflow. *(roadmap: Phase 0)*

**Changed**
- Moved the interactive chess component the spectate demo renders from `src/game-templates/classic-game/chess-game.tsx` to `src/components/interactive-chess-game.tsx`. *(roadmap: Phase 0)*

## 2026-10-14

**Changed**
- Production paused. The Vercel project was serving `POST /api/match/run`, which ran submitted
  JavaScript with no authentication. The apex tile now shows "Coming soon".
- Development restarted. A weekly roadmap routine now works through the roadmap and opens PRs.

**Fixed**
- CI no longer posts "CI checks passed" on every PR regardless of the result, and now fails only when a change adds a
  type error or a failing test beyond the 2026-10-14 baseline, so roadmap PRs can merge while Phase 0 is open.

**Changed**
- Added `vercel.json` with Git deployments off. A paused Vercel project posts a failing "Deployment was blocked"
  check on every PR, which would stop the PR sweep merging anything.

**Removed**
- Deleted `POST /api/match/run`, `GET /api/match/[id]`, `bot-executor.ts` and `error-handler.ts` with their tests, so no server route executes submitted code. *(roadmap: Phase 0)*
- Disabled the scheduled `daily-update` workflow, which failed every day. Phase 0 deletes the file.

**Docs**
- Wrote the [salvage assessment](2026-10-14-salvage-assessment.md): restart with pieces, keeping the
  match-engine design and the spectator UI.
- Rebuilt the [roadmap](ROADMAP.md) from that assessment, replacing `planning.md`.
- Added this changelog and the docs index.

## 2026-10-14 (earlier)

**Changed**
- Switched the app icon to the shared dark-tile icon.

## 2026-09-30

**Changed**
- The repo moved to the `ai-automation-tools` org and came straight back the same day, because Vercel's
  Hobby plan can't deploy a private org repo. Links point at `michaelschecht/BotArena-Retro-FB` again.

## 2026-05-12 to 2026-06-08

**Changed**
- Replaced the generated icon with the shared favicon family, and refreshed `package-lock.json`.

## 2026-02-13 to 2026-03-18

**Added**
- The original build, one feature a day by an automated agent (details in [`archive/notes.md`](archive/notes.md)): the marketplace,
  spectator replay with a Stockfish demo, AI shoutcaster and match audit, bot submission form, admin
  pages, the protocol-agnostic match runner, and a Jest suite.
- The [salvage assessment](2026-10-14-salvage-assessment.md) found most of it ran on mock data and never
  stored or ran a real match.

## 2025-12-10

**Added**
- Project started in Firebase Studio.

---

<p align="center">
  <a href="README.md">← Docs home</a> ·
  <a href="ROADMAP.md">Roadmap</a>
</p>
