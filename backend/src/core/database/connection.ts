import mongoose from "mongoose";
import dns from "node:dns";
import { logger } from "../utils/logger";

// Export transaction helpers
export { supportsTransactions, withTransactionSafe } from "./transaction";

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

// Ensure IPv4 is prioritized in dual-stack environments
try {
  if (typeof (dns as any).setDefaultResultOrder === "function") {
    (dns as any).setDefaultResultOrder("ipv4first");
  }
} catch {
  // Ignore
}

let cached = (global as any).mongoose;

if (!cached) {
  cached = (global as any).mongoose = { conn: null, promise: null, listenersBound: false };
}

/**
 * Clears the cached Mongoose connection handle so the next `connectToDatabase()`
 * establishes a fresh connection after a network/socket drop.
 */
export function resetDatabaseConnectionCache() {
  cached.conn = null;
  cached.promise = null;
}

/**
 * Connects to MongoDB using a cached connection if available.
 * This prevents creating multiple connections during Next.js hot reloads.
 * Strictly connects to the URI defined in process.env.MONGODB_URI or process.env.DATABASE_URL.
 */
export async function connectToDatabase() {
  const uri = (process.env.MONGODB_URI || process.env.DATABASE_URL || "").trim();
  if (!uri) {
    if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") {
      logger.warn("MONGODB_URI is not defined. Skipping DB connection for static build phase.");
      return null;
    }
    throw new Error("Please define the MONGODB_URI environment variable inside .env");
  }

  // Only apply public DNS servers for mongodb+srv:// if in local development, NEVER in serverless
  if (!isServerless && uri.startsWith("mongodb+srv://")) {
    try {
      dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
    } catch {
      // Ignore if restricted
    }
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // If connection dropped/disconnected, clear stale handle so Mongoose reconnects cleanly instead of throwing 500
  if (cached.conn && mongoose.connection.readyState !== 2) {
    cached.conn = null;
    cached.promise = null;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: 20,
      minPoolSize: 2,
      maxIdleTimeMS: 120000,
      heartbeatFrequencyMS: 10000,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    };

    if (!cached.listenersBound) {
      cached.listenersBound = true;
      mongoose.connection.on("disconnected", () => {
        resetDatabaseConnectionCache();
      });
      mongoose.connection.on("error", () => {
        resetDatabaseConnectionCache();
      });
    }

    logger.info("Connecting to MongoDB...");
    cached.promise = mongoose.connect(uri, opts).then((mongooseInstance) => {
      logger.info("Successfully connected to MongoDB");

      // Initialize Background Workers and Cron Jobs asynchronously so the first HTTP request is never blocked
      if (process.env.NODE_ENV !== "test" && !isServerless && !cached.workersInitialized) {
        cached.workersInitialized = true;
        setImmediate(async () => {
          try {
            const { initCronJobs } = await import("../cron/order.cron");
            await import("../queue/email.worker");
            await import("../queue/migration.worker");
            initCronJobs();
            logger.info("Enterprise Background Workers and Cron Jobs successfully initialized!");
          } catch (workerErr) {
            cached.workersInitialized = false;
            logger.error(workerErr, "Failed to initialize background workers");
          }
        });
      }

      return mongooseInstance;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e: any) {
    cached.promise = null;
    logger.error(e, "Error connecting to MongoDB");
    throw e;
  }

  return cached.conn;
}
