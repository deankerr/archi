import { builtinModules } from 'node:module'
import path from 'node:path'

import type { ExtractOutput } from '../extract'
import type { CytoInput, CytoNode } from './types'

const INCLUDE_EXTERNAL_DEPS = false

const BUILTIN_MODULE_NAMES = [...new Set(builtinModules)].toSorted((left, right) =>
  left.localeCompare(right),
)

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const FILE_NODE_PADDING = 10
const FILE_NODE_LINE_HEIGHT = 17
const FILE_NODE_SEPARATOR = '────────────'

type ExtractedFileMetadata = ExtractOutput['files'][string]
type ExtractedFileExport = ExtractedFileMetadata['exports'][number]

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`)
}

function fileNodeId(filePath: string): string {
  return `file:${filePath}`
}

function directoryNodeId(directoryPath: string): string {
  return `dir:${directoryPath}`
}

function dependencyNodeId(name: string): string {
  return `dep:${name}`
}

function getExternalDependencyName(
  specifier: string,
  builtinModuleSet: ReadonlySet<string>,
): string | undefined {
  if (
    specifier === '' ||
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('#')
  ) {
    return undefined
  }

  const normalizedBuiltinName = specifier.startsWith('node:') ? specifier.slice(5) : specifier
  if (builtinModuleSet.has(normalizedBuiltinName)) {
    return `node:${normalizedBuiltinName}`
  }

  if (specifier.startsWith('@')) {
    const [scope, packageName] = specifier.split('/')
    if (scope !== undefined && scope !== '' && packageName !== undefined && packageName !== '') {
      return `${scope}/${packageName}`
    }

    return specifier
  }

  const [packageName] = specifier.split('/')
  return packageName
}

function getResolutionCandidates(resolvedSpecifierPath: string): string[] {
  const extension = path.posix.extname(resolvedSpecifierPath)
  const candidates = new Set([resolvedSpecifierPath])

  if (extension === '') {
    for (const candidateExtension of SOURCE_EXTENSIONS) {
      candidates.add(`${resolvedSpecifierPath}${candidateExtension}`)
      candidates.add(path.posix.join(resolvedSpecifierPath, `index${candidateExtension}`))
    }

    return [...candidates]
  }

  const withoutExtension = resolvedSpecifierPath.slice(0, -extension.length)
  for (const candidateExtension of SOURCE_EXTENSIONS) {
    candidates.add(`${withoutExtension}${candidateExtension}`)
  }

  return [...candidates]
}

function resolveInternalImport(
  sourcePath: string,
  specifier: string,
  filePathSet: ReadonlySet<string>,
): string | undefined {
  if (!specifier.startsWith('.')) {
    return undefined
  }

  const basePath = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), specifier))

  for (const candidatePath of getResolutionCandidates(basePath)) {
    if (filePathSet.has(candidatePath)) {
      return candidatePath
    }
  }

  return undefined
}

function createDirectoryNodes(filePaths: string[]): CytoNode[] {
  const nodes: CytoNode[] = []
  const seenDirectories = new Set<string>()

  for (const filePath of filePaths) {
    const directoryPath = path.posix.dirname(filePath)
    if (directoryPath === '.') {
      continue
    }

    const segments = directoryPath.split('/')
    let currentPath = ''

    for (const segment of segments) {
      currentPath = currentPath === '' ? segment : `${currentPath}/${segment}`
      if (seenDirectories.has(currentPath)) {
        continue
      }

      seenDirectories.add(currentPath)
      const parentDirectory = path.posix.dirname(currentPath)

      nodes.push({
        data: {
          id: directoryNodeId(currentPath),
          label: segment,
          parent: parentDirectory === '.' ? undefined : directoryNodeId(parentDirectory),
          type: 'directory',
        },
      })
    }
  }

  return nodes.toSorted((left, right) => left.data.id.localeCompare(right.data.id))
}

function formatExportLine(fileExport: ExtractedFileExport): string {
  switch (fileExport.kind) {
    case 'class': {
      return `◆ ${fileExport.name}`
    }
    case 'function': {
      return `ƒ ${fileExport.name}`
    }
    case 'type':
    case 'interface': {
      return `T ${fileExport.name}`
    }
    case 'const':
    case 'enum':
    case 'other': {
      return `· ${fileExport.name}`
    }
    default: {
      return assertNever(fileExport.kind)
    }
  }
}

function createFileNode(filePath: string, fileMetadata: ExtractedFileMetadata): CytoNode {
  const title = path.posix.basename(filePath)
  const exportLines = fileMetadata.exports.map((fileExport) => formatExportLine(fileExport))
  const labelLines = [title, FILE_NODE_SEPARATOR, ...exportLines]
  const exportCount = Math.max(fileMetadata.exports.length, 1)
  let longestLineLength = 0
  for (const line of labelLines) {
    longestLineLength = Math.max(longestLineLength, line.length)
  }
  const width = Math.max(160, Math.min(320, 80 + longestLineLength * 7))
  const height = Math.max(
    52,
    Math.min(400, FILE_NODE_PADDING * 2 + labelLines.length * FILE_NODE_LINE_HEIGHT),
  )
  const parentDirectory = path.posix.dirname(filePath)

  return {
    data: {
      exportCount,
      height,
      id: fileNodeId(filePath),
      label: labelLines.join('\n'),
      parent: parentDirectory === '.' ? undefined : directoryNodeId(parentDirectory),
      path: filePath,
      title,
      type: 'file',
      width,
    },
  }
}

export function buildCytoInput(output: ExtractOutput, projectName: string): CytoInput {
  const fileEntries = Object.entries(output.files).toSorted(([left], [right]) =>
    left.localeCompare(right),
  )
  const filePaths = fileEntries.map(([filePath]) => filePath)
  const filePathSet = new Set(filePaths)
  const builtinModuleSet = new Set(
    BUILTIN_MODULE_NAMES.map((name) => (name.startsWith('node:') ? name.slice(5) : name)),
  )
  const nodes = createDirectoryNodes(filePaths)
  const externalNodes = new Map<string, CytoNode>()
  const edges: CytoInput['elements']['edges'] = []

  for (const [filePath, fileMetadata] of fileEntries) {
    nodes.push(createFileNode(filePath, fileMetadata))

    for (const [importIndex, fileImport] of fileMetadata.imports.entries()) {
      const internalTarget = resolveInternalImport(filePath, fileImport.from, filePathSet)

      if (internalTarget !== undefined) {
        edges.push({
          data: {
            edgeKind: fileImport.isTypeOnly ? 'type-only' : 'value',
            id: `edge:${filePath}:${importIndex}:${fileNodeId(internalTarget)}`,
            source: fileNodeId(filePath),
            target: fileNodeId(internalTarget),
          },
        })
        continue
      }

      if (!INCLUDE_EXTERNAL_DEPS) {
        continue
      }

      const dependencyName = getExternalDependencyName(fileImport.from, builtinModuleSet)
      if (dependencyName === undefined) {
        continue
      }

      if (!externalNodes.has(dependencyName)) {
        externalNodes.set(dependencyName, {
          data: {
            id: dependencyNodeId(dependencyName),
            label: dependencyName,
            type: 'external',
          },
        })
      }

      const targetId = dependencyNodeId(dependencyName)
      edges.push({
        data: {
          edgeKind: fileImport.isTypeOnly ? 'type-only' : 'value',
          id: `edge:${filePath}:${importIndex}:${targetId}`,
          source: fileNodeId(filePath),
          target: targetId,
        },
      })
    }

    for (const [reExportIndex, fileReExport] of fileMetadata.reExports.entries()) {
      const reExportSource = resolveInternalImport(filePath, fileReExport.from, filePathSet)
      if (reExportSource === undefined) {
        continue
      }

      edges.push({
        data: {
          edgeKind: fileReExport.isTypeOnly ? 'type-only' : 'value',
          id: `edge:reexport:${filePath}:${reExportIndex}:${fileNodeId(reExportSource)}`,
          source: fileNodeId(filePath),
          target: fileNodeId(reExportSource),
        },
      })
    }
  }

  nodes.push(
    ...[...externalNodes.values()].toSorted((left, right) =>
      left.data.label.localeCompare(right.data.label),
    ),
  )

  return {
    elements: {
      edges,
      nodes,
    },
    projectName,
    summary: {
      fileCount: fileEntries.length,
    },
  }
}
