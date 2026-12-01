import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { academyCommands } from './commands';

export async function registerAcademySlashCommands(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const guildId = process.env.ACADEMY_GUILD_ID;

  if (!token || !clientId || !guildId) {
    throw new Error(
      'Missing required environment variables: DISCORD_BOT_TOKEN, DISCORD_CLIENT_ID, and ACADEMY_GUILD_ID must be set.'
    );
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const body = academyCommands.map((cmd) => cmd.toJSON());

  console.log(`Registering ${body.length} Midnight Academy slash commands to guild ${guildId}...`);
  await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
  console.log('Midnight Academy slash commands registered successfully.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  registerAcademySlashCommands().catch((err) => {
    console.error('Failed to register Midnight Academy slash commands:', err);
    process.exit(1);
  });
}
