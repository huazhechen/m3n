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
- After verification and committing each completed change, automatically rebuild the Code Shell hosted site at `/score/` for user review. Follow `docs/HOSTING.md`; use `VITE_BASE_URL=/score/ VITE_SUBMIT_MODE=remote npm run build`.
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

## Concurrent Verification

- Run independent build and verification tasks concurrently. Keep package builds, score artifact generation, and site publication ordered when they write to shared paths.
- Use isolated output directories and distinct preview ports for concurrent browser or web build runs. Publish to a given hosted output directory from one build at a time.
