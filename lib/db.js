import mongoose from "mongoose";

const onlineUri = process.env.MONGO_URI;
const offlineUri = process.env.MONGO_URI_LOCAL || process.env.MONGO_URI;
const useOnline = process.env.USE_ONLINE_DB === "true";

const uri = useOnline ? onlineUri : offlineUri;

// BUG-09 FIX: Clear cached promise on rejection so subsequent db() calls can retry.
// Previously, a rejected promise was permanently cached in global._mongooseConnectionPromise,
// meaning all future db() calls would fail even after MongoDB recovered.
function createConnectionPromise() {
  return mongoose
    .connect(uri, {
      serverSelectionTimeoutMS: 5000,
    })
    .then((conn) => {
      console.log(
        `✅ Connected to ${useOnline ? "Online" : "Offline"} MongoDB (${
          conn.connection.name
        })`
      );
      return conn;
    })
    .catch((err) => {
      console.error("❌ MongoDB connection error:", err);
      // Clear the cached promise so the next call to db() will retry
      global._mongooseConnectionPromise = null;
      throw err;
    });
}

// Export the active connection (await db() before use)
export default async function db() {
  if (!global._mongooseConnectionPromise) {
    global._mongooseConnectionPromise = createConnectionPromise();
  }
  return global._mongooseConnectionPromise;
}
