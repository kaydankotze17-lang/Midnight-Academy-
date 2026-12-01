# Midnight Academy

Discord moderation training bot, interactive scenario engine, Sapphire command practice, and Owner/Instructor Dashboard for **Midnight** staff.

---

## Architecture

- `src/core/` — Pure, testable TypeScript domain modules:
  - `types.ts`: Domain models for staff ranks, scenarios, fictional members, evidence, sessions, evaluations, reports, schedules, certificates, and audit logs.
  - `permissions.ts`: Midnight rank hierarchy (`Trial Moderator` < `Moderator` < `Chief Moderator` < `Executive Admin`), Sapphire command inheritance, and strict private-report RBAC.
  - `sapphire.ts`: Parser and simulator for `.`, `*`, and `!` prefixes (`warn`, `mute`, `kick`, `ban`), duration validation, syntax checks, and rank verification.
  - `engine.ts`: Branching simulation engine supporting natural message pacing, evidence inspection unlocks, free-text de-escalation, Sapphire cooldowns, team roles, instructor interventions, and replays.
  - `evaluator.ts`: 10-dimension scoring, Mistake Review generator, advisory Promotion Readiness calculator (never auto-promotes), adaptive difficulty recommender, and non-punitive leaderboard standings.
  - `seedScenarios.ts`: 12 realistic moderation scenarios across Beginner, Intermediate, Advanced, and Expert difficulties.
- `src/db/database.ts` — SQLite persistence (`better-sqlite3`, WAL mode, parameterized queries) shared by both the Discord bot and dashboard server.
- `src/bot/` — Standalone `discord.js` v14 bot:
  - `commands.ts`: Slash command definitions (`/academy`, `/train`, `/scenarios`, `/progress`, `/assessment`, `/leaderboard`, `/report`, `/scenario *`, `/academy *`).
  - `handlers.ts`: Slash command handlers, button interaction handlers, and live `#scenario-room` / `#staff-responses` / `#staff-discussion` message listeners.
  - `embeds.ts`: Dark OLED/navy Discord embeds and action rows.
  - `registerCommands.ts`: Guild-scoped slash command deployment script.
  - `index.ts`: Standalone Discord bot entry point.
- `server.ts` — Express + Vite full-stack server on port `3000` powering the Owner/Instructor Dashboard and web Simulation Workbench.

---

## Automated Discord Server Provisioning (Roles, Categories & Channels)

On startup (`npm run bot`) — or on demand via `/academy setup` — Midnight Academy automatically creates and configures all Discord roles, categories, channels, and permission overwrites inside your dedicated **Midnight Academy** server (`ACADEMY_GUILD_ID`):

- **Roles created**: `Academy Owner`, `Instructor`, `Executive Admin`, `Chief Moderator`, `Moderator`, `Trial Moderator`, `Academy Trainee`, `Academy Observer` (synced automatically via `/academy staff @member`).
- **Categories & Channels created**:
  - `MIDNIGHT ACADEMY — INFO`: `#academy-announcements`, `#academy-rules`
  - `MIDNIGHT ACADEMY — TRAINING`: `#scenario-room`, `#staff-responses`, `#training-results`, `#staff-discussion`
  - `MIDNIGHT ACADEMY — STAFF & REPORTS`: `#instructor-room` (private to Instructors & Owner), `#training-reports` (restricted; private reports delivered ephemerally via `/report`)

Required Bot Intents & Permissions in the Discord Developer Portal:
- Intents: **Message Content Intent** and **Server Members Intent**
- Bot Permissions: **Manage Roles**, **Manage Channels**, **Send Messages**, **Embed Links**, **Manage Messages**, **Read Message History**

---

## Installation & Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `DISCORD_BOT_TOKEN` — Token for the separate Midnight Academy bot
   - `DISCORD_CLIENT_ID` — Application Client ID
   - `ACADEMY_GUILD_ID` — Guild ID of the dedicated Midnight Academy Discord server
   - `DB_PATH=./data/midnight_academy.db`
   - `ACADEMY_ADMIN_PASSCODE` — Optional passcode for Owner/Instructor web dashboard elevation

3. Run unit tests:
   ```bash
   npm test
   ```

4. Register Discord slash commands to your Academy server:
   ```bash
   npm run bot:register
   ```

5. Start the standalone Discord bot and/or Web Dashboard:
   ```bash
   # Start the standalone Discord bot
   npm run bot

   # Start the Owner & Instructor Dashboard + Web Simulator (port 3000)
   npm run dev
   ```

6. Production build & start:
   ```bash
   npm run build
   npm start
   ```
