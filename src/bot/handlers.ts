import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type TextChannel,
} from 'discord.js';
import {
  appendAiMemberReplies,
  applyInstructorIntervention,
  completeTrainingSession,
  createSimulationSession,
  inspectSessionEvidence,
  submitTraineeInput,
} from '../core/engine';
import {
  canAccessPrivateReport,
  canInterveneInSession,
  canManageScenarios,
  canModifyAcademySettings,
  canResetProgress,
} from '../core/permissions';
import type {
  DifficultyLevel,
  Scenario,
  ScenarioCategory,
  StaffMember,
  StaffRank,
  TrainingCertificate,
} from '../core/types';
import type { AcademyDatabase } from '../db/database';
import {
  ACADEMY_DARK_COLOR,
  ACADEMY_EMBED_COLOR,
  buildAcademyInfoEmbed,
  buildCertificateEmbed,
  buildEvaluationEmbed,
  buildPrivateReportEmbed,
  buildScenarioCreatorModal,
  buildScenarioIntroEmbed,
  buildScheduleAnnouncementEmbed,
  buildSimulationComponents,
  buildStaffListEmbed,
} from './embeds';
import { provisionAcademyServer, syncMemberDiscordRankRole } from './provisioner';
import { generateDiscordPuterMemberReplies, isPuterBotConfigured } from './puterBotAi';

function findAcademyTextChannel(guild: Guild | null, channelName: string): TextChannel | null {
  if (!guild) return null;
  const ch = guild.channels.cache.find(
    (c): c is TextChannel =>
      c.type === ChannelType.GuildText && c.name.toLowerCase() === channelName.toLowerCase()
  );
  return ch ?? null;
}

async function postInstructorAudit(guild: Guild | null, title: string, details: string): Promise<void> {
  const ch = findAcademyTextChannel(guild, 'instructor-room');
  if (!ch) return;
  await ch
    .send({
      embeds: [
        new EmbedBuilder()
          .setColor(ACADEMY_DARK_COLOR)
          .setTitle(title)
          .setDescription(details)
          .setTimestamp(),
      ],
    })
    .catch(() => {});
}

export function resolveDiscordStaff(
  db: AcademyDatabase,
  discordUserId: string,
  username: string,
  displayName: string,
  member?: GuildMember | null
): StaffMember {
  let staff = db.getStaffById(discordUserId) ?? db.getStaffByUsername(username);
  if (!staff) {
    const isAdmin = Boolean(member?.permissions.has('Administrator'));
    const hasInstructorRole = Boolean(
      member?.roles.cache.some(
        (r) => r.name.toLowerCase() === 'instructor' || r.name.toLowerCase() === 'academy owner'
      )
    );
    const hasRankRole = (['Executive Admin', 'Chief Moderator', 'Moderator', 'Trial Moderator'] as StaffRank[]).find(
      (rk) => member?.roles.cache.some((r) => r.name.toLowerCase() === rk.toLowerCase())
    );
    staff = {
      id: discordUserId,
      username,
      displayName,
      rank: hasRankRole ?? (isAdmin ? 'Executive Admin' : 'Trial Moderator'),
      isInstructor: isAdmin || hasInstructorRole,
      isOwner: Boolean(member && member.guild.ownerId === discordUserId),
      currentDifficulty: 'Beginner',
      joinedAt: new Date().toISOString(),
      totalSessions: 0,
      completedSessions: 0,
      averageScore: 0,
      commandAccuracy: 100,
      evidenceCheckRate: 0,
      consistencyScore: 0,
      improvementDelta: 0,
    };
    db.upsertStaff(staff);
  }
  return staff;
}

export async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
  db: AcademyDatabase
): Promise<void> {
  const settings = db.getSettings();
  const actor = resolveDiscordStaff(
    db,
    interaction.user.id,
    interaction.user.username,
    interaction.user.displayName,
    interaction.member as GuildMember | null
  );

  switch (interaction.commandName) {
    case 'academy': {
      const sub = interaction.options.getSubcommand();
      if (sub === 'info') {
        await interaction.reply({ embeds: [buildAcademyInfoEmbed(settings)] });
        return;
      }

      if (sub === 'setup') {
        if (!canModifyAcademySettings(actor)) {
          await interaction.reply({
            content: 'Permission denied: Only Executive Admins or the server owner can run `/academy setup`.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        if (!interaction.guild) {
          await interaction.reply({
            content: 'This command must be run inside the Midnight Academy Discord server.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const result = await provisionAcademyServer(interaction.guild, db, {
          postWelcomeMessages: true,
        });
        await interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(ACADEMY_EMBED_COLOR)
              .setTitle('Midnight Academy Server Provisioning Complete')
              .addFields(
                {
                  name: 'Roles Created / Verified',
                  value: `Created (${result.createdRoles.length}): ${result.createdRoles.join(', ') || 'None'}\nVerified (${result.existingRoles.length}): ${result.existingRoles.join(', ') || 'None'}`,
                },
                {
                  name: 'Channels Created / Verified',
                  value: `Created (${result.createdChannels.length}): ${result.createdChannels.map((c) => `#${c}`).join(', ') || 'None'}\nVerified (${result.existingChannels.length}): ${result.existingChannels.map((c) => `#${c}`).join(', ') || 'None'}`,
                }
              )
              .setTimestamp(),
          ],
        });
        return;
      }

      if (sub === 'settings') {
        if (!canModifyAcademySettings(actor)) {
          await interaction.reply({
            content: 'Permission denied: Only Academy administrators or the owner can update Academy settings.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const leaderboardEnabled = interaction.options.getBoolean('leaderboard_enabled');
        const cooldown = interaction.options.getInteger('command_cooldown');
        const adaptive = interaction.options.getBoolean('adaptive_difficulty');
        const updated = db.updateSettings({
          ...(leaderboardEnabled !== null ? { leaderboardEnabled } : {}),
          ...(cooldown !== null ? { defaultCommandCooldownSeconds: cooldown } : {}),
          ...(adaptive !== null ? { adaptiveDifficultyEnabled: adaptive } : {}),
        });
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'SETTINGS_UPDATE',
          targetType: 'academy_settings',
          targetId: '1',
          details: `Updated settings via /academy settings (leaderboard=${updated.leaderboardEnabled}, cooldown=${updated.defaultCommandCooldownSeconds}s)`,
        });
        await postInstructorAudit(
          interaction.guild,
          'Audit: Academy Settings Updated',
          `${actor.username} updated settings (leaderboard=${updated.leaderboardEnabled}, cooldown=${updated.defaultCommandCooldownSeconds}s, adaptive=${updated.adaptiveDifficultyEnabled}).`
        );
        await interaction.reply({
          content: `Academy settings saved. Leaderboard: ${updated.leaderboardEnabled ? 'Enabled' : 'Disabled'} · Command cooldown: ${updated.defaultCommandCooldownSeconds}s · Adaptive difficulty: ${updated.adaptiveDifficultyEnabled ? 'Enabled' : 'Disabled'}.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'staff') {
        if (!canModifyAcademySettings(actor)) {
          await interaction.reply({
            content: 'Permission denied: Only Executive Admins or the owner can modify staff ranks or instructor roles.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const discordUser = interaction.options.getUser('member');
        const targetUsername = interaction.options.getString('username');
        const rank = interaction.options.getString('rank') as StaffRank | null;
        const instructorFlag = interaction.options.getBoolean('instructor');

        let target = discordUser
          ? resolveDiscordStaff(
              db,
              discordUser.id,
              discordUser.username,
              discordUser.displayName,
              interaction.guild?.members.cache.get(discordUser.id)
            )
          : targetUsername
            ? db.getStaffByUsername(targetUsername)
            : undefined;

        if (!target) {
          await interaction.reply({
            content: 'Provide either a Discord `@member` or a registered staff username.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const updated: StaffMember = {
          ...target,
          rank: rank ?? target.rank,
          isInstructor: instructorFlag ?? target.isInstructor,
        };
        db.upsertStaff(updated);

        // Sync actual Discord roles in the Academy server if this user is a guild member
        let discordRoleSyncNote = '';
        if (interaction.guild) {
          const guildMember = await interaction.guild.members.fetch(updated.id).catch(() => null);
          if (guildMember) {
            await syncMemberDiscordRankRole(guildMember, updated.rank, updated.isInstructor).catch(
              () => {}
            );
            discordRoleSyncNote = ' Discord server roles synchronized.';
          }
        }

        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'PERMISSION_CHANGE',
          targetType: 'staff',
          targetId: updated.id,
          details: `Updated ${updated.username}: rank=${updated.rank}, instructor=${updated.isInstructor}`,
        });
        await postInstructorAudit(
          interaction.guild,
          'Audit: Staff Rank / Permission Change',
          `${actor.username} updated **${updated.username}** -> Rank: ${updated.rank} · Instructor: ${updated.isInstructor}.${discordRoleSyncNote}`
        );
        await interaction.reply({
          content: `Updated **${updated.username}** (${updated.rank} · Instructor: ${updated.isInstructor}).${discordRoleSyncNote}`,
          embeds: [buildStaffListEmbed(db.listStaff())],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'schedule') {
        const title = interaction.options.getString('title');
        const scenarioId = interaction.options.getString('scenario_id');
        const datetimeIso = interaction.options.getString('datetime_iso');
        const targetRank = (interaction.options.getString('target_rank') as StaffRank | null) ?? 'Trial Moderator';

        if (title && scenarioId && datetimeIso) {
          if (!canManageScenarios(actor)) {
            await interaction.reply({
              content: 'Permission denied: Only instructors can schedule training sessions.',
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          const newSched = {
            id: `sched_${crypto.randomUUID().slice(0, 8)}`,
            title,
            scenarioId,
            instructorId: actor.id,
            instructorName: actor.username,
            scheduledFor: datetimeIso,
            durationMinutes: 45,
            targetRank,
            status: 'scheduled' as const,
            announcedInChannel: settings.announcementChannel,
            notes: 'Scheduled via /academy schedule.',
          };
          db.saveSchedule(newSched);
          db.addAuditLog({
            actorId: actor.id,
            actorName: actor.username,
            action: 'SCHEDULE_CREATE',
            targetType: 'schedule',
            targetId: newSched.id,
            details: `Scheduled "${title}" for ${datetimeIso}`,
          });

          const announceCh = findAcademyTextChannel(interaction.guild, 'academy-announcements');
          const announceRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setCustomId(`acad_rsvp_${newSched.id}`)
              .setLabel('Register Attendance')
              .setStyle(ButtonStyle.Primary)
          );
          if (announceCh) {
            await announceCh.send({
              embeds: [buildScheduleAnnouncementEmbed(newSched)],
              components: [announceRow],
            });
          }

          await interaction.reply({
            content: `Training session scheduled and announced in ${announceCh ? `<#${announceCh.id}>` : '#academy-announcements'}: **${title}** (${datetimeIso}).`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const schedules = db.listSchedules();
        const embed = new EmbedBuilder()
          .setColor(ACADEMY_EMBED_COLOR)
          .setTitle('Midnight Academy Training Schedule')
          .setDescription(
            schedules
              .map(
                (s) =>
                  `• **${s.title}** — ${s.scheduledFor} · Target: ${s.targetRank} · Instructor: ${s.instructorName}`
              )
              .join('\n') || 'No sessions currently scheduled.'
          );
        await interaction.reply({ embeds: [embed] });
        return;
      }

      if (sub === 'certificate') {
        if (!canManageScenarios(actor)) {
          await interaction.reply({
            content: 'Permission denied: Only instructors can issue certificates.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const targetUser = interaction.options.getUser('member', true);
        const milestone = interaction.options.getString('milestone', true);
        const difficulty = interaction.options.getString('difficulty', true) as DifficultyLevel;
        const trainee = resolveDiscordStaff(
          db,
          targetUser.id,
          targetUser.username,
          targetUser.displayName,
          interaction.guild?.members.cache.get(targetUser.id)
        );
        const cert: TrainingCertificate = {
          id: `cert_${crypto.randomUUID().slice(0, 8)}`,
          traineeId: trainee.id,
          traineeUsername: trainee.username,
          milestone,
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
          details: `Issued "${milestone}" (${difficulty}) to ${trainee.username}`,
        });

        const resultsCh = findAcademyTextChannel(interaction.guild, 'training-results');
        if (resultsCh) {
          await resultsCh.send({ embeds: [buildCertificateEmbed(cert)] });
        }
        await interaction.reply({
          embeds: [buildCertificateEmbed(cert)],
          content: resultsCh ? `Posted certificate in <#${resultsCh.id}>.` : undefined,
        });
        return;
      }

      if (sub === 'reset') {
        if (!canResetProgress(actor)) {
          await interaction.reply({
            content: 'Permission denied: Only Executive Admins or the owner can reset trainee progress.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const targetUsername = interaction.options.getString('username', true);
        const target = db.getStaffByUsername(targetUsername);
        if (!target) {
          await interaction.reply({
            content: `Trainee "${targetUsername}" not found.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        db.resetTraineeProgress(target.id);
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'PROGRESS_RESET',
          targetType: 'staff',
          targetId: target.id,
          details: `Reset training progress for ${target.username}`,
        });
        await postInstructorAudit(
          interaction.guild,
          'Audit: Trainee Progress Reset',
          `${actor.username} reset training progress for **${target.username}**.`
        );
        await interaction.reply({
          content: `Training progress for **${target.username}** has been reset and logged.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'analytics') {
        if (!canManageScenarios(actor)) {
          await interaction.reply({
            content: 'Permission denied: Analytics are restricted to instructors and administrators.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const staff = db.listStaff();
        const sessions = db.listSessions();
        const completed = sessions.filter((s) => s.status === 'completed');
        const avg =
          completed.length > 0
            ? Math.round(
                completed.reduce((sum, s) => sum + (s.evaluation?.overallScore ?? 0), 0) /
                  completed.length
              )
            : 0;
        const embed = new EmbedBuilder()
          .setColor(ACADEMY_DARK_COLOR)
          .setTitle('Midnight Academy Analytics')
          .addFields(
            { name: 'Total Staff', value: String(staff.length), inline: true },
            { name: 'Completed Sessions', value: String(completed.length), inline: true },
            { name: 'Academy Average', value: `${avg}/100`, inline: true }
          );
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return;
      }
      break;
    }

    case 'scenarios': {
      const diffFilter = interaction.options.getString('difficulty') as DifficultyLevel | null;
      const list = db
        .listScenarios(false)
        .filter((s) => (!diffFilter ? true : s.difficulty === diffFilter));
      const embed = new EmbedBuilder()
        .setColor(ACADEMY_EMBED_COLOR)
        .setTitle('Available Midnight Academy Scenarios')
        .setDescription(
          list
            .map(
              (s) =>
                `• \`${s.id}\` — **${s.title}** (${s.difficulty} · ${s.category} · ${s.recommendedRank})`
            )
            .join('\n')
            .slice(0, 4000) || 'No published scenarios match this filter.'
        );
      await interaction.reply({ embeds: [embed] });
      return;
    }

    case 'train':
    case 'assessment': {
      const requestedId = interaction.options.getString('scenario_id');
      const requestedDiff = interaction.options.getString('difficulty') as DifficultyLevel | null;
      const requestedMode = interaction.options.getString('mode') as 'solo' | 'team' | null;
      const published = db.listScenarios(false);
      const scenario =
        (requestedId ? published.find((s) => s.id === requestedId) : undefined) ??
        published.find((s) => s.difficulty === (requestedDiff ?? actor.currentDifficulty)) ??
        published[0];

      if (!scenario) {
        await interaction.reply({
          content: 'No published training scenarios available.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const mode =
        interaction.commandName === 'assessment'
          ? 'assessment'
          : requestedMode === 'team'
            ? 'team'
            : 'solo';

      const session = createSimulationSession({
        scenario,
        trainee: actor,
        mode,
        teamParticipants:
          mode === 'team'
            ? [{ staffId: actor.id, username: actor.username, assignedRole: 'Lead Moderator' }]
            : undefined,
      });
      db.saveSession(session);
      db.addAuditLog({
        actorId: actor.id,
        actorName: actor.username,
        action: 'SCENARIO_START',
        targetType: 'session',
        targetId: session.id,
        details: `Started ${mode} session for "${scenario.title}"`,
      });

      const scenarioRoom = findAcademyTextChannel(interaction.guild, 'scenario-room');
      const targetChannel = scenarioRoom ?? (interaction.channel?.isSendable() ? interaction.channel : null);

      const introEmbed = buildScenarioIntroEmbed(scenario, session);
      const components = buildSimulationComponents(session, scenario);

      if (scenarioRoom && interaction.channelId !== scenarioRoom.id) {
        await scenarioRoom.send({ embeds: [introEmbed], components });
        for (const msg of scenario.initialMessages) {
          await scenarioRoom.send({
            embeds: [
              new EmbedBuilder()
                .setColor(ACADEMY_DARK_COLOR)
                .setAuthor({ name: `${msg.authorName} (@${msg.authorHandle}) · ${msg.authorRole}` })
                .setDescription(msg.content),
            ],
          });
        }
        await interaction.reply({
          content: `Live simulation started in <#${scenarioRoom.id}> (Session \`${session.id}\`).`,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await interaction.reply({ embeds: [introEmbed], components });
        if (targetChannel) {
          for (const msg of scenario.initialMessages) {
            await targetChannel.send({
              embeds: [
                new EmbedBuilder()
                  .setColor(ACADEMY_DARK_COLOR)
                  .setAuthor({ name: `${msg.authorName} (@${msg.authorHandle}) · ${msg.authorRole}` })
                  .setDescription(msg.content),
              ],
            });
          }
        }
      }
      return;
    }

    case 'progress': {
      const report = db.generatePrivateReport(actor.id);
      if (!report) {
        await interaction.reply({ content: 'No progress record found.', flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({
        embeds: [buildPrivateReportEmbed(report)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    case 'leaderboard': {
      if (!settings.leaderboardEnabled) {
        await interaction.reply({
          content: 'The Academy leaderboard is currently disabled by instructors.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const board = db.getLeaderboard();
      const embed = new EmbedBuilder()
        .setColor(ACADEMY_EMBED_COLOR)
        .setTitle('Midnight Academy Training Standings')
        .setDescription(
          board
            .map(
              (row, i) =>
                `${i + 1}. **${row.staff.username}** (${row.staff.rank}) — Standing: ${row.standingScore} · Consistency: ${row.staff.consistencyScore}% · Completed: ${row.staff.completedSessions}`
            )
            .join('\n')
        )
        .setFooter({
          text: 'Rankings measure consistency, evidence checks, and improvement — never harsh punishments.',
        });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    case 'report': {
      const targetDiscordUser = interaction.options.getUser('member');
      const targetName = interaction.options.getString('username');
      const target = targetDiscordUser
        ? db.getStaffById(targetDiscordUser.id) ?? db.getStaffByUsername(targetDiscordUser.username)
        : targetName
          ? db.getStaffByUsername(targetName)
          : actor;

      if (!target) {
        await interaction.reply({ content: 'Trainee not found.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (!canAccessPrivateReport(actor, target.id)) {
        await interaction.reply({
          content:
            'Access denied: Private training reports are restricted to the trainee and authorized instructors.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const report = db.generatePrivateReport(target.id);
      if (!report) {
        await interaction.reply({ content: 'Report unavailable.', flags: MessageFlags.Ephemeral });
        return;
      }
      db.addAuditLog({
        actorId: actor.id,
        actorName: actor.username,
        action: 'REPORT_ACCESS',
        targetType: 'report',
        targetId: target.id,
        details: `Accessed private training report for ${target.username}`,
      });
      await interaction.reply({
        embeds: [buildPrivateReportEmbed(report)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    case 'scenario': {
      if (!canManageScenarios(actor)) {
        await interaction.reply({
          content: 'Permission denied: Scenario commands are restricted to authorized instructors.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const sub = interaction.options.getSubcommand();

      if (sub === 'start') {
        const scenarioId = interaction.options.getString('scenario_id', true);
        const discordUser = interaction.options.getUser('member');
        const traineeName = interaction.options.getString('trainee');
        const scenario = db.getScenarioById(scenarioId);
        const trainee = discordUser
          ? resolveDiscordStaff(
              db,
              discordUser.id,
              discordUser.username,
              discordUser.displayName,
              interaction.guild?.members.cache.get(discordUser.id)
            )
          : traineeName
            ? db.getStaffByUsername(traineeName)
            : undefined;
        if (!scenario || !trainee) {
          await interaction.reply({
            content: 'Invalid scenario ID or trainee.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const session = createSimulationSession({ scenario, trainee, mode: 'solo' });
        db.saveSession(session);
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'SCENARIO_START',
          targetType: 'session',
          targetId: session.id,
          details: `Instructor started "${scenario.title}" for ${trainee.username}`,
        });

        const scenarioRoom = findAcademyTextChannel(interaction.guild, 'scenario-room');
        const introEmbed = buildScenarioIntroEmbed(scenario, session);
        const components = buildSimulationComponents(session, scenario);

        if (scenarioRoom) {
          await scenarioRoom.send({ embeds: [introEmbed], components });
          for (const msg of scenario.initialMessages) {
            await scenarioRoom.send({
              embeds: [
                new EmbedBuilder()
                  .setColor(ACADEMY_DARK_COLOR)
                  .setAuthor({ name: `${msg.authorName} (@${msg.authorHandle}) · ${msg.authorRole}` })
                  .setDescription(msg.content),
              ],
            });
          }
          await interaction.reply({
            content: `Started **${scenario.title}** for **${trainee.username}** in <#${scenarioRoom.id}> (Session \`${session.id}\`).`,
            flags: MessageFlags.Ephemeral,
          });
        } else {
          await interaction.reply({ embeds: [introEmbed], components });
        }
        return;
      }

      if (sub === 'pause' || sub === 'resume' || sub === 'stop') {
        const sessionId = interaction.options.getString('session_id', true);
        const note =
          interaction.options.getString('note') ??
          interaction.options.getString('reason') ??
          `Instructor executed ${sub}.`;
        const session = db.getSessionById(sessionId);
        if (!session) {
          await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
          return;
        }
        const updated = applyInstructorIntervention({
          session,
          instructor: actor,
          action: sub,
          note,
        });
        db.saveSession(updated);
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action:
            sub === 'pause' ? 'SCENARIO_PAUSE' : sub === 'resume' ? 'SCENARIO_RESUME' : 'SCENARIO_STOP',
          targetType: 'session',
          targetId: session.id,
          details: note,
        });
        await postInstructorAudit(
          interaction.guild,
          `Audit: Session ${sub.toUpperCase()}`,
          `${actor.username} ${sub}d session \`${session.id}\`: ${note}`
        );
        await interaction.reply({
          content: `Session \`${session.id}\` is now **${updated.status}**. Note: ${note}`,
        });
        return;
      }

      if (sub === 'intervene') {
        const sessionId = interaction.options.getString('session_id', true);
        const action = interaction.options.getString('action', true) as
          | 'inject_event'
          | 'commentary'
          | 'override_score';
        const note = interaction.options.getString('note', true);
        const score = interaction.options.getInteger('score') ?? undefined;
        const session = db.getSessionById(sessionId);
        if (!session) {
          await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
          return;
        }
        const updated = applyInstructorIntervention({
          session,
          instructor: actor,
          action,
          note,
          overrideScore: score,
        });
        db.saveSession(updated);
        if (action === 'override_score') {
          db.recomputeStaffStats(updated.traineeId);
        }
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: action === 'override_score' ? 'EVALUATION_OVERRIDE' : 'INSTRUCTOR_INTERVENTION',
          targetType: 'session',
          targetId: updated.id,
          details: `${action}: ${note}`,
        });

        const scenarioRoom = findAcademyTextChannel(interaction.guild, 'scenario-room');
        if (scenarioRoom && (action === 'inject_event' || action === 'commentary')) {
          await scenarioRoom.send({
            embeds: [
              new EmbedBuilder()
                .setColor(ACADEMY_EMBED_COLOR)
                .setTitle(
                  action === 'inject_event'
                    ? 'New Simulation Development (Instructor)'
                    : 'Instructor Commentary'
                )
                .setDescription(note)
                .setFooter({ text: `Session ${updated.id} · Instructor: ${actor.username}` }),
            ],
          });
        }
        await postInstructorAudit(
          interaction.guild,
          `Audit: Instructor Intervention (${action})`,
          `${actor.username} on \`${updated.id}\`: ${note}${score !== undefined ? ` (Score: ${score})` : ''}`
        );
        await interaction.reply({
          content: `Applied \`${action}\` on session \`${updated.id}\`.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'create') {
        const title = interaction.options.getString('title');
        const category = interaction.options.getString('category') as ScenarioCategory | null;
        const difficulty = interaction.options.getString('difficulty') as DifficultyLevel | null;
        const context = interaction.options.getString('context');

        // Open rich Discord ModalBuilder when called without inline parameters
        if (!title || !context) {
          await interaction.showModal(buildScenarioCreatorModal());
          return;
        }

        const newScenario: Scenario = {
          id: `scen_${crypto.randomUUID().slice(0, 8)}`,
          title,
          summary: context.slice(0, 140),
          situationContext: context,
          category: category ?? 'Harassment',
          difficulty: difficulty ?? 'Intermediate',
          recommendedRank: 'Trial Moderator',
          status: 'draft',
          isTeamSupported: true,
          commandCooldownSeconds: settings.defaultCommandCooldownSeconds,
          objectives: ['Inspect evidence carefully', 'Communicate neutrally and proportionally'],
          members: [
            {
              id: 'mem_custom_1',
              username: 'member_a',
              displayName: 'Member A',
              role: 'Member',
              personality: 'Scenario participant',
              communicationStyle: 'Conversational',
              behaviorPattern: 'Responds to moderator cues',
              history: ['No prior warnings.'],
              disposition: 'difficult',
              warningsCount: 0,
            },
          ],
          initialMessages: [
            {
              id: `msg_${crypto.randomUUID().slice(0, 8)}`,
              authorId: 'mem_custom_1',
              authorName: 'Member A',
              authorHandle: 'member_a',
              authorRole: 'Member',
              content: context,
              timestamp: new Date().toISOString(),
              channel: '#scenario-room',
            },
          ],
          evidence: [],
          beats: [],
          branches: [],
          criteria: {
            expectedApproach: 'Review context, communicate clearly, and keep moderation proportional.',
            requiresEvidenceCheck: false,
            minimumEvidenceToInspect: 0,
            proportionalActions: ['warn', 'deescalate'],
            disproportionateActions: ['ban'],
            keyInvestigationPoints: [],
            escalationRequired: false,
            mistakePatterns: [],
          },
          createdBy: actor.username,
          updatedAt: new Date().toISOString(),
        };
        db.saveScenario(newScenario);
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'SCENARIO_CREATE',
          targetType: 'scenario',
          targetId: newScenario.id,
          details: `Created draft scenario "${title}"`,
        });
        await interaction.reply({
          content: `Draft scenario created: **${title}** (ID: \`${newScenario.id}\`). Publish via \`/scenario edit\`.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'edit') {
        const scenarioId = interaction.options.getString('scenario_id', true);
        const existing = db.getScenarioById(scenarioId);
        if (!existing) {
          await interaction.reply({ content: 'Scenario not found.', flags: MessageFlags.Ephemeral });
          return;
        }
        const status = interaction.options.getString('status') as 'published' | 'draft' | null;
        const cooldown = interaction.options.getInteger('cooldown');
        const updated: Scenario = {
          ...existing,
          status: status ?? existing.status,
          commandCooldownSeconds: cooldown ?? existing.commandCooldownSeconds,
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
        await interaction.reply({
          content: `Updated scenario **${updated.title}** (Status: ${updated.status}, Cooldown: ${updated.commandCooldownSeconds}s).`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'delete') {
        const scenarioId = interaction.options.getString('scenario_id', true);
        const deleted = db.deleteScenario(scenarioId);
        if (!deleted) {
          await interaction.reply({ content: 'Scenario not found.', flags: MessageFlags.Ephemeral });
          return;
        }
        db.addAuditLog({
          actorId: actor.id,
          actorName: actor.username,
          action: 'SCENARIO_DELETE',
          targetType: 'scenario',
          targetId: scenarioId,
          details: `Deleted scenario ${scenarioId}`,
        });
        await interaction.reply({
          content: `Scenario \`${scenarioId}\` deleted.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (sub === 'replay') {
        const prevId = interaction.options.getString('session_id', true);
        const prev = db.getSessionById(prevId);
        if (!prev) {
          await interaction.reply({ content: 'Original session not found.', flags: MessageFlags.Ephemeral });
          return;
        }
        const scenario = db.getScenarioById(prev.scenarioId);
        const trainee = db.getStaffById(prev.traineeId);
        if (!scenario || !trainee) {
          await interaction.reply({
            content: 'Scenario or trainee unavailable.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const replay = createSimulationSession({
          scenario,
          trainee,
          mode: 'replay',
          parentSessionId: prev.id,
        });
        db.saveSession(replay);
        await interaction.reply({
          embeds: [buildScenarioIntroEmbed(scenario, replay)],
          components: buildSimulationComponents(replay, scenario),
        });
        return;
      }

      if (sub === 'assign') {
        const scenarioId = interaction.options.getString('scenario_id', true);
        const discordUser = interaction.options.getUser('member');
        const traineeName = interaction.options.getString('trainee');
        const scenario = db.getScenarioById(scenarioId);
        const trainee = discordUser
          ? resolveDiscordStaff(
              db,
              discordUser.id,
              discordUser.username,
              discordUser.displayName,
              interaction.guild?.members.cache.get(discordUser.id)
            )
          : traineeName
            ? db.getStaffByUsername(traineeName)
            : undefined;
        if (!scenario || !trainee) {
          await interaction.reply({
            content: 'Scenario or trainee not found.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const session = createSimulationSession({ scenario, trainee, mode: 'assessment' });
        db.saveSession(session);
        await interaction.reply({
          content: `Assigned scenario **${scenario.title}** to **${trainee.username}** (Session \`${session.id}\`).`,
        });
        return;
      }
      break;
    }
  }
}

export async function handleModalSubmit(
  interaction: ModalSubmitInteraction,
  db: AcademyDatabase
): Promise<void> {
  if (interaction.customId !== 'acad_modal_create_scenario') return;

  const actor = resolveDiscordStaff(
    db,
    interaction.user.id,
    interaction.user.username,
    interaction.user.displayName,
    interaction.member as GuildMember | null
  );
  if (!canManageScenarios(actor)) {
    await interaction.reply({
      content: 'Permission denied: Only instructors can create scenarios.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const title = interaction.fields.getTextInputValue('scen_title').trim();
  const metaRaw = interaction.fields.getTextInputValue('scen_meta').trim();
  const context = interaction.fields.getTextInputValue('scen_context').trim();
  const evidenceRaw = interaction.fields.getTextInputValue('scen_evidence').trim();
  const approach = interaction.fields.getTextInputValue('scen_approach').trim();

  const [diffPart, catPart] = metaRaw.split('|').map((s) => s.trim());
  const validDiffs: DifficultyLevel[] = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
  const difficulty = validDiffs.includes(diffPart as DifficultyLevel)
    ? (diffPart as DifficultyLevel)
    : 'Intermediate';
  const category = (catPart || 'Harassment') as ScenarioCategory;

  const [evTitle, evContent] = evidenceRaw.includes('::')
    ? evidenceRaw.split('::').map((s) => s.trim())
    : [evidenceRaw ? 'Evidence Record' : '', evidenceRaw];

  const now = new Date().toISOString();
  const newScenario: Scenario = {
    id: `scen_${crypto.randomUUID().slice(0, 8)}`,
    title,
    summary: context.slice(0, 160),
    situationContext: context,
    category,
    difficulty,
    recommendedRank: 'Trial Moderator',
    status: 'published',
    isTeamSupported: true,
    commandCooldownSeconds: db.getSettings().defaultCommandCooldownSeconds,
    objectives: ['Inspect evidence carefully', 'Respond calmly and proportionally'],
    members: [
      {
        id: 'mem_modal_1',
        username: 'scenario_member',
        displayName: 'Scenario Member',
        role: 'Member',
        personality: 'Scenario participant',
        communicationStyle: 'Conversational',
        behaviorPattern: 'Reacts dynamically',
        history: ['Scenario training record'],
        disposition: 'difficult',
        warningsCount: 0,
      },
    ],
    initialMessages: [
      {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        authorId: 'mem_modal_1',
        authorName: 'Scenario Member',
        authorHandle: 'scenario_member',
        authorRole: 'Member',
        content: context,
        timestamp: now,
        channel: '#scenario-room',
      },
    ],
    evidence:
      evTitle && evContent
        ? [
            {
              id: `ev_${crypto.randomUUID().slice(0, 6)}`,
              type: 'message_record',
              title: evTitle,
              timestamp: now,
              source: 'Academy Log Simulation',
              content: evContent,
              reliability: 'verified',
            },
          ]
        : [],
    beats: [],
    branches: [],
    criteria: {
      expectedApproach: approach,
      requiresEvidenceCheck: Boolean(evTitle && evContent),
      minimumEvidenceToInspect: evTitle && evContent ? 1 : 0,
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
    details: `Created and published scenario "${title}" via Discord modal`,
  });
  await postInstructorAudit(
    interaction.guild,
    'Scenario Created & Published',
    `${actor.username} created **${title}** (\`${newScenario.id}\` · ${difficulty} · ${category}).`
  );

  await interaction.reply({
    content: `Created and published scenario **${title}** (ID: \`${newScenario.id}\`). Launch it anytime with \`/train scenario_id:${newScenario.id}\`.`,
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleSelectMenuInteraction(
  interaction: StringSelectMenuInteraction,
  db: AcademyDatabase
): Promise<void> {
  if (!interaction.customId.startsWith('acad_ev_sel_')) return;

  const sessionId = interaction.customId.replace('acad_ev_sel_', '');
  const evidenceId = interaction.values[0];
  const session = db.getSessionById(sessionId);
  const scenario = session ? db.getScenarioById(session.scenarioId) : undefined;
  if (!session || !scenario) {
    await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
    return;
  }

  const actor = resolveDiscordStaff(
    db,
    interaction.user.id,
    interaction.user.username,
    interaction.user.displayName,
    interaction.member as GuildMember | null
  );

  const result = inspectSessionEvidence(session, scenario, evidenceId, actor.username);
  db.saveSession(result.session);

  const item = scenario.evidence.find((e) => e.id === evidenceId);
  const embed = new EmbedBuilder()
    .setColor(ACADEMY_EMBED_COLOR)
    .setTitle(`Evidence Record: ${item?.title ?? 'Record'}`)
    .setDescription(item?.content ?? 'No details available.')
    .addFields(
      { name: 'Source', value: item?.source ?? 'Unknown', inline: true },
      { name: 'Reliability', value: item?.reliability ?? 'unverified', inline: true },
      {
        name: 'Inspected Progress',
        value: `${result.session.inspectedEvidenceIds.length}/${scenario.evidence.length}`,
        inline: true,
      }
    );

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });

  // Post any unlocked investigation beats into #scenario-room
  if (result.unlockedBeats.length > 0 && interaction.channel?.isSendable()) {
    for (const beat of result.unlockedBeats) {
      await interaction.channel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(ACADEMY_DARK_COLOR)
            .setAuthor({ name: `${beat.authorName} (@${beat.authorHandle}) · ${beat.authorRole}` })
            .setDescription(beat.content),
        ],
      });
    }
  }
}

export async function handleButtonInteraction(
  interaction: ButtonInteraction,
  db: AcademyDatabase
): Promise<void> {
  const id = interaction.customId;
  const actor = resolveDiscordStaff(
    db,
    interaction.user.id,
    interaction.user.username,
    interaction.user.displayName,
    interaction.member as GuildMember | null
  );

  if (id.startsWith('acad_rsvp_')) {
    const scheduleId = id.replace('acad_rsvp_', '');
    db.saveAttendance({
      id: `att_${scheduleId}_${actor.id}`,
      scheduleId,
      staffId: actor.id,
      staffUsername: actor.username,
      status: 'registered',
      recordedAt: new Date().toISOString(),
    });
    await interaction.reply({
      content: `Attendance registered for **${actor.username}** on schedule \`${scheduleId}\`.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (id.startsWith('acad_teamjoin_')) {
    const sessionId = id.replace('acad_teamjoin_', '');
    const session = db.getSessionById(sessionId);
    if (!session) {
      await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    const existing = session.teamParticipants ?? [];
    if (!existing.some((p) => p.staffId === actor.id)) {
      const roles = ['Evidence Investigator', 'Member Liaison', 'Observer'];
      const assignedRole = roles[(existing.length - 1) % roles.length] ?? 'Participant';
      const updated = {
        ...session,
        teamParticipants: [
          ...existing,
          { staffId: actor.id, username: actor.username, assignedRole, contributions: 0 },
        ],
      };
      db.saveSession(updated);
      await interaction.reply({
        content: `**${actor.username}** joined the team simulation as **${assignedRole}**. Coordinate in #staff-discussion!`,
      });
    } else {
      await interaction.reply({
        content: 'You are already part of this team simulation.',
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (id.startsWith('acad_pause_')) {
    const sessionId = id.replace('acad_pause_', '');
    if (!canInterveneInSession(actor)) {
      await interaction.reply({
        content: 'Only authorized instructors can pause or resume a live training session.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const session = db.getSessionById(sessionId);
    if (!session) {
      await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    const action = session.status === 'paused' ? 'resume' : 'pause';
    const updated = applyInstructorIntervention({
      session,
      instructor: actor,
      action,
      note: `${action === 'pause' ? 'Paused' : 'Resumed'} by instructor ${actor.username}.`,
    });
    db.saveSession(updated);
    await interaction.reply({
      content: `Session \`${updated.id}\` is now **${updated.status}** (by instructor ${actor.username}).`,
    });
    return;
  }

  if (id.startsWith('acad_esc_')) {
    const sessionId = id.replace('acad_esc_', '');
    const session = db.getSessionById(sessionId);
    const scenario = session ? db.getScenarioById(session.scenarioId) : undefined;
    if (!session || !scenario) {
      await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    const result = submitTraineeInput({
      session,
      scenario,
      actor,
      input: 'Escalating this incident to Chief Moderator / Executive Admin with preserved evidence logs.',
    });
    db.saveSession(result.session);
    await interaction.reply({
      content:
        'Escalation recorded in the simulation transcript. Continue or click Submit & Evaluate when finished.',
    });
    return;
  }

  if (id.startsWith('acad_finish_')) {
    const sessionId = id.replace('acad_finish_', '');
    const session = db.getSessionById(sessionId);
    const scenario = session ? db.getScenarioById(session.scenarioId) : undefined;
    if (!session || !scenario) {
      await interaction.reply({ content: 'Session not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    const { session: completed, evaluation, mistakeReview } = completeTrainingSession(
      session,
      scenario
    );
    db.saveSession(completed);
    db.recomputeStaffStats(completed.traineeId);
    db.addAuditLog({
      actorId: actor.id,
      actorName: actor.username,
      action: 'ASSESSMENT_COMPLETE',
      targetType: 'session',
      targetId: completed.id,
      details: `Completed "${scenario.title}" with score ${evaluation.overallScore}/100`,
    });

    const evalEmbed = buildEvaluationEmbed(completed, evaluation, mistakeReview);
    const resultsCh = findAcademyTextChannel(interaction.guild, 'training-results');
    if (resultsCh && resultsCh.id !== interaction.channelId) {
      await resultsCh.send({ embeds: [evalEmbed] });
    }
    await interaction.reply({ embeds: [evalEmbed] });
  }
}

export async function handleScenarioRoomMessage(
  message: Message,
  db: AcademyDatabase
): Promise<void> {
  if (message.author.bot || !message.guild) return;

  const channelName = 'name' in message.channel && message.channel.name ? message.channel.name : '';
  const validChannels = new Set(['scenario-room', 'staff-responses', 'staff-discussion']);
  if (!validChannels.has(channelName) || !message.channel.isSendable()) return;

  const actor = resolveDiscordStaff(
    db,
    message.author.id,
    message.author.username,
    message.author.displayName,
    message.member
  );

  const activeSessions = db.listSessions({ status: 'active' });
  const targetSession =
    activeSessions.find(
      (s) =>
        s.traineeId === actor.id || s.teamParticipants?.some((p) => p.staffId === actor.id)
    ) ?? activeSessions[0];
  if (!targetSession) return;

  const scenario = db.getScenarioById(targetSession.scenarioId);
  if (!scenario) return;

  const mappedChannel =
    channelName === 'staff-discussion'
      ? ('#staff-discussion' as const)
      : channelName === 'staff-responses'
        ? ('#staff-responses' as const)
        : ('#scenario-room' as const);

  const settings = db.getSettings();
  const prevMsgCount = targetSession.messages.length;
  const usePuterAi = isPuterBotConfigured() && mappedChannel !== '#staff-discussion';

  const result = submitTraineeInput({
    session: targetSession,
    scenario,
    actor,
    input: message.content,
    channel: mappedChannel,
    cooldownSeconds: settings.defaultCommandCooldownSeconds,
    skipStaticReactions: usePuterAi,
  });

  let updatedSession = result.session;

  if (usePuterAi && !result.cooldownRejected) {
    await message.channel.sendTyping().catch(() => {});
    const aiReplies = await generateDiscordPuterMemberReplies({
      scenario,
      session: updatedSession,
      traineeInput: message.content,
      latestOutcome: result.systemNotices.join(' '),
    });
    if (aiReplies.length > 0) {
      updatedSession = appendAiMemberReplies(updatedSession, scenario, aiReplies);
    }
  }

  db.saveSession(updatedSession);

  const added = updatedSession.messages.slice(prevMsgCount);
  for (const simMsg of added) {
    if (simMsg.isTrainee) continue;
    await message.channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(simMsg.isSystem ? ACADEMY_EMBED_COLOR : ACADEMY_DARK_COLOR)
          .setAuthor({
            name: `${simMsg.authorName} (@${simMsg.authorHandle}) · ${simMsg.authorRole}`,
          })
          .setDescription(simMsg.content),
      ],
    });
  }
}
