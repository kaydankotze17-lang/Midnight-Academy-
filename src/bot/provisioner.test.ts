import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ChannelType, Collection, PermissionFlagsBits, type Guild, type GuildMember, type Role } from 'discord.js';
import { AcademyDatabase } from '../db/database';
import {
  ACADEMY_CHANNEL_SPECS,
  ACADEMY_ROLE_SPECS,
  provisionAcademyServer,
  syncMemberDiscordRankRole,
} from './provisioner';

function createMockGuild() {
  const rolesCache = new Collection<string, any>();
  const channelsCache = new Collection<string, any>();

  rolesCache.set('everyone_id', { id: 'everyone_id', name: '@everyone' });

  let seq = 1;
  const createdChannelOverwrites = new Map<string, any[]>();
  const sentMessages = new Map<string, any[]>();

  const guild = {
    id: 'guild_academy_test',
    name: 'Midnight Academy Test Guild',
    client: { user: { id: 'bot_user_id', username: 'MidnightAcademyBot' } },
    roles: {
      everyone: { id: 'everyone_id' },
      cache: rolesCache,
      fetch: async () => rolesCache,
      create: async (opts: any) => {
        const role = {
          id: `role_${seq++}`,
          name: opts.name,
          colors: opts.colors,
          hoist: opts.hoist,
          mentionable: opts.mentionable,
          permissions: opts.permissions,
        };
        rolesCache.set(role.id, role);
        return role;
      },
    },
    channels: {
      cache: channelsCache,
      fetch: async () => channelsCache,
      create: async (opts: any) => {
        const chId = `ch_${seq++}`;
        const msgs = new Collection<string, any>();
        sentMessages.set(chId, []);
        if (opts.permissionOverwrites) {
          createdChannelOverwrites.set(chId, opts.permissionOverwrites);
        }
        const channel = {
          id: chId,
          name: opts.name,
          type: opts.type,
          topic: opts.topic ?? null,
          parentId: opts.parent ?? null,
          setParent: async (pid: string) => {
            channel.parentId = pid;
          },
          setTopic: async (t: string) => {
            channel.topic = t;
          },
          permissionOverwrites: {
            set: async (ow: any[]) => {
              createdChannelOverwrites.set(chId, ow);
            },
          },
          messages: {
            fetch: async () => msgs,
          },
          send: async (payload: any) => {
            const msg = { id: `m_${seq++}`, ...payload };
            msgs.set(msg.id, msg);
            sentMessages.get(chId)!.push(payload);
            return msg;
          },
        };
        channelsCache.set(chId, channel);
        return channel;
      },
    },
  };

  return {
    guild: guild as unknown as Guild,
    rolesCache,
    channelsCache,
    createdChannelOverwrites,
    sentMessages,
  };
}

test('provisionAcademyServer creates all 8 roles, 3 categories, and 8 channels with strict permissions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-prov-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const db = new AcademyDatabase(dbPath);
  const { guild, channelsCache, createdChannelOverwrites, sentMessages } = createMockGuild();

  const first = await provisionAcademyServer(guild, db, { postWelcomeMessages: true });

  assert.equal(first.createdRoles.length, ACADEMY_ROLE_SPECS.length);
  assert.equal(first.createdCategories.length, 3);
  assert.equal(first.createdChannels.length, ACADEMY_CHANNEL_SPECS.length);

  // Verify private channels deny @everyone ViewChannel
  const instructorChannel = channelsCache.find(
    (c) => c.type === ChannelType.GuildText && c.name === 'instructor-room'
  );
  const reportsChannel = channelsCache.find(
    (c) => c.type === ChannelType.GuildText && c.name === 'training-reports'
  );
  assert.ok(instructorChannel);
  assert.ok(reportsChannel);

  const instOw = createdChannelOverwrites.get(instructorChannel.id) ?? [];
  const everyoneInst = instOw.find((o) => o.id === 'everyone_id');
  assert.ok(everyoneInst?.deny?.includes(PermissionFlagsBits.ViewChannel));

  const repOw = createdChannelOverwrites.get(reportsChannel.id) ?? [];
  const everyoneRep = repOw.find((o) => o.id === 'everyone_id');
  assert.ok(everyoneRep?.deny?.includes(PermissionFlagsBits.ViewChannel));

  // Welcome messages posted in #academy-rules, #academy-announcements, #instructor-room
  const rulesChannel = channelsCache.find(
    (c) => c.type === ChannelType.GuildText && c.name === 'academy-rules'
  );
  assert.equal(sentMessages.get(rulesChannel.id)?.length, 1);

  // Idempotency check on second run
  const second = await provisionAcademyServer(guild, db, { postWelcomeMessages: true });
  assert.equal(second.createdRoles.length, 0);
  assert.equal(second.existingRoles.length, ACADEMY_ROLE_SPECS.length);
  assert.equal(second.createdChannels.length, 0);
  assert.equal(second.existingChannels.length, ACADEMY_CHANNEL_SPECS.length);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('syncMemberDiscordRankRole assigns target rank + Academy Trainee and updates Instructor role', async () => {
  const { guild, rolesCache } = createMockGuild();
  for (const spec of ACADEMY_ROLE_SPECS) {
    await guild.roles.create({ name: spec.name, colors: { primaryColor: spec.color } });
  }

  const memberRoles = new Collection<string, Role>();
  const trialRole = rolesCache.find((r) => r.name === 'Trial Moderator') as Role;
  memberRoles.set(trialRole.id, trialRole);

  const mockMember = {
    guild,
    roles: {
      cache: memberRoles,
      add: async (r: Role) => {
        memberRoles.set(r.id, r);
      },
      remove: async (r: Role) => {
        memberRoles.delete(r.id);
      },
    },
  } as unknown as GuildMember;

  await syncMemberDiscordRankRole(mockMember, 'Chief Moderator', true);

  const assignedNames = Array.from(memberRoles.values()).map((r) => r.name);
  assert.ok(assignedNames.includes('Chief Moderator'));
  assert.ok(assignedNames.includes('Academy Trainee'));
  assert.ok(assignedNames.includes('Instructor'));
  assert.ok(!assignedNames.includes('Trial Moderator'));
});
