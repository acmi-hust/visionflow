import { serve } from '@hono/node-server'
import { OpenAPIGenerator } from '@orpc/openapi'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { onError, ORPCError } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4'
import { contract } from '@visionflow/shared'
import { Hono } from 'hono'
import { WebSocketServer } from 'ws'
import { mongoClient } from './db/client'
import { createIndexes } from './db/indexes'
import { env } from './env'
import { checkHealth } from './modules/health/health.service'
import { redis } from './queue/redis'
import { router } from './router'
import { signalingSocket } from './ws/signaling'

function logError(error: unknown) {
  // Errors can embed request inputs or DB values (email, password, skeleton), so log only safe codes.
  if (error instanceof ORPCError) {
    console.error('API error:', error.code)
  } else if (error instanceof Error) {
    const code =
      'code' in error && (typeof error.code === 'string' || typeof error.code === 'number')
        ? ` (${error.code})`
        : ''
    console.error(`API error: ${error.name}${code}`)
  } else {
    console.error('API error: unknown')
  }
}

// Same router, two protocols: /rpc for our typed web client, /api for plain REST calls.
const rpcHandler = new RPCHandler(router, { interceptors: [onError(logError)] })
const restHandler = new OpenAPIHandler(router, { interceptors: [onError(logError)] })

const app = new Hono()

app.use('/rpc/*', async (c, next) => {
  const { matched, response } = await rpcHandler.handle(c.req.raw, {
    prefix: '/rpc',
    context: { hono: c },
  })
  return matched ? c.newResponse(response.body, response) : next()
})

app.use('/api/*', async (c, next) => {
  const { matched, response } = await restHandler.handle(c.req.raw, {
    prefix: '/api',
    context: { hono: c },
  })
  return matched ? c.newResponse(response.body, response) : next()
})

// For uptime monitoring: status 503 tells the monitor that something is down.
app.get('/health', async (c) => {
  const health = await checkHealth()
  return c.json(health, health.status === 'ok' ? 200 : 503)
})

// Generated from the contract, so the docs and the OWASP ZAP scan always match the code.
const openApiGenerator = new OpenAPIGenerator({
  schemaConverters: [new ZodToJsonSchemaConverter()],
})
app.get('/openapi.json', async (c) => {
  const spec = await openApiGenerator.generate(contract, {
    info: { title: 'VisionFlow API', version: '0.1.0' },
    servers: [{ url: '/api' }],
  })
  return c.json(spec)
})

app.get('/ws', signalingSocket)

await mongoClient.connect()
await createIndexes()
// Connect in the background so /health tracks Redis without blocking startup if Redis is down.
void redis.connect().catch(() => {})

serve(
  {
    fetch: app.fetch,
    port: env.PORT,
    // noServer: Hono owns the HTTP server and passes WebSocket upgrades to ws.
    websocket: { server: new WebSocketServer({ noServer: true }) },
  },
  (info) => console.log(`API: http://localhost:${info.port}`),
)
