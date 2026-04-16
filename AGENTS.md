# archi

Typescript project module and architecture explorer, using `ts-morph`.

- Organse the project neatly into modules, allowing for different visualizations to be added over time.
- `src/index.ts` should export the `commander` CLI surface only.

## Project structure

- Keep extraction renderer-agnostic. `src/extract.ts` should only know how to produce the base project data.
- Each output type or visualization lives in its own top-level directory under `src/`, using the output name directly.
- The Cytoscape-based HTML renderer lives in `src/cyto/`.
- `json` output should emit the exact typed data structure passed to `cyto`, pretty-printed.
- Keep the CLI in `src/cli.ts`, delegating to output modules instead of embedding renderer logic there.

## Commands

- Use `bun run check` to type check, lint, auto-fix, and format the entire project in <1 sec with `oxlint`, `oxlint-tsgolint`, and `oxfmt`.

## Extraction

- Use ts-morph Project, add source files from the tsconfig
- Skip node_modules, .d.ts files, and \*.test.ts files
- For class declarations that extend EventEmitter<X>, extract the type argument X as "eventMap"
- For classes, list only public (or no modifier) method names, not private/protected
- Imports: resolve "from" as written in source (do not resolve to absolute path)
- If a file has no exports and no imports, still include it
- Output paths relative to the project root (the directory containing tsconfig.json)
- The output should be valid pretty-printed JSON

## Bun

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.
- Use where required: `Bun.Archive`, `Bun.color`, `Bun.Glob`, `Bun.hash`, `Bun.JSONL`, `Bun.JSON5`, `Bun.Markdown`, `bun:sqlite`, `Bun.TOML`, `Bun.sleep`, `Bun.randomUUIDv7`, `Bun.deepEquals`, `Bun.gzipSync`, `Bun.gunzipSync`, `Bun.YAML`, `Bun.server`, `Bun.escapeHTML`

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
