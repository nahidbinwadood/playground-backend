import { MongoMemoryReplSet } from 'mongodb-memory-server';

// One mongod for the whole run; each test file gets its own database (setup.mjs).
// Blog updates run inside a transaction, which MongoDB only allows on a
// replica set. A single member is enough.
export default async function globalSetup({ provide }) {
  const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  provide('mongoUri', mongod.getUri());

  return async () => {
    await mongod.stop();
  };
}
