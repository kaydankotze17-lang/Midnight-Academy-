<div align="center">
  <img src="src/assets/images/academy_crest_1796132949478.jpg" alt="Midnight Academy Crest" width="110" />
  <h1>Midnight Academy</h1>
  <p>
    <strong>Moderation Training Bot, Interactive Scenario Engine &amp; Instructor Dashboard for Midnight Staff</strong>
  </p>

  <p>
    <a href="https://discord.gg/mrBCyGQcwY">
      <img src="https://img.shields.io/badge/Discord-Join%20Official%20Server-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join Official Discord Server" />
    </a>
    <img src="https://img.shields.io/badge/discord.js-v14-1D4ED8?style=for-the-badge&logo=discord&logoColor=white" alt="discord.js v14" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-3B82F6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/SQLite-WAL%20Mode-0F172A?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
  </p>

  <p>
    <a href="https://discord.gg/mrBCyGQcwY"><strong>Official Discord Server: discord.gg/mrBCyGQcwY</strong></a>
  </p>
</div>

---

## Overview

**Midnight Academy** is the dedicated Discord bot and training workspace for preparing Midnight moderation staff across realistic, dynamic moderation situations before promotion.

- **Official Discord Server:** [https://discord.gg/mrBCyGQcwY](https://discord.gg/mrBCyGQcwY)
- **Live Discord-First Training:** Run scenarios, inspect evidence, execute Sapphire commands, coordinate team drills, issue certificates, and review reports natively inside Discord.
- **Owner & Instructor Web Dashboard:** Manage staff hierarchy, create/publish scenarios, inspect audit logs, review evaluations, and track promotion readiness.

---

## Key Features

- **Automatic Server Provisioning** — Automatically creates and configures all 8 Academy roles, 3 categories, and 8 channels with permission overwrites on startup or via `/academy setup`.
- **Dynamic Scenario Engine (12+ Scenarios)** — Covers Beginner, Intermediate, Advanced, and Expert scenarios including harassment, bullying, spam/flooding, raids, false reports, conflicting evidence, staff misconduct, permission abuse, privacy violations, appeals, and friend protection.
- **Evidence Locker & Investigation** — Trainees inspect message records, deleted/edited message logs, witness statements, prior warnings, and screenshots via a Discord select menu before taking action.
- **Sapphire Command Practice** — Supports `.`, `*`, and `!` prefixes interchangeably with full syntax, duration, reason, cooldown, and rank-hierarchy checks:
  - **Trial Moderator:** `.warn`, `.mute`
  - **Moderator:** inherits + `.kick`
  - **Chief Moderator / Executive Admin:** inherits + `.ban`
- **10-Dimension Evaluation & Mistake Review** — Evaluates decision-making, fairness, communication, evidence handling, permission accuracy, proportionality, professionalism, conflict management, and escalation judgement.
- **Private Trainee Reports & Advisory Readiness** — Reports are restricted strictly to the trainee and authorized instructors; training scores inform owner promotion reviews without ever auto-promoting.
- **Instructor Live Controls** — Pause, resume, stop, inject unexpected developments, post commentary, override scores, create scenarios via Discord modal, launch replays, and announce RSVP training cohorts.

---

## Automated Discord Server Structure

When the bot starts (`npm run bot`) or an administrator runs `/academy setup`, Midnight Academy automatically builds and configures the server:

### Roles (`ACADEMY_ROLE_SPECS`)
| Role | Access Tier | Synced Via |
| :--- | :--- | :--- |
| `Academy Owner` | Full Administrator | Server Owner |
| `Instructor` | Scenario Creator, Live Controls, Private Reports | `/academy staff` |
| `Executive Admin` | Full Sapphire Hierarchy (`.warn`, `.mute`, `.kick`, `.ban`) | `/academy staff` |
| `Chief Moderator` | `.warn`, `.mute`, `.kick`, `.ban` | `/academy staff` |
| `Moderator` | `.warn`, `.mute`, `.kick` | `/academy staff` |
| `Trial Moderator` | `.warn`, `.mute` | `/academy staff` |
| `Academy Trainee` | Standard Academy Training Access | Auto-assigned on sync |
| `Academy Observer` | Read-only Observation in Training Channels | Manual Assignment |

### Categories & Channels
| Category | Channel | Visibility & Purpose |
| :--- | :--- | :--- |
| **MIDNIGHT ACADEMY — INFO** | `#academy-announcements` | Public read-only · Cohort schedules with RSVP buttons & updates |
| **MIDNIGHT ACADEMY — INFO** | `#academy-rules` | Public read-only · Conduct standards & Sapphire hierarchy |
| **MIDNIGHT ACADEMY — TRAINING** | `#scenario-room` | Public training · Live interactive moderation scenarios |
| **MIDNIGHT ACADEMY — TRAINING** | `#staff-responses` | Public training · Sapphire command execution & feedback |
| **MIDNIGHT ACADEMY — TRAINING** | `#training-results` | Public read-only · Completed evaluations & certificates |
| **MIDNIGHT ACADEMY — TRAINING** | `#staff-discussion` | Public training · Team coordination & scenario debriefs |
| **MIDNIGHT ACADEMY — STAFF & REPORTS** | `#instructor-room` | Private (Instructors & Owner) · Live controls & audit feed |
| **MIDNIGHT ACADEMY — STAFF & REPORTS** | `#training-reports` | Restricted · Private reports delivered via `/report` |

---

## Slash Commands

| Command | Access | Description |
| :--- | :--- | :--- |
| `/academy info` | Everyone | Display Academy channels, Sapphire hierarchy, and policies |
| `/academy setup` | Admin / Owner | Provision all roles, categories, channels, and permissions |
| `/academy staff` | Admin / Owner | Assign staff ranks, toggle Instructor access, and sync Discord roles |
| `/academy settings` | Admin / Owner | Toggle leaderboard, adaptive difficulty, and command cooldowns |
| `/academy schedule` | Instructor / Admin | Schedule cohorts and post RSVP announcements to `#academy-announcements` |
| `/academy certificate` | Instructor / Admin | Issue a training certificate and post to `#training-results` |
| `/academy analytics` | Instructor / Admin | View Academy completion, pass rates, and team averages |
| `/academy reset` | Admin / Owner | Reset a trainee's progress with audit logging |
| `/train` | Everyone | Launch a Solo or Team scenario directly in `#scenario-room` |
| `/scenarios` | Everyone | Browse published scenarios filtered by difficulty |
| `/assessment` | Everyone | Start a formal graded moderation assessment |
| `/progress` | Everyone | View personal training stats and adaptive difficulty |
| `/leaderboard` | Everyone | View holistic consistency & improvement standings (when enabled) |
| `/report` | Trainee / Instructor | View a private performance report ephemerally |
| `/scenario start \| stop \| pause \| resume` | Instructor | Start and control live training sessions |
| `/scenario intervene` | Instructor | Inject new events, post commentary, or override evaluation scores |
| `/scenario create \| edit \| delete` | Instructor | Open the Discord Modal Creator, publish/edit, or delete scenarios |
| `/scenario replay \| assign` | Instructor | Start a replay attempt or assign a scenario to a trainee |

---

## Project Architecture

```text
src/
├── core/
│   ├── types.ts            # Domain models (staff, scenarios, evidence, evaluations, logs)
│   ├── permissions.ts      # Rank hierarchy, Sapphire command access & report RBAC
│   ├── sapphire.ts         # Prefix parser (., *, !), syntax & duration validation
│   ├── engine.ts           # Dynamic branching engine, evidence unlocks & interventions
│   ├── evaluator.ts        # 10-dimension scoring, Mistake Review & Promotion Readiness
│   └── seedScenarios.ts    # 12 built-in training scenarios (Beginner -> Expert)
├── db/
│   └── database.ts         # SQLite persistence (better-sqlite3, WAL mode)
├── bot/
│   ├── provisioner.ts      # Auto-creates Discord roles, categories, channels & overwrites
│   ├── commands.ts         # Slash command definitions
│   ├── handlers.ts         # Command, select menu, modal, button & message handlers
│   ├── embeds.ts           # Discord embeds, action rows & Scenario Creator modal
│   ├── registerCommands.ts # Guild slash command deployment script
│   └── index.ts            # Discord bot entrypoint
├── components/             # React + Tailwind dashboard & simulation workbench
└── server.ts               # Express + Vite server (port 3000)
```

---

## Setup & Installation

### 1. Discord Developer Portal Setup
Enable the following **Privileged Gateway Intents** for your bot:
- **Message Content Intent**
- **Server Members Intent**

Invite the bot to your Midnight Academy Discord server with these permissions:
- `Manage Roles`, `Manage Channels`, `Send Messages`, `Embed Links`, `Manage Messages`, `Read Message History`

### 2. Install & Configure
```bash
npm install
cp .env.example .env
```

Set your environment variables in `.env`:
```env
DISCORD_BOT_TOKEN=your_bot_token
DISCORD_CLIENT_ID=your_client_id
ACADEMY_GUILD_ID=your_academy_server_id
ACADEMY_DB_PATH=./data/midnight_academy.db
ACADEMY_ADMIN_PASSCODE=your_optional_dashboard_passcode
PUTER_AUTH_TOKEN=your_optional_puter_token_for_discord_bot
```

### 3. Deploy Commands & Run
```bash
# Run unit & provisioning tests
npm test

# Register slash commands to your Academy Discord server
npm run bot:register

# Start the Discord bot (auto-provisions roles & channels on ready)
npm run bot

# Start the Owner & Instructor Web Dashboard (http://localhost:3000)
npm run dev
```

### 4. Production Build
```bash
npm run build
npm start
```

---

<div align="center">
  <p>Built for <strong>Midnight</strong> Moderation Staff · <a href="https://discord.gg/mrBCyGQcwY">Join our Official Discord Server</a></p>
</div>
