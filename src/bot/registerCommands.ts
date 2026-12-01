import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { academyCommands } from './commands';

export async function registerAcademySlashCommands(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const guildId = process.env.ACADEMY_GUILD_ID?.trim();

  if (!token || !clientId || !guildId) {
    throw new Error(
      'Missing required environment variables: DISCORD_BOT_TOKEN, DISCORD_CLIENT_ID, and ACADEMY_GUILD_ID must be set.'
    );
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const body = academyCommands.map((cmd) => cmd.toJSON());

  console.log(`Registering ${body.length} Midnight Academy slash commands to guild ${guildId}...`);
  try {
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
    console.log('Midnight Academy slash commands registered successfully.');
  } catch (err: unknown) {
    const apiErr = err as { code?: number; status?: number; message?: string };
    if (apiErr?.code === 50001) {
      const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot%20applications.commands&permissions=268528656&guild_id=${guildId}`;
      console.error('\nDiscord API Error 50001 (Missing Access) while registering guild commands.');
      console.error('This happens if the bot is not in the target server, was invited without the "applications.commands" scope, or DISCORD_CLIENT_ID / ACADEMY_GUILD_ID do not match.');

      try {
        const botUser = (await rest.get(Routes.user())) as { id: string; username: string };
        console.error(`Authenticated bot token belongs to: @${botUser.username} (ID: ${botUser.id})`);
        if (botUser.id !== clientId) {
          console.error(`Mismatch detected: DISCORD_CLIENT_ID is ${clientId}, but DISCORD_BOT_TOKEN belongs to ${botUser.id}. Update DISCORD_CLIENT_ID in .env.`);
        }
        const guilds = (await rest.get(Routes.userGuilds())) as Array<{ id: string; name: string }>;
        const inTarget = guilds.some((g) => g.id === guildId);
        console.error(`Bot is currently in ${guilds.length} server(s): ${guilds.map((g) => `${g.name} (${g.id})`).join(', ') || 'none'}`);
        if (!inTarget) {
          console.error(`The bot is NOT in ACADEMY_GUILD_ID (${guildId}).`);
        } else {
          console.error(`The bot IS in ${guildId}, which means it was invited without the "applications.commands" scope.`);
        }
      } catch {
        // Ignore secondary diagnostic failure
      }

      console.error(`\nRe-invite the bot with BOTH "bot" and "applications.commands" scopes using this URL:\n${inviteUrl}\n`);
    }
    throw err;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  registerAcademySlashCommands().catch((err) => {
    console.error('Failed to register Midnight Academy slash commands:', err);
    process.exit(1);
  });
}

