# Weather Agent

A small CLI experiment that lets a Gemini-powered agent answer weather questions for a handful of hard-coded Indian cities. The agent follows a PLAN → ACTION → OBSERVATION loop and calls a simple `getWeatherDetails(city)` tool to produce answers.

## Prerequisites

- [Bun](https://bun.com) ≥ 1.1 — Bun is used for dependency management and running the script.
- A Gemini API key with access to the `gemini-2.0-flash` family.

## Setup

1. Install dependencies:
   ```sh
   bun install
   ```
2. Create a `.env` file that sets your Gemini key:
   ```sh
   echo "GEMINI_API_KEY=your-key-here" > .env
   ```

## Running the agent

```sh
bun run index.js
```

You will be prompted for natural-language questions. The agent will think through the steps, call the weather tool, and respond using structured JSON messages.

## Notes

- The tool currently returns mock temperatures for a predefined list of cities. Extend `getWeatherDetails` if you need live data.
- Logs show each PLAN/ACTION/OBSERVATION stage to make reasoning transparent.

