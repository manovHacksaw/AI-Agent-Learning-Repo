import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { todosTable } from './schema';
import { Pool } from 'pg';

const connectionString = process.env.NEON_DB;

if (!connectionString) {
  throw new Error('NEON_DB environment variable is not set. Please update your .env file.');
}

export const pool = new Pool({
  connectionString,
  ssl: {
    rejectUnauthorized: false,
  },
});

export const db = drizzle(pool);

export async function testConnection(): Promise<void> {
  try {
    const result = await pool.query<{ now: string }>('select now() as now');
    console.log('Database connection successful at', result.rows[0]?.now);

    const inserted = await db
      .insert(todosTable)
      .values({ title: 'Test Todo', description: 'This is a test todo' })
      .returning();
    console.log('Inserted sample todo:', inserted[0]);
  } catch (error) {
    console.error('Database connection failed');
    throw error;
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  testConnection().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

