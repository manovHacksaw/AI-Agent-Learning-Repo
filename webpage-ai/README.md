# Webpage AI

A Bun script that:
1. Scrapes a seed URL, collecting page text plus internal/external links.
2. Embeds the content with Google Gemini.
3. Stores the vectors in a local [Chroma](https://www.trychroma.com/) instance.
4. Runs retrieval-augmented queries via Gemini using the stored context.

## Prerequisites

- Bun ≥ 1.3
- Docker (for running the bundled `docker-compose.yml` Chroma service)
- Google Generative AI API key (`GEMINI_API_KEY`)

## Setup

1. Install dependencies
   ```sh
   bun install
   ```
2. Start Chroma
   ```sh
   docker compose up -d
   ```
3. Configure environment
   ```sh
   echo "GEMINI_API_KEY=your-key-here" > .env
   ```

## Running

- Update `ingest("https://example.com")` or invoke `chat("your question")` inside `index.ts` as needed.
- Then execute:
  ```sh
  bun run index.ts
  ```

Logs show scraping progress, link traversal, embedding creation, and Gemini answers.
