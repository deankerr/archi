import { program } from './cli'

export { program }

await program.parseAsync(process.argv)
