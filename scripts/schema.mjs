import { writeFileSync } from 'node:fs'
import { configSchema } from '../packages/weave/dist/index.js'

writeFileSync(new URL('../packages/weave/dist/weave.schema.json', import.meta.url),
  JSON.stringify(configSchema(), null, 2) + '\n')
