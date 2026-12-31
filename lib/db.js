import { MongoClient, BSON } from 'mongodb'

let dbPromise = null

export async function connectToMongo() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const client = new MongoClient(process.env.MONGO_URL)
      await client.connect()
      return client.db(process.env.DB_NAME || 'iltmc')
    })().catch((e) => { dbPromise = null; throw e })
  }
  return dbPromise
}

export async function getCollection(name) {
  const database = await connectToMongo()
  return database.collection(name)
}

// Exports every collection as canonical EJSON arrays, in stable name order.
export async function exportDatabase() {
  const db = await connectToMongo()
  const collections = await db.listCollections().toArray()
  const names = collections.map(c => c.name).sort((a, b) => a.localeCompare(b))
  const data = {}
  let documentCount = 0
  for (const name of names) {
    const docs = await db.collection(name).find({}).toArray()
    data[name] = docs
    documentCount += docs.length
  }
  return { data, collectionCount: names.length, documentCount }
}

export function stringifyEJSON(value) {
  return BSON.EJSON.stringify(value, undefined, 2, { relaxed: false })
}
