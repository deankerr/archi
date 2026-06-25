# archi

A TypeScript project architecture explorer. Point it at a `tsconfig.json` and
it extracts the project's structure with the TypeScript compiler API, then
renders it as an interactive dependency graph in a single HTML file — or as raw
JSON.

## Why

Getting a bird's-eye view of an unfamiliar TypeScript codebase — what exports
what, how modules connect, which classes expose which methods — usually means
reading files one by one or leaning on IDE features that only show one hop at a
time. archi produces a whole-project map from the type-checked source: a
shareable graph with no server, or structured JSON to feed something else.

## Usage

```bash
bun run src/index.ts <project-path> [--type cyto|json] [--output <path>] [--tsconfig <path>]
```

- `<project-path>` — the project to analyze; expects a `tsconfig.json` at its
  root (override with `--tsconfig`).
- `--type cyto` (default) — a self-contained HTML graph, written to
  `./output/<name>-cyto.html`.
- `--type json` — the raw extraction data, pretty-printed, to
  `./output/<name>.json`.
- `--output` — override the output path.

`bun run check` type-checks, lints, auto-fixes, and formats via the OXC
toolchain (`oxlint` + `oxfmt`).

## How it's built

Two stages, deliberately decoupled — extraction is renderer-agnostic, so the
graph is just one of several things the data could drive.

- **`extract.ts`** — loads the project through `ts-morph` (the TypeScript
  compiler API) and walks each source file for its exports (with kind, type-only
  flag, and — for classes — public method names, `extends`, and `implements`),
  its imports, and its re-exports. Module specifiers are categorized as builtin,
  external, or internal, and internal ones are resolved back to a concrete file.
  The result is a flat record of files plus derived directories and the external
  dependency set. Skips `node_modules`, `.d.ts`, and test files.
- **`cyto/`** — turns that extraction into Cytoscape elements and inlines them
  into an HTML template. The output is one file: the data is embedded as JSON and
  Cytoscape, dagre, and cytoscape-dagre load from unpkg, with dagre handling
  layout. No build step, no server.

## Status

Early exploration, and dormant — the extraction pipeline works; the
visualization layout is still rough. Built with Bun and the OXC toolchain.
