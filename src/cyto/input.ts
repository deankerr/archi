import path from 'node:path'

import type { ExtractOutput } from '../extract'
import type { CytoEdge, CytoInput, CytoNode } from './types'

type ExtractedFileMetadata = ExtractOutput['files'][string]
type ExtractedFileExport = ExtractedFileMetadata['exports'][number]

const FILE_NODE_PADDING = 10
const FILE_NODE_LINE_HEIGHT = 17
const FILE_NODE_SEPARATOR = '────────────'

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`)
}

function fileNodeId(filePath: string): string {
  return `file:${filePath}`
}

function directoryNodeId(directoryPath: string): string {
  return `dir:${directoryPath}`
}

function createDirectoryNodes(directories: ExtractOutput['directories']): CytoNode[] {
  return directories.map((directory) => ({
    data: {
      id: directoryNodeId(directory.path),
      label: directory.name,
      parent: directory.path.includes('/')
        ? directoryNodeId(path.posix.dirname(directory.path))
        : undefined,
      type: 'directory' as const,
    },
  }))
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
  const height = FILE_NODE_PADDING * 2 + labelLines.length * FILE_NODE_LINE_HEIGHT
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

function createImportEdges(filePath: string, fileMetadata: ExtractedFileMetadata): CytoEdge[] {
  const edges: CytoEdge[] = []

  for (const [importIndex, fileImport] of fileMetadata.imports.entries()) {
    if (fileImport.category !== 'internal') {
      continue
    }

    if (fileImport.resolvedTo === undefined) {
      continue
    }

    edges.push({
      data: {
        edgeKind: fileImport.isTypeOnly ? 'type-only' : 'value',
        id: `edge:import:${filePath}:${importIndex}:${fileNodeId(fileImport.resolvedTo)}`,
        source: fileNodeId(filePath),
        target: fileNodeId(fileImport.resolvedTo),
      },
    })
  }

  return edges
}

function createReExportEdges(filePath: string, fileMetadata: ExtractedFileMetadata): CytoEdge[] {
  const edges: CytoEdge[] = []

  for (const [reExportIndex, fileReExport] of fileMetadata.reExports.entries()) {
    if (fileReExport.category !== 'internal') {
      continue
    }

    if (fileReExport.resolvedTo === undefined) {
      continue
    }

    edges.push({
      data: {
        edgeKind: 'reexport',
        id: `edge:reexport:${filePath}:${reExportIndex}:${fileNodeId(fileReExport.resolvedTo)}`,
        source: fileNodeId(filePath),
        target: fileNodeId(fileReExport.resolvedTo),
      },
    })
  }

  return edges
}

export function buildCytoInput(output: ExtractOutput, projectName: string): CytoInput {
  const fileEntries = Object.entries(output.files).toSorted(([left], [right]) =>
    left.localeCompare(right),
  )
  const nodes = createDirectoryNodes(output.directories)
  const edges: CytoEdge[] = []

  for (const [filePath, fileMetadata] of fileEntries) {
    nodes.push(createFileNode(filePath, fileMetadata))
    edges.push(...createImportEdges(filePath, fileMetadata))
    edges.push(...createReExportEdges(filePath, fileMetadata))
  }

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
