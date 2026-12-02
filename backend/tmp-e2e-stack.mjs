// Scratch launcher for browser testing only - delete after the E2E run.
//
// Boots the real Express app against an in-memory MongoDB so the register and
// recovery flows can be exercised end to end without writing a single test
// account into the development database.
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'e2e-only-secret-not-a-real-one';
process.env.CLIENT_URL = 'http://localhost:5174';

const { MongoMemoryServer } = await import('mongodb-memory-server');
const mongod = await MongoMemoryServer.create();

process.env.MONGO_URI = mongod.getUri('campus_clubs_e2e');

const mongoose = (await import('mongoose')).default;

await mongoose.connect(process.env.MONGO_URI);

const app = (await import('./app.js')).default;

app.listen(8010, '127.0.0.1', () => {
  console.log('E2E API listening on http://localhost:8010/api');
});
