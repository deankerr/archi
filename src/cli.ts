import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { Command } from 'commander'

import { buildCytoInput, renderCytoHtml } from './cyto'
import { extractProject } from './extract'

type CommandOptions = {
  out?: string
  tsconfig?: string
}

async function writeOutput(content: string, outputPath?: string): Promise<void> {
  if (outputPath === undefined || outputPath === '') {
    process.stdout.write(`${content}\n`)
    return
  }

  const absoluteOutputPath = path.resolve(outputPath)
  await mkdir(path.dirname(absoluteOutputPath), { recursive: true })
  await Bun.write(absoluteOutputPath, `${content}\n`)
}

function resolveProjectPath(projectPath: string): string {
  return path.resolve(projectPath)
}

function resolveProjectName(projectPath: string): string {
  return path.basename(resolveProjectPath(projectPath))
}

function resolveTsconfigPath(projectPath: string, tsconfigOption?: string): string {
  if (tsconfigOption !== undefined && tsconfigOption !== '') {
    return path.resolve(tsconfigOption)
  }

  return path.resolve(projectPath, 'tsconfig.json')
}

function resolveCytoOutputPath(projectPath: string, outputPath?: string): string {
  if (outputPath !== undefined && outputPath !== '') {
    return outputPath
  }

  return `./output/${resolveProjectName(projectPath)}-cyto.html`
}

function resolveJsonOutputPath(projectPath: string, outputPath?: string): string {
  if (outputPath !== undefined && outputPath !== '') {
    return outputPath
  }

  return `./output/${resolveProjectName(projectPath)}-cyto.json`
}

function createCytoInputForProject(projectPath: string, options: CommandOptions) {
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const projectName = resolveProjectName(resolvedProjectPath)
  const tsconfigPath = resolveTsconfigPath(resolvedProjectPath, options.tsconfig)

  return buildCytoInput(extractProject(tsconfigPath), projectName)
}

async function jsonAction(projectPath: string, options: CommandOptions): Promise<void> {
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const cytoInput = createCytoInputForProject(resolvedProjectPath, options)
  const json = JSON.stringify(cytoInput, null, 2)
  const outputPath = resolveJsonOutputPath(resolvedProjectPath, options.out)

  await writeOutput(json, outputPath)
}

async function cytoAction(projectPath: string, options: CommandOptions): Promise<void> {
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const cytoInput = createCytoInputForProject(resolvedProjectPath, options)
  const html = await renderCytoHtml(cytoInput)
  const outputPath = resolveCytoOutputPath(resolvedProjectPath, options.out)

  await writeOutput(html, outputPath)
}

function createProgram(): Command {
  const program = new Command()

  program.name('archi')

  program
    .command('json')
    .argument('<project-path>')
    .option('--tsconfig <path>', 'path to tsconfig.json (default: <project-path>/tsconfig.json)')
    .option('--out <path>', 'write JSON to file (default: ./output/<project-name>-cyto.json)')
    .action(jsonAction)

  program
    .command('cyto')
    .argument('<project-path>')
    .option('--tsconfig <path>', 'path to tsconfig.json (default: <project-path>/tsconfig.json)')
    .option('--out <path>', 'write HTML to file (default: ./output/<project-name>-cyto.html)')
    .action(cytoAction)

  return program
}

export const program = createProgram()
