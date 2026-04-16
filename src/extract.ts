import path from 'node:path'

import { Node, Project, Scope, SyntaxKind, VariableDeclarationKind } from 'ts-morph'
import type { ClassDeclaration, SourceFile } from 'ts-morph'

type ExportKind = 'class' | 'function' | 'type' | 'interface' | 'const' | 'enum' | 'other'

type FileExport = {
  name: string
  kind: ExportKind
  isTypeOnly: boolean
  extends?: string
  implements?: string[]
  methods?: string[]
  eventMap?: string
}

type FileImport = {
  from: string
  names: string[]
  isTypeOnly: boolean
}

type FileReExport = {
  from: string
  names: string[]
  isTypeOnly: boolean
}

type FileMetadata = {
  exports: FileExport[]
  imports: FileImport[]
  reExports: FileReExport[]
  path: string
}

export type ExtractOutput = {
  files: Record<string, FileMetadata>
}

const TEST_FILE_PATTERN = /\.test\.(?:[cm]?ts|tsx)$/

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join(path.posix.sep)
}

function isIncludedSourceFile(filePath: string): boolean {
  const normalizedPath = toPosixPath(filePath)

  return (
    !normalizedPath.includes('/node_modules/') &&
    !normalizedPath.endsWith('.d.ts') &&
    !TEST_FILE_PATTERN.test(normalizedPath)
  )
}

function isPublicMethod(methodDeclaration: Node): boolean {
  if (!Node.isMethodDeclaration(methodDeclaration)) {
    return false
  }

  const scope = methodDeclaration.getScope()
  return scope === Scope.Public || scope === undefined
}

function getEventMap(classDeclaration: ClassDeclaration): string | undefined {
  const extendsClause = classDeclaration.getExtends()
  if (!extendsClause) {
    return undefined
  }

  const expressionText = extendsClause.getExpression().getText()
  if (expressionText !== 'EventEmitter' && !expressionText.endsWith('.EventEmitter')) {
    return undefined
  }

  const typeArguments = extendsClause.getTypeArguments()
  return typeArguments[0]?.getText()
}

function getExportKind(declaration: Node): ExportKind {
  if (Node.isClassDeclaration(declaration)) {
    return 'class'
  }

  if (Node.isFunctionDeclaration(declaration)) {
    return 'function'
  }

  if (Node.isTypeAliasDeclaration(declaration)) {
    return 'type'
  }

  if (Node.isInterfaceDeclaration(declaration)) {
    return 'interface'
  }

  if (Node.isEnumDeclaration(declaration)) {
    return 'enum'
  }

  if (Node.isVariableDeclaration(declaration)) {
    const variableStatement = declaration.getFirstAncestorByKind(SyntaxKind.VariableStatement)
    if (variableStatement?.getDeclarationKind() === VariableDeclarationKind.Const) {
      return 'const'
    }
  }

  return 'other'
}

function isTypeOnlyExport(sourceFile: SourceFile, exportName: string, declaration: Node): boolean {
  if (Node.isTypeAliasDeclaration(declaration) || Node.isInterfaceDeclaration(declaration)) {
    return true
  }

  const hasTypeOnlyExportDeclaration = sourceFile
    .getExportDeclarations()
    .some((exportDeclaration) => {
      if (!exportDeclaration.isTypeOnly()) {
        return false
      }

      return exportDeclaration
        .getNamedExports()
        .some((exportSpecifier) => exportSpecifier.getName() === exportName)
    })

  return hasTypeOnlyExportDeclaration
}

function extractExports(sourceFile: SourceFile): FileExport[] {
  const exportedDeclarations = sourceFile.getExportedDeclarations()
  const exports: FileExport[] = []
  const seen = new Set<string>()

  for (const [exportName, declarations] of exportedDeclarations) {
    for (const declaration of declarations) {
      const key = `${exportName}:${declaration.getKindName()}:${declaration.getStartLineNumber()}`
      if (seen.has(key)) {
        continue
      }
      seen.add(key)

      const exportInfo: FileExport = {
        isTypeOnly: isTypeOnlyExport(sourceFile, exportName, declaration),
        kind: getExportKind(declaration),
        name: exportName,
      }

      if (Node.isClassDeclaration(declaration)) {
        const extendsText = declaration.getExtends()?.getText()
        const methods = [
          ...new Set(
            declaration
              .getMethods()
              .filter(isPublicMethod)
              .map((methodDeclaration) => methodDeclaration.getName()),
          ),
        ]

        if (extendsText !== undefined && extendsText !== '') {
          exportInfo.extends = extendsText
        }

        exportInfo.implements = declaration
          .getImplements()
          .map((implementsClause) => implementsClause.getText())
        exportInfo.methods = methods

        const eventMap = getEventMap(declaration)
        if (eventMap !== undefined && eventMap !== '') {
          exportInfo.eventMap = eventMap
        }
      }

      exports.push(exportInfo)
    }
  }

  exports.sort((left, right) => left.name.localeCompare(right.name))
  return exports
}

function extractImports(sourceFile: SourceFile): FileImport[] {
  return sourceFile.getImportDeclarations().map((importDeclaration) => {
    const names: string[] = []

    const defaultImport = importDeclaration.getDefaultImport()
    if (defaultImport) {
      names.push(defaultImport.getText())
    }

    const namespaceImport = importDeclaration.getNamespaceImport()
    if (namespaceImport) {
      names.push(namespaceImport.getText())
    }

    for (const namedImport of importDeclaration.getNamedImports()) {
      names.push(namedImport.getAliasNode()?.getText() ?? namedImport.getName())
    }

    const isTypeOnly =
      importDeclaration.isTypeOnly() ||
      (importDeclaration.getNamedImports().length > 0 &&
        importDeclaration.getNamedImports().every((namedImport) => namedImport.isTypeOnly()) &&
        !defaultImport &&
        !namespaceImport)

    return {
      from: importDeclaration.getModuleSpecifierValue(),
      isTypeOnly,
      names,
    }
  })
}

function extractReExports(sourceFile: SourceFile): FileReExport[] {
  const reExports: FileReExport[] = []

  for (const exportDeclaration of sourceFile.getExportDeclarations()) {
    const moduleSpecifier = exportDeclaration.getModuleSpecifierValue()
    if (moduleSpecifier === undefined) {
      continue
    }

    const isTypeOnly = exportDeclaration.isTypeOnly()

    if (exportDeclaration.isNamespaceExport()) {
      reExports.push({
        from: moduleSpecifier,
        isTypeOnly,
        names: ['*'],
      })
      continue
    }

    const namedExports = exportDeclaration.getNamedExports()
    const names = namedExports.map(
      (exportSpecifier) => exportSpecifier.getAliasNode()?.getText() ?? exportSpecifier.getName(),
    )

    if (names.length > 0) {
      reExports.push({
        from: moduleSpecifier,
        isTypeOnly,
        names,
      })
      continue
    }

    reExports.push({
      from: moduleSpecifier,
      isTypeOnly,
      names: ['*'],
    })
  }

  return reExports
}

export function extractProject(tsconfigPath: string): ExtractOutput {
  const projectRoot = path.dirname(tsconfigPath)
  const project = new Project({
    tsConfigFilePath: tsconfigPath,
  })

  const files = project
    .getSourceFiles()
    .filter((sourceFile) => isIncludedSourceFile(sourceFile.getFilePath()))
    .toSorted((left, right) => left.getFilePath().localeCompare(right.getFilePath()))
    .map((sourceFile) => {
      const relativePath = toPosixPath(path.relative(projectRoot, sourceFile.getFilePath()))

      const fileMetadata: FileMetadata = {
        exports: extractExports(sourceFile),
        imports: extractImports(sourceFile),
        path: relativePath,
        reExports: extractReExports(sourceFile),
      }

      return [relativePath, fileMetadata] as const
    })

  return {
    files: Object.fromEntries(files),
  }
}
