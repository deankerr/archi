import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { Command } from 'commander'

import { buildCytoInput, renderCytoHtml } from './cyto'
import { extractProject } from './extract'

type CommandOptions = {
  output?: string
  tsconfig?: string
  type?: 'cyto' | 'json'
}

async function writeOutput(content: string, outputPath: string): Promise<void> {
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

function resolveOutputPath(
  projectPath: string,
  type: 'cyto' | 'json',
  outputOption?: string,
): string {
  if (outputOption !== undefined && outputOption !== '') {
    return outputOption
  }

  const projectName = resolveProjectName(projectPath)

  return type === 'json' ? `./output/${projectName}.json` : `./output/${projectName}-cyto.html`
}

async function runCommand(projectPath: string, options: CommandOptions): Promise<void> {
  const type = options.type ?? 'cyto'
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const tsconfigPath = resolveTsconfigPath(resolvedProjectPath, options.tsconfig)
  const extraction = extractProject(tsconfigPath)
  const outputPath = resolveOutputPath(resolvedProjectPath, type, options.output)

  if (type === 'json') {
    const json = JSON.stringify(extraction, null, 2)
    await writeOutput(json, outputPath)
    return
  }

  const projectName = resolveProjectName(resolvedProjectPath)
  const cytoInput = buildCytoInput(extraction, projectName)
  const html = await renderCytoHtml(cytoInput)
  await writeOutput(html, outputPath)
}

function createProgram(): Command {
  const program = new Command()

  program
    .name('archi')
    .argument('<project-path>', 'path to the project to analyze')
    .option('--type <type>', 'output type: cyto or json', 'cyto')
    .option('--output <path>', 'output file path')
    .option('--tsconfig <path>', 'path to tsconfig.json (default: <project-path>/tsconfig.json)')
    .action(runCommand)

  return program
}

export const program = createProgram()
