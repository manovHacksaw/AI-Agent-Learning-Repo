import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const databaseUrl = process.env.NEON_DB;

if (!databaseUrl) {
  throw new Error('Missing NEON_DB environment variable for Drizzle configuration.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: databaseUrl,
  },
});

