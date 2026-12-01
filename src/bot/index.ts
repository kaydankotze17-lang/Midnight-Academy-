import 'dotenv/config';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { AcademyDatabase } from '../db/database';
import {
  handleButtonInteraction,
  handleModalSubmit,
  handleScenarioRoomMessage,
  handleSelectMenuInteraction,
  handleSlashCommand,
} from './handlers';
import { provisionAcademyServer } from './provisioner';

export function startMidnightAcademyBot(): Client | null {
  const token = process.env.DISCORD_BOT_TOKEN;
  const academyGuildId = process.env.ACADEMY_GUILD_ID;

  if (!token) {
    console.error(
      'DISCORD_BOT_TOKEN is not set. Configure .env before starting the standalone Discord bot.'
    );
    return null;
  }

  const db = new AcademyDatabase();

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
    ],
  });

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Midnight Academy bot online as ${readyClient.user.tag}.`);

    if (academyGuildId) {
      const guild = await readyClient.guilds.fetch(academyGuildId).catch(() => null);
      if (guild) {
        try {
          const result = await provisionAcademyServer(guild, db, { postWelcomeMessages: true });
          console.log(
            `Academy server "${guild.name}" provisioned: ${result.createdRoles.length} new role(s), ${result.createdChannels.length} new channel(s).`
          );
        } catch (err) {
          console.error(
            'Auto-provisioning failed (ensure bot has Manage Roles and Manage Channels permissions):',
            err
          );
        }
      }
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (academyGuildId && interaction.guildId !== academyGuildId) {
      if (interaction.isRepliable()) {
        await interaction.reply({
          content: 'Midnight Academy only operates inside the designated training server.',
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }

    try {
      if (interaction.isChatInputCommand()) {
        await handleSlashCommand(interaction, db);
      } else if (interaction.isButton()) {
        await handleButtonInteraction(interaction, db);
      } else if (interaction.isStringSelectMenu()) {
        await handleSelectMenuInteraction(interaction, db);
      } else if (interaction.isModalSubmit()) {
        await handleModalSubmit(interaction, db);
      }
    } catch (err) {
      console.error('Interaction handling error:', err);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: 'An internal error occurred while processing that Academy action.',
          flags: MessageFlags.Ephemeral,
        });
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (academyGuildId && message.guildId !== academyGuildId) return;
    try {
      await handleScenarioRoomMessage(message, db);
    } catch (err) {
      console.error('Message simulation error:', err);
    }
  });

  client.login(token).catch((err) => {
    console.error('Discord login failed:', err);
  });

  return client;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startMidnightAcademyBot();
}
