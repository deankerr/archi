import { builtinModules } from 'node:module'

import type { ExtractOutput } from './extract'

const BUILTIN_MODULE_NAMES = [...new Set(builtinModules)].toSorted((left, right) =>
  left.localeCompare(right),
)

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

export function generateHtml(output: ExtractOutput, projectName: string): string {
  const embeddedOutput = serializeForInlineScript(output)
  const embeddedProjectName = serializeForInlineScript(projectName)
  const embeddedBuiltinModules = serializeForInlineScript(BUILTIN_MODULE_NAMES)

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${projectName} dependency graph</title>
    <style>
      :root {
        color-scheme: dark;
        --background: #0d1117;
        --panel: rgba(13, 17, 23, 0.88);
        --panel-border: #30363d;
        --muted: #8b949e;
        --text: #e6edf3;
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: var(--background);
        color: var(--text);
        font-family:
          ui-sans-serif,
          system-ui,
          -apple-system,
          BlinkMacSystemFont,
          "Segoe UI",
          sans-serif;
      }

      #app {
        position: relative;
        width: 100%;
        height: 100%;
      }

      #chrome {
        position: absolute;
        top: 16px;
        left: 16px;
        z-index: 10;
        padding: 10px 12px;
        border: 1px solid var(--panel-border);
        border-radius: 10px;
        background: var(--panel);
        backdrop-filter: blur(8px);
        box-shadow: 0 10px 30px rgba(1, 4, 9, 0.28);
      }

      #title {
        font-size: 14px;
        font-weight: 600;
        line-height: 1.2;
        color: var(--text);
      }

      #meta {
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.2;
        color: var(--muted);
      }

      #cy {
        width: 100%;
        height: 100%;
      }
    </style>
  </head>
  <body>
    <div id="app">
      <div id="chrome">
        <div id="title"></div>
        <div id="meta"></div>
      </div>
      <div id="cy"></div>
    </div>

    <script src="https://unpkg.com/cytoscape@3.31.0/dist/cytoscape.min.js"></script>
    <script src="https://unpkg.com/dagre@0.8.5/dist/dagre.min.js"></script>
    <script src="https://unpkg.com/cytoscape-dagre@2.5.0/cytoscape-dagre.js"></script>
    <script>
      const extractOutput = ${embeddedOutput};
      const projectName = ${embeddedProjectName};
      const builtinModuleNames = ${embeddedBuiltinModules};

      const fileEntries = Object.entries(extractOutput.files).sort(([left], [right]) =>
        left.localeCompare(right),
      );
      const builtinModuleSet = new Set(
        builtinModuleNames.map((name) => (name.startsWith('node:') ? name.slice(5) : name)),
      );

      function normalizePosixPath(input) {
        const isAbsolute = input.startsWith('/');
        const parts = [];

        for (const rawPart of input.split('/')) {
          if (rawPart === '' || rawPart === '.') {
            continue;
          }

          if (rawPart === '..') {
            const lastPart = parts[parts.length - 1];
            if (lastPart !== undefined && lastPart !== '..') {
              parts.pop();
            } else if (!isAbsolute) {
              parts.push('..');
            }
            continue;
          }

          parts.push(rawPart);
        }

        if (parts.length === 0) {
          return isAbsolute ? '/' : '.';
        }

        return \`\${isAbsolute ? '/' : ''}\${parts.join('/')}\`;
      }

      function posixDirname(filePath) {
        const normalized = normalizePosixPath(filePath);
        if (normalized === '.' || normalized === '/') {
          return '.';
        }

        const parts = normalized.split('/');
        parts.pop();

        return parts.length === 0 ? '.' : parts.join('/');
      }

      function posixBasename(filePath) {
        const normalized = normalizePosixPath(filePath);
        if (normalized === '.' || normalized === '/') {
          return normalized;
        }

        const parts = normalized.split('/');
        return parts.at(-1) ?? normalized;
      }

      function posixExtname(filePath) {
        const base = posixBasename(filePath);
        const index = base.lastIndexOf('.');

        return index > 0 ? base.slice(index) : '';
      }

      function posixJoin(...parts) {
        return normalizePosixPath(parts.join('/'));
      }

      function stripExtension(filePath) {
        const extension = posixExtname(filePath);
        if (extension === '') {
          return filePath;
        }

        return filePath.slice(0, -extension.length);
      }

      function fileNodeId(filePath) {
        return \`file:\${filePath}\`;
      }

      function directoryNodeId(directoryPath) {
        return \`dir:\${directoryPath}\`;
      }

      function dependencyNodeId(name) {
        return \`dep:\${name}\`;
      }

      const FILE_NODE_PADDING = 16;
      const FILE_NODE_LINE_HEIGHT = 22;
      const FILE_NODE_SEPARATOR = '──────────────';
      const DIRECTORY_NODE_PADDING = 28;
      const DIRECTORY_NODE_TEXT_INSET = 14;

      function getExternalDependencyName(specifier) {
        if (
          specifier === '' ||
          specifier.startsWith('.') ||
          specifier.startsWith('/') ||
          specifier.startsWith('#')
        ) {
          return undefined;
        }

        const normalizedBuiltinName = specifier.startsWith('node:')
          ? specifier.slice(5)
          : specifier;
        if (builtinModuleSet.has(normalizedBuiltinName)) {
          return \`node:\${normalizedBuiltinName}\`;
        }

        if (specifier.startsWith('@')) {
          const [scope, packageName] = specifier.split('/');
          return scope && packageName ? \`\${scope}/\${packageName}\` : specifier;
        }

        const [packageName] = specifier.split('/');
        return packageName;
      }

      function getResolutionCandidates(resolvedSpecifierPath) {
        const sourceExtensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
        const swapExtensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
        const extension = posixExtname(resolvedSpecifierPath);
        const candidates = new Set([resolvedSpecifierPath]);

        if (extension === '') {
          for (const candidateExtension of sourceExtensions) {
            candidates.add(\`\${resolvedSpecifierPath}\${candidateExtension}\`);
            candidates.add(posixJoin(resolvedSpecifierPath, \`index\${candidateExtension}\`));
          }

          return [...candidates];
        }

        const withoutExtension = resolvedSpecifierPath.slice(0, -extension.length);
        for (const candidateExtension of swapExtensions) {
          candidates.add(\`\${withoutExtension}\${candidateExtension}\`);
        }

        return [...candidates];
      }

      function resolveInternalImport(sourcePath, specifier, filePathSet) {
        if (!specifier.startsWith('.')) {
          return undefined;
        }

        const basePath = posixJoin(posixDirname(sourcePath), specifier);

        for (const candidatePath of getResolutionCandidates(basePath)) {
          if (filePathSet.has(candidatePath)) {
            return candidatePath;
          }
        }

        return undefined;
      }

      function createDirectoryNodes(filePaths) {
        const nodes = [];
        const seenDirectories = new Set();

        for (const filePath of filePaths) {
          const directoryPath = posixDirname(filePath);
          if (directoryPath === '.') {
            continue;
          }

          const segments = directoryPath.split('/');
          let currentPath = '';

          for (const segment of segments) {
            currentPath = currentPath === '' ? segment : \`\${currentPath}/\${segment}\`;
            if (seenDirectories.has(currentPath)) {
              continue;
            }

            seenDirectories.add(currentPath);
            const parentDirectory = posixDirname(currentPath);

            nodes.push({
              data: {
                id: directoryNodeId(currentPath),
                label: segment,
                parent: parentDirectory === '.' ? undefined : directoryNodeId(parentDirectory),
                type: 'directory',
              },
            });
          }
        }

        return nodes.sort((left, right) => left.data.id.localeCompare(right.data.id));
      }

      function formatExportLine(fileExport) {
        switch (fileExport.kind) {
          case 'class':
            return \`◆ \${fileExport.name}\`;
          case 'function':
            return \`ƒ \${fileExport.name}\`;
          case 'type':
          case 'interface':
            return \`T \${fileExport.name}\`;
          case 'const':
          case 'enum':
          case 'other':
          default:
            return \`· \${fileExport.name}\`;
        }
      }

      function createFileNode(filePath, fileMetadata) {
        const title = stripExtension(posixBasename(filePath));
        const titleLine = title.toUpperCase();
        const exportLines = fileMetadata.exports.map((fileExport) => formatExportLine(fileExport));
        const labelLines = [titleLine, FILE_NODE_SEPARATOR, ...exportLines];
        const exportCount = Math.max(fileMetadata.exports.length, 1);
        const longestLineLength = labelLines.reduce(
          (currentMax, line) => Math.max(currentMax, line.length),
          0,
        );
        const width = Math.max(200, Math.min(320, 120 + longestLineLength * 5));
        const height = Math.max(
          72,
          Math.min(280, FILE_NODE_PADDING * 2 + labelLines.length * FILE_NODE_LINE_HEIGHT),
        );
        const parentDirectory = posixDirname(filePath);

        return {
          data: {
            exportCount,
            height,
            id: fileNodeId(filePath),
            label: labelLines.join('\\n'),
            parent: parentDirectory === '.' ? undefined : directoryNodeId(parentDirectory),
            path: filePath,
            title,
            type: 'file',
            width,
          },
        };
      }

      function buildGraphElements() {
        const filePaths = fileEntries.map(([filePath]) => filePath);
        const filePathSet = new Set(filePaths);
        const nodes = createDirectoryNodes(filePaths);
        const externalNodes = new Map();
        const edges = [];

        for (const [filePath, fileMetadata] of fileEntries) {
          nodes.push(createFileNode(filePath, fileMetadata));

          for (const [importIndex, fileImport] of fileMetadata.imports.entries()) {
            const internalTarget = resolveInternalImport(filePath, fileImport.from, filePathSet);
            const targetId =
              internalTarget !== undefined
                ? fileNodeId(internalTarget)
                : (() => {
                    const dependencyName = getExternalDependencyName(fileImport.from);
                    if (dependencyName === undefined) {
                      return undefined;
                    }

                    if (!externalNodes.has(dependencyName)) {
                      externalNodes.set(dependencyName, {
                        data: {
                          id: dependencyNodeId(dependencyName),
                          label: dependencyName,
                          type: 'external',
                        },
                      });
                    }

                    return dependencyNodeId(dependencyName);
                  })();

            if (targetId === undefined) {
              continue;
            }

            edges.push({
              data: {
                edgeKind: fileImport.isTypeOnly ? 'type-only' : 'value',
                id: \`edge:\${filePath}:\${importIndex}:\${targetId}\`,
                source: fileNodeId(filePath),
                target: targetId,
              },
            });
          }
        }

        nodes.push(...[...externalNodes.values()].sort((left, right) =>
          left.data.label.localeCompare(right.data.label),
        ));

        return {
          edges,
          nodes,
        };
      }

      function updateHeader() {
        document.getElementById('title').textContent = projectName;
        document.getElementById('meta').textContent = \`\${fileEntries.length} file\${
          fileEntries.length === 1 ? '' : 's'
        }\`;
      }

      function buildCytoscape() {
        const elements = buildGraphElements();

        const cy = cytoscape({
          container: document.getElementById('cy'),
          elements: [...elements.nodes, ...elements.edges],
          layout: {
            animate: false,
            edgeSep: 40,
            name: 'dagre',
            nodeSep: 48,
            padding: 48,
            rankDir: 'LR',
            rankSep: 120,
          },
          maxZoom: 3,
          minZoom: 0.1,
          style: [
            {
              selector: 'core',
              style: {
                'active-bg-color': '#30363d',
                'active-bg-opacity': 0.24,
                'selection-box-color': '#30363d',
                'selection-box-opacity': 0.16,
                'selection-box-border-color': '#6e7681',
              },
            },
            {
              selector: 'node',
              style: {
                'background-color': '#1c2128',
                'border-color': '#373e47',
                'border-width': 1,
                color: '#e6edf3',
                label: 'data(label)',
                'font-family':
                  'ui-monospace, SFMono-Regular, SF Mono, Menlo, Monaco, Consolas, Liberation Mono, monospace',
                'font-size': 10,
                'line-height': 1.35,
                opacity: 1,
                'shape': 'round-rectangle',
              },
            },
            {
              selector: 'node[type = "file"]',
              style: {
                'font-size': 12,
                'line-height': ${22 / 12},
                padding: FILE_NODE_PADDING,
                'text-halign': 'center',
                'text-max-width': 260,
                'text-valign': 'center',
                'text-wrap': 'wrap',
                width: 'data(width)',
                height: 'data(height)',
              },
            },
            {
              selector: 'node[type = "directory"]',
              style: {
                'background-color': '#161b22',
                'border-color': '#30363d',
                color: '#e6edf3',
                'font-family':
                  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                'font-size': 11,
                'font-weight': 600,
                'min-height': 120,
                'min-width': 160,
                padding: DIRECTORY_NODE_PADDING,
                'text-halign': 'center',
                'text-margin-x': 0,
                'text-margin-y': DIRECTORY_NODE_TEXT_INSET,
                'text-valign': 'top',
                width: 'label',
                height: 'label',
              },
            },
            {
              selector: 'node[type = "external"]',
              style: {
                'background-color': '#161b22',
                'border-color': '#6e4c2a',
                color: '#c07a3d',
                'font-family':
                  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                'font-size': 11,
                'font-weight': 600,
                height: 46,
                padding: 14,
                'text-halign': 'center',
                'text-margin-x': 0,
                'text-margin-y': 0,
                'text-max-width': 220,
                'text-valign': 'center',
                width: 160,
              },
            },
            {
              selector: 'edge',
              style: {
                'arrow-scale': 0.9,
                'curve-style': 'bezier',
                'line-color': '#4a5568',
                opacity: 0.9,
                'source-endpoint': 'outside-to-node',
                'target-arrow-color': '#4a5568',
                'target-arrow-shape': 'triangle',
                'target-endpoint': 'outside-to-node',
                width: 1.5,
              },
            },
            {
              selector: 'edge[edgeKind = "type-only"]',
              style: {
                'line-color': '#374151',
                'line-style': 'dashed',
                'target-arrow-color': '#374151',
              },
            },
            {
              selector: '.dimmed',
              style: {
                opacity: 0.15,
              },
            },
            {
              selector: '.highlighted',
              style: {
                opacity: 1,
              },
            },
          ],
          userPanningEnabled: true,
          userZoomingEnabled: true,
          wheelSensitivity: 0.18,
        });

        function clearHighlight() {
          cy.elements().removeClass('dimmed').removeClass('highlighted');
        }

        cy.on('mouseover', 'node[type = "file"]', (event) => {
          const hoveredNode = event.target;
          const connectedEdges = hoveredNode.connectedEdges();
          const connectedNodes = connectedEdges.connectedNodes().union(hoveredNode);
          const visibleNeighborhood = connectedNodes.union(connectedNodes.ancestors());

          cy.elements().addClass('dimmed');
          connectedEdges.removeClass('dimmed').addClass('highlighted');
          visibleNeighborhood.removeClass('dimmed').addClass('highlighted');
        });

        cy.on('mouseout', 'node[type = "file"]', clearHighlight);

        const layout = cy.layout({
          animate: false,
          edgeSep: 40,
          name: 'dagre',
          nodeSep: 48,
          padding: 48,
          rankDir: 'LR',
          rankSep: 120,
        });

        layout.on('layoutstop', () => {
          cy.fit(undefined, 48);
        });

        layout.run();
      }

      updateHeader();
      buildCytoscape();
    </script>
  </body>
</html>
`
}
