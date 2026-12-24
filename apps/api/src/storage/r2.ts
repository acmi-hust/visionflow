import { AwsClient } from 'aws4fetch'
import { z } from 'zod'

// Issue #10: bucket + CORS (PUT, GET, Content-Type). Env is optional, video endpoints need it.

const r2EnvSchema = z.object({
  R2_ENDPOINT: z.url(),
  R2_BUCKET: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_REGION: z.string().default('auto'),
})

type R2Config = z.infer<typeof r2EnvSchema> & { client: AwsClient }

let cached: R2Config | null | undefined

function config(): R2Config | null {
  if (cached !== undefined) return cached
  const parsed = r2EnvSchema.safeParse(process.env)
  cached = parsed.success
    ? {
        ...parsed.data,
        client: new AwsClient({
          accessKeyId: parsed.data.R2_ACCESS_KEY_ID,
          secretAccessKey: parsed.data.R2_SECRET_ACCESS_KEY,
          service: 's3',
          region: parsed.data.R2_REGION,
        }),
      }
    : null
  return cached
}

export function isStorageConfigured(): boolean {
  return config() !== null
}

function requireConfig(): R2Config {
  const value = config()
  if (!value) throw new Error('R2 is not configured')
  return value
}

function objectUrl({ R2_ENDPOINT, R2_BUCKET }: R2Config, key: string): string {
  const path = key.split('/').map(encodeURIComponent).join('/')
  return `${R2_ENDPOINT.replace(/\/$/, '')}/${R2_BUCKET}/${path}`
}

async function presign(method: 'GET' | 'PUT', key: string, expiresSeconds: number, headers: Record<string, string> = {}) {
  const r2 = requireConfig()
  const url = new URL(objectUrl(r2, key))
  url.searchParams.set('X-Amz-Expires', String(expiresSeconds))
  // also sign Content-Type
  const signed = await r2.client.sign(new Request(url, { method, headers }), {
    aws: { signQuery: true, allHeaders: true },
  })
  return signed.url
}

export async function presignUpload(key: string, contentType: string, expiresSeconds: number) {
  const headers = { 'content-type': contentType }
  return { url: await presign('PUT', key, expiresSeconds, headers), headers }
}

export function presignDownload(key: string, expiresSeconds: number): Promise<string> {
  return presign('GET', key, expiresSeconds)
}

export async function headObject(key: string): Promise<{ sizeBytes: number; contentType: string } | null> {
  const r2 = requireConfig()
  const response = await r2.client.fetch(objectUrl(r2, key), { method: 'HEAD' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`R2 HEAD failed with status ${response.status}`)
  return {
    sizeBytes: Number(response.headers.get('content-length') ?? 0),
    contentType: response.headers.get('content-type') ?? '',
  }
}

export async function deleteObject(key: string): Promise<void> {
  const r2 = requireConfig()
  const response = await r2.client.fetch(objectUrl(r2, key), { method: 'DELETE' })
  if (!response.ok && response.status !== 404) throw new Error(`R2 DELETE failed with status ${response.status}`)
}
