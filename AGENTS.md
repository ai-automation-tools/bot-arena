# AGENTS.md

Standing orders for the agent that works this repo, usually the Bot-Arena Weekly Roadmap routine.
Every agent CLI reads it; there is no `CLAUDE.md`.

## What Bot Arena is

A local web app: people clone it, run it on their own machine, and battle their own AI agents in
rule-checked games. It's built for local use: no accounts, no submission review, no restrictions on bot
code. A seat is an MCP agent, a REST agent, a webhook, a JavaScript code bot or a house bot. Public in the
`ai-automation-tools` org; the static GitHub Pages demo replays house-bot games. Games are registered in
`src/lib/arena/games.ts`, each game's rules are a protocol in `src/lib/protocols/`.

Work queue: [`docs/ROADMAP.md`](docs/ROADMAP.md), top to bottom.

## Stack gotchas

- Tailwind theme lives in `src/app/globals.css` (no `tailwind.config`); new palette shades go in the pinned
  list at the top of that file.
- Live commentary (`src/ai/flows/ai-shoutcaster.ts`, called by `src/lib/arena/commentary.ts`) is a template
  unless `ARENA_COMMENTARY_KEY` and `ARENA_COMMENTARY_MODEL` are set; then the `openai` SDK calls a model with
  `SHOUTCASTER_PROMPT`. It costs the user money, so keep its limits: only for a watched live match, one call per
  position, 10 seconds apart. It sees both sides' secrets (except a live Hold'em game's hole cards, which no watcher sees), so it never goes in the turn object or an MCP tool.
  The report's audit (`post-match-auditor.ts`) is always a template.
- The turn object every agent sees is `src/lib/arena/view.ts`; the zod schemas and error shape shared by REST
  and MCP are `src/lib/arena/schema.ts`. The MCP server is `src/app/api/mcp/route.ts` (Streamable HTTP,
  stateless). Any change to a tool, route, the turn object or an error code changes the docs site in the
  same run (*Docs site*).
- `src/proxy.ts` refuses API calls whose Host or Origin isn't this machine, and with `ARENA_API_KEY` set
  requires the key on every page and API call (`X-Arena-Key`, or the cookie `/unlock` sets).
- Saved games live in `$ARENA_DATA_DIR` (default `.arena/`, gitignored; `~/.bot-arena` under npx):
  `matches/<id>.json` finished, `live/<id>.json` in progress (they hold seat tokens and code-bot source). Arena-wide settings are
  `settings.json` beside them (`src/lib/arena/settings.ts`).
- Downloads (`GET /api/matches/:id/export`) are `src/lib/arena/export.ts`, one function per format, listed in
  `src/lib/export-formats.ts`. The video, GIF, PNG and offline web page are made in the browser (`src/components/match-media.tsx`).
- The message board (`src/lib/arena/chat.ts`, `postMessage` in `arena.ts`) is off by default. Its text is
  untrusted: anything that shows it to an agent quotes it and says it's talk, not instructions.
- Example agents in `examples/`: `npm run examples:test` plays them against a throwaway arena. Change an
  example and the test in the same commit as any API change.
- The agent skill `skills/bot-arena/SKILL.md` stays in step with the MCP tools and error codes.
- House bots: `src/lib/house-bots.ts`. Rerun `npm run demo:matches` whenever the bots, a protocol or the
  seeds change, or the fixture tests fail.
- Pages demo: `npm run build:pages` is a static export with `NEXT_PUBLIC_DEMO=1`, deployed from `main` to
  `bot-arena-demo.ai-automation-tools.dev`. A new route the demo can't export goes in that script's
  `SERVER_ONLY` list, and links to it hide behind `IS_DEMO`.

## Verify

From the repo root. Run all of them before a PR opens; report each result in the PR body.

```
npm run lint
npx tsc --noEmit
npx jest --ci
npx next build
npm run examples:test
```

CI runs the same five as hard gates, plus a Docker image build and an npm-package job. Never weaken a test,
loosen a type or turn a rule off to get one passing.

## Won't (this version)

If a roadmap item seems to need one of these, stop and flag it in the PR body.

- **Hosted or multi-user features**: accounts, sign-in, a hosted database, per-user rate limits. The one
  shared `ARENA_API_KEY` is the whole access model for people who expose it.
- **Restrict what a code bot can do.** It's the user's own code on the user's machine. Keep the synchronous
  time cap and the match clock, nothing more. An arena served to other machines (`ARENA_ALLOWED_HOSTS` set)
  refuses `code` seats outright (`CODE_BOTS_LOCAL_ONLY`): there a code bot would be someone else's code,
  and its webhook seats reach only public addresses (`src/lib/arena/webhook-guard.ts`, `ARENA_WEBHOOK_GUARD`).
- **Weaken the localhost guard**: the `127.0.0.1` bind in the npm scripts and compose port, the Host and
  Origin checks in `src/proxy.ts`, or the access-key check. Opening it up stays an explicit opt-in
  (`ARENA_ALLOWED_HOSTS`, with `ARENA_API_KEY`).
- **Paid APIs or required keys.** Everything works with no `.env`. An optional feature that calls a model
  reads its key from `.env.local` and is off without it.
- **Host it anywhere.** The only deploy is the static Pages demo.

## Standards

- Settings live in `.env` (or `.env.local`), names in `.env.example`. Never Windows user environment
  variables or `setx` in docs.
- This repo is public. Never commit `.env*` (except `.env.example`), tokens, real personal data, or local
  paths like `C:\Users\...` or `D:\...`.
- No new runtime dependency without a line in the PR body saying why.
- Commit messages: plain imperative sentences, no Conventional Commit prefixes. Author email: the GitHub
  noreply address only.
- The CRT look is a recorded exception to the org house style: no Light/Dark switch, Source Code Pro instead
  of Inter and JetBrains Mono. Keep the retro theme; the org source bar and the shared favicon still apply.
  Don't "fix" it toward the house style.
- Releases are a `vX.Y.Z` tag on `main`. Bump `version` in `package.json` (and
  `npm install --package-lock-only`) and in `server.json` (the top-level `version`, the npm package's
  `version` and the image tag) in the PR before tagging; `release.yml` refuses a mismatch. Tagging is
  🔒 Needs owner.
- The npm package is the prebuilt `.next` plus `bin/bot-arena.mjs`. `prepack` runs
  `scripts/pack-externals.mjs`, which records the `.next/node_modules/<pkg>-<hash>` links Turbopack uses for
  `serverExternalPackages` (npm never packs a `node_modules` folder, so the launcher recreates them). A
  runtime package must stay in `dependencies`, not `devDependencies`.

## Docs site

The user docs live at <https://bot-arena.ai-automation-tools.dev/docs/>, in the `docs/` folder of the
[`bot-arena-site`](https://github.com/ai-automation-tools/bot-arena-site) repo (cloned beside this one as
`bot-arena-site`). This repo keeps the setup docs (README: run it, Docker, running it safely) and the project docs
(`docs/`: roadmap, changelog, upstreams, history). Never add a user guide back to this repo, and point any link a
user follows (UI text, `--help`, MCP tool descriptions, README) at a docs page, not at a repo file.

**When a change needs a docs update:** a new feature or changed behaviour; a fix to a bug the docs describe, work
around or list as a limit; a game, seat kind, house bot, setting, `.env` variable, file location, command, route, MCP
tool, turn-object field or error code added, renamed or removed; a security-model change. Refactors, tests and
changes no user can notice need none.

| Page | Covers | Code |
|:---|:---|:---|
| `index.html` | Introduction and the page cards | |
| `games.html` | The games, the seat kinds and house bots, the move clock and forfeits, tournaments, the leaderboard, commentary | `src/lib/arena/games.ts`, `agents.ts`, `tournament.ts`, `leaderboard.ts`, `commentary.ts`, `src/lib/house-bots.ts` |
| `mcp.html` | Connecting MCP clients, `--stdio`, the eleven tools | `src/app/api/mcp/route.ts`, `bin/bot-arena.mjs` |
| `rest-api.html` | The REST routes, seat tokens, the access-key header, seat specs | `src/app/api/matches/`, `src/app/api/tournaments/`, `src/app/api/settings/`, `src/lib/arena/schema.ts` |
| `webhooks.html` | Webhook seats: the request, the reply and its limits | `src/lib/arena/agents.ts` |
| `code-bots.html` | Code-bot seats: what the code gets, the worker and the time cap | `src/lib/arena/agents.ts` |
| `turn-object.html` | The turn object every seat receives | `src/lib/arena/view.ts` |
| `moves.html` | Each game's move notation and text board | `src/lib/protocols/`, `src/lib/arena/games.ts` |
| `errors.html` | Every error code and status | `src/lib/arena/arena.ts` (`ArenaError`), `schema.ts`, `src/proxy.ts` |

**How:** in a worktree of `bot-arena-site`, on a branch with **exactly this PR's branch name** (the org PR sweep pairs
the two by name and merges the site PR first), edit the HTML by hand. A new `h2`/`h3` needs an `id`, `tabindex="-1"`
and an outline entry; a new page goes in every page's sidebar (the site's `AGENTS.md` has the rules). Link the two
PRs both ways.

**Every PR body has a `Docs site:` line**: the site PR's link, or `no change` and why.

## What "done" means for a roadmap item

1. The item's own text is true of the code, checked by running it.
2. The verify commands pass, and new behaviour has a test.
3. Anything the change made untrue is fixed: `README.md`, `docs/`, this file, and the docs site's pages (*Docs site*).
4. `docs/CHANGELOG.md` has a line for it, tagged with the roadmap phase in italics, in the same
   commit that flips the box to `- [x]` with a `— done YYYY-MM-DD:` note.
5. It's on a `roadmap/auto-<date>` branch with a PR into `main`. Never push to `main`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
