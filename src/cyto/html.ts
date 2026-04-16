import type { CytoInput } from './types'

const ARCHI_INPUT_JSON_PLACEHOLDER = '__ARCHI_INPUT_JSON__'
const ARCHI_TITLE_PLACEHOLDER = '__ARCHI_TITLE__'

let cytoTemplatePromise: Promise<string> | undefined

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

async function readCytoTemplate(): Promise<string> {
  cytoTemplatePromise ??= Bun.file(new URL('template.html', import.meta.url)).text()
  return cytoTemplatePromise
}

export async function renderCytoHtml(input: CytoInput): Promise<string> {
  const template = await readCytoTemplate()

  return template
    .replace(ARCHI_TITLE_PLACEHOLDER, escapeHtml(input.projectName))
    .replace(ARCHI_INPUT_JSON_PLACEHOLDER, serializeForInlineScript(input))
}
