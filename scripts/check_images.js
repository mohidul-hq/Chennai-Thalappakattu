const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { MongoClient } = require('mongodb');
const uri = 'mongodb+srv://chennaithalappakattu_db_user:KEiA2r4nXKNSdZYE@chennaithalappakattudb.4wv8bip.mongodb.net/?retryWrites=true&w=majority';
const client = new MongoClient(uri);

async function check() {
  await client.connect();
  const adminDb = client.db().admin();
  const dbs = await adminDb.listDatabases();
  console.log('All DBs:', dbs.databases.map(d => d.name));

  for (const d of dbs.databases) {
    if (['admin', 'local', 'sample_mflix'].includes(d.name)) continue;
    const curDb = client.db(d.name);
    const cols = await curDb.listCollections().toArray();
    console.log(`\nDB: ${d.name}`);
    for (const c of cols) {
      const count = await curDb.collection(c.name).countDocuments();
      console.log(`  - ${c.name}: ${count}`);
      if (c.name === 'menu_items') {
        const withImg = await curDb.collection(c.name).find({ image: { $exists: true, $ne: '' } }).toArray();
        console.log(`    with non-empty image: ${withImg.length}`);
        if (withImg.length > 0) {
          console.log(`    sample:`, withImg.slice(0, 3).map(x => ({ name: x.name, image: x.image })));
        }
      }
    }
  }
  await client.close();
}
check().catch(console.error);
