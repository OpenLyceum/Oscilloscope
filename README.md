# Oscilloscope

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

**[Launch the simulation](https://openlyceum.github.io/Oscilloscope/)**

A single-screen [SceneryStack](https://scenerystack.org/) simulation of a bench oscilloscope.
Feed it a synthetic signal from the built-in **function generator** or **live microphone audio**,
and watch the waveform sweep across a phosphor-green CRT graticule. Built with Vite 8,
TypeScript 7, and Biome 2.

## Features

- **CRT display** — 10 × 8 graticule, dual-channel traces, CRT intensity / focus / beam find,
  optional persistence afterglow
- **Function generator** — sine / square / triangle / sawtooth / pulse / noise with amplitude,
  DC offset, duty cycle, and OUT B phase; patched to CH1/CH2 over BNC cables
- **Microphone source** — live audio via the Web Audio API (graceful fallback when unavailable
  or permission is denied)
- **Vertical** — CH1 / CH2 volts/div, position, AC-DC-GND coupling, invert, probe ×1/×10, on/off,
  plus CH1±CH2 math
- **Horizontal** — time/div, position, ×10 magnify, delayed sweep (off / intensified / delayed),
  Y-T / X-Y / FFT display modes
- **Trigger** — source CH1/CH2/LINE/EXT, level (draggable marker), slope, auto/normal/single,
  holdoff; Run/Stop, Single, Autoset
- **Measurements** — live freq / period / Vpp / Vrms / Vmax / Vmin / duty / rise / fall / mean /
  phase, plus draggable Δt / 1÷Δt / ΔV cursors (toggle in Preferences → Simulation)
- **Lab & export** — guided lab presets, CSV / PNG export
- Full Interactive Description accessibility (screen summary, live details, PDOM order, keyboard help)
- English, Spanish, and French localization via `StringManager`
- Default and projector color profiles
- Progressive Web App (installable, offline-capable)

## Quick Start

Requires **Node 26+** (run `nvm alias default 26` to select it locally). npm warns on
older Node, where scripts may fail. In Claude Code cloud sessions, `.claude/hooks/session-start.sh`
installs Node 26 and dependencies automatically.

```bash
npm install
npm run icons    # generate PNG icons from public/icons/icon.svg
npm start        # dev server → http://localhost:5173
```

> The microphone source requires a browser that grants microphone permission over a secure
> (HTTPS or localhost) origin. Without it, the audio trace is a flat line and the status line
> explains why.

## Scripts

| Command | Description |
|---|---|
| `npm start` / `npm run dev` | Start Vite dev server |
| `npm run build` | Type-check + production build → `dist/` |
| `npm run build:single` | Type-check + self-contained single-file HTML build |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run Vitest unit tests (includes memory-leak suite) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:fuzz` | Playwright fuzz smoke: pointer (`?fuzz`) + keyboard (`?fuzzBoard`), with `?ea`, 30s each |
| `npm run test:fuzz -- 90` | Same fuzz for 90 seconds (`--duration 90` or `FUZZ_DURATION=90` also work) |
| `npm run test:fuzz:quick` | Shorter fuzz smoke (10s) |
| `npm run test:fuzz:long` | Longer fuzz smoke (300s) |
| `npm run test:soak` | By-hand leak soaks: headless, then browser |
| `npm run test:soak:headless` | Headless soak only (`tests/soak/headless.soak.ts`) |
| `npm run test:soak:browser` | Browser soak only (`tests/soak/browser.spec.ts`) |
| `npm run test:architecture` | Node tests of the dependency-cruiser and Biome plugin rules |
| `npm run check` | TypeScript type check (sources, scripts and tests) |
| `npm run watch` | TypeScript type check in watch mode |
| `npm run lint` | Biome check (warnings fail too) |
| `npm run check:unused` / `npm run knip` | Report unused files, exports, and dependencies (also a required CI step) |
| `npm run check:architecture` | dependency-cruiser layer and cycle rules on `src/` (also in pre-push, release and CI) |
| `npm run format` | Auto-format all files |
| `npm run fix` | Lint + auto-fix |
| `npm run icons` | Regenerate PNG icons from `public/icons/icon.svg` |
| `npm run release` | `check && lint && check:architecture && build && test`, then version patch + push tags |
| `npm run clean` | Remove `dist/` |

New sims start at `version: "0.0.0"` in `package.json`. Bump only when cutting a release (for example `npm version patch` and a matching git tag). Keep `name` in kebab-case; it is separate from the SceneryStack sim identifier in `src/init.ts`, which reads its `version` from `package.json`.

## Tech Stack

| Tool | Version | Purpose |
|---|---|---|
| [SceneryStack](https://scenerystack.org/) | ^3.0.0 | Simulation framework |
| [Vite](https://vitejs.dev/) | ^8 | Build tool + dev server |
| [TypeScript](https://www.typescriptlang.org/) | ^7 | Type-safe JavaScript |
| [Biome](https://biomejs.dev/) | ^2.5 | Linting + formatting |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) | ^2 | PWA + service worker |

## License

GNU Affero General Public License v3.0 or later — see [OpenLyceum org license](https://github.com/OpenLyceum/.github/blob/main/LICENSE).

## Contributing

See [OpenLyceum contributing guidelines](https://github.com/OpenLyceum/.github/blob/main/CONTRIBUTING.md).
Report bugs via GitHub Issues; use org issue templates.
