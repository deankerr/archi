import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { Command } from 'commander'

import { extractProject } from './extract'
import { generateHtml } from './visualize'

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

function resolveVisualizeOutputPath(projectPath: string, outputPath?: string): string {
  if (outputPath !== undefined && outputPath !== '') {
    return outputPath
  }

  return `./${resolveProjectName(projectPath)}-graph.html`
}

async function extractAction(projectPath: string, options: CommandOptions): Promise<void> {
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const tsconfigPath = resolveTsconfigPath(resolvedProjectPath, options.tsconfig)
  const output = extractProject(tsconfigPath)
  const json = JSON.stringify(output, null, 2)

  await writeOutput(json, options.out)
}

async function visualizeAction(projectPath: string, options: CommandOptions): Promise<void> {
  const resolvedProjectPath = resolveProjectPath(projectPath)
  const projectName = resolveProjectName(resolvedProjectPath)
  const tsconfigPath = resolveTsconfigPath(resolvedProjectPath, options.tsconfig)
  const output = extractProject(tsconfigPath)
  const html = generateHtml(output, projectName)
  const outputPath = resolveVisualizeOutputPath(resolvedProjectPath, options.out)

  await writeOutput(html, outputPath)
}

function createProgram(): Command {
  const program = new Command()

  program.name('archi')

  program
    .command('extract')
    .argument('<project-path>')
    .option('--tsconfig <path>', 'path to tsconfig.json (default: <project-path>/tsconfig.json)')
    .option('--out <path>', 'write JSON to file instead of stdout')
    .action(extractAction)

  program
    .command('visualize')
    .argument('<project-path>')
    .option('--tsconfig <path>', 'path to tsconfig.json (default: <project-path>/tsconfig.json)')
    .option('--out <path>', 'write HTML to file (default: ./<project-name>-graph.html)')
    .action(visualizeAction)

  return program
}

export const program = createProgram()
