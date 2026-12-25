import mongoose from 'mongoose';

// Note: request values are always coerced to strings/numbers before they reach a query
// (see validation helpers in routes), so JSON bodies like { "email": { "$ne": null } }
// can't inject query operators.
mongoose.set('strictQuery', true);

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI || '';
  if (!uri) {
    throw new Error('MONGODB_URI is not set. Add your MongoDB Atlas connection string to .env.');
  }
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 15_000,
    dbName: process.env.MONGODB_DB_NAME || undefined,
  });
  console.log(`MongoDB connected (db: ${mongoose.connection.name})`);
  return mongoose.connection;
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}
