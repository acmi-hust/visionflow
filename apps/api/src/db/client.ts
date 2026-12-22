import { MongoClient } from 'mongodb'
import { env } from '../env'

// The driver keeps a connection pool, so the whole API shares this one client.
export const mongoClient = new MongoClient(env.MONGODB_URI, {
  serverSelectionTimeoutMS: 3000, // Report "database is down" after 3s, not the default 30s
})

/** The database name comes from MONGODB_URI. */
export const db = mongoClient.db()
