# Working in this repository

A Dota 2 pick/ban assistant: a static React + Vite site that ranks heroes from
data files committed under `public/data/`.
[README.md](README.md) is the overview and `docs/` has the detail.

## Commands

```bash
npm install
npm run dev             # http://localhost:5180
npm test                # scripts/ and src/lib/ under node --test
npm run build           # typecheck + production bundle into dist/
npm run voice           # http://localhost:5190, the picker with voice; needs llama.cpp, see docs/voice.md
npm run refresh         # recollect every data set, then the README blocks
npm run calibrate -- --dry-run   # fit and report the win-chance model without writing (refresh -- --steps=calibrate writes it)
npm run readme          # the README blocks alone, from public/data/ and the project links
npm run readme:images   # re-render docs/assets/banner.jpg and screenshot.jpg
```

## Data

- Data changes go through `npm run refresh` and nothing else. The procedure,
  written for agents, is [`.claude/skills/refresh-data/SKILL.md`](.claude/skills/refresh-data/SKILL.md);
  the same routine for people is
  [docs/refreshing-data.md](docs/refreshing-data.md#the-routine).
- The STRATZ token never appears in output, files, arguments or environment
  variables you set. The collectors read it from the macOS Keychain; check it
  exists with `security find-generic-password -s stratz-api-token >/dev/null`.
- A Cloudflare check on Dotabuff is for the user to clear. Do not work around
  it, and do not collect Dotabuff through a browser extension.
- Nothing from dota2protracker.com: its terms forbid scraping and using its
  data in apps.
- The README blocks between `<!-- badges:start … -->` and
  `<!-- data:start … -->` and their `:end` markers are written by
  `npm run readme`; change `scripts/readme-status.mjs`, not the blocks.
  `scripts/readme-sync.test.mjs` fails `npm test`, and with it the deploy,
  whenever they no longer match `public/data/` or the project links.
  The badges carry the data patch and the update date; keep hero counts,
  sample sizes and other snapshot figures out of the README.

## Code

- Every URL in the build is relative (`base: "./"` in `vite.config.ts`): the
  site is served from a sub-path on GitHub Pages. Build asset URLs on
  `import.meta.env.BASE_URL`, never on `/`.
- Electron is a devDependency for two scripts, never for the site: the Dotabuff
  scraper's browser route (`scripts/scrape-electron.mjs`, which gets past
  Cloudflare where plain Node gets a 403) and `npm run readme:images`.
- Voice exists only in the build `npm run voice` makes (`--mode voice`). The
  published site shows its button disabled and says why.
- `localStorage` keys start with `dotabuff-picker.` — every project site under
  one `github.io` account shares an origin.
- Pure logic sits in modules with a test file beside them (`scripts/parse.mjs`,
  `scripts/*-math.mjs`, `scripts/readme-status.mjs`, `src/lib/*.ts`); network
  and file access stay in the scripts that call them.
- `src/lib/*.test.ts` runs straight off the TypeScript: Node strips the types
  and `scripts/ts-resolve.mjs` resolves the extensionless imports.
- Every control in `src/styles.css` is one of: `.btn` for an action
  (`.btn-primary` for the one the top bar leads with, `.btn-alert` when it has
  found something, `.btn-danger` for Reset, `.btn-small` inside a panel,
  `.btn-icon` for a glyph alone such as the theme toggle),
  `.seg` + `.seg-btn` for a choice between a few options, `.pos-chip` when the
  options are positions, `.link-btn` for a quiet inline action, and `.tag` for
  status, which is never clickable. An open panel or pressed toggle shows
  through `aria-expanded` / `aria-pressed`, not a reworded label. Colours,
  radii and fills come from the `:root` tokens, and `:root[data-theme="light"]`
  redefines every colour token for the light theme, so a new colour is a new
  token in both blocks. The wide panels share `.sheet`.

## Licensing

The code is MIT ([LICENSE](LICENSE)). The data in `public/data/`, the fixtures
in `scripts/fixtures/` and the hero portraits are not the project's to license;
[NOTICE.md](NOTICE.md) says who owns each. A new data source or asset gets a
row there before it is committed.

## Publishing

A push to `main` deploys the site (`.github/workflows/pages.yml`). Push only when
the user asks.
