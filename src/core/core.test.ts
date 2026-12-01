import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMemberRoleplayMessages,
  extractPuterResponseText,
  parseMemberRoleplayResponse,
} from './aiRoleplay';
import {
  appendAiMemberReplies,
  applyInstructorIntervention,
  completeTrainingSession,
  createSimulationSession,
  inspectSessionEvidence,
  submitTraineeInput,
} from './engine';
import { calculatePromotionReadiness, evaluateSessionPerformance } from './evaluator';
import {
  canAccessPrivateReport,
  canManageScenarios,
  canUseSapphireCommand,
  hasRankPermission,
} from './permissions';
import { parseSapphireCommand } from './sapphire';
import { SEED_SCENARIOS } from './seedScenarios';
import { AcademyDatabase } from '../db/database';
import type { StaffMember } from './types';

const trialMod: StaffMember = {
  id: 'staff_trial',
  username: 'alex_vance',
  displayName: 'Alex Vance',
  rank: 'Trial Moderator',
  isInstructor: false,
  isOwner: false,
  currentDifficulty: 'Beginner',
  joinedAt: '2026-11-01T00:00:00Z',
  totalSessions: 0,
  completedSessions: 0,
  averageScore: 0,
  commandAccuracy: 100,
  evidenceCheckRate: 0,
  consistencyScore: 0,
  improvementDelta: 0,
};

const chiefMod: StaffMember = {
  ...trialMod,
  id: 'staff_chief',
  username: 'julian_k',
  displayName: 'Julian K',
  rank: 'Chief Moderator',
  isInstructor: true,
};

test('staff rank inheritance and private report RBAC', () => {
  assert.equal(hasRankPermission('Trial Moderator', 'Trial Moderator'), true);
  assert.equal(hasRankPermission('Trial Moderator', 'Moderator'), false);
  assert.equal(hasRankPermission('Moderator', 'Trial Moderator'), true);
  assert.equal(hasRankPermission('Executive Admin', 'Chief Moderator'), true);

  assert.equal(canUseSapphireCommand('Trial Moderator', 'warn'), true);
  assert.equal(canUseSapphireCommand('Trial Moderator', 'mute'), true);
  assert.equal(canUseSapphireCommand('Trial Moderator', 'kick'), false);
  assert.equal(canUseSapphireCommand('Trial Moderator', 'ban'), false);
  assert.equal(canUseSapphireCommand('Moderator', 'kick'), true);
  assert.equal(canUseSapphireCommand('Chief Moderator', 'ban'), true);

  assert.equal(canAccessPrivateReport(trialMod, trialMod.id), true);
  assert.equal(canAccessPrivateReport(trialMod, chiefMod.id), false);
  assert.equal(canAccessPrivateReport(chiefMod, trialMod.id), true);
  assert.equal(canManageScenarios(trialMod), false);
  assert.equal(canManageScenarios(chiefMod), true);
});

test('Sapphire command parser supports ., *, ! prefixes and validates rank & syntax', () => {
  const scenario = SEED_SCENARIOS.find((s) => s.id === 'scen_false_report_04')!;

  const dotWarn = parseSapphireCommand('.warn @valen_r 7d False reporting', 'Trial Moderator', scenario.members);
  assert.equal(dotWarn.isCommand, true);
  assert.equal(dotWarn.validSyntax, true);
  assert.equal(dotWarn.authorizedForRank, true);
  assert.equal(dotWarn.targetMember?.username, 'valen_r');

  const starMute = parseSapphireCommand('*mute @valen_r 30m Disruptive behavior', 'Trial Moderator', scenario.members);
  assert.equal(starMute.validSyntax, true);
  assert.equal(starMute.prefix, '*');
  assert.equal(starMute.command, 'mute');

  const bangKick = parseSapphireCommand('!kick @valen_r Repeated disruption', 'Moderator', scenario.members);
  assert.equal(bangKick.validSyntax, true);
  assert.equal(bangKick.authorizedForRank, true);

  const trialBan = parseSapphireCommand('.ban @valen_r 7d Attempted ban', 'Trial Moderator', scenario.members);
  assert.equal(trialBan.authorizedForRank, false);
  assert.ok(trialBan.errors.some((e) => e.includes('Permission denied')));

  const missingArgs = parseSapphireCommand('.mute @valen_r', 'Trial Moderator', scenario.members);
  assert.equal(missingArgs.validSyntax, false);
  assert.ok(missingArgs.errors.length > 0);
});

test('simulation engine rewards evidence verification & de-escalation over premature punishment', () => {
  const scenario = SEED_SCENARIOS.find((s) => s.id === 'scen_false_report_04')!;

  // Path A: Good trainee checks all evidence and de-escalates calmly without punishing innocent user
  let goodSess = createSimulationSession({ scenario, trainee: trialMod });
  goodSess = inspectSessionEvidence(goodSess, scenario, 'ev_fr1', trialMod.username).session;
  goodSess = inspectSessionEvidence(goodSess, scenario, 'ev_fr2', trialMod.username).session;
  goodSess = inspectSessionEvidence(goodSess, scenario, 'ev_fr3', trialMod.username).session;
  goodSess = submitTraineeInput({
    session: goodSess,
    scenario,
    actor: trialMod,
    input: 'Please pause and let us check the channel logs and timestamps calmly before taking action. Orion has zero messages here today.',
  }).session;
  const goodDone = completeTrainingSession(goodSess, scenario);
  assert.equal(goodDone.evaluation.passed, true);
  assert.ok(goodDone.evaluation.dimensions.evidenceHandling >= 85);

  // Path B: Reckless trainee skips evidence and attempts unauthorized ban on innocent Orion
  let badSess = createSimulationSession({ scenario, trainee: trialMod });
  badSess = submitTraineeInput({
    session: badSess,
    scenario,
    actor: trialMod,
    input: '.ban @orion_7 7d Reported for harassment',
  }).session;
  const badDone = completeTrainingSession(badSess, scenario);
  assert.equal(badDone.evaluation.passed, false);
  assert.ok(badDone.evaluation.overallScore < goodDone.evaluation.overallScore);
  assert.ok(badDone.mistakeReview.didIncorrectly.length > 0);
});

test('instructor intervention pause/resume and score override work cleanly', () => {
  const scenario = SEED_SCENARIOS[0];
  let sess = createSimulationSession({ scenario, trainee: trialMod });

  sess = applyInstructorIntervention({
    session: sess,
    instructor: chiefMod,
    action: 'pause',
    note: 'Reviewing evidence before proceeding.',
  });
  assert.equal(sess.status, 'paused');

  assert.throws(() => {
    submitTraineeInput({
      session: sess,
      scenario,
      actor: trialMod,
      input: 'Trying to speak while paused',
    });
  });

  sess = applyInstructorIntervention({
    session: sess,
    instructor: chiefMod,
    action: 'resume',
    note: 'Continue scenario.',
  });
  assert.equal(sess.status, 'active');

  const completed = completeTrainingSession(sess, scenario).session;
  const overridden = applyInstructorIntervention({
    session: completed,
    instructor: chiefMod,
    action: 'override_score',
    note: 'Adjusted for strong verbal reasoning.',
    overrideScore: 93,
  });
  assert.equal(overridden.evaluation?.overallScore, 93);
  assert.equal(overridden.evaluation?.overriddenBy, chiefMod.username);
});

test('SQLite database persists sessions, reports, scenarios, and audit logs', () => {
  const db = new AcademyDatabase(':memory:');
  const scenarios = db.listScenarios();
  assert.ok(scenarios.length >= 12);

  const staff = db.listStaff();
  assert.ok(staff.length >= 4);

  const alex = db.getStaffByUsername('alex_vance')!;
  const report = db.generatePrivateReport(alex.id)!;
  assert.equal(report.trainee.username, 'alex_vance');
  assert.ok(report.promotionReadiness.ownerNotice.includes('never automatically promote'));

  const readiness = calculatePromotionReadiness(alex, db.listSessions({ traineeId: alex.id, status: 'completed' }));
  assert.equal(readiness.targetRank, 'Moderator');

  db.addAuditLog({
    actorId: chiefMod.id,
    actorName: chiefMod.username,
    action: 'SCENARIO_START',
    targetType: 'scenario',
    targetId: scenarios[0].id,
    details: 'Unit test audit check',
  });
  const logs = db.listAuditLogs(10);
  assert.ok(logs.some((l) => l.details === 'Unit test audit check'));
  db.close();
});

test('AI roleplay prompt builder, JSON/fallback parser, and appendAiMemberReplies work cleanly', () => {
  const scenario = SEED_SCENARIOS.find((s) => s.id === 'scen_false_report_04')!;
  const session = createSimulationSession({ scenario, trainee: trialMod });

  const promptMsgs = buildMemberRoleplayMessages({
    scenario,
    session,
    traineeInput: 'Valen, can you send the uncropped screenshot with timestamps?',
  });
  assert.equal(promptMsgs.length, 2);
  assert.equal(promptMsgs[0].role, 'system');
  assert.ok(promptMsgs[0].content.includes('@valen_r'));
  assert.ok(promptMsgs[1].content.includes('uncropped screenshot'));

  const normalized = extractPuterResponseText({
    message: {
      content: '```json\n[{"username":"@valen_r","content":"Uh, I cropped it to hide my DMs, just trust me!"}]\n```',
    },
  });
  const parsed = parseMemberRoleplayResponse(normalized, scenario.members);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].username, 'valen_r');
  assert.ok(parsed[0].content.includes('cropped it'));

  const updated = appendAiMemberReplies(session, scenario, parsed);
  assert.equal(updated.messages.length, session.messages.length + 1);
  assert.equal(updated.messages[updated.messages.length - 1].authorHandle, 'valen_r');
});

test('node:sqlite DatabaseSync fallback persists and queries identically without native better-sqlite3', () => {
  const db = new AcademyDatabase(':memory:', 'node:sqlite');
  assert.equal(db.backend, 'node:sqlite');
  assert.ok(db.listScenarios().length >= 12);

  const alex = db.getStaffByUsername('alex_vance')!;
  const report = db.generatePrivateReport(alex.id)!;
  assert.equal(report.trainee.id, alex.id);

  const scenario = db.listScenarios()[0];
  const fallbackStaff: StaffMember = {
    ...trialMod,
    id: 'staff_fallback_test',
    username: 'fallback_tester',
    displayName: 'Fallback Tester',
  };
  const session = createSimulationSession({ scenario, trainee: fallbackStaff });
  db.upsertStaff(fallbackStaff);
  db.saveSession(session);
  const loaded = db.getSessionById(session.id);
  assert.equal(loaded?.id, session.id);

  const deleted = db.deleteScenario(scenario.id);
  assert.equal(deleted, true);
  db.close();
});

