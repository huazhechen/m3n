# Agent Instructions

## Documentation First

- For every documentation-related question or task, search and read `docs/` first. This includes API behavior, syntax, specifications, architecture, formats, and implementation guidance.
- Treat the material in `docs/` as the project's primary offline documentation source. Do not use web search before checking it.
- Use targeted local search (for example, `rg <term> docs`) and read the surrounding section rather than relying only on a matching line.
- Access the network only when the required information is demonstrably absent or outdated in `docs/`, or when the task explicitly asks to refresh or verify the upstream documentation.

## Compatibility Scope

- Preserve browser and platform compatibility, including native API fallbacks.
- Cleanup targets obsolete project APIs, data formats, migration paths, and experiments; it does not narrow supported browsers.

## Completion Workflow

- When a task is complete and verification is finished, create a Git commit immediately. Do not wait for a separate request to commit.
- After verification and committing each completed change, automatically rebuild the Code Shell hosted site at `/score/` for user review. Follow `docs/HOSTING.md`; use `M3N_MEMORY_LIMIT_MB=1800 python3 tools/run-low-memory.py env VITE_BASE_URL=/score/ VITE_SUBMIT_MODE=remote npm run build`, serially with other heavy jobs.
- Do not start a development server for the user unless the user explicitly asks for one.

## Functional Tests

- Use small, synthetic scores to test notation, playback, formatting, layout, and rendering behavior. Do not import actual songs or freeze their pitches, lyrics, measure counts, or content hashes in functional tests.
- Keep musical content edits independent of feature regression tests. Catalog/resource integration checks may inspect shipped files for consistency; manual score review and visual audits remain separate from functional tests.

## Shared Layout Architecture

- Numbered and staff notation must share width selection, line breaking, page-constrained cost solving, refinement/fallback orchestration, and scoring algorithms. Implement algorithmic optimizations once in the shared layer and verify both notations.
- Notation adapters provide musical spacing rules, safe geometry bounds, exact row geometry, and ending-width context. Rendering differences do not justify duplicating search or pagination-cost algorithms.
- Preserve exact geometry and complete search semantics when optimizing performance; do not replace curves with approximations or introduce lossy pruning without explicit user authorization.

## Hosted Build Output

- This workspace is served by Code Shell from `dist/` at `/score/`. Read `docs/HOSTING.md` before building. Use `VITE_BASE_URL=/score/ npm run build`, or an isolated output directory for build checks; never overwrite the hosted `dist/` with the default root-path build.

## Score Artifacts

- After editing a score or engraving dependencies, run `npm run prepare:scores` before committing. It updates score digests, three scoped shared Chinese TTFs and common Latin/music fonts and staff glyph metrics; see `docs/SCORE_ARTIFACTS.md`.
- Keep `.githooks/pre-commit` enabled (`npm run prepare` installs it). Stage complete score and engraving inputs before committing; do not bypass a failed generation hook.
- CI uses `npm run check:score-artifacts` to reject stale generated results.

## Memory Limit

- All project build, generation, test, and browser processes together must stay below 3 GB of memory.
- Run memory-intensive verification jobs serially (font generation, full tests, browser audits, and verification builds). Hosted builds and deployment may overlap verification when aggregate memory remains below 3 GB; use `python3 tools/run-low-memory.py --hosted-build <command>` to retain the aggregate memory watchdog. Never publish two builds to the same output directory concurrently.
- Use one test worker and bounded Node heaps for verification. Monitor aggregate process memory and stop work before the limit is reached.
