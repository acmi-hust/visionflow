import { Queue } from 'bullmq'
import { redis } from './redis'

/*
 * The API adds jobs here and returns immediately. worker.ts, a separate process, runs them,
 * so slow work never blocks a request. Jobs carry only IDs: no personal data in Redis.
 */

export type VideoJob = { exerciseId: string }
export type SkeletonJob = { sessionId: string }

export const VIDEO_QUEUE = 'video-transcode'
export const SKELETON_QUEUE = 'skeleton-processing'

let videoQueue: Queue<VideoJob> | undefined
let skeletonQueue: Queue<SkeletonJob> | undefined

/** Created lazily so importing queue names or API routers in unit tests does not connect to Redis. */
export function getVideoQueue() {
  return (videoQueue ??= new Queue<VideoJob>(VIDEO_QUEUE, { connection: redis }))
}

export function getSkeletonQueue() {
  return (skeletonQueue ??= new Queue<SkeletonJob>(SKELETON_QUEUE, { connection: redis }))
}
