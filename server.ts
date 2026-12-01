import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type { AiMemberReplyInput } from './src/core/aiRoleplay';
import {
  appendAiMemberReplies,
  applyInstructorIntervention,
  completeTrainingSession,
  createSimulationSession,
  inspectSessionEvidence,
  submitTraineeInput,
} from './src/core/engine';
import {
  canAccessDashboardAdmin,
  canAccessPrivateReport,
  canInterveneInSession,
  canManageScenarios,
  canModifyAcademySettings,
  canResetProgress,
} from './src/core/permissions';
import type {
  AttendanceRecord,
  DifficultyLevel,
  Scenario,
  ScenarioCategory,
  StaffMember,
  StaffRank,
  TrainingCertificate,
  TrainingScheduleSession,
} from './src/core/types';
import { AcademyDatabase } from './src/db/database';

const PORT = 3000;
const SESSION_SECRET =
  process.env.ACADEMY_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const db = new AcademyDatabase();

// Ensure table exists for optional first-run scrypt-hashed instructor passcode
db.db.exec(`
  CREATE TABLE IF NOT EXISTS academy_admin_auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    passcode_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

interface TokenPayload {
  staffId: string;
  elevated: boolean;
  exp: number;
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.staffId || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hashPasscode(passcode: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { hash: derived, salt };
}

function verifyAdminPasscode(inputPasscode: string): boolean {
  const envPasscode = process.env.ACADEMY_ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    const a = Buffer.from(inputPasscode);
    const b = Buffer.from(envPasscode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const row = db.db
    .prepare('SELECT passcode_hash, salt FROM academy_admin_auth WHERE id = 1')
    .get() as { passcode_hash: string; salt: string } | undefined;
  if (!row) return false;
  const check = hashPasscode(inputPasscode, row.salt);
  const a = Buffer.from(check.hash, 'hex');
  const b = Buffer.from(row.passcode_hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isAdminPasscodeConfigured(): boolean {
  if (process.env.ACADEMY_ADMIN_PASSCODE?.trim()) return true;
  const row = db.db.prepare('SELECT id FROM academy_admin_auth WHERE id = 1').get();
  return Boolean(row);
}

interface AuthedRequest extends Request {
  actor?: StaffMember;
  elevated?: boolean;
}

function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication token required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  const staff = db.getStaffById(payload.staffId);
  if (!staff) {
    res.status(401).json({ error: 'Staff record not found.' });
    return;
  }
  // If an instructor/owner account is used without elevated passcode verification, strip instructor/owner privileges
  if ((staff.isInstructor || staff.isOwner) && !payload.elevated) {
    res.status(403).json({ error: 'Instructor elevation required.' });
    return;
  }
  req.actor = staff;
  req.elevated = payload.elevated;
  next();
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const payload = verifyToken(header.slice('Bearer '.length).trim());
    if (payload) {
      const staff = db.getStaffById(payload.staffId);
      if (staff && (!(staff.isInstructor || staff.isOwner) || payload.elevated)) {
        req.actor = staff;
        req.elevated = payload.elevated;
      }
    }
  }
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // --- Auth & Session Routes ---
  app.get('/api/auth/status', (_req, res) => {
    const botConfigured = Boolean(
      process.env.DISCORD_BOT_TOKEN &&
        process.env.DISCORD_CLIENT_ID &&
        process.env.ACADEMY_GUILD_ID
    );
    res.json({
      adminPasscodeConfigured: isAdminPasscodeConfigured(),
      envPasscodeActive: Boolean(process.env.ACADEMY_ADMIN_PASSCODE?.trim()),
      botConfigured,
      staffDirectory: db.listStaff().map((s) => ({
        id: s.id,
        username: s.username,
        displayName: s.displayName,
        rank: s.rank,
        isInstructor: s.isInstructor,
        isOwner: s.isOwner,
      })),
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (isAdminPasscodeConfigured()) {
      res.status(409).json({ error: 'Instructor passcode is already configured.' });
      return;
    }
    const { passcode, staffId } = req.body as { passcode?: string; staffId?: string };
    if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 6) {
      res.status(400).json({ error: 'Passcode must be at least 6 characters.' });
      return;
    }
    const targetStaff =
      (staffId ? db.getStaffById(staffId) : undefined) ??
      db.listStaff().find((s) => s.isOwner) ??
      db.listStaff().find((s) => s.isInstructor);

    if (!targetStaff || (!targetStaff.isInstructor && !targetStaff.isOwner)) {
      res.status(400).json({ error: 'No instructor or owner account available.' });
      return;
    }

    const { hash, salt } = hashPasscode(passcode.trim());
    db.db
      .prepare(
        `INSERT INTO academy_admin_auth (id, passcode_hash, salt, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .run(hash, salt, new Date().toISOString());

    const token = signToken({
      staffId: targetStaff.id,
      elevated: true,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    db.addAuditLog({
      actorId: targetStaff.id,
      actorName: targetStaff.username,
      action: 'PERMISSION_CHANGE',
      targetType: 'academy_auth',
      targetId: '1',
      details: 'First-run instructor passcode claimed.',
    });
    res.json({ token, staff: targetStaff, elevated: true });
  });

  app.post('/api/auth/session', (req, res) => {
    const { staffId, passcode } = req.body as { staffId?: string; passcode?: string };
    if (!staffId || typeof staffId !== 'string') {
      res.status(400).json({ error: 'staffId is required.' });
      return;
    }
    const staff = db.getStaffById(staffId);
    if (!staff) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    if (staff.isInstructor || staff.isOwner) {
      if (!isAdminPasscodeConfigured()) {
        res.status(403).json({
          error: 'First-run instructor passcode has not been configured yet.',
          needsBootstrap: true,
        });
        return;
      }
      if (!passcode || typeof passcode !== 'string' || !verifyAdminPasscode(passcode.trim())) {
        res.status(401).json({ error: 'Invalid instructor passcode.' });
        return;
      }
      const token = signToken({
        staffId: staff.id,
        elevated: true,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      });
      res.json({ token, staff, elevated: true });
      return;
    }

    const token = signToken({
      staffId: staff.id,
      elevated: false,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    res.json({ token, staff, elevated: false });
  });

  // --- Public / Academy Info & Settings ---
  app.get('/api/academy', (_req, res) => {
    res.json({
      settings: db.getSettings(),
      channels: [
        { name: '#academy-announcements', visibility: 'Public', purpose: 'Cohort dates & Academy updates' },
        { name: '#academy-rules', visibility: 'Public', purpose: 'Moderation standards & rank rules' },
        { name: '#scenario-room', visibility: 'Public', purpose: 'Live public training simulations' },
        { name: '#staff-responses', visibility: 'Public', purpose: 'Sapphire command practice & verification' },
        { name: '#training-results', visibility: 'Public', purpose: 'Completed session summaries' },
        { name: '#staff-discussion', visibility: 'Public', purpose: 'Team simulation coordination' },
        { name: '#instructor-room', visibility: 'Private', purpose: 'Instructor controls & overrides' },
        { name: '#training-reports', visibility: 'Restricted', purpose: 'Private trainee evaluation reports' },
      ],
    });
  });

  app.patch('/api/academy/settings', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canModifyAcademySettings(actor)) {
      res.status(403).json({ error: 'Only Executive Admins or the owner can change Academy settings.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.leaderboardEnabled === 'boolean') patch.leaderboardEnabled = body.leaderboardEnabled;
    if (typeof body.adaptiveDifficultyEnabled === 'boolean') {
      patch.adaptiveDifficultyEnabled = body.adaptiveDifficultyEnabled;
    }
    if (typeof body.publicObserverMode === 'boolean') patch.publicObserverMode = body.publicObserverMode;
    if (
      typeof body.defaultCommandCooldownSeconds === 'number' &&
      body.defaultCommandCooldownSeconds >= 0 &&
      body.defaultCommandCooldownSeconds <= 120
    ) {
      patch.defaultCommandCooldownSeconds = Math.round(body.defaultCommandCooldownSeconds);
    }

    const updated = db.updateSettings(patch);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SETTINGS_UPDATE',
      targetType: 'academy_settings',
      targetId: '1',
      details: `Updated Academy settings (${JSON.stringify(patch)})`,
    });
    res.json(updated);
  });

  // --- Scenarios ---
  app.get('/api/scenarios', optionalAuth, (req: AuthedRequest, res) => {
    const includeDrafts = Boolean(req.actor && canManageScenarios(req.actor));
    const scenarios = db.listScenarios(includeDrafts).map((s) => {
      // Strip hidden evaluation hints/answers from non-instructors before session completion
      if (includeDrafts) return s;
      return {
        ...s,
        evidence: s.evidence.map(({ evaluationHint: _hidden, ...rest }) => rest),
        criteria: {
          ...s.criteria,
          expectedApproach: '[Hidden until session completion]',
        },
      };
    });
    res.json(scenarios);
  });

  app.post('/api/scenarios', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only authorized instructors can create scenarios.' });
      return;
    }
    const payload = req.body as Partial<Scenario>;
    if (!payload.title?.trim() || !payload.situationContext?.trim() || !payload.category || !payload.difficulty) {
      res.status(400).json({ error: 'Title, category, difficulty, and situation context are required.' });
      return;
    }
    const now = new Date().toISOString();
    const newScenario: Scenario = {
      id: `scen_${crypto.randomUUID().slice(0, 8)}`,
      title: payload.title.trim(),
      summary: (payload.summary || payload.situationContext).trim().slice(0, 180),
      situationContext: payload.situationContext.trim(),
      category: payload.category as ScenarioCategory,
      difficulty: payload.difficulty as DifficultyLevel,
      recommendedRank: (payload.recommendedRank as StaffRank) || 'Trial Moderator',
      status: payload.status === 'published' ? 'published' : 'draft',
      isTeamSupported: payload.isTeamSupported ?? true,
      commandCooldownSeconds: Number(payload.commandCooldownSeconds ?? 5),
      objectives:
        Array.isArray(payload.objectives) && payload.objectives.length > 0
          ? payload.objectives
          : ['Inspect evidence carefully', 'Respond calmly and proportionally'],
      members:
        Array.isArray(payload.members) && payload.members.length > 0
          ? payload.members
          : [
              {
                id: `mem_${crypto.randomUUID().slice(0, 6)}`,
                username: 'scenario_member',
                displayName: 'Scenario Member',
                role: 'Member',
                personality: 'Scenario participant',
                communicationStyle: 'Conversational',
                behaviorPattern: 'Reacts dynamically to moderator tone',
                history: ['No prior warnings.'],
                disposition: 'difficult',
                warningsCount: 0,
              },
            ],
      initialMessages:
        Array.isArray(payload.initialMessages) && payload.initialMessages.length > 0
          ? payload.initialMessages
          : [
              {
                id: `msg_${crypto.randomUUID().slice(0, 6)}`,
                authorId: payload.members?.[0]?.id || 'mem_custom',
                authorName: payload.members?.[0]?.displayName || 'Scenario Member',
                authorHandle: payload.members?.[0]?.username || 'scenario_member',
                authorRole: payload.members?.[0]?.role || 'Member',
                content: payload.situationContext.trim(),
                timestamp: now,
                channel: '#scenario-room',
              },
            ],
      evidence: Array.isArray(payload.evidence) ? payload.evidence : [],
      beats: Array.isArray(payload.beats) ? payload.beats : [],
      branches: Array.isArray(payload.branches) ? payload.branches : [],
      criteria: payload.criteria ?? {
        expectedApproach: 'Verify context and communicate clearly without excessive punishments.',
        requiresEvidenceCheck: (payload.evidence?.length ?? 0) > 0,
        minimumEvidenceToInspect: (payload.evidence?.length ?? 0) > 0 ? 1 : 0,
        proportionalActions: ['warn', 'deescalate'],
        disproportionateActions: ['ban'],
        keyInvestigationPoints: [],
        escalationRequired: false,
        mistakePatterns: [],
      },
      createdBy: actor.username,
      updatedAt: now,
    };

    db.saveScenario(newScenario);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SCENARIO_CREATE',
      targetType: 'scenario',
      targetId: newScenario.id,
      details: `Created scenario "${newScenario.title}" (${newScenario.status})`,
    });
    res.status(201).json(newScenario);
  });

  app.patch('/api/scenarios/:id', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only authorized instructors can edit scenarios.' });
      return;
    }
    const existing = db.getScenarioById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const patch = req.body as Partial<Scenario>;
    const updated: Scenario = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    db.saveScenario(updated);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SCENARIO_EDIT',
      targetType: 'scenario',
      targetId: updated.id,
      details: `Updated scenario "${updated.title}" (status=${updated.status})`,
    });
    res.json(updated);
  });

  app.delete('/api/scenarios/:id', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only authorized instructors can delete scenarios.' });
      return;
    }
    const existing = db.getScenarioById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    db.deleteScenario(req.params.id);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SCENARIO_DELETE',
      targetType: 'scenario',
      targetId: req.params.id,
      details: `Deleted scenario "${existing.title}"`,
    });
    res.json({ deleted: true });
  });

  // --- Sessions & Live Simulation ---
  app.get('/api/sessions', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const all = db.listSessions();
    const settings = db.getSettings();
    // Public simulations are observable by Academy staff; private instructor notes/details are filtered if needed
    const visible = all.filter(
      (s) =>
        settings.publicObserverMode ||
        s.traineeId === actor.id ||
        canAccessDashboardAdmin(actor)
    );
    res.json(visible);
  });

  app.post('/api/sessions', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const { scenarioId, mode, traineeId, teamParticipants, parentSessionId } = req.body as {
      scenarioId?: string;
      mode?: 'solo' | 'team' | 'assessment' | 'replay';
      traineeId?: string;
      teamParticipants?: Array<{ staffId: string; username: string; assignedRole: string }>;
      parentSessionId?: string;
    };
    if (!scenarioId) {
      res.status(400).json({ error: 'scenarioId is required.' });
      return;
    }
    const scenario = db.getScenarioById(scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    let trainee = actor;
    if (traineeId && traineeId !== actor.id) {
      if (!canManageScenarios(actor)) {
        res.status(403).json({ error: 'Only instructors can start sessions for another trainee.' });
        return;
      }
      const target = db.getStaffById(traineeId);
      if (!target) {
        res.status(404).json({ error: 'Target trainee not found.' });
        return;
      }
      trainee = target;
    }

    const session = createSimulationSession({
      scenario,
      trainee,
      mode: mode ?? 'solo',
      teamParticipants,
      parentSessionId,
    });
    db.saveSession(session);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SCENARIO_START',
      targetType: 'session',
      targetId: session.id,
      details: `Started ${session.mode} session for "${scenario.title}"`,
    });
    res.status(201).json(session);
  });

  app.post('/api/sessions/:id/evidence', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const session = db.getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const isTeamMember = session.teamParticipants?.some((p) => p.staffId === actor.id);
    if (session.traineeId !== actor.id && !isTeamMember && !canInterveneInSession(actor)) {
      res.status(403).json({ error: 'Only session participants or instructors can inspect evidence.' });
      return;
    }
    const scenario = db.getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const { evidenceId } = req.body as { evidenceId?: string };
    if (!evidenceId) {
      res.status(400).json({ error: 'evidenceId is required.' });
      return;
    }
    try {
      const result = inspectSessionEvidence(session, scenario, evidenceId, actor.username);
      db.saveSession(result.session);
      res.json(result.session);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/sessions/:id/respond', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const session = db.getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const isTeamMember = session.teamParticipants?.some((p) => p.staffId === actor.id);
    if (session.traineeId !== actor.id && !isTeamMember && !canInterveneInSession(actor)) {
      res.status(403).json({ error: 'Not authorized to respond in this session.' });
      return;
    }
    const scenario = db.getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const { input, channel, skipStaticReactions } = req.body as {
      input?: string;
      channel?: '#scenario-room' | '#staff-responses' | '#staff-discussion';
      skipStaticReactions?: boolean;
    };
    if (!input || !input.trim()) {
      res.status(400).json({ error: 'Response text is required.' });
      return;
    }
    const settings = db.getSettings();
    try {
      const result = submitTraineeInput({
        session,
        scenario,
        actor,
        input,
        channel,
        cooldownSeconds: scenario.commandCooldownSeconds ?? settings.defaultCommandCooldownSeconds,
        skipStaticReactions: Boolean(skipStaticReactions),
      });
      db.saveSession(result.session);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/sessions/:id/member-replies', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const session = db.getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const isTeamMember = session.teamParticipants?.some((p) => p.staffId === actor.id);
    if (session.traineeId !== actor.id && !isTeamMember && !canInterveneInSession(actor)) {
      res.status(403).json({ error: 'Not authorized to update this session.' });
      return;
    }
    const scenario = db.getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const { replies } = req.body as { replies?: AiMemberReplyInput[] };
    if (!Array.isArray(replies) || replies.length === 0) {
      res.status(400).json({ error: 'Replies array is required.' });
      return;
    }
    const updated = appendAiMemberReplies(session, scenario, replies);
    db.saveSession(updated);
    res.json({ session: updated });
  });

  app.post('/api/sessions/:id/complete', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const session = db.getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const isTeamMember = session.teamParticipants?.some((p) => p.staffId === actor.id);
    if (session.traineeId !== actor.id && !isTeamMember && !canInterveneInSession(actor)) {
      res.status(403).json({ error: 'Not authorized to complete this session.' });
      return;
    }
    const scenario = db.getScenarioById(session.scenarioId);
    if (!scenario) {
      res.status(404).json({ error: 'Scenario not found.' });
      return;
    }
    const result = completeTrainingSession(session, scenario);
    db.saveSession(result.session);
    const updatedTrainee = db.recomputeStaffStats(session.traineeId);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'ASSESSMENT_COMPLETE',
      targetType: 'session',
      targetId: result.session.id,
      details: `Completed "${scenario.title}" — Score: ${result.evaluation.overallScore}/100`,
    });
    res.json({ ...result, updatedTrainee });
  });

  app.post('/api/sessions/:id/intervene', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canInterveneInSession(actor)) {
      res.status(403).json({ error: 'Only authorized instructors can intervene or override evaluations.' });
      return;
    }
    const session = db.getSessionById(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const { action, note, overrideScore } = req.body as {
      action?: 'pause' | 'resume' | 'stop' | 'inject_event' | 'commentary' | 'override_score';
      note?: string;
      overrideScore?: number;
    };
    if (!action || !note?.trim()) {
      res.status(400).json({ error: 'Intervention action and note are required.' });
      return;
    }
    const updated = applyInstructorIntervention({
      session,
      instructor: actor,
      action,
      note: note.trim(),
      overrideScore,
    });
    db.saveSession(updated);
    if (action === 'override_score') {
      db.recomputeStaffStats(updated.traineeId);
    }
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action:
        action === 'pause'
          ? 'SCENARIO_PAUSE'
          : action === 'resume'
            ? 'SCENARIO_RESUME'
            : action === 'stop'
              ? 'SCENARIO_STOP'
              : action === 'override_score'
                ? 'EVALUATION_OVERRIDE'
                : 'INSTRUCTOR_INTERVENTION',
      targetType: 'session',
      targetId: updated.id,
      details: `${action}: ${note.trim()}`,
    });
    res.json(updated);
  });

  // --- Private Reports & Staff Management ---
  app.get('/api/reports/:staffId', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const targetId = req.params.staffId;
    if (!canAccessPrivateReport(actor, targetId)) {
      res.status(403).json({
        error: 'Access denied. Private training reports are visible only to the trainee and authorized instructors.',
      });
      return;
    }
    const report = db.generatePrivateReport(targetId);
    if (!report) {
      res.status(404).json({ error: 'Trainee not found.' });
      return;
    }
    if (actor.id !== targetId) {
      db.addAuditLog({
        actorId: actor.id,
        actorName: actor.username,
        action: 'REPORT_ACCESS',
        targetType: 'report',
        targetId,
        details: `Instructor viewed private report for ${report.trainee.username}`,
      });
    }
    res.json(report);
  });

  app.get('/api/leaderboard', authenticate, (_req, res) => {
    const settings = db.getSettings();
    if (!settings.leaderboardEnabled) {
      res.json({ enabled: false, entries: [] });
      return;
    }
    res.json({ enabled: true, entries: db.getLeaderboard() });
  });

  app.get('/api/staff', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const staff = db.listStaff();
    if (canAccessDashboardAdmin(actor)) {
      res.json(staff);
      return;
    }
    // Non-instructors see public roster rank & username only, not other trainees' private performance metrics
    res.json(
      staff.map((s) =>
        s.id === actor.id
          ? s
          : {
              id: s.id,
              username: s.username,
              displayName: s.displayName,
              rank: s.rank,
              isInstructor: s.isInstructor,
              isOwner: s.isOwner,
              currentDifficulty: s.currentDifficulty,
              joinedAt: s.joinedAt,
              totalSessions: 0,
              completedSessions: s.completedSessions,
              averageScore: 0,
              commandAccuracy: 0,
              evidenceCheckRate: 0,
              consistencyScore: 0,
              improvementDelta: 0,
            }
      )
    );
  });

  app.patch('/api/staff/:id', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canModifyAcademySettings(actor)) {
      res.status(403).json({ error: 'Only Executive Admins or the owner can update staff ranks or permissions.' });
      return;
    }
    const target = db.getStaffById(req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const { rank, isInstructor } = req.body as { rank?: StaffRank; isInstructor?: boolean };
    const updated: StaffMember = {
      ...target,
      rank: rank ?? target.rank,
      isInstructor: typeof isInstructor === 'boolean' ? isInstructor : target.isInstructor,
    };
    db.upsertStaff(updated);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'PERMISSION_CHANGE',
      targetType: 'staff',
      targetId: updated.id,
      details: `Updated ${updated.username}: rank=${updated.rank}, instructor=${updated.isInstructor}`,
    });
    res.json(updated);
  });

  app.post('/api/staff/:id/reset', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canResetProgress(actor)) {
      res.status(403).json({ error: 'Only Executive Admins or the owner can reset trainee progress.' });
      return;
    }
    const updated = db.resetTraineeProgress(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Trainee not found.' });
      return;
    }
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'PROGRESS_RESET',
      targetType: 'staff',
      targetId: updated.id,
      details: `Reset training progress for ${updated.username}`,
    });
    res.json(updated);
  });

  // --- Schedule, Attendance, Certificates & Audit Logs ---
  app.get('/api/schedules', authenticate, (_req, res) => {
    res.json({
      schedules: db.listSchedules(),
      attendance: db.listAttendance(),
    });
  });

  app.post('/api/schedules', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only instructors can create scheduled sessions.' });
      return;
    }
    const { title, scenarioId, scheduledFor, durationMinutes, targetRank, notes } = req.body as Partial<TrainingScheduleSession>;
    if (!title?.trim() || !scenarioId || !scheduledFor) {
      res.status(400).json({ error: 'title, scenarioId, and scheduledFor are required.' });
      return;
    }
    const sched: TrainingScheduleSession = {
      id: `sched_${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      scenarioId,
      instructorId: actor.id,
      instructorName: actor.username,
      scheduledFor,
      durationMinutes: Number(durationMinutes ?? 45),
      targetRank: (targetRank as StaffRank) || 'Trial Moderator',
      status: 'scheduled',
      announcedInChannel: db.getSettings().announcementChannel,
      notes: (notes || '').trim(),
    };
    db.saveSchedule(sched);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'SCHEDULE_CREATE',
      targetType: 'schedule',
      targetId: sched.id,
      details: `Scheduled "${sched.title}" for ${sched.scheduledFor}`,
    });
    res.status(201).json(sched);
  });

  app.post('/api/attendance', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    const { scheduleId, staffId, status, notes } = req.body as {
      scheduleId?: string;
      staffId?: string;
      status?: AttendanceRecord['status'];
      notes?: string;
    };
    if (!scheduleId || !status) {
      res.status(400).json({ error: 'scheduleId and status are required.' });
      return;
    }
    const targetId = staffId || actor.id;
    if (targetId !== actor.id && !canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only instructors can record attendance for other staff.' });
      return;
    }
    const target = db.getStaffById(targetId);
    if (!target) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const record: AttendanceRecord = {
      id: `att_${scheduleId}_${target.id}`,
      scheduleId,
      staffId: target.id,
      staffUsername: target.username,
      status,
      recordedAt: new Date().toISOString(),
      notes,
    };
    db.saveAttendance(record);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'ATTENDANCE_UPDATE',
      targetType: 'attendance',
      targetId: record.id,
      details: `${target.username} marked ${status} for ${scheduleId}`,
    });
    res.json(record);
  });

  app.get('/api/certificates', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (canAccessDashboardAdmin(actor)) {
      res.json(db.listCertificates());
      return;
    }
    res.json(db.listCertificates(actor.id));
  });

  app.post('/api/certificates', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canManageScenarios(actor)) {
      res.status(403).json({ error: 'Only instructors can issue training certificates.' });
      return;
    }
    const { traineeId, milestone, difficulty } = req.body as {
      traineeId?: string;
      milestone?: string;
      difficulty?: DifficultyLevel;
    };
    if (!traineeId || !milestone?.trim() || !difficulty) {
      res.status(400).json({ error: 'traineeId, milestone, and difficulty are required.' });
      return;
    }
    const trainee = db.getStaffById(traineeId);
    if (!trainee) {
      res.status(404).json({ error: 'Trainee not found.' });
      return;
    }
    const cert: TrainingCertificate = {
      id: `cert_${crypto.randomUUID().slice(0, 8)}`,
      traineeId: trainee.id,
      traineeUsername: trainee.username,
      milestone: milestone.trim(),
      difficulty,
      academyName: 'Midnight Academy',
      issuedAt: new Date().toISOString(),
      issuedBy: actor.username,
      disclaimer: 'Awarded for Midnight Academy training completion.',
    };
    db.saveCertificate(cert);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'CERTIFICATE_ISSUED',
      targetType: 'certificate',
      targetId: cert.id,
      details: `Issued "${cert.milestone}" (${cert.difficulty}) to ${trainee.username}`,
    });
    res.status(201).json(cert);
  });

  app.get('/api/admin/audit-logs', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canAccessDashboardAdmin(actor)) {
      res.status(403).json({ error: 'Audit logs are restricted to authorized instructors and the owner.' });
      return;
    }
    res.json(db.listAuditLogs(150));
  });

  app.get('/api/admin/analytics', authenticate, (req: AuthedRequest, res) => {
    const actor = req.actor!;
    if (!canAccessDashboardAdmin(actor)) {
      res.status(403).json({ error: 'Analytics are restricted to instructors and the owner.' });
      return;
    }
    const staff = db.listStaff();
    const sessions = db.listSessions();
    const scenarios = db.listScenarios(true);
    const completed = sessions.filter((s) => s.status === 'completed' && s.evaluation);
    const avgScore =
      completed.length > 0
        ? Math.round(
            completed.reduce((s, x) => s + (x.evaluation?.overallScore ?? 0), 0) / completed.length
          )
        : 0;
    const passRate =
      completed.length > 0
        ? Math.round((completed.filter((s) => s.evaluation?.passed).length / completed.length) * 100)
        : 0;
    const commandErrors = completed.reduce(
      (sum, s) => sum + s.commandLogs.filter((c) => !c.authorized || !c.syntaxValid).length,
      0
    );

    res.json({
      totalStaff: staff.length,
      totalScenarios: scenarios.length,
      publishedScenarios: scenarios.filter((s) => s.status === 'published').length,
      completedSessions: completed.length,
      activeSessions: sessions.filter((s) => s.status === 'active').length,
      averageScore: avgScore,
      passRate,
      commandErrors,
      staff,
    });
  });

  // --- Vite Dev Middleware or Static Production Build ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Midnight Academy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Midnight Academy server:', err);
  process.exit(1);
});
