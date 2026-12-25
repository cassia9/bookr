import { build, createServer, preview } from 'vite'

const mode = process.argv[2] ?? 'dev'

if (mode === 'build') {
  await build()
  process.exit(0)
}

if (mode === 'preview') {
  const server = await preview({ preview: { host: '127.0.0.1', port: 4173 } })
  server.printUrls()
  process.on('SIGINT', () => void server.close())
} else {
  const server = await createServer({ server: { host: '127.0.0.1', port: 5173 } })
  await server.listen()
  server.printUrls()
  process.on('SIGINT', () => void server.close())
}
