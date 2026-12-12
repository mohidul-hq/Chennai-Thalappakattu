const { MongoClient } = require('mongodb');

async function main() {
  const uri = process.env.STAGING_MONGODB_URI;
  const dbName = process.env.STAGING_MONGODB_DB;
  if (!uri || !dbName) {
    throw new Error('STAGING_MONGODB_URI and STAGING_MONGODB_DB are required');
  }
  if (/mongodb(?:\+srv)?:\/\/[^@]*@(?:.*production.*)/i.test(uri)) {
    throw new Error('Refusing to run against a production-looking MongoDB URI');
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const counters = db.collection('counters');

  const duplicates = await counters.aggregate([
    { $group: { _id: { outletId: '$outletId', name: '$name' }, ids: { $push: '$_id' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();

  if (duplicates.length > 0) {
    for (const duplicate of duplicates) {
      const docs = await counters
        .find({ outletId: duplicate._id.outletId, name: duplicate._id.name })
        .sort({ value: -1, updatedAt: -1 })
        .toArray();
      const keep = docs[0];
      const removeIds = docs.slice(1).map((doc) => doc._id);
      if (removeIds.length > 0) {
        await counters.deleteMany({ _id: { $in: removeIds } });
      }
      await counters.updateOne(
        { _id: keep._id },
        { $set: { outletId: duplicate._id.outletId, name: duplicate._id.name } },
      );
    }
  }

  await counters.dropIndex('outletId_1_name_1').catch((error) => {
    if (error?.codeName !== 'IndexNotFound') throw error;
  });
  await counters.createIndex(
    { outletId: 1, name: 1 },
    { name: 'outletId_1_name_1_unique', unique: true },
  );

  const index = await counters.indexes();
  const unique = index.find((item) => item.name === 'outletId_1_name_1_unique');
  if (!unique?.unique) throw new Error('Counter uniqueness index verification failed');
  await client.close();
  console.log(`Verified ${duplicates.length} duplicate counter groups reconciled`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
