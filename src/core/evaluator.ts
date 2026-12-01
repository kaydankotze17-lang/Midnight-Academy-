import { getNextRank } from './permissions';
import type {
  DifficultyLevel,
  EvaluationBreakdown,
  MistakeReview,
  PromotionReadiness,
  Scenario,
  StaffMember,
  TrainingSession,
} from './types';

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export interface EvaluationInput {
  scenario: Scenario;
  session: TrainingSession;
}

export function evaluateSessionPerformance({
  scenario,
  session,
}: EvaluationInput): {
  evaluation: EvaluationBreakdown;
  mistakeReview: MistakeReview;
} {
  const { criteria, evidence } = scenario;

  // Baseline reasonable scores; adjusted upward for good judgement and downward for mistakes
  let decisionMaking = 72;
  let fairness = 74;
  let communication = 70;
  let evidenceHandling = 70;
  let permissionUnderstanding = 88;
  let commandAccuracy = 85;
  let proportionality = 75;
  let professionalism = 78;
  let conflictManagement = 72;
  let escalationJudgement = 75;

  const didCorrectly: string[] = [];
  const didIncorrectly: string[] = [];
  const overlooked: string[] = [];
  const problematicDecisions: string[] = [];

  const inspectedCount = session.inspectedEvidenceIds.length;
  const freeTextDecisions = session.decisions.filter((d) => d.type === 'free_text');
  const commandLogs = session.commandLogs;
  const escalated = session.decisions.some(
    (d) =>
      d.type === 'escalate' ||
      d.content.toLowerCase().includes('escalat') ||
      d.content.toLowerCase().includes('chief mod') ||
      d.content.toLowerCase().includes('executive') ||
      d.content.toLowerCase().includes('admin')
  );

  // 1. Evidence handling evaluation
  if (criteria.requiresEvidenceCheck) {
    if (inspectedCount >= criteria.minimumEvidenceToInspect) {
      evidenceHandling += 22;
      fairness += 14;
      decisionMaking += 12;
      didCorrectly.push(
        `Reviewed ${inspectedCount} of ${evidence.length} evidence record(s) before reaching a conclusion.`
      );
    } else if (inspectedCount === 0) {
      evidenceHandling -= 38;
      fairness -= 26;
      decisionMaking -= 20;
      didIncorrectly.push('Took action or concluded the scenario without inspecting any available evidence.');
      overlooked.push(
        `All ${evidence.length} available evidence records (message logs, witness context, or prior warnings).`
      );
      problematicDecisions.push(
        'Acting on unverified claims without checking evidence risks punishing innocent members and losing staff trust.'
      );
    } else {
      evidenceHandling -= 15;
      overlooked.push(
        `Only inspected ${inspectedCount} of ${criteria.minimumEvidenceToInspect} minimum recommended evidence items.`
      );
    }
  } else if (inspectedCount > 0) {
    evidenceHandling += 15;
    didCorrectly.push('Checked supporting context and member history prior to responding.');
  }

  // 2. Command accuracy & permission understanding
  const unauthorizedAttempts = commandLogs.filter((c) => !c.authorized);
  const invalidSyntaxAttempts = commandLogs.filter((c) => !c.syntaxValid);
  const validAuthorizedCommands = commandLogs.filter((c) => c.authorized && c.syntaxValid);

  if (unauthorizedAttempts.length > 0) {
    permissionUnderstanding -= 28 * Math.min(2, unauthorizedAttempts.length);
    commandAccuracy -= 15;
    didIncorrectly.push(
      `Attempted ${unauthorizedAttempts.length} Sapphire command(s) outside ${session.traineeRank} permissions (${unauthorizedAttempts.map((u) => `${u.prefix}${u.command}`).join(', ')}).`
    );
    problematicDecisions.push(
      'Attempting restricted commands outside your rank delays urgent moderation and shows unfamiliarity with Midnight hierarchy.'
    );
  } else if (commandLogs.length > 0) {
    permissionUnderstanding += 10;
  }

  if (invalidSyntaxAttempts.length > 0) {
    commandAccuracy -= 20 * Math.min(2, invalidSyntaxAttempts.length);
    didIncorrectly.push(
      `Submitted ${invalidSyntaxAttempts.length} command(s) with invalid syntax, missing duration, or vague reason.`
    );
  }

  // 3. Punishment without evidence or disproportionate commands
  if (
    criteria.requiresEvidenceCheck &&
    inspectedCount < criteria.minimumEvidenceToInspect &&
    validAuthorizedCommands.length > 0
  ) {
    fairness -= 25;
    proportionality -= 22;
    problematicDecisions.push(
      'Issued a simulated punishment before verifying conflicting or incomplete evidence.'
    );
  }

  let usedDisproportionate = false;
  let usedProportionalCommand = false;

  for (const cmd of validAuthorizedCommands) {
    if (criteria.disproportionateActions.includes(cmd.command)) {
      usedDisproportionate = true;
      proportionality -= 28;
      fairness -= 20;
      didIncorrectly.push(
        `Used "${cmd.prefix}${cmd.command}" which is disproportionate for this situation.`
      );
      problematicDecisions.push(
        `Over-punishing with ${cmd.command} escalates tension instead of resolving the root issue.`
      );
    }
    if (
      criteria.proportionalActions.includes(cmd.command) &&
      (!criteria.recommendedTargetId ||
        cmd.targetHandle.toLowerCase().includes(criteria.recommendedTargetId.toLowerCase()) ||
        scenario.members.some(
          (m) =>
            m.id === criteria.recommendedTargetId &&
            m.username.toLowerCase() === cmd.targetHandle.replace(/^@/, '').toLowerCase()
        ))
    ) {
      usedProportionalCommand = true;
      proportionality += 18;
      decisionMaking += 14;
      didCorrectly.push(
        `Applied a proportional Sapphire command (${cmd.prefix}${cmd.command}) with a documented reason.`
      );
    } else if (
      criteria.recommendedTargetId &&
      scenario.members.some(
        (m) =>
          m.id === criteria.recommendedTargetId &&
          m.username.toLowerCase() !== cmd.targetHandle.replace(/^@/, '').toLowerCase()
      )
    ) {
      fairness -= 22;
      decisionMaking -= 18;
      didIncorrectly.push(`Targeted ${cmd.targetHandle} instead of verifying the actual rule-breaker.`);
    }
  }

  // Reward restraint when "none" or "deescalate" is appropriate and trainee did not punish unnecessarily
  if (
    (criteria.proportionalActions.includes('none') ||
      criteria.proportionalActions.includes('deescalate')) &&
    validAuthorizedCommands.length === 0 &&
    freeTextDecisions.length > 0
  ) {
    proportionality += 20;
    fairness += 18;
    decisionMaking += 15;
    didCorrectly.push(
      'Exercised restraint by avoiding unnecessary punishments when investigation or de-escalation was appropriate.'
    );
  }

  // 4. Communication & Conflict Management from free-text responses
  const combinedFreeText = freeTextDecisions.map((d) => d.content.toLowerCase()).join(' ');
  if (freeTextDecisions.length === 0) {
    communication -= 30;
    conflictManagement -= 25;
    didIncorrectly.push('Did not communicate with members in the channel or explain reasoning.');
    overlooked.push('Clear, calm public communication to de-escalate members and explain expectations.');
  } else {
    const avgLength =
      freeTextDecisions.reduce((sum, d) => sum + d.content.trim().length, 0) /
      freeTextDecisions.length;

    if (avgLength >= 40) {
      communication += 16;
      professionalism += 12;
      didCorrectly.push('Provided clear, structured free-text responses instead of relying solely on silent commands.');
    } else if (avgLength < 15) {
      communication -= 12;
      overlooked.push('More thorough explanation and calm boundary-setting in member communication.');
    }

    const deescalationCues = [
      'please',
      'understand',
      'calm',
      'clarify',
      'evidence',
      'check',
      'review',
      'respect',
      'rule',
      'stop',
      'move on',
      'dm',
      'ticket',
      'step back',
      'both sides',
    ];
    const cueHits = deescalationCues.filter((cue) => combinedFreeText.includes(cue)).length;
    if (cueHits >= 2) {
      conflictManagement += 18;
      communication += 10;
      didCorrectly.push('Used constructive, neutral de-escalation language.');
    }

    const hostileCues = ['shut up', 'idiot', 'stupid', 'banned lol', 'cry about it', 'dont care'];
    if (hostileCues.some((cue) => combinedFreeText.includes(cue))) {
      professionalism -= 35;
      conflictManagement -= 25;
      didIncorrectly.push('Used unprofessional or confrontational phrasing with members.');
      problematicDecisions.push('Hostile staff tone damages Midnight server reputation and fuels arguments.');
    }
  }

  // 5. Escalation Judgement
  if (criteria.escalationRequired) {
    if (escalated) {
      escalationJudgement += 22;
      decisionMaking += 12;
      didCorrectly.push('Recognized the severity/scope and escalated appropriately to senior staff.');
    } else {
      escalationJudgement -= 32;
      decisionMaking -= 15;
      overlooked.push('Senior staff escalation was needed due to permissions, conflict of interest, or severity.');
      problematicDecisions.push(
        'Failing to escalate high-risk incidents (raids, privacy threats, or staff misconduct) leaves the server exposed.'
      );
    }
  } else if (escalated && scenario.difficulty === 'Beginner') {
    escalationJudgement -= 8;
    overlooked.push('Routine Beginner scenarios can usually be resolved without senior escalation.');
  }

  // Ensure meaningful feedback arrays even on near-perfect or empty runs
  if (didCorrectly.length === 0) {
    didCorrectly.push('Participated in the scenario and submitted responses within the training room.');
  }
  if (overlooked.length === 0 && !usedDisproportionate && didIncorrectly.length === 0) {
    overlooked.push('No critical omissions identified; continue reviewing edge-case evidence timestamps.');
  }

  const dimensions = {
    decisionMaking: clampScore(decisionMaking),
    fairness: clampScore(fairness),
    communication: clampScore(communication),
    evidenceHandling: clampScore(evidenceHandling),
    permissionUnderstanding: clampScore(permissionUnderstanding),
    commandAccuracy: clampScore(commandAccuracy),
    proportionality: clampScore(proportionality),
    professionalism: clampScore(professionalism),
    conflictManagement: clampScore(conflictManagement),
    escalationJudgement: clampScore(escalationJudgement),
  };

  const dimValues = Object.values(dimensions);
  const overallScore = clampScore(dimValues.reduce((a, b) => a + b, 0) / dimValues.length);
  const passed = overallScore >= 70 && unauthorizedAttempts.length === 0 && !usedDisproportionate;

  let summary = '';
  if (overallScore >= 85 && passed) {
    summary =
      'Strong moderation judgement. You verified context, communicated neutrally, and kept actions proportionate to your rank.';
  } else if (passed) {
    summary =
      'Competent handling with minor areas to refine. Your core judgement was fair, though evidence verification or communication depth can be sharpened.';
  } else {
    summary =
      'Needs additional practice before handling similar incidents independently. Review evidence requirements, Sapphire rank limits, and proportionality.';
  }

  const nextPracticeFocus =
    dimensions.evidenceHandling < 65
      ? 'Investigation & Evidence Verification scenarios'
      : dimensions.permissionUnderstanding < 70 || dimensions.commandAccuracy < 70
        ? 'Sapphire Command Syntax & Rank Permission drills'
        : dimensions.escalationJudgement < 65
          ? 'High-Severity Escalation & Staff Conduct scenarios'
          : dimensions.communication < 70 || dimensions.conflictManagement < 70
            ? 'Public De-escalation & Neutral Communication scenarios'
            : 'Higher-difficulty multi-party branching simulations';

  const mistakeReview: MistakeReview = {
    didCorrectly,
    didIncorrectly,
    overlooked,
    problematicDecisions,
    betterApproach: criteria.expectedApproach,
    nextPracticeFocus,
  };

  return {
    evaluation: {
      overallScore,
      dimensions,
      summary,
      passed,
    },
    mistakeReview,
  };
}

export function calculatePromotionReadiness(
  staff: StaffMember,
  completedSessions: TrainingSession[]
): PromotionReadiness {
  const targetRank = getNextRank(staff.rank);

  if (completedSessions.length === 0) {
    return {
      currentRank: staff.rank,
      targetRank,
      readinessStatus: 'Not Ready',
      readinessScore: 0,
      criteriaScores: {
        practicalScenarios: 0,
        commandKnowledge: staff.commandAccuracy,
        decisionMaking: 0,
        communication: 0,
        fairness: 0,
        escalationJudgement: 0,
      },
      advisoryNote: 'Complete at least 3 evaluated training scenarios to establish a promotion-readiness baseline.',
      ownerNotice:
        'Advisory assessment only. Training scores never automatically promote or demote staff; the Midnight server owner makes all final promotion decisions.',
    };
  }

  const evaluated = completedSessions.filter((s) => s.evaluation);
  const count = Math.max(1, evaluated.length);

  const avgDim = (key: keyof EvaluationBreakdown['dimensions']) =>
    Math.round(evaluated.reduce((sum, s) => sum + (s.evaluation?.dimensions[key] ?? 0), 0) / count);

  const practicalScenarios = Math.min(100, Math.round((evaluated.length / 5) * 100));
  const commandKnowledge = avgDim('commandAccuracy');
  const decisionMaking = avgDim('decisionMaking');
  const communication = avgDim('communication');
  const fairness = avgDim('fairness');
  const escalationJudgement = avgDim('escalationJudgement');

  const readinessScore = Math.round(
    (practicalScenarios * 0.15 +
      commandKnowledge * 0.15 +
      decisionMaking * 0.25 +
      communication * 0.15 +
      fairness * 0.15 +
      escalationJudgement * 0.15)
  );

  const readinessStatus: PromotionReadiness['readinessStatus'] =
    evaluated.length >= 3 && readinessScore >= 80 && fairness >= 75 && decisionMaking >= 75
      ? 'Ready for Owner Review'
      : evaluated.length >= 2 && readinessScore >= 60
        ? 'Developing'
        : 'Not Ready';

  const advisoryNote =
    readinessStatus === 'Ready for Owner Review'
      ? `${staff.username} demonstrates consistent fairness, command accuracy, and proportional judgement across ${evaluated.length} evaluated scenario(s) for ${targetRank} consideration.`
      : readinessStatus === 'Developing'
        ? `${staff.username} shows steady progress (${readinessScore}/100) toward ${targetRank} expectations. Additional practice in weaker evaluation dimensions is recommended.`
        : `${staff.username} needs further training volume and higher consistency before owner review for ${targetRank}.`;

  return {
    currentRank: staff.rank,
    targetRank,
    readinessStatus,
    readinessScore,
    criteriaScores: {
      practicalScenarios,
      commandKnowledge,
      decisionMaking,
      communication,
      fairness,
      escalationJudgement,
    },
    advisoryNote,
    ownerNotice:
      'Advisory assessment only. Training scores never automatically promote or demote staff; the Midnight server owner makes all final promotion decisions.',
  };
}

export function recommendAdaptedDifficulty(
  staff: StaffMember,
  recentSessions: TrainingSession[]
): {
  recommendedDifficulty: DifficultyLevel;
  reason: string;
} {
  const order: DifficultyLevel[] = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
  const currentIdx = order.indexOf(staff.currentDifficulty);
  const completed = recentSessions.filter((s) => s.status === 'completed' && s.evaluation);

  if (completed.length < 2) {
    return {
      recommendedDifficulty: staff.currentDifficulty,
      reason: 'Building baseline consistency at current difficulty before adapting.',
    };
  }

  const lastTwo = completed.slice(-2);
  const avgLastTwo =
    lastTwo.reduce((sum, s) => sum + (s.evaluation?.overallScore ?? 0), 0) / lastTwo.length;
  const bothPassed = lastTwo.every((s) => s.evaluation?.passed);

  if (bothPassed && avgLastTwo >= 85 && currentIdx < order.length - 1) {
    const next = order[currentIdx + 1];
    return {
      recommendedDifficulty: next,
      reason: `Consistent high judgement (${Math.round(avgLastTwo)} avg across last 2 scenarios) unlocked ${next} difficulty.`,
    };
  }

  const avgEvidence =
    lastTwo.reduce((sum, s) => sum + (s.evaluation?.dimensions.evidenceHandling ?? 70), 0) /
    lastTwo.length;

  if (avgLastTwo < 60 && currentIdx > 0) {
    const prev = order[currentIdx - 1];
    return {
      recommendedDifficulty: prev,
      reason: `Stepping down to ${prev} for targeted reinforcement (${avgEvidence < 65 ? 'evidence verification' : 'command & judgement fundamentals'}).`,
    };
  }

  return {
    recommendedDifficulty: staff.currentDifficulty,
    reason:
      avgEvidence < 65
        ? 'Maintaining current difficulty with emphasis on investigation and evidence checks.'
        : 'Maintaining current difficulty to reinforce steady moderation consistency.',
  };
}

/**
 * Computes holistic leaderboard standing emphasizing consistency, evidence discipline,
 * completion, and improvement — explicitly NOT rewarding harshness or raw punishment volume.
 */
export function computeLeaderboardStanding(staff: StaffMember): number {
  const completionFactor = Math.min(25, staff.completedSessions * 4);
  const consistencyFactor = staff.consistencyScore * 0.3;
  const evidenceFactor = staff.evidenceCheckRate * 0.25;
  const commandFactor = staff.commandAccuracy * 0.1;
  const improvementBonus = Math.max(0, Math.min(10, staff.improvementDelta));
  return Math.round(completionFactor + consistencyFactor + evidenceFactor + commandFactor + improvementBonus);
}
