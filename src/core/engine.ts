import crypto from 'node:crypto';
import type { AiMemberReplyInput } from './aiRoleplay';
import { evaluateSessionPerformance } from './evaluator';
import { formatSimulatedSapphireOutcome, parseSapphireCommand } from './sapphire';
import type {
  BranchOutcome,
  CommandLogEntry,
  EvaluationBreakdown,
  FictionalMember,
  MistakeReview,
  Scenario,
  SimulationMessage,
  StaffMember,
  TrainingSession,
} from './types';

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function createSimulationSession(params: {
  scenario: Scenario;
  trainee: StaffMember;
  mode?: TrainingSession['mode'];
  teamParticipants?: Array<{ staffId: string; username: string; assignedRole: string }>;
  parentSessionId?: string;
}): TrainingSession {
  const { scenario, trainee, mode = 'solo', teamParticipants, parentSessionId } = params;
  const startedAt = nowIso();

  const introMessage: SimulationMessage = {
    id: makeId('msg'),
    authorId: 'academy_system',
    authorName: 'Midnight Academy',
    authorHandle: 'MidnightAcademy#0000',
    authorRole: 'Midnight Academy',
    isSystem: true,
    content: `Scenario Briefing — ${scenario.title} (${scenario.difficulty} · ${scenario.category})\n${scenario.situationContext}\n\nReview the Evidence Locker before taking action. Respond with free text or Sapphire commands (., *, !).`,
    timestamp: startedAt,
    channel: '#scenario-room',
  };

  return {
    id: makeId('sess'),
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    difficulty: scenario.difficulty,
    mode,
    traineeId: trainee.id,
    traineeUsername: trainee.username,
    traineeRank: trainee.rank,
    teamParticipants: teamParticipants?.map((p) => ({ ...p, contributions: 0 })),
    leadDecisionMakerId: teamParticipants?.[0]?.staffId ?? trainee.id,
    status: 'active',
    currentStage: 1,
    inspectedEvidenceIds: [],
    messages: [introMessage, ...scenario.initialMessages.map((m) => ({ ...m }))],
    decisions: [],
    commandLogs: [],
    instructorNotes: [],
    parentSessionId,
    startedAt,
  };
}

export function inspectSessionEvidence(
  session: TrainingSession,
  scenario: Scenario,
  evidenceId: string,
  actorName: string
): { session: TrainingSession; unlockedBeats: SimulationMessage[] } {
  if (session.status !== 'active') {
    throw new Error(`Cannot inspect evidence while session is ${session.status}.`);
  }
  const ev = scenario.evidence.find((e) => e.id === evidenceId);
  if (!ev) {
    throw new Error('Evidence item not found in this scenario.');
  }

  const nextInspected = session.inspectedEvidenceIds.includes(evidenceId)
    ? session.inspectedEvidenceIds
    : [...session.inspectedEvidenceIds, evidenceId];

  const unlockedBeats: SimulationMessage[] = [];
  if (!session.inspectedEvidenceIds.includes(evidenceId)) {
    const matchingBeats = scenario.beats.filter(
      (b) => b.trigger === 'on_investigate' && b.stage <= session.currentStage + 1
    );
    for (const beat of matchingBeats) {
      const member = scenario.members.find((m) => m.id === beat.authorId);
      const alreadyPosted = session.messages.some((m) => m.content === beat.content);
      if (!alreadyPosted && member) {
        unlockedBeats.push(buildMemberMessage(member, beat.content, beat.isEdited, beat.originalContent, beat.isDeletedRecord));
      }
    }
  }

  const nextSession: TrainingSession = {
    ...session,
    inspectedEvidenceIds: nextInspected,
    messages: [...session.messages, ...unlockedBeats],
    decisions: [
      ...session.decisions,
      {
        id: makeId('dec'),
        authorId: session.traineeId,
        authorName: actorName,
        type: 'evidence_inspect',
        content: `Inspected evidence: ${ev.title} (${ev.type})`,
        branchTriggered: 'investigation',
        timestamp: nowIso(),
      },
    ],
  };

  return { session: nextSession, unlockedBeats };
}

function buildMemberMessage(
  member: FictionalMember,
  content: string,
  isEdited?: boolean,
  originalContent?: string,
  isDeletedRecord?: boolean
): SimulationMessage {
  return {
    id: makeId('msg'),
    authorId: member.id,
    authorName: member.displayName,
    authorHandle: member.username,
    authorRole: member.role,
    isEdited,
    originalContent,
    isDeletedRecord,
    content,
    timestamp: nowIso(),
    channel: '#scenario-room',
  };
}

function selectBranchForInput(params: {
  scenario: Scenario;
  session: TrainingSession;
  input: string;
  isCommand: boolean;
  authorized: boolean;
  proportional: boolean;
  disproportionate: boolean;
}): BranchOutcome | undefined {
  const { scenario, session, input, isCommand, authorized, proportional, disproportionate } = params;
  const lower = input.toLowerCase();
  const inspectedEnough =
    session.inspectedEvidenceIds.length >= scenario.criteria.minimumEvidenceToInspect;

  if (isCommand && !authorized) {
    return scenario.branches.find((b) => b.conditionType === 'unauthorized_command');
  }
  if (isCommand && disproportionate) {
    return scenario.branches.find((b) => b.conditionType === 'excessive_punishment');
  }
  if (isCommand && scenario.criteria.requiresEvidenceCheck && !inspectedEnough) {
    return (
      scenario.branches.find((b) => b.conditionType === 'insufficient_evidence_punish') ??
      scenario.branches.find((b) => b.conditionType === 'excessive_punishment')
    );
  }
  if (isCommand && proportional) {
    return scenario.branches.find((b) => b.conditionType === 'proportional_command');
  }

  const isEscalation =
    lower.includes('escalat') ||
    lower.includes('chief mod') ||
    lower.includes('executive') ||
    lower.includes('admin');
  if (isEscalation) {
    return scenario.branches.find((b) => b.conditionType === 'escalated_appropriately');
  }

  const hasDeescalationTone =
    lower.includes('please') ||
    lower.includes('calm') ||
    lower.includes('clarify') ||
    lower.includes('evidence') ||
    lower.includes('both sides') ||
    lower.includes('explain') ||
    lower.includes('rule') ||
    lower.includes('stop');

  if (inspectedEnough && hasDeescalationTone) {
    return (
      scenario.branches.find((b) => b.conditionType === 'investigated_and_deescalated') ??
      scenario.branches.find((b) => b.conditionType === 'free_text_empathy')
    );
  }
  if (hasDeescalationTone) {
    return (
      scenario.branches.find((b) => b.conditionType === 'free_text_empathy') ??
      scenario.branches.find((b) => b.conditionType === 'investigated_and_deescalated')
    );
  }
  return scenario.branches[0];
}

export function submitTraineeInput(params: {
  session: TrainingSession;
  scenario: Scenario;
  actor: StaffMember;
  input: string;
  channel?: SimulationMessage['channel'];
  cooldownSeconds?: number;
  skipStaticReactions?: boolean;
}): {
  session: TrainingSession;
  systemNotices: string[];
  cooldownRejected?: boolean;
} {
  const {
    session,
    scenario,
    actor,
    input,
    channel = '#scenario-room',
    skipStaticReactions = false,
  } = params;
  const trimmed = input.trim();

  if (session.status !== 'active') {
    throw new Error(`Simulation is currently ${session.status}. Resume or start a new session to respond.`);
  }
  if (!trimmed) {
    throw new Error('Response cannot be empty.');
  }

  // Team discussion channel posts don't advance simulation state directly unless posted in scenario room
  if (channel === '#staff-discussion') {
    const teamMsg: SimulationMessage = {
      id: makeId('msg'),
      authorId: actor.id,
      authorName: actor.displayName,
      authorHandle: actor.username,
      authorRole: actor.rank,
      isTrainee: true,
      content: trimmed,
      timestamp: nowIso(),
      channel: '#staff-discussion',
    };
    const updatedParticipants = session.teamParticipants?.map((p) =>
      p.staffId === actor.id ? { ...p, contributions: p.contributions + 1 } : p
    );
    return {
      session: {
        ...session,
        teamParticipants: updatedParticipants,
        messages: [...session.messages, teamMsg],
        decisions: [
          ...session.decisions,
          {
            id: makeId('dec'),
            authorId: actor.id,
            authorName: actor.username,
            type: 'team_note',
            content: trimmed,
            branchTriggered: 'team_discussion',
            timestamp: nowIso(),
          },
        ],
      },
      systemNotices: ['Posted message to #staff-discussion.'],
    };
  }

  // Check if input is a Sapphire command
  const parsed = parseSapphireCommand(trimmed, actor.rank, scenario.members);
  const newMessages: SimulationMessage[] = [];
  const systemNotices: string[] = [];

  // Record trainee's own message in #scenario-room or #staff-responses
  const traineeMsg: SimulationMessage = {
    id: makeId('msg'),
    authorId: actor.id,
    authorName: actor.displayName,
    authorHandle: actor.username,
    authorRole: actor.rank,
    isTrainee: true,
    content: trimmed,
    timestamp: nowIso(),
    channel: parsed.isCommand ? '#staff-responses' : '#scenario-room',
  };
  newMessages.push(traineeMsg);

  let nextCommandLogs = [...session.commandLogs];
  let nextLastCommandAt = session.lastCommandAt;
  let branchOutcome: BranchOutcome | undefined;

  if (parsed.isCommand) {
    // Check command cooldown if configured
    const cooldownSec = params.cooldownSeconds ?? scenario.commandCooldownSeconds;
    if (cooldownSec > 0 && session.lastCommandAt) {
      const elapsedSec = (Date.now() - new Date(session.lastCommandAt).getTime()) / 1000;
      if (elapsedSec < cooldownSec) {
        const remaining = Math.ceil(cooldownSec - elapsedSec);
        const notice = `Sapphire Cooldown Active: Wait ${remaining}s before issuing another moderation command. Deliberate carefully.`;
        newMessages.push({
          id: makeId('msg'),
          authorId: 'sapphire_sim',
          authorName: 'Sapphire',
          authorHandle: 'Sapphire#0000',
          authorRole: 'Bot',
          isSystem: true,
          content: notice,
          timestamp: nowIso(),
          channel: '#staff-responses',
        });
        return {
          session: {
            ...session,
            messages: [...session.messages, ...newMessages],
          },
          systemNotices: [notice],
          cooldownRejected: true,
        };
      }
    }

    const authorized = Boolean(parsed.authorizedForRank);
    const syntaxValid = parsed.validSyntax;
    const isDisproportionate = Boolean(
      parsed.command && scenario.criteria.disproportionateActions.includes(parsed.command)
    );
    const isProportional = Boolean(
      parsed.command &&
        authorized &&
        syntaxValid &&
        scenario.criteria.proportionalActions.includes(parsed.command) &&
        !isDisproportionate
    );

    const outcomeText = formatSimulatedSapphireOutcome(parsed);
    let proportionalityNote = '';
    if (parsed.authorizedForRank && syntaxValid && isDisproportionate) {
      proportionalityNote =
        ' Caution: This punishment may escalate tension or exceed what the evidence supports.';
    }

    const fullOutcome = `${outcomeText}${proportionalityNote}`;
    systemNotices.push(fullOutcome);

    if (parsed.command && parsed.prefix) {
      const logEntry: CommandLogEntry = {
        id: makeId('cmd'),
        sessionId: session.id,
        traineeId: actor.id,
        rawInput: trimmed,
        prefix: parsed.prefix,
        command: parsed.command,
        targetHandle: parsed.targetMember ? `@${parsed.targetMember.username}` : parsed.targetRaw ?? 'unknown',
        duration: parsed.duration ?? null,
        reason: parsed.reason ?? '',
        authorized,
        syntaxValid,
        proportional: isProportional,
        outcomeMessage: fullOutcome,
        timestamp: nowIso(),
      };
      nextCommandLogs = [...nextCommandLogs, logEntry];
      nextLastCommandAt = nowIso();
    }

    newMessages.push({
      id: makeId('msg'),
      authorId: 'sapphire_sim',
      authorName: 'Sapphire',
      authorHandle: 'Sapphire#0000',
      authorRole: 'Bot',
      isSystem: true,
      content: fullOutcome,
      timestamp: nowIso(),
      channel: '#staff-responses',
    });

    branchOutcome = selectBranchForInput({
      scenario,
      session,
      input: trimmed,
      isCommand: true,
      authorized,
      proportional: isProportional,
      disproportionate: isDisproportionate,
    });
  } else {
    branchOutcome = selectBranchForInput({
      scenario,
      session,
      input: trimmed,
      isCommand: false,
      authorized: true,
      proportional: false,
      disproportionate: false,
    });
  }

  // Trigger static member reactions from selected branch unless AI roleplay is handling replies
  if (branchOutcome && !skipStaticReactions) {
    for (const reaction of branchOutcome.memberReactions) {
      const member = scenario.members.find((m) => m.id === reaction.authorId);
      if (member) {
        const alreadySent = session.messages.some((m) => m.content === reaction.content);
        if (!alreadySent) {
          newMessages.push(buildMemberMessage(member, reaction.content));
        }
      }
    }
  }

  // Trigger stage-based dynamic beat if one hasn't fired yet
  const nextStage = session.currentStage + (branchOutcome?.nextStageDelta ?? 1);
  const stageBeats = scenario.beats.filter(
    (b) =>
      (b.trigger === 'after_response' || (parsed.isCommand && b.trigger === 'on_command')) &&
      b.stage <= nextStage
  );
  for (const beat of stageBeats) {
    const member = scenario.members.find((m) => m.id === beat.authorId);
    const alreadySent =
      session.messages.some((m) => m.content === beat.content) ||
      newMessages.some((m) => m.content === beat.content);
    if (member && !alreadySent) {
      newMessages.push(
        buildMemberMessage(
          member,
          beat.content,
          beat.isEdited,
          beat.originalContent,
          beat.isDeletedRecord
        )
      );
    }
  }

  const isEscalationText =
    !parsed.isCommand &&
    (trimmed.toLowerCase().includes('escalat') ||
      trimmed.toLowerCase().includes('chief mod') ||
      trimmed.toLowerCase().includes('executive'));

  const updatedParticipants = session.teamParticipants?.map((p) =>
    p.staffId === actor.id ? { ...p, contributions: p.contributions + 1 } : p
  );

  const nextSession: TrainingSession = {
    ...session,
    currentStage: nextStage,
    teamParticipants: updatedParticipants,
    messages: [...session.messages, ...newMessages],
    commandLogs: nextCommandLogs,
    lastCommandAt: nextLastCommandAt,
    decisions: [
      ...session.decisions,
      {
        id: makeId('dec'),
        authorId: actor.id,
        authorName: actor.username,
        type: parsed.isCommand ? 'sapphire_command' : isEscalationText ? 'escalate' : 'free_text',
        content: trimmed,
        branchTriggered: branchOutcome?.label ?? 'standard_response',
        timestamp: nowIso(),
      },
    ],
  };

  return { session: nextSession, systemNotices };
}

export function applyInstructorIntervention(params: {
  session: TrainingSession;
  instructor: StaffMember;
  action: 'pause' | 'resume' | 'stop' | 'inject_event' | 'commentary' | 'override_score';
  note: string;
  overrideScore?: number;
}): TrainingSession {
  const { session, instructor, action, note, overrideScore } = params;
  const ts = nowIso();

  let nextStatus = session.status;
  if (action === 'pause') nextStatus = 'paused';
  if (action === 'resume') nextStatus = 'active';
  if (action === 'stop') nextStatus = 'stopped';

  const nextMessages = [...session.messages];
  if (action === 'inject_event' || action === 'commentary' || action === 'pause' || action === 'resume' || action === 'stop') {
    const labelMap: Record<string, string> = {
      pause: 'Session Paused by Instructor',
      resume: 'Session Resumed by Instructor',
      stop: 'Session Stopped by Instructor',
      inject_event: 'New Simulation Development (Instructor)',
      commentary: 'Instructor Commentary',
    };
    nextMessages.push({
      id: makeId('msg'),
      authorId: instructor.id,
      authorName: `${instructor.displayName} (Instructor)`,
      authorHandle: instructor.username,
      authorRole: 'Academy Instructor',
      isInstructor: true,
      content: `[${labelMap[action]}] ${note}`,
      timestamp: ts,
      channel: '#scenario-room',
    });
  }

  let nextEval: EvaluationBreakdown | undefined = session.evaluation;
  if (action === 'override_score' && typeof overrideScore === 'number') {
    const clamped = Math.max(0, Math.min(100, Math.round(overrideScore)));
    const baseDims = session.evaluation?.dimensions ?? {
      decisionMaking: clamped,
      fairness: clamped,
      communication: clamped,
      evidenceHandling: clamped,
      permissionUnderstanding: clamped,
      commandAccuracy: clamped,
      proportionality: clamped,
      professionalism: clamped,
      conflictManagement: clamped,
      escalationJudgement: clamped,
    };
    nextEval = {
      overallScore: clamped,
      dimensions: baseDims,
      summary: `Instructor override applied by ${instructor.username}: ${note}`,
      passed: clamped >= 70,
      overriddenBy: instructor.username,
      overrideReason: note,
    };
  }

  return {
    ...session,
    status: nextStatus,
    messages: nextMessages,
    evaluation: nextEval,
    instructorNotes: [
      ...session.instructorNotes,
      {
        id: makeId('note'),
        instructorId: instructor.id,
        instructorName: instructor.username,
        action,
        note,
        timestamp: ts,
      },
    ],
  };
}

export function completeTrainingSession(
  session: TrainingSession,
  scenario: Scenario
): {
  session: TrainingSession;
  evaluation: EvaluationBreakdown;
  mistakeReview: MistakeReview;
} {
  if (session.status === 'completed' && session.evaluation && session.mistakeReview) {
    return {
      session,
      evaluation: session.evaluation,
      mistakeReview: session.mistakeReview,
    };
  }

  const { evaluation, mistakeReview } = evaluateSessionPerformance({ scenario, session });
  const completedAt = nowIso();

  const summaryMessage: SimulationMessage = {
    id: makeId('msg'),
    authorId: 'academy_system',
    authorName: 'Midnight Academy Evaluation',
    authorHandle: 'MidnightAcademy#0000',
    authorRole: 'Assessment Engine',
    isSystem: true,
    content: `Training Session Completed — Score: ${evaluation.overallScore}/100 (${evaluation.passed ? 'Pass' : 'Needs Practice'})\n${evaluation.summary}`,
    timestamp: completedAt,
    channel: '#scenario-room',
  };

  const completedSession: TrainingSession = {
    ...session,
    status: 'completed',
    completedAt,
    evaluation,
    mistakeReview,
    messages: [...session.messages, summaryMessage],
  };

  return { session: completedSession, evaluation, mistakeReview };
}

export function appendAiMemberReplies(
  session: TrainingSession,
  scenario: Scenario,
  replies: AiMemberReplyInput[]
): TrainingSession {
  if (session.status !== 'active' || replies.length === 0) {
    return session;
  }

  const additions: SimulationMessage[] = [];
  for (const reply of replies.slice(0, 2)) {
    const cleaned = reply.content.trim();
    if (!cleaned) continue;
    const member =
      scenario.members.find(
        (m) =>
          m.username.toLowerCase() === reply.username.trim().replace(/^@/, '').toLowerCase() ||
          m.displayName.toLowerCase() === reply.username.trim().toLowerCase()
      ) ?? scenario.members[0];
    if (!member) continue;
    additions.push(
      buildMemberMessage(
        member,
        cleaned.slice(0, 600),
        reply.isEdited,
        reply.originalContent?.slice(0, 600)
      )
    );
  }

  if (additions.length === 0) return session;
  return {
    ...session,
    messages: [...session.messages, ...additions],
  };
}
