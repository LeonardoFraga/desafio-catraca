import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'

const app = await buildApp(loadConfig(process.env), { logger: true })

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.close()
    process.exit(0)
  })
}

await app.listen({ host: '0.0.0.0', port: 3000 })
