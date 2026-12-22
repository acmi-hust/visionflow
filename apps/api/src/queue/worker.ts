import { Worker } from 'bullmq'
import { SKELETON_QUEUE, VIDEO_QUEUE, type SkeletonJob, type VideoJob } from './queues'
import { redis } from './redis'

const workers = [
  new Worker<VideoJob>(
    VIDEO_QUEUE,
    async () => {
      throw new Error('Week 3: transcode the reference video with FFmpeg')
    },
    { connection: redis },
  ),
  new Worker<SkeletonJob>(
    SKELETON_QUEUE,
    async () => {
      throw new Error('Week 4: compute session metrics and compress the skeleton file')
    },
    { connection: redis },
  ),
]

for (const worker of workers) {
  worker.on('failed', (job, error) => console.error(`${worker.name} job ${job?.id}:`, error.message))
  worker.on('error', (error) => console.error(`${worker.name}:`, error.message))
}

console.log(`Worker is listening to: ${workers.map((worker) => worker.name).join(', ')}`)
