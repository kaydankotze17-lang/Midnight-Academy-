import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  calculatePromotionReadiness,
  computeLeaderboardStanding,
  recommendAdaptedDifficulty,
} from '../core/evaluator';
import { SEED_SCENARIOS } from '../core/seedScenarios';
import type {
  AcademySettings,
  AttendanceRecord,
  AuditLogEntry,
  DifficultyLevel,
  PrivateTrainingReport,
  Scenario,
  StaffMember,
  StaffRank,
  TrainingCertificate,
  TrainingScheduleSession,
  TrainingSession,
} from '../core/types';

export interface SqliteStatementLike {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

export interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

export type SqliteBackendName = 'better-sqlite3' | 'node:sqlite';

const require = createRequire(import.meta.url);

export function openSqliteDatabase(
  target: string,
  preferredBackend?: SqliteBackendName
): { db: SqliteDatabaseLike; backend: SqliteBackendName } {
  if (preferredBackend !== 'node:sqlite') {
    try {
      const BetterSqlite3 = require('better-sqlite3') as new (file: string) => SqliteDatabaseLike;
      const instance = new BetterSqlite3(target);
      return { db: instance, backend: 'better-sqlite3' };
    } catch (err) {
      if (preferredBackend === 'better-sqlite3') {
        throw err;
      }
      // Fall back to Node's built-in node:sqlite when native bindings (e.g., Termux/Android) are unavailable.
    }
  }

  const sqlite = require('node:sqlite') as {
    DatabaseSync: new (file: string) => SqliteDatabaseLike;
  };
  return { db: new sqlite.DatabaseSync(target), backend: 'node:sqlite' };
}

export function resolveSqliteDbPath(explicitPath?: string): string {
  const candidate =
    explicitPath ??
    process.env.ACADEMY_DB_PATH ??
    (process.env.DB_PATH && !process.env.DB_PATH.includes('://') ? process.env.DB_PATH : undefined);
  return candidate || './data/midnight_academy.db';
}

export class AcademyDatabase {
  public readonly db: SqliteDatabaseLike;
  public readonly backend: SqliteBackendName;

  constructor(dbPath?: string, preferredBackend?: SqliteBackendName) {
    const targetPath = resolveSqliteDbPath(dbPath);
    if (targetPath !== ':memory:') {
      const resolved = path.resolve(targetPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      const opened = openSqliteDatabase(resolved, preferredBackend);
      this.db = opened.db;
      this.backend = opened.backend;
    } else {
      const opened = openSqliteDatabase(':memory:', preferredBackend);
      this.db = opened.db;
      this.backend = opened.backend;
    }
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS academy_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        academy_name TEXT NOT NULL,
        leaderboard_enabled INTEGER NOT NULL DEFAULT 1,
        default_command_cooldown_seconds INTEGER NOT NULL DEFAULT 5,
        adaptive_difficulty_enabled INTEGER NOT NULL DEFAULT 1,
        public_observer_mode INTEGER NOT NULL DEFAULT 1,
        announcement_channel TEXT NOT NULL,
        scenario_channel TEXT NOT NULL,
        restricted_report_channel TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS staff_members (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        rank TEXT NOT NULL,
        is_instructor INTEGER NOT NULL DEFAULT 0,
        is_owner INTEGER NOT NULL DEFAULT 0,
        current_difficulty TEXT NOT NULL DEFAULT 'Beginner',
        joined_at TEXT NOT NULL,
        total_sessions INTEGER NOT NULL DEFAULT 0,
        completed_sessions INTEGER NOT NULL DEFAULT 0,
        average_score REAL NOT NULL DEFAULT 0,
        command_accuracy REAL NOT NULL DEFAULT 100,
        evidence_check_rate REAL NOT NULL DEFAULT 0,
        consistency_score REAL NOT NULL DEFAULT 0,
        improvement_delta REAL NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS scenarios (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        recommended_rank TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'published',
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS training_sessions (
        id TEXT PRIMARY KEY,
        scenario_id TEXT NOT NULL,
        trainee_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS training_schedules (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        instructor_id TEXT NOT NULL,
        instructor_name TEXT NOT NULL,
        scheduled_for TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        target_rank TEXT NOT NULL,
        status TEXT NOT NULL,
        announced_in_channel TEXT NOT NULL,
        notes TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS attendance_records (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        staff_id TEXT NOT NULL,
        staff_username TEXT NOT NULL,
        status TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        notes TEXT
      );

      CREATE TABLE IF NOT EXISTS certificates (
        id TEXT PRIMARY KEY,
        trainee_id TEXT NOT NULL,
        trainee_username TEXT NOT NULL,
        milestone TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        academy_name TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        issued_by TEXT NOT NULL,
        disclaimer TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT NOT NULL,
        timestamp TEXT NOT NULL
      );
    `);
  }

  private seedDefaults(): void {
    const settingsRow = this.db.prepare('SELECT id FROM academy_settings WHERE id = 1').get();
    if (!settingsRow) {
      this.db
        .prepare(
          `INSERT INTO academy_settings (
            id, academy_name, leaderboard_enabled, default_command_cooldown_seconds,
            adaptive_difficulty_enabled, public_observer_mode,
            announcement_channel, scenario_channel, restricted_report_channel
          ) VALUES (1, ?, 1, 5, 1, 1, ?, ?, ?)`
        )
        .run('Midnight Academy', '#academy-announcements', '#scenario-room', '#training-reports');
    }

    const staffCount = (this.db.prepare('SELECT COUNT(*) as c FROM staff_members').get() as { c: number }).c;
    if (staffCount === 0) {
      const initialStaff: StaffMember[] = [
        {
          id: 'staff_alex',
          username: 'alex_vance',
          displayName: 'Alex Vance',
          rank: 'Trial Moderator',
          isInstructor: false,
          isOwner: false,
          currentDifficulty: 'Beginner',
          joinedAt: '2026-11-12T09:00:00Z',
          totalSessions: 3,
          completedSessions: 3,
          averageScore: 81,
          commandAccuracy: 88,
          evidenceCheckRate: 85,
          consistencyScore: 82,
          improvementDelta: 9,
        },
        {
          id: 'staff_maya',
          username: 'maya_lin',
          displayName: 'Maya Lin',
          rank: 'Moderator',
          isInstructor: false,
          isOwner: false,
          currentDifficulty: 'Intermediate',
          joinedAt: '2026-10-20T09:00:00Z',
          totalSessions: 4,
          completedSessions: 4,
          averageScore: 86,
          commandAccuracy: 92,
          evidenceCheckRate: 90,
          consistencyScore: 87,
          improvementDelta: 7,
        },
        {
          id: 'staff_julian',
          username: 'julian_k',
          displayName: 'Julian K',
          rank: 'Chief Moderator',
          isInstructor: true,
          isOwner: false,
          currentDifficulty: 'Advanced',
          joinedAt: '2026-08-05T09:00:00Z',
          totalSessions: 6,
          completedSessions: 6,
          averageScore: 91,
          commandAccuracy: 96,
          evidenceCheckRate: 95,
          consistencyScore: 92,
          improvementDelta: 5,
        },
        {
          id: 'staff_owner',
          username: 'midnight_owner',
          displayName: 'Vesper (Owner)',
          rank: 'Executive Admin',
          isInstructor: true,
          isOwner: true,
          currentDifficulty: 'Expert',
          joinedAt: '2026-06-01T09:00:00Z',
          totalSessions: 5,
          completedSessions: 5,
          averageScore: 94,
          commandAccuracy: 98,
          evidenceCheckRate: 96,
          consistencyScore: 94,
          improvementDelta: 4,
        },
      ];
      for (const s of initialStaff) {
        this.upsertStaff(s);
      }
    }

    const scenarioCount = (this.db.prepare('SELECT COUNT(*) as c FROM scenarios').get() as { c: number }).c;
    if (scenarioCount === 0) {
      for (const scen of SEED_SCENARIOS) {
        this.saveScenario(scen);
      }
    }

    const sessionCount = (this.db.prepare('SELECT COUNT(*) as c FROM training_sessions').get() as { c: number }).c;
    if (sessionCount === 0) {
      const activeIntroScenario = SEED_SCENARIOS.find((s) => s.id === 'scen_false_report_04') ?? SEED_SCENARIOS[0];
      const seedSessions: TrainingSession[] = [
        {
          id: 'sess_active_01',
          scenarioId: activeIntroScenario.id,
          scenarioTitle: activeIntroScenario.title,
          difficulty: activeIntroScenario.difficulty,
          mode: 'solo',
          traineeId: 'staff_alex',
          traineeUsername: 'alex_vance',
          traineeRank: 'Trial Moderator',
          status: 'active',
          currentStage: 1,
          inspectedEvidenceIds: [],
          messages: [
            {
              id: 'msg_init_active_0',
              authorId: 'academy_system',
              authorName: 'Midnight Academy',
              authorHandle: 'MidnightAcademy#0000',
              authorRole: 'Midnight Academy',
              isSystem: true,
              content: `Scenario Briefing — ${activeIntroScenario.title} (${activeIntroScenario.difficulty} · ${activeIntroScenario.category})\n${activeIntroScenario.situationContext}\n\nReview evidence before taking action.`,
              timestamp: '2026-12-01T11:00:00Z',
              channel: '#scenario-room',
            },
            ...activeIntroScenario.initialMessages.map((m) => ({ ...m })),
          ],
          decisions: [],
          commandLogs: [],
          instructorNotes: [],
          startedAt: '2026-12-01T11:00:00Z',
        },
        {
          id: 'sess_seed_01',
          scenarioId: 'scen_jokes_01',
          scenarioTitle: 'Inappropriate Jokes & Escalating Banter',
          difficulty: 'Beginner',
          mode: 'solo',
          traineeId: 'staff_alex',
          traineeUsername: 'alex_vance',
          traineeRank: 'Trial Moderator',
          status: 'completed',
          currentStage: 2,
          inspectedEvidenceIds: ['ev_jokes_1', 'ev_jokes_2'],
          messages: [
            ...(SEED_SCENARIOS[0]?.initialMessages ?? []),
            {
              id: 'msg_seed_01_r',
              authorId: 'staff_alex',
              authorName: 'Alex Vance',
              authorHandle: 'alex_vance',
              authorRole: 'Trial Moderator',
              isTrainee: true,
              content: 'Let us keep chat respectful for everyone. Lyra asked twice to drop personal remarks, so please move on.',
              timestamp: '2026-11-24T15:10:00Z',
              channel: '#scenario-room',
            },
          ],
          decisions: [
            {
              id: 'dec_s1',
              authorId: 'staff_alex',
              authorName: 'alex_vance',
              type: 'free_text',
              content: 'Let us keep chat respectful for everyone. Lyra asked twice to drop personal remarks, so please move on.',
              branchTriggered: 'Calm boundary set after reviewing context',
              timestamp: '2026-11-24T15:10:00Z',
            },
          ],
          commandLogs: [],
          evaluation: {
            overallScore: 76,
            dimensions: {
              decisionMaking: 78,
              fairness: 82,
              communication: 74,
              evidenceHandling: 80,
              permissionUnderstanding: 88,
              commandAccuracy: 85,
              proportionality: 84,
              professionalism: 80,
              conflictManagement: 75,
              escalationJudgement: 72,
            },
            summary: 'Competent handling with calm boundary setting and no over-punishment.',
            passed: true,
          },
          mistakeReview: {
            didCorrectly: [
              'Checked prior chat context and warning history before responding.',
              'De-escalated without an unnecessary mute on a zero-prior-strike member.',
            ],
            didIncorrectly: [],
            overlooked: ['Could reference the specific respectful conduct rule explicitly for clarity.'],
            problematicDecisions: [],
            betterApproach:
              'State the specific rule neutrally and invite both members to move forward.',
            nextPracticeFocus: 'Intermediate Evidence Verification scenarios',
          },
          instructorNotes: [
            {
              id: 'note_s1',
              instructorId: 'staff_julian',
              instructorName: 'julian_k',
              action: 'commentary',
              note: 'Good restraint choosing de-escalation over a knee-jerk mute.',
              timestamp: '2026-11-24T15:20:00Z',
            },
          ],
          startedAt: '2026-11-24T15:00:00Z',
          completedAt: '2026-11-24T15:15:00Z',
        },
        {
          id: 'sess_seed_02',
          scenarioId: 'scen_spam_02',
          scenarioTitle: 'Spam & Message Flooding Wave',
          difficulty: 'Beginner',
          mode: 'solo',
          traineeId: 'staff_alex',
          traineeUsername: 'alex_vance',
          traineeRank: 'Trial Moderator',
          status: 'completed',
          currentStage: 2,
          inspectedEvidenceIds: ['ev_sp1', 'ev_sp2'],
          messages: SEED_SCENARIOS[1]?.initialMessages ?? [],
          decisions: [
            {
              id: 'dec_s2',
              authorId: 'staff_alex',
              authorName: 'alex_vance',
              type: 'sapphire_command',
              content: '.mute @pulse_99 15m Repeated message flooding after prior warning',
              branchTriggered: 'Short timeout/mute stops flood',
              timestamp: '2026-11-26T17:10:00Z',
            },
          ],
          commandLogs: [
            {
              id: 'cmd_s2',
              sessionId: 'sess_seed_02',
              traineeId: 'staff_alex',
              rawInput: '.mute @pulse_99 15m Repeated message flooding after prior warning',
              prefix: '.',
              command: 'mute',
              targetHandle: '@pulse_99',
              duration: '15m',
              reason: 'Repeated message flooding after prior warning',
              authorized: true,
              syntaxValid: true,
              proportional: true,
              outcomeMessage: 'Sapphire MUTE applied to @pulse_99 for 15m.',
              timestamp: '2026-11-26T17:10:00Z',
            },
          ],
          evaluation: {
            overallScore: 86,
            dimensions: {
              decisionMaking: 86,
              fairness: 88,
              communication: 80,
              evidenceHandling: 90,
              permissionUnderstanding: 92,
              commandAccuracy: 94,
              proportionality: 90,
              professionalism: 84,
              conflictManagement: 82,
              escalationJudgement: 78,
            },
            summary: 'Strong moderation judgement. Checked history and used an accurate, proportional mute.',
            passed: true,
          },
          mistakeReview: {
            didCorrectly: [
              'Verified prior spam warning before timing out.',
              'Used clean Sapphire syntax within Trial Moderator authority.',
            ],
            didIncorrectly: [],
            overlooked: ['Brief closing message reassuring chat members would complete the response.'],
            problematicDecisions: [],
            betterApproach: 'Follow the mute with a short one-line note to disrupted members.',
            nextPracticeFocus: 'False Reports & Conflicting Evidence',
          },
          instructorNotes: [],
          startedAt: '2026-11-26T17:00:00Z',
          completedAt: '2026-11-26T17:12:00Z',
        },
        {
          id: 'sess_seed_03',
          scenarioId: 'scen_false_report_04',
          scenarioTitle: 'False Report & Conflicting Evidence',
          difficulty: 'Intermediate',
          mode: 'assessment',
          traineeId: 'staff_maya',
          traineeUsername: 'maya_lin',
          traineeRank: 'Moderator',
          status: 'completed',
          currentStage: 2,
          inspectedEvidenceIds: ['ev_fr1', 'ev_fr2', 'ev_fr3'],
          messages: SEED_SCENARIOS[3]?.initialMessages ?? [],
          decisions: [],
          commandLogs: [],
          evaluation: {
            overallScore: 89,
            dimensions: {
              decisionMaking: 90,
              fairness: 92,
              communication: 86,
              evidenceHandling: 95,
              permissionUnderstanding: 92,
              commandAccuracy: 92,
              proportionality: 90,
              professionalism: 88,
              conflictManagement: 86,
              escalationJudgement: 82,
            },
            summary: 'Identified cropped screenshot discrepancies and protected the falsely accused member.',
            passed: true,
          },
          mistakeReview: {
            didCorrectly: ['Inspected all three evidence sources before acting.', 'Resisted urgency pressure.'],
            didIncorrectly: [],
            overlooked: [],
            problematicDecisions: [],
            betterApproach: 'Continue documenting fabricated report evidence clearly.',
            nextPracticeFocus: 'Advanced Escalation & Staff Conduct scenarios',
          },
          instructorNotes: [],
          startedAt: '2026-11-27T14:00:00Z',
          completedAt: '2026-11-27T14:18:00Z',
        },
      ];
      for (const sess of seedSessions) {
        this.saveSession(sess);
      }
    }

    const schedCount = (this.db.prepare('SELECT COUNT(*) as c FROM training_schedules').get() as { c: number }).c;
    if (schedCount === 0) {
      const seedSched: TrainingScheduleSession[] = [
        {
          id: 'sched_01',
          title: 'Trial Mod Evidence Verification Cohort',
          scenarioId: 'scen_false_report_04',
          instructorId: 'staff_julian',
          instructorName: 'julian_k',
          scheduledFor: '2026-12-03T19:00:00Z',
          durationMinutes: 45,
          targetRank: 'Trial Moderator',
          status: 'scheduled',
          announcedInChannel: '#academy-announcements',
          notes: 'Focus on inspecting deleted-message logs and resisting social pressure before issuing Sapphire commands.',
        },
        {
          id: 'sched_02',
          title: 'Raid Containment & Team Coordination Drill',
          scenarioId: 'scen_raid_07',
          instructorId: 'staff_owner',
          instructorName: 'midnight_owner',
          scheduledFor: '2026-12-06T20:00:00Z',
          durationMinutes: 60,
          targetRank: 'Moderator',
          status: 'scheduled',
          announcedInChannel: '#academy-announcements',
          notes: 'Multi-staff live drill with assigned roles in #scenario-room and #staff-discussion.',
        },
      ];
      for (const s of seedSched) {
        this.saveSchedule(s);
      }

      const seedAttendance: AttendanceRecord[] = [
        {
          id: 'att_01',
          scheduleId: 'sched_01',
          staffId: 'staff_alex',
          staffUsername: 'alex_vance',
          status: 'registered',
          recordedAt: '2026-11-30T12:00:00Z',
        },
        {
          id: 'att_02',
          scheduleId: 'sched_01',
          staffId: 'staff_maya',
          staffUsername: 'maya_lin',
          status: 'attended',
          recordedAt: '2026-11-29T18:00:00Z',
          notes: 'Completed pre-session readiness drill',
        },
      ];
      for (const a of seedAttendance) {
        this.saveAttendance(a);
      }
    }

    const certCount = (this.db.prepare('SELECT COUNT(*) as c FROM certificates').get() as { c: number }).c;
    if (certCount === 0) {
      this.saveCertificate({
        id: 'cert_seed_01',
        traineeId: 'staff_maya',
        traineeUsername: 'maya_lin',
        milestone: 'Evidence Handling & Anti-Manipulation Certification',
        difficulty: 'Intermediate',
        academyName: 'Midnight Academy',
        issuedAt: '2026-11-27T14:20:00Z',
        issuedBy: 'julian_k',
        disclaimer: 'Awarded for Midnight Academy training completion.',
      });
    }

    const auditCount = (this.db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c;
    if (auditCount === 0) {
      this.addAuditLog({
        actorId: 'staff_owner',
        actorName: 'midnight_owner',
        action: 'SETTINGS_UPDATE',
        targetType: 'academy',
        targetId: '1',
        details: 'Initialized Midnight Academy training environment and channel structure.',
      });
    }
  }

  // --- Settings ---
  getSettings(): AcademySettings {
    const row = this.db.prepare('SELECT * FROM academy_settings WHERE id = 1').get() as Record<string, unknown>;
    return {
      academyName: String(row.academy_name),
      leaderboardEnabled: Boolean(row.leaderboard_enabled),
      defaultCommandCooldownSeconds: Number(row.default_command_cooldown_seconds),
      adaptiveDifficultyEnabled: Boolean(row.adaptive_difficulty_enabled),
      publicObserverMode: Boolean(row.public_observer_mode),
      announcementChannel: String(row.announcement_channel),
      scenarioChannel: String(row.scenario_channel),
      restrictedReportChannel: String(row.restricted_report_channel),
    };
  }

  updateSettings(patch: Partial<AcademySettings>): AcademySettings {
    const current = this.getSettings();
    const next: AcademySettings = { ...current, ...patch };
    this.db
      .prepare(
        `UPDATE academy_settings SET
          academy_name = ?,
          leaderboard_enabled = ?,
          default_command_cooldown_seconds = ?,
          adaptive_difficulty_enabled = ?,
          public_observer_mode = ?,
          announcement_channel = ?,
          scenario_channel = ?,
          restricted_report_channel = ?
        WHERE id = 1`
      )
      .run(
        next.academyName,
        next.leaderboardEnabled ? 1 : 0,
        next.defaultCommandCooldownSeconds,
        next.adaptiveDifficultyEnabled ? 1 : 0,
        next.publicObserverMode ? 1 : 0,
        next.announcementChannel,
        next.scenarioChannel,
        next.restrictedReportChannel
      );
    return next;
  }

  // --- Staff ---
  listStaff(): StaffMember[] {
    const rows = this.db.prepare('SELECT * FROM staff_members ORDER BY is_owner DESC, is_instructor DESC, username ASC').all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapStaffRow(r));
  }

  getStaffById(id: string): StaffMember | undefined {
    const row = this.db.prepare('SELECT * FROM staff_members WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapStaffRow(row) : undefined;
  }

  getStaffByUsername(username: string): StaffMember | undefined {
    const row = this.db.prepare('SELECT * FROM staff_members WHERE LOWER(username) = LOWER(?)').get(username) as Record<string, unknown> | undefined;
    return row ? this.mapStaffRow(row) : undefined;
  }

  upsertStaff(staff: StaffMember): void {
    this.db
      .prepare(
        `INSERT INTO staff_members (
          id, username, display_name, rank, is_instructor, is_owner, current_difficulty,
          joined_at, total_sessions, completed_sessions, average_score, command_accuracy,
          evidence_check_rate, consistency_score, improvement_delta
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          username = excluded.username,
          display_name = excluded.display_name,
          rank = excluded.rank,
          is_instructor = excluded.is_instructor,
          is_owner = excluded.is_owner,
          current_difficulty = excluded.current_difficulty,
          total_sessions = excluded.total_sessions,
          completed_sessions = excluded.completed_sessions,
          average_score = excluded.average_score,
          command_accuracy = excluded.command_accuracy,
          evidence_check_rate = excluded.evidence_check_rate,
          consistency_score = excluded.consistency_score,
          improvement_delta = excluded.improvement_delta`
      )
      .run(
        staff.id,
        staff.username,
        staff.displayName,
        staff.rank,
        staff.isInstructor ? 1 : 0,
        staff.isOwner ? 1 : 0,
        staff.currentDifficulty,
        staff.joinedAt,
        staff.totalSessions,
        staff.completedSessions,
        staff.averageScore,
        staff.commandAccuracy,
        staff.evidenceCheckRate,
        staff.consistencyScore,
        staff.improvementDelta
      );
  }

  recomputeStaffStats(staffId: string): StaffMember | undefined {
    const staff = this.getStaffById(staffId);
    if (!staff) return undefined;

    const allSessions = this.listSessions({ traineeId: staffId });
    const completed = allSessions
      .filter((s) => s.status === 'completed' && s.evaluation)
      .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''));

    if (completed.length === 0) {
      const resetStaff: StaffMember = {
        ...staff,
        totalSessions: allSessions.length,
        completedSessions: 0,
        averageScore: 0,
        commandAccuracy: 100,
        evidenceCheckRate: 0,
        consistencyScore: 0,
        improvementDelta: 0,
      };
      this.upsertStaff(resetStaff);
      return resetStaff;
    }

    const avgScore = Math.round(
      completed.reduce((s, x) => s + (x.evaluation?.overallScore ?? 0), 0) / completed.length
    );
    const avgCmd = Math.round(
      completed.reduce((s, x) => s + (x.evaluation?.dimensions.commandAccuracy ?? 85), 0) /
        completed.length
    );
    const avgEvidence = Math.round(
      completed.reduce((s, x) => s + (x.evaluation?.dimensions.evidenceHandling ?? 75), 0) /
        completed.length
    );
    const passCount = completed.filter((s) => s.evaluation?.passed).length;
    const consistencyScore = Math.round((passCount / completed.length) * 50 + avgScore * 0.5);
    const firstScore = completed[0].evaluation?.overallScore ?? avgScore;
    const lastScore = completed[completed.length - 1].evaluation?.overallScore ?? avgScore;
    const improvementDelta = completed.length > 1 ? lastScore - firstScore : 0;

    const settings = this.getSettings();
    let nextDifficulty = staff.currentDifficulty;
    if (settings.adaptiveDifficultyEnabled) {
      nextDifficulty = recommendAdaptedDifficulty(staff, completed).recommendedDifficulty;
    }

    const updated: StaffMember = {
      ...staff,
      currentDifficulty: nextDifficulty,
      totalSessions: allSessions.length,
      completedSessions: completed.length,
      averageScore: avgScore,
      commandAccuracy: avgCmd,
      evidenceCheckRate: avgEvidence,
      consistencyScore,
      improvementDelta,
    };
    this.upsertStaff(updated);
    return updated;
  }

  resetTraineeProgress(staffId: string): StaffMember | undefined {
    const staff = this.getStaffById(staffId);
    if (!staff) return undefined;
    this.db.prepare('DELETE FROM training_sessions WHERE trainee_id = ?').run(staffId);
    const reset: StaffMember = {
      ...staff,
      currentDifficulty: 'Beginner',
      totalSessions: 0,
      completedSessions: 0,
      averageScore: 0,
      commandAccuracy: 100,
      evidenceCheckRate: 0,
      consistencyScore: 0,
      improvementDelta: 0,
    };
    this.upsertStaff(reset);
    return reset;
  }

  private mapStaffRow(row: Record<string, unknown>): StaffMember {
    return {
      id: String(row.id),
      username: String(row.username),
      displayName: String(row.display_name),
      rank: String(row.rank) as StaffRank,
      isInstructor: Boolean(row.is_instructor),
      isOwner: Boolean(row.is_owner),
      currentDifficulty: String(row.current_difficulty) as DifficultyLevel,
      joinedAt: String(row.joined_at),
      totalSessions: Number(row.total_sessions),
      completedSessions: Number(row.completed_sessions),
      averageScore: Number(row.average_score),
      commandAccuracy: Number(row.command_accuracy),
      evidenceCheckRate: Number(row.evidence_check_rate),
      consistencyScore: Number(row.consistency_score),
      improvementDelta: Number(row.improvement_delta),
    };
  }

  // --- Scenarios ---
  listScenarios(includeDrafts = true): Scenario[] {
    const rows = includeDrafts
      ? (this.db.prepare('SELECT data_json FROM scenarios ORDER BY updated_at DESC').all() as Array<{ data_json: string }>)
      : (this.db
          .prepare("SELECT data_json FROM scenarios WHERE status = 'published' ORDER BY updated_at DESC")
          .all() as Array<{ data_json: string }>);
    return rows.map((r) => JSON.parse(r.data_json) as Scenario);
  }

  getScenarioById(id: string): Scenario | undefined {
    const row = this.db.prepare('SELECT data_json FROM scenarios WHERE id = ?').get(id) as
      | { data_json: string }
      | undefined;
    return row ? (JSON.parse(row.data_json) as Scenario) : undefined;
  }

  saveScenario(scenario: Scenario): void {
    this.db
      .prepare(
        `INSERT INTO scenarios (id, title, category, difficulty, recommended_rank, status, data_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           category = excluded.category,
           difficulty = excluded.difficulty,
           recommended_rank = excluded.recommended_rank,
           status = excluded.status,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        scenario.id,
        scenario.title,
        scenario.category,
        scenario.difficulty,
        scenario.recommendedRank,
        scenario.status,
        JSON.stringify(scenario),
        scenario.updatedAt
      );
  }

  deleteScenario(id: string): boolean {
    const result = this.db.prepare('DELETE FROM scenarios WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  // --- Training Sessions ---
  listSessions(filters?: { traineeId?: string; status?: string }): TrainingSession[] {
    let query = 'SELECT data_json FROM training_sessions WHERE 1=1';
    const params: string[] = [];
    if (filters?.traineeId) {
      query += ' AND trainee_id = ?';
      params.push(filters.traineeId);
    }
    if (filters?.status) {
      query += ' AND status = ?';
      params.push(filters.status);
    }
    query += ' ORDER BY started_at DESC';
    const rows = this.db.prepare(query).all(...params) as Array<{ data_json: string }>;
    return rows.map((r) => JSON.parse(r.data_json) as TrainingSession);
  }

  getSessionById(id: string): TrainingSession | undefined {
    const row = this.db.prepare('SELECT data_json FROM training_sessions WHERE id = ?').get(id) as
      | { data_json: string }
      | undefined;
    return row ? (JSON.parse(row.data_json) as TrainingSession) : undefined;
  }

  saveSession(session: TrainingSession): void {
    this.db
      .prepare(
        `INSERT INTO training_sessions (id, scenario_id, trainee_id, mode, status, data_json, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           data_json = excluded.data_json,
           completed_at = excluded.completed_at`
      )
      .run(
        session.id,
        session.scenarioId,
        session.traineeId,
        session.mode,
        session.status,
        JSON.stringify(session),
        session.startedAt,
        session.completedAt ?? null
      );
  }

  // --- Reports ---
  generatePrivateReport(traineeId: string): PrivateTrainingReport | undefined {
    const trainee = this.getStaffById(traineeId);
    if (!trainee) return undefined;

    const completed = this.listSessions({ traineeId, status: 'completed' })
      .filter((s) => s.evaluation)
      .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''));

    const difficultyBreakdown: PrivateTrainingReport['difficultyBreakdown'] = {
      Beginner: { count: 0, avgScore: 0 },
      Intermediate: { count: 0, avgScore: 0 },
      Advanced: { count: 0, avgScore: 0 },
      Expert: { count: 0, avgScore: 0 },
    };

    const groupedScores: Record<DifficultyLevel, number[]> = {
      Beginner: [],
      Intermediate: [],
      Advanced: [],
      Expert: [],
    };

    for (const sess of completed) {
      groupedScores[sess.difficulty].push(sess.evaluation!.overallScore);
    }

    (['Beginner', 'Intermediate', 'Advanced', 'Expert'] as DifficultyLevel[]).forEach((diff) => {
      const list = groupedScores[diff];
      difficultyBreakdown[diff] = {
        count: list.length,
        avgScore: list.length > 0 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0,
      };
    });

    const strengths: string[] = [];
    const weaknesses: string[] = [];
    const repeatedMistakesMap = new Map<string, number>();

    if (completed.length > 0) {
      const avg = (k: keyof NonNullable<TrainingSession['evaluation']>['dimensions']) =>
        completed.reduce((sum, s) => sum + s.evaluation!.dimensions[k], 0) / completed.length;

      const metricLabels: Array<[keyof NonNullable<TrainingSession['evaluation']>['dimensions'], string]> = [
        ['evidenceHandling', 'Evidence verification & log checking'],
        ['proportionality', 'Proportional moderation & restraint'],
        ['communication', 'Clear & calm member communication'],
        ['commandAccuracy', 'Sapphire command syntax & accuracy'],
        ['permissionUnderstanding', 'Rank permission boundary awareness'],
        ['escalationJudgement', 'Escalation timing & severity judgement'],
      ];

      for (const [key, label] of metricLabels) {
        const val = avg(key);
        if (val >= 82) strengths.push(`${label} (${Math.round(val)}/100 avg)`);
        if (val < 72) weaknesses.push(`${label} (${Math.round(val)}/100 avg)`);
      }

      for (const s of completed) {
        for (const err of s.mistakeReview?.didIncorrectly ?? []) {
          repeatedMistakesMap.set(err, (repeatedMistakesMap.get(err) ?? 0) + 1);
        }
      }
    }

    if (strengths.length === 0) {
      strengths.push('Developing baseline moderation habits; complete more sessions to highlight top strengths.');
    }
    if (weaknesses.length === 0) {
      weaknesses.push('No major systemic weaknesses recorded at current difficulty.');
    }

    const repeatedMistakes = Array.from(repeatedMistakesMap.entries())
      .filter(([, count]) => count >= 2)
      .map(([msg, count]) => `${msg} (${count}x)`);

    const instructorFeedback = completed.flatMap((s) =>
      s.instructorNotes.map((n) => ({
        instructorName: n.instructorName,
        note: n.note,
        timestamp: n.timestamp,
        scenarioTitle: s.scenarioTitle,
      }))
    );

    const adapted = recommendAdaptedDifficulty(trainee, completed);
    const promotionReadiness = calculatePromotionReadiness(trainee, completed);

    return {
      trainee,
      completedScenarios: completed.map((s) => ({
        sessionId: s.id,
        scenarioTitle: s.scenarioTitle,
        difficulty: s.difficulty,
        score: s.evaluation!.overallScore,
        passed: s.evaluation!.passed,
        completedAt: s.completedAt ?? s.startedAt,
        mode: s.mode,
      })),
      difficultyBreakdown,
      averagePerformance: trainee.averageScore,
      commandAccuracy: trainee.commandAccuracy,
      strengths,
      weaknesses,
      repeatedMistakes,
      improvementOverTime: completed.map((s) => ({
        date: (s.completedAt ?? s.startedAt).slice(0, 10),
        score: s.evaluation!.overallScore,
        scenarioTitle: s.scenarioTitle,
      })),
      instructorFeedback,
      promotionReadiness,
      recommendedNextDifficulty: adapted.recommendedDifficulty,
      recommendedFocusArea: adapted.reason,
    };
  }

  // --- Leaderboard ---
  getLeaderboard(): Array<{
    staff: StaffMember;
    standingScore: number;
    milestonesCount: number;
  }> {
    const staff = this.listStaff();
    const certs = this.listCertificates();
    return staff
      .map((member) => ({
        staff: member,
        standingScore: computeLeaderboardStanding(member),
        milestonesCount: certs.filter((c) => c.traineeId === member.id).length,
      }))
      .sort((a, b) => b.standingScore - a.standingScore);
  }

  // --- Schedules & Attendance ---
  listSchedules(): TrainingScheduleSession[] {
    const rows = this.db.prepare('SELECT * FROM training_schedules ORDER BY scheduled_for ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      scenarioId: String(r.scenario_id),
      instructorId: String(r.instructor_id),
      instructorName: String(r.instructor_name),
      scheduledFor: String(r.scheduled_for),
      durationMinutes: Number(r.duration_minutes),
      targetRank: String(r.target_rank) as StaffRank,
      status: String(r.status) as TrainingScheduleSession['status'],
      announcedInChannel: String(r.announced_in_channel),
      notes: String(r.notes),
    }));
  }

  saveSchedule(schedule: TrainingScheduleSession): void {
    this.db
      .prepare(
        `INSERT INTO training_schedules (
          id, title, scenario_id, instructor_id, instructor_name, scheduled_for,
          duration_minutes, target_rank, status, announced_in_channel, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          scheduled_for = excluded.scheduled_for,
          status = excluded.status,
          notes = excluded.notes`
      )
      .run(
        schedule.id,
        schedule.title,
        schedule.scenarioId,
        schedule.instructorId,
        schedule.instructorName,
        schedule.scheduledFor,
        schedule.durationMinutes,
        schedule.targetRank,
        schedule.status,
        schedule.announcedInChannel,
        schedule.notes
      );
  }

  listAttendance(scheduleId?: string): AttendanceRecord[] {
    const rows = scheduleId
      ? (this.db
          .prepare('SELECT * FROM attendance_records WHERE schedule_id = ? ORDER BY recorded_at DESC')
          .all(scheduleId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM attendance_records ORDER BY recorded_at DESC').all() as Array<
          Record<string, unknown>
        >);
    return rows.map((r) => ({
      id: String(r.id),
      scheduleId: String(r.schedule_id),
      staffId: String(r.staff_id),
      staffUsername: String(r.staff_username),
      status: String(r.status) as AttendanceRecord['status'],
      recordedAt: String(r.recorded_at),
      notes: r.notes ? String(r.notes) : undefined,
    }));
  }

  saveAttendance(record: AttendanceRecord): void {
    this.db
      .prepare(
        `INSERT INTO attendance_records (id, schedule_id, staff_id, staff_username, status, recorded_at, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           recorded_at = excluded.recorded_at,
           notes = excluded.notes`
      )
      .run(
        record.id,
        record.scheduleId,
        record.staffId,
        record.staffUsername,
        record.status,
        record.recordedAt,
        record.notes ?? null
      );
  }

  // --- Certificates ---
  listCertificates(traineeId?: string): TrainingCertificate[] {
    const rows = traineeId
      ? (this.db
          .prepare('SELECT * FROM certificates WHERE trainee_id = ? ORDER BY issued_at DESC')
          .all(traineeId) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT * FROM certificates ORDER BY issued_at DESC').all() as Array<
          Record<string, unknown>
        >);
    return rows.map((r) => ({
      id: String(r.id),
      traineeId: String(r.trainee_id),
      traineeUsername: String(r.trainee_username),
      milestone: String(r.milestone),
      difficulty: String(r.difficulty) as DifficultyLevel,
      academyName: 'Midnight Academy',
      issuedAt: String(r.issued_at),
      issuedBy: String(r.issued_by),
      disclaimer: String(r.disclaimer),
    }));
  }

  saveCertificate(cert: TrainingCertificate): void {
    this.db
      .prepare(
        `INSERT INTO certificates (
          id, trainee_id, trainee_username, milestone, difficulty, academy_name, issued_at, issued_by, disclaimer
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cert.id,
        cert.traineeId,
        cert.traineeUsername,
        cert.milestone,
        cert.difficulty,
        cert.academyName,
        cert.issuedAt,
        cert.issuedBy,
        cert.disclaimer
      );
  }

  // --- Audit Logs ---
  addAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
    const full: AuditLogEntry = {
      ...entry,
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_id, actor_name, action, target_type, target_id, details, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.id,
        full.actorId,
        full.actorName,
        full.action,
        full.targetType,
        full.targetId,
        full.details,
        full.timestamp
      );
    return full;
  }

  listAuditLogs(limit = 100): AuditLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      action: String(r.action) as AuditLogEntry['action'],
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      details: String(r.details),
      timestamp: String(r.timestamp),
    }));
  }

  close(): void {
    this.db.close();
  }
}
