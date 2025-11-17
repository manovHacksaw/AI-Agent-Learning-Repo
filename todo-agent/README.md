# Todo Agent

An interactive CLI assistant that manages todos with the help of Gemini, Drizzle ORM, and a Postgres (Neon) database. The agent reasons through PLAN → ACTION → OBSERVATION loops and invokes CRUD tools implemented in `src/index.ts`.

## Prerequisites

- [Bun](https://bun.com) ≥ 1.1
- Postgres database URL (Neon works great)
- Gemini API key with access to `gemini-2.5-flash`

## Environment

Create `./.env` with:

```
GEMINI_API_KEY=your-gemini-key
NEON_DB=postgres://user:password@host/db
```

## Install & run

```sh
bun install

# Optional: verify database connectivity
bun run src/db.ts

# Start the assistant
bun run src/index.ts
```

## Database tooling

- Schema definitions live in `src/schema.ts`.
- Drizzle migrations are stored in `drizzle/`.
- Use the bundled scripts (`bun run drizzle-kit ...`) if you need schema changes.

## Features

- Natural-language todo creation, updates, searches, and deletions
- Structured tool responses logged to the console for debugging
- Manual helpers such as `list todos` and `test create:<title>` commands for quick checks

