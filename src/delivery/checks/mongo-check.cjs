const { MongoClient } = require('/opt/deps/node_modules/mongodb');
async function check() {
  const client = new MongoClient(process.env.MONGODB_URI, {serverSelectionTimeoutMS:5000});
  try {
    await client.connect();
    const db = client.db();
    for (const name of await db.listCollections({}, {nameOnly:true}).toArray()) {
      if (await db.collection(name.name).findOne({title:process.argv[2]}, {projection:{_id:1}})) return;
    }
    throw Error('Expected the created title in the assigned MongoDB database after restart.');
  } finally { await client.close(); }
}
check().catch(() => { console.error('Missing MongoDB record after restart. Use client.db() and a title field.'); process.exitCode=1; });
