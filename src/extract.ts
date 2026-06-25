import { builtinModules } from 'node:module'
import path from 'node:path'

import { Node, Project, Scope, SyntaxKind, VariableDeclarationKind } from 'ts-morph'
import type { SourceFile } from 'ts-morph'

type ExportKind = 'class' | 'function' | 'type' | 'interface' | 'const' | 'enum' | 'other'

type FileExport = {
  name: string
  kind: ExportKind
  isTypeOnly: boolean
  extends?: string
  implements?: string[]
  methods?: string[]
}

type ImportCategory = 'builtin' | 'external' | 'internal'

type ResolvedImport = {
  specifier: string
  resolvedTo?: string
  category: ImportCategory
  names: string[]
  isTypeOnly: boolean
}

type ResolvedReExport = {
  specifier: string
  resolvedTo?: string
  category: ImportCategory
  names: string[]
  isTypeOnly: boolean
}

type FileMetadata = {
  path: string
  exports: FileExport[]
  imports: ResolvedImport[]
  reExports: ResolvedReExport[]
}

type DirectoryNode = {
  path: string
  name: string
}

type ExternalDependency = {
  name: string
  isBuiltin: boolean
}

export type ExtractOutput = {
  files: Record<string, FileMetadata>
  directories: DirectoryNode[]
  externalDependencies: ExternalDependency[]
}

const TEST_FILE_PATTERN = /\.test\.(?:[cm]?ts|tsx)$/
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const BUILTIN_MODULE_SET = new Set(
  [...new Set(builtinModules)].map((name) => (name.startsWith('node:') ? name.slice(5) : name)),
)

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

function categorizeSpecifier(specifier: string): ImportCategory | undefined {
  if (
    specifier === '' ||
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('#')
  ) {
    return 'internal'
  }

  const normalizedName = specifier.startsWith('node:') ? specifier.slice(5) : specifier
  if (BUILTIN_MODULE_SET.has(normalizedName)) {
    return 'builtin'
  }

  return 'external'
}

function getExternalDependencyName(specifier: string): string | undefined {
  const category = categorizeSpecifier(specifier)
  if (category === 'internal' || category === undefined) {
    return undefined
  }

  if (category === 'builtin') {
    const normalizedName = specifier.startsWith('node:') ? specifier.slice(5) : specifier
    return `node:${normalizedName}`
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
      }

      exports.push(exportInfo)
    }
  }

  exports.sort((left, right) => left.name.localeCompare(right.name))
  return exports
}

function extractImports(
  sourceFile: SourceFile,
  filePath: string,
  filePathSet: ReadonlySet<string>,
): ResolvedImport[] {
  return sourceFile.getImportDeclarations().map((importDeclaration) => {
    const specifier = importDeclaration.getModuleSpecifierValue()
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

    const category = categorizeSpecifier(specifier) ?? 'external'
    const resolvedTo =
      category === 'internal' ? resolveInternalImport(filePath, specifier, filePathSet) : undefined

    return {
      category,
      isTypeOnly,
      names,
      resolvedTo,
      specifier,
    }
  })
}

function extractReExports(
  sourceFile: SourceFile,
  filePath: string,
  filePathSet: ReadonlySet<string>,
): ResolvedReExport[] {
  const reExports: ResolvedReExport[] = []

  for (const exportDeclaration of sourceFile.getExportDeclarations()) {
    const specifier = exportDeclaration.getModuleSpecifierValue()
    if (specifier === undefined) {
      continue
    }

    const isTypeOnly = exportDeclaration.isTypeOnly()

    if (exportDeclaration.isNamespaceExport()) {
      const category = categorizeSpecifier(specifier) ?? 'external'
      const resolvedTo =
        category === 'internal'
          ? resolveInternalImport(filePath, specifier, filePathSet)
          : undefined

      reExports.push({
        category,
        isTypeOnly,
        names: ['*'],
        resolvedTo,
        specifier,
      })
      continue
    }

    const namedExports = exportDeclaration.getNamedExports()
    const names = namedExports.map(
      (exportSpecifier) => exportSpecifier.getAliasNode()?.getText() ?? exportSpecifier.getName(),
    )

    if (names.length > 0) {
      const category = categorizeSpecifier(specifier) ?? 'external'
      const resolvedTo =
        category === 'internal'
          ? resolveInternalImport(filePath, specifier, filePathSet)
          : undefined

      reExports.push({
        category,
        isTypeOnly,
        names,
        resolvedTo,
        specifier,
      })
      continue
    }

    const category = categorizeSpecifier(specifier) ?? 'external'
    const resolvedTo =
      category === 'internal' ? resolveInternalImport(filePath, specifier, filePathSet) : undefined

    reExports.push({
      category,
      isTypeOnly,
      names: ['*'],
      resolvedTo,
      specifier,
    })
  }

  return reExports
}

function deriveDirectories(filePaths: string[]): DirectoryNode[] {
  const directories: DirectoryNode[] = []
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
      directories.push({ name: segment, path: currentPath })
    }
  }

  return directories.toSorted((left, right) => left.path.localeCompare(right.path))
}

function collectExternalDependencies(files: Record<string, FileMetadata>): ExternalDependency[] {
  const seen = new Map<string, ExternalDependency>()

  for (const fileMetadata of Object.values(files)) {
    for (const fileImport of fileMetadata.imports) {
      if (fileImport.category === 'internal') {
        continue
      }

      const dependencyName = getExternalDependencyName(fileImport.specifier)
      if (dependencyName === undefined || seen.has(dependencyName)) {
        continue
      }

      seen.set(dependencyName, {
        isBuiltin: fileImport.category === 'builtin',
        name: dependencyName,
      })
    }

    for (const fileReExport of fileMetadata.reExports) {
      if (fileReExport.category === 'internal') {
        continue
      }

      const dependencyName = getExternalDependencyName(fileReExport.specifier)
      if (dependencyName === undefined || seen.has(dependencyName)) {
        continue
      }

      seen.set(dependencyName, {
        isBuiltin: fileReExport.category === 'builtin',
        name: dependencyName,
      })
    }
  }

  return [...seen.values()].toSorted((left, right) => left.name.localeCompare(right.name))
}

export function extractProject(tsconfigPath: string): ExtractOutput {
  const projectRoot = path.dirname(tsconfigPath)
  const project = new Project({
    tsConfigFilePath: tsconfigPath,
  })

  const sourceFiles = project
    .getSourceFiles()
    .filter((sourceFile) => isIncludedSourceFile(sourceFile.getFilePath()))
    .toSorted((left, right) => left.getFilePath().localeCompare(right.getFilePath()))

  const filePaths = sourceFiles.map((sourceFile) =>
    toPosixPath(path.relative(projectRoot, sourceFile.getFilePath())),
  )
  const filePathSet = new Set(filePaths)

  const files: Record<string, FileMetadata> = Object.fromEntries(
    sourceFiles.map((sourceFile) => {
      const relativePath = toPosixPath(path.relative(projectRoot, sourceFile.getFilePath()))

      const fileMetadata: FileMetadata = {
        exports: extractExports(sourceFile),
        imports: extractImports(sourceFile, relativePath, filePathSet),
        path: relativePath,
        reExports: extractReExports(sourceFile, relativePath, filePathSet),
      }

      return [relativePath, fileMetadata] as const
    }),
  )

  const directories = deriveDirectories(filePaths)
  const externalDependencies = collectExternalDependencies(files)

  return {
    directories,
    externalDependencies,
    files,
  }
}
