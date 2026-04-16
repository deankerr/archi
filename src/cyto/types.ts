export type CytoNodeType = 'directory' | 'external' | 'file'

export type CytoEdgeKind = 'type-only' | 'value'

export type CytoNode = {
  data: {
    id: string
    label: string
    parent?: string
    type: CytoNodeType
    exportCount?: number
    height?: number
    path?: string
    title?: string
    width?: number
  }
}

export type CytoEdge = {
  data: {
    edgeKind: CytoEdgeKind
    id: string
    source: string
    target: string
  }
}

export type CytoInput = {
  elements: {
    edges: CytoEdge[]
    nodes: CytoNode[]
  }
  projectName: string
  summary: {
    fileCount: number
  }
}
