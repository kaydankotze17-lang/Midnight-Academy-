import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import type {
  AcademySettings,
  EvaluationBreakdown,
  MistakeReview,
  PrivateTrainingReport,
  Scenario,
  StaffMember,
  TrainingCertificate,
  TrainingScheduleSession,
  TrainingSession,
} from '../core/types';

export const ACADEMY_EMBED_COLOR = 0x1d4ed8;
export const ACADEMY_DARK_COLOR = 0x0d1321;
export const ACADEMY_WARN_COLOR = 0xd97706;
export const ACADEMY_PASS_COLOR = 0x16a34a;
export const ACADEMY_FAIL_COLOR = 0xdc2626;

export function buildAcademyInfoEmbed(settings: AcademySettings): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(ACADEMY_EMBED_COLOR)
    .setTitle('Midnight Academy — Moderation Training System')
    .setDescription(
      'Moderation training server for Midnight staff. Practice conflict handling, evidence verification, and Sapphire moderation commands across structured scenarios.'
    )
    .addFields(
      {
        name: 'Server Channels',
        value: [
          `${settings.announcementChannel} — Session announcements`,
          '#academy-rules — Training expectations & conduct',
          `${settings.scenarioChannel} — Live public simulations`,
          '#staff-responses — Sapphire command practice',
          '#training-results — Public session completions & certificates',
          '#staff-discussion — Team coordination & debriefs',
          '#instructor-room — Private instructor controls & audit logs',
          `${settings.restrictedReportChannel} — Restricted trainee reports`,
        ].join('\n'),
      },
      {
        name: 'Sapphire Simulation Prefixes & Rank Hierarchy',
        value: [
          'Prefixes: `.`  `*`  `!` (interchangeable)',
          'Trial Moderator: `.warn`, `.mute`',
          'Moderator: inherits + `.kick`',
          'Chief Moderator / Executive Admin: inherits + `.ban`',
        ].join('\n'),
      },
      {
        name: 'Promotion Policy',
        value:
          'Evaluations measure judgement, evidence handling, communication, and proportionality. Scores never auto-promote; the server owner makes all final decisions.',
      }
    )
    .setTimestamp();
}

export function buildScenarioIntroEmbed(scenario: Scenario, session: TrainingSession): EmbedBuilder {
  const membersText = scenario.members
    .map(
      (m) =>
        `• **${m.displayName}** (@${m.username}) — ${m.role} · Prior warnings: ${m.warningsCount}`
    )
    .join('\n');

  const evidenceHint =
    scenario.evidence.length > 0
      ? `${scenario.evidence.length} evidence record(s) available. Select an item in the Evidence Locker menu below before taking action.`
      : 'No external records attached.';

  const teamText =
    session.mode === 'team' && session.teamParticipants?.length
      ? `\nTeam Roster: ${session.teamParticipants.map((p) => `${p.username} (${p.assignedRole})`).join(', ')}`
      : '';

  return new EmbedBuilder()
    .setColor(ACADEMY_DARK_COLOR)
    .setTitle(`Simulation: ${scenario.title}`)
    .setDescription(scenario.situationContext)
    .addFields(
      {
        name: 'Session Details',
        value: `Difficulty: ${scenario.difficulty} · Category: ${scenario.category} · Mode: ${session.mode}\nTrainee: ${session.traineeUsername} (${session.traineeRank})${teamText}`,
      },
      {
        name: 'Members Involved',
        value: membersText || 'None listed',
      },
      {
        name: 'Evidence Locker',
        value: evidenceHint,
      }
    )
    .setFooter({
      text: `Session ID: ${session.id} · Respond in free text or Sapphire commands (., *, !)`,
    })
    .setTimestamp();
}

export function buildSimulationComponents(
  session: TrainingSession,
  scenario: Scenario
): Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> {
  const rows: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];

  if (scenario.evidence.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(`acad_ev_sel_${session.id}`)
      .setPlaceholder(
        `Inspect Evidence (${session.inspectedEvidenceIds.length}/${scenario.evidence.length} reviewed)`
      )
      .addOptions(
        scenario.evidence.slice(0, 25).map((ev) => ({
          label: ev.title.slice(0, 100),
          description: `${ev.source} · ${ev.reliability}`.slice(0, 100),
          value: ev.id,
        }))
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`acad_esc_${session.id}`)
      .setLabel('Escalate to Senior Staff')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`acad_finish_${session.id}`)
      .setLabel('Submit & Evaluate')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`acad_pause_${session.id}`)
      .setLabel(session.status === 'paused' ? 'Resume (Instructor)' : 'Pause (Instructor)')
      .setStyle(ButtonStyle.Secondary)
  );

  if (session.mode === 'team') {
    buttonRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`acad_teamjoin_${session.id}`)
        .setLabel('Join Team')
        .setStyle(ButtonStyle.Secondary)
    );
  }

  rows.push(buttonRow);
  return rows;
}

export function buildEvaluationEmbed(
  session: TrainingSession,
  evaluation: EvaluationBreakdown,
  review: MistakeReview
): EmbedBuilder {
  const d = evaluation.dimensions;
  return new EmbedBuilder()
    .setColor(evaluation.passed ? ACADEMY_PASS_COLOR : ACADEMY_FAIL_COLOR)
    .setTitle(`Evaluation — ${session.scenarioTitle}`)
    .setDescription(evaluation.summary)
    .addFields(
      {
        name: 'Overall Result',
        value: `Score: **${evaluation.overallScore}/100** · Outcome: **${evaluation.passed ? 'Pass' : 'Needs Practice'}**`,
      },
      {
        name: 'Core Dimensions',
        value: [
          `Decision-Making: ${d.decisionMaking} · Fairness: ${d.fairness}`,
          `Communication: ${d.communication} · Evidence: ${d.evidenceHandling}`,
          `Permissions: ${d.permissionUnderstanding} · Command Accuracy: ${d.commandAccuracy}`,
          `Proportionality: ${d.proportionality} · Professionalism: ${d.professionalism}`,
          `Conflict Mgmt: ${d.conflictManagement} · Escalation: ${d.escalationJudgement}`,
        ].join('\n'),
      },
      {
        name: 'What Went Well',
        value: review.didCorrectly.map((x) => `• ${x}`).join('\n').slice(0, 1024) || 'None noted',
      },
      {
        name: 'Mistakes & Overlooked Factors',
        value:
          [...review.didIncorrectly, ...review.overlooked]
            .map((x) => `• ${x}`)
            .join('\n')
            .slice(0, 1024) || 'None identified',
      },
      {
        name: 'Recommended Approach & Next Practice',
        value: `${review.betterApproach}\n\nNext Focus: **${review.nextPracticeFocus}**`.slice(
          0,
          1024
        ),
      }
    )
    .setFooter({ text: `Session ${session.id}` })
    .setTimestamp();
}

export function buildPrivateReportEmbed(report: PrivateTrainingReport): EmbedBuilder {
  const { trainee, promotionReadiness } = report;
  return new EmbedBuilder()
    .setColor(ACADEMY_EMBED_COLOR)
    .setTitle(`Private Training Report — ${trainee.username}`)
    .setDescription(
      `Rank: **${trainee.rank}** · Adaptive Difficulty: **${trainee.currentDifficulty}**\nVisibility restricted to trainee and authorized instructors.`
    )
    .addFields(
      {
        name: 'Performance Summary',
        value: [
          `Completed Scenarios: ${report.completedScenarios.length}`,
          `Average Performance: ${report.averagePerformance}/100`,
          `Command Accuracy: ${report.commandAccuracy}%`,
          `Recommended Difficulty: ${report.recommendedNextDifficulty}`,
        ].join('\n'),
      },
      {
        name: 'Strengths & Weaknesses',
        value: [
          `**Strengths:** ${report.strengths.slice(0, 2).join('; ')}`,
          `**Focus Areas:** ${report.weaknesses.slice(0, 2).join('; ')}`,
          report.repeatedMistakes.length > 0
            ? `**Repeated Mistakes:** ${report.repeatedMistakes.join('; ')}`
            : '**Repeated Mistakes:** None',
        ].join('\n'),
      },
      {
        name: `Promotion Readiness (${promotionReadiness.targetRank})`,
        value: `Status: **${promotionReadiness.readinessStatus}** (${promotionReadiness.readinessScore}/100)\n${promotionReadiness.advisoryNote}\n\n_${promotionReadiness.ownerNotice}_`,
      }
    )
    .setTimestamp();
}

export function buildStaffListEmbed(staff: StaffMember[]): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(ACADEMY_DARK_COLOR)
    .setTitle('Midnight Academy Staff Roster')
    .setDescription(
      staff
        .map(
          (s) =>
            `• **${s.username}** — ${s.rank}${s.isOwner ? ' · Owner' : s.isInstructor ? ' · Instructor' : ''} · Avg: ${s.averageScore}/100 (${s.completedSessions} completed)`
        )
        .join('\n') || 'No staff registered.'
    )
    .setTimestamp();
}

export function buildScheduleAnnouncementEmbed(sched: TrainingScheduleSession): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(ACADEMY_EMBED_COLOR)
    .setTitle(`Scheduled Training: ${sched.title}`)
    .setDescription(sched.notes || 'Instructor-led moderation cohort in #scenario-room.')
    .addFields(
      { name: 'Date & Time (UTC)', value: sched.scheduledFor, inline: true },
      { name: 'Target Rank', value: sched.targetRank, inline: true },
      { name: 'Instructor', value: sched.instructorName, inline: true }
    )
    .setFooter({ text: `Schedule ID: ${sched.id}` })
    .setTimestamp();
}

export function buildCertificateEmbed(cert: TrainingCertificate): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(ACADEMY_EMBED_COLOR)
    .setTitle('Midnight Academy — Training Certificate')
    .setDescription(`Awarded to **${cert.traineeUsername}** for completing:\n**${cert.milestone}**`)
    .addFields(
      { name: 'Difficulty Level', value: cert.difficulty, inline: true },
      { name: 'Issued By', value: cert.issuedBy, inline: true },
      { name: 'Completion Date', value: cert.issuedAt.slice(0, 10), inline: true }
    )
    .setFooter({ text: cert.disclaimer })
    .setTimestamp();
}

export function buildScenarioCreatorModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId('acad_modal_create_scenario')
    .setTitle('Midnight Academy — Scenario Creator');

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('scen_title')
        .setLabel('Scenario Title')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('e.g. Heated Argument Over Event Rules')
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('scen_meta')
        .setLabel('Difficulty | Category (e.g. Intermediate | Harassment)')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setValue('Intermediate | Harassment')
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('scen_context')
        .setLabel('Situation Context & Opening Message')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setPlaceholder('Describe the situation and initial member behavior...')
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('scen_evidence')
        .setLabel('Evidence Record (Title :: Content, optional)')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setPlaceholder('Deleted Message Log :: Member deleted an insult 2 minutes prior.')
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('scen_approach')
        .setLabel('Expected Evaluation Approach (Hidden)')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder('Inspect logs before issuing a proportional .warn or .mute.')
    )
  );

  return modal;
}
