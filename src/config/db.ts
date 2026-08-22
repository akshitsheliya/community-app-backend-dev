import { createPool } from "mysql2/promise";
import dotenv from "dotenv";
dotenv.config();

const isLocalHost = process.env.DB_HOST === "localhost" || process.env.DB_HOST === "127.0.0.1";

export const dbPool = createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: !isLocalHost ? { minVersion: "TLSv1.2", rejectUnauthorized: false } : undefined,
});