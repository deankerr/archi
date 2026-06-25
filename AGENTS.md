# archi

Typescript project architecture explorer and visualizer.

- Use `bun run check` to type check, lint, auto-fix, and format the entire project in <1 sec with `oxlint`, `oxlint-tsgolint`, and `oxfmt`.

## Project structure

- `index.ts` Entrypoint
- `cli.ts` Orchestration using `commander`
- `extract.ts` Build a rich, renderer-agnostic representation of the target project structure using `ts-morph`.
- `cyto/` HTML graph visualizaion using `cytoscape`, `dagre`

## CLI

`archi /path/to/project [--type {cyto|json}] [--output /path/to/output]`

- Project path should contain `tsconfig.json`
- `json`: pretty-printed raw extraction data
- `cyto` (default): consumes extractions data to produce a single HTML page as output
- output to `./output/` by default

## Extraction

- Use ts-morph Project, add source files from the tsconfig
- Skip node_modules, .d.ts files, and \*.test.ts files
- For classes, list only public (or no modifier) method names, not private/protected
- Re-exports must maintain awareness of the re-export's source file.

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
