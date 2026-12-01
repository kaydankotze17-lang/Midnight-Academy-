import {
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits,
  type CategoryChannel,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  type Role,
  type TextChannel,
} from 'discord.js';
import type { StaffRank } from '../core/types';
import type { AcademyDatabase } from '../db/database';
import { ACADEMY_DARK_COLOR, ACADEMY_EMBED_COLOR, buildAcademyInfoEmbed } from './embeds';

export interface RoleSpec {
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  isAdmin?: boolean;
}

export const ACADEMY_ROLE_SPECS: RoleSpec[] = [
  { name: 'Academy Owner', color: 0x1d4ed8, hoist: true, mentionable: false, isAdmin: true },
  { name: 'Instructor', color: 0x2563eb, hoist: true, mentionable: true },
  { name: 'Executive Admin', color: 0x3b82f6, hoist: true, mentionable: false },
  { name: 'Chief Moderator', color: 0x60a5fa, hoist: true, mentionable: false },
  { name: 'Moderator', color: 0x334155, hoist: true, mentionable: false },
  { name: 'Trial Moderator', color: 0x475569, hoist: true, mentionable: false },
  { name: 'Academy Trainee', color: 0x1e293b, hoist: false, mentionable: false },
  { name: 'Academy Observer', color: 0x0f172a, hoist: false, mentionable: false },
];

export const RANK_ROLE_NAMES: StaffRank[] = [
  'Trial Moderator',
  'Moderator',
  'Chief Moderator',
  'Executive Admin',
];

export type ChannelAccessTier = 'public_readonly' | 'public_training' | 'instructor_only' | 'restricted_reports';

export interface ChannelSpec {
  name: string;
  category: string;
  topic: string;
  access: ChannelAccessTier;
}

export const ACADEMY_CHANNEL_SPECS: ChannelSpec[] = [
  {
    name: 'academy-announcements',
    category: 'MIDNIGHT ACADEMY — INFO',
    topic: 'Official training session schedules, cohort announcements, and Academy updates.',
    access: 'public_readonly',
  },
  {
    name: 'academy-rules',
    category: 'MIDNIGHT ACADEMY — INFO',
    topic: 'Midnight Academy conduct expectations, Sapphire command hierarchy, and training policies.',
    access: 'public_readonly',
  },
  {
    name: 'scenario-room',
    category: 'MIDNIGHT ACADEMY — TRAINING',
    topic: 'Live public moderation scenarios. Respond with free text or Sapphire commands.',
    access: 'public_training',
  },
  {
    name: 'staff-responses',
    category: 'MIDNIGHT ACADEMY — TRAINING',
    topic: 'Sapphire moderation command practice (.warn, *mute, !kick, .ban).',
    access: 'public_training',
  },
  {
    name: 'training-results',
    category: 'MIDNIGHT ACADEMY — TRAINING',
    topic: 'Public completed simulation evaluations, debrief summaries, and training certificates.',
    access: 'public_readonly',
  },
  {
    name: 'staff-discussion',
    category: 'MIDNIGHT ACADEMY — TRAINING',
    topic: 'Team-based simulation coordination, peer discussion, and scenario debriefing.',
    access: 'public_training',
  },
  {
    name: 'instructor-room',
    category: 'MIDNIGHT ACADEMY — STAFF & REPORTS',
    topic: 'Private instructor workspace for live interventions, scenario creation, and audit logs.',
    access: 'instructor_only',
  },
  {
    name: 'training-reports',
    category: 'MIDNIGHT ACADEMY — STAFF & REPORTS',
    topic: 'Restricted private performance reports. Use /report to view your private evaluation.',
    access: 'restricted_reports',
  },
];

export interface ProvisionResult {
  createdRoles: string[];
  existingRoles: string[];
  createdCategories: string[];
  createdChannels: string[];
  existingChannels: string[];
  channelIds: Record<string, string>;
  roleIds: Record<string, string>;
}

function buildOverwrites(
  guild: Guild,
  access: ChannelAccessTier,
  roleMap: Map<string, Role>
): OverwriteResolvable[] {
  const everyoneId = guild.roles.everyone.id;
  const botId = guild.client.user?.id;
  const ownerRole = roleMap.get('Academy Owner');
  const instructorRole = roleMap.get('Instructor');
  const traineeRole = roleMap.get('Academy Trainee');
  const observerRole = roleMap.get('Academy Observer');
  const rankRoles = RANK_ROLE_NAMES.map((r) => roleMap.get(r)).filter((r): r is Role => Boolean(r));

  const overwrites: OverwriteResolvable[] = [];

  if (botId) {
    overwrites.push({
      id: botId,
      type: OverwriteType.Member,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ManageThreads,
        PermissionFlagsBits.CreatePrivateThreads,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  if (ownerRole) {
    overwrites.push({
      id: ownerRole.id,
      type: OverwriteType.Role,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  if (instructorRole) {
    overwrites.push({
      id: instructorRole.id,
      type: OverwriteType.Role,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.SendMessagesInThreads,
      ],
    });
  }

  if (access === 'public_readonly') {
    overwrites.push({
      id: everyoneId,
      type: OverwriteType.Role,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
      deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions],
    });
  } else if (access === 'public_training') {
    overwrites.push({
      id: everyoneId,
      type: OverwriteType.Role,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
    if (observerRole) {
      overwrites.push({
        id: observerRole.id,
        type: OverwriteType.Role,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        deny: [PermissionFlagsBits.SendMessages],
      });
    }
    for (const r of [...rankRoles, traineeRole].filter((x): x is Role => Boolean(x))) {
      overwrites.push({
        id: r.id,
        type: OverwriteType.Role,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      });
    }
  } else if (access === 'instructor_only') {
    overwrites.push({
      id: everyoneId,
      type: OverwriteType.Role,
      deny: [PermissionFlagsBits.ViewChannel],
    });
  } else if (access === 'restricted_reports') {
    // Hidden from general trainees; instructors/owner can view, and private reports are delivered ephemerally via /report or private threads
    overwrites.push({
      id: everyoneId,
      type: OverwriteType.Role,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
    });
  }

  return overwrites;
}

export async function provisionAcademyServer(
  guild: Guild,
  db: AcademyDatabase,
  options: { postWelcomeMessages?: boolean } = { postWelcomeMessages: true }
): Promise<ProvisionResult> {
  await guild.roles.fetch();
  await guild.channels.fetch();

  const createdRoles: string[] = [];
  const existingRoles: string[] = [];
  const roleMap = new Map<string, Role>();
  const roleIds: Record<string, string> = {};

  // 1. Create or locate all Midnight Academy roles
  for (const spec of ACADEMY_ROLE_SPECS) {
    let role = guild.roles.cache.find((r) => r.name.toLowerCase() === spec.name.toLowerCase());
    if (!role) {
      role = await guild.roles.create({
        name: spec.name,
        colors: { primaryColor: spec.color },
        hoist: spec.hoist,
        mentionable: spec.mentionable,
        permissions: spec.isAdmin ? [PermissionFlagsBits.Administrator] : [],
        reason: 'Midnight Academy automated server provisioning',
      });
      createdRoles.push(spec.name);
    } else {
      existingRoles.push(spec.name);
    }
    roleMap.set(spec.name, role);
    roleIds[spec.name] = role.id;
  }

  // 2. Create or locate categories
  const createdCategories: string[] = [];
  const categoryMap = new Map<string, CategoryChannel>();
  const uniqueCategories = Array.from(new Set(ACADEMY_CHANNEL_SPECS.map((c) => c.category)));

  for (const catName of uniqueCategories) {
    let category = guild.channels.cache.find(
      (ch): ch is CategoryChannel =>
        ch.type === ChannelType.GuildCategory && ch.name.toUpperCase() === catName.toUpperCase()
    );
    if (!category) {
      category = await guild.channels.create({
        name: catName,
        type: ChannelType.GuildCategory,
        reason: 'Midnight Academy automated category provisioning',
      });
      createdCategories.push(catName);
    }
    categoryMap.set(catName, category);
  }

  // 3. Create or update all 8 Academy channels with strict permissions
  const createdChannels: string[] = [];
  const existingChannels: string[] = [];
  const channelIds: Record<string, string> = {};
  const channelObjMap = new Map<string, TextChannel>();

  for (const spec of ACADEMY_CHANNEL_SPECS) {
    const parent = categoryMap.get(spec.category);
    const overwrites = buildOverwrites(guild, spec.access, roleMap);

    let channel = guild.channels.cache.find(
      (ch): ch is TextChannel =>
        ch.type === ChannelType.GuildText && ch.name.toLowerCase() === spec.name.toLowerCase()
    );

    if (!channel) {
      channel = await guild.channels.create({
        name: spec.name,
        type: ChannelType.GuildText,
        topic: spec.topic,
        parent: parent?.id,
        permissionOverwrites: overwrites,
        reason: 'Midnight Academy automated channel provisioning',
      });
      createdChannels.push(spec.name);
    } else {
      existingChannels.push(spec.name);
      if (parent && channel.parentId !== parent.id) {
        await channel.setParent(parent.id, { lockPermissions: false });
      }
      await channel.permissionOverwrites.set(overwrites);
      if (channel.topic !== spec.topic) {
        await channel.setTopic(spec.topic);
      }
    }

    channelIds[spec.name] = channel.id;
    channelObjMap.set(spec.name, channel);
  }

  // 4. Populate initial orientation embeds in #academy-rules and #academy-announcements if empty
  if (options.postWelcomeMessages) {
    const rulesChannel = channelObjMap.get('academy-rules');
    if (rulesChannel) {
      const msgs = await rulesChannel.messages.fetch({ limit: 5 });
      if (msgs.size === 0) {
        await rulesChannel.send({ embeds: [buildAcademyInfoEmbed(db.getSettings())] });
      }
    }

    const announceChannel = channelObjMap.get('academy-announcements');
    if (announceChannel) {
      const msgs = await announceChannel.messages.fetch({ limit: 5 });
      if (msgs.size === 0) {
        await announceChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(ACADEMY_EMBED_COLOR)
              .setTitle('Midnight Academy Server Initialized')
              .setDescription(
                'All training roles, channels, and permissions have been configured.\n\nUse `/scenarios` to browse scenarios, `/train` in `#scenario-room` to begin a live simulation, and `/report` to inspect your private progress report.'
              )
              .setTimestamp(),
          ],
        });
      }
    }

    const instructorChannel = channelObjMap.get('instructor-room');
    if (instructorChannel && createdChannels.length > 0) {
      await instructorChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(ACADEMY_DARK_COLOR)
            .setTitle('Instructor Workspace Ready')
            .setDescription(
              `Provisioned ${createdRoles.length} new role(s) and ${createdChannels.length} new channel(s).\nUse \`/scenario create\`, \`/scenario start\`, \`/scenario pause\`, \`/academy schedule\`, and \`/academy analytics\` to manage training.`
            )
            .setTimestamp(),
        ],
      });
    }
  }

  db.addAuditLog({
    actorId: guild.client.user?.id ?? 'academy_bot',
    actorName: guild.client.user?.username ?? 'MidnightAcademyBot',
    action: 'SETTINGS_UPDATE',
    targetType: 'discord_guild',
    targetId: guild.id,
    details: `Provisioned Discord server "${guild.name}": createdRoles=[${createdRoles.join(', ')}], createdChannels=[${createdChannels.join(', ')}]`,
  });

  return {
    createdRoles,
    existingRoles,
    createdCategories,
    createdChannels,
    existingChannels,
    channelIds,
    roleIds,
  };
}

export async function syncMemberDiscordRankRole(
  member: GuildMember,
  targetRank: StaffRank,
  isInstructor: boolean
): Promise<void> {
  const guildRoles = await member.guild.roles.fetch();

  const rankRoleObjects = RANK_ROLE_NAMES.map((name) =>
    guildRoles.find((r) => r.name.toLowerCase() === name.toLowerCase())
  ).filter((r): r is Role => Boolean(r));

  // Remove other simulated rank roles, add the assigned rank role + Academy Trainee
  const targetRole = guildRoles.find((r) => r.name.toLowerCase() === targetRank.toLowerCase());
  const traineeRole = guildRoles.find((r) => r.name.toLowerCase() === 'academy trainee');
  const instructorRole = guildRoles.find((r) => r.name.toLowerCase() === 'instructor');

  for (const r of rankRoleObjects) {
    if (r.id !== targetRole?.id && member.roles.cache.has(r.id)) {
      await member.roles.remove(r, 'Midnight Academy rank sync');
    }
  }
  if (targetRole && !member.roles.cache.has(targetRole.id)) {
    await member.roles.add(targetRole, 'Midnight Academy rank sync');
  }
  if (traineeRole && !member.roles.cache.has(traineeRole.id)) {
    await member.roles.add(traineeRole, 'Midnight Academy trainee role');
  }
  if (instructorRole) {
    if (isInstructor && !member.roles.cache.has(instructorRole.id)) {
      await member.roles.add(instructorRole, 'Midnight Academy instructor access granted');
    } else if (!isInstructor && member.roles.cache.has(instructorRole.id)) {
      await member.roles.remove(instructorRole, 'Midnight Academy instructor access revoked');
    }
  }
}
