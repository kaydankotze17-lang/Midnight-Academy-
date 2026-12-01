import { SlashCommandBuilder } from 'discord.js';

export const academyCommands = [
  new SlashCommandBuilder()
    .setName('academy')
    .setDescription('Midnight Academy information, Discord setup, and administration')
    .addSubcommand((sub) =>
      sub.setName('info').setDescription('Display Midnight Academy information, channels, and rules')
    )
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Create and configure all Midnight Academy Discord roles, categories, and channels (Admin)')
    )
    .addSubcommand((sub) =>
      sub
        .setName('settings')
        .setDescription('Configure Academy settings (Admin only)')
        .addBooleanOption((opt) =>
          opt.setName('leaderboard_enabled').setDescription('Enable or disable the Academy leaderboard')
        )
        .addIntegerOption((opt) =>
          opt
            .setName('command_cooldown')
            .setDescription('Default Sapphire simulation command cooldown in seconds')
            .setMinValue(0)
            .setMaxValue(120)
        )
        .addBooleanOption((opt) =>
          opt.setName('adaptive_difficulty').setDescription('Enable adaptive scenario difficulty')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('staff')
        .setDescription('Assign staff rank & instructor permissions and sync Discord roles (Admin only)')
        .addUserOption((opt) =>
          opt.setName('member').setDescription('Discord member in the Academy server')
        )
        .addStringOption((opt) =>
          opt.setName('username').setDescription('Staff username (if specifying by username)')
        )
        .addStringOption((opt) =>
          opt
            .setName('rank')
            .setDescription('Assign Midnight Academy rank & Discord role')
            .addChoices(
              { name: 'Trial Moderator', value: 'Trial Moderator' },
              { name: 'Moderator', value: 'Moderator' },
              { name: 'Chief Moderator', value: 'Chief Moderator' },
              { name: 'Executive Admin', value: 'Executive Admin' }
            )
        )
        .addBooleanOption((opt) =>
          opt.setName('instructor').setDescription('Grant or revoke Academy Instructor Discord role')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('schedule')
        .setDescription('View or create and announce scheduled Academy training sessions')
        .addStringOption((opt) => opt.setName('title').setDescription('New session title'))
        .addStringOption((opt) => opt.setName('scenario_id').setDescription('Scenario ID'))
        .addStringOption((opt) => opt.setName('datetime_iso').setDescription('ISO date/time (UTC)'))
        .addStringOption((opt) =>
          opt
            .setName('target_rank')
            .setDescription('Target staff rank')
            .addChoices(
              { name: 'Trial Moderator', value: 'Trial Moderator' },
              { name: 'Moderator', value: 'Moderator' },
              { name: 'Chief Moderator', value: 'Chief Moderator' },
              { name: 'Executive Admin', value: 'Executive Admin' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('certificate')
        .setDescription('Issue a Training Certificate in #training-results (Instructor/Admin)')
        .addUserOption((opt) =>
          opt.setName('member').setDescription('Discord trainee receiving the certificate').setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName('milestone').setDescription('Milestone title').setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('difficulty')
            .setDescription('Difficulty level')
            .setRequired(true)
            .addChoices(
              { name: 'Beginner', value: 'Beginner' },
              { name: 'Intermediate', value: 'Intermediate' },
              { name: 'Advanced', value: 'Advanced' },
              { name: 'Expert', value: 'Expert' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('reset')
        .setDescription('Reset a trainee’s training progress (Admin only)')
        .addStringOption((opt) =>
          opt.setName('username').setDescription('Trainee username to reset').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('analytics').setDescription('View Academy performance analytics (Admin/Instructor)')
    ),

  new SlashCommandBuilder()
    .setName('train')
    .setDescription('Start an available training simulation in #scenario-room')
    .addStringOption((opt) =>
      opt.setName('scenario_id').setDescription('Specific scenario ID (optional)')
    )
    .addStringOption((opt) =>
      opt
        .setName('difficulty')
        .setDescription('Filter by difficulty')
        .addChoices(
          { name: 'Beginner', value: 'Beginner' },
          { name: 'Intermediate', value: 'Intermediate' },
          { name: 'Advanced', value: 'Advanced' },
          { name: 'Expert', value: 'Expert' }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Solo or Team-based simulation')
        .addChoices({ name: 'Solo', value: 'solo' }, { name: 'Team Simulation', value: 'team' })
    ),

  new SlashCommandBuilder()
    .setName('scenarios')
    .setDescription('Browse available Midnight Academy training scenarios')
    .addStringOption((opt) =>
      opt
        .setName('difficulty')
        .setDescription('Filter by difficulty')
        .addChoices(
          { name: 'Beginner', value: 'Beginner' },
          { name: 'Intermediate', value: 'Intermediate' },
          { name: 'Advanced', value: 'Advanced' },
          { name: 'Expert', value: 'Expert' }
        )
    ),

  new SlashCommandBuilder()
    .setName('progress')
    .setDescription('View your personal training progress and adaptive difficulty status'),

  new SlashCommandBuilder()
    .setName('assessment')
    .setDescription('Start a formal Midnight Academy moderation assessment')
    .addStringOption((opt) =>
      opt.setName('scenario_id').setDescription('Scenario ID for assessment (optional)')
    ),

  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('View holistic Midnight Academy training rankings'),

  new SlashCommandBuilder()
    .setName('report')
    .setDescription('View a private training report (visible only to trainee and instructors)')
    .addUserOption((opt) =>
      opt.setName('member').setDescription('Target Discord member (Instructors only)')
    )
    .addStringOption((opt) =>
      opt.setName('username').setDescription('Target trainee username (Instructors only)')
    ),

  new SlashCommandBuilder()
    .setName('scenario')
    .setDescription('Instructor scenario management and live session control')
    .addSubcommand((sub) =>
      sub
        .setName('start')
        .setDescription('Start a training scenario for a trainee')
        .addStringOption((opt) =>
          opt.setName('scenario_id').setDescription('Scenario ID').setRequired(true)
        )
        .addUserOption((opt) =>
          opt.setName('member').setDescription('Discord trainee')
        )
        .addStringOption((opt) =>
          opt.setName('trainee').setDescription('Trainee username')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('stop')
        .setDescription('Stop an active scenario session')
        .addStringOption((opt) =>
          opt.setName('session_id').setDescription('Session ID').setRequired(true)
        )
        .addStringOption((opt) => opt.setName('reason').setDescription('Reason for stopping'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('pause')
        .setDescription('Pause an active scenario session')
        .addStringOption((opt) =>
          opt.setName('session_id').setDescription('Session ID').setRequired(true)
        )
        .addStringOption((opt) => opt.setName('note').setDescription('Instructor note'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('resume')
        .setDescription('Resume a paused scenario session')
        .addStringOption((opt) =>
          opt.setName('session_id').setDescription('Session ID').setRequired(true)
        )
        .addStringOption((opt) => opt.setName('note').setDescription('Instructor note'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('intervene')
        .setDescription('Inject a new event, add commentary, or override evaluation score')
        .addStringOption((opt) =>
          opt.setName('session_id').setDescription('Session ID').setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('action')
            .setDescription('Intervention action')
            .setRequired(true)
            .addChoices(
              { name: 'Inject New Event', value: 'inject_event' },
              { name: 'Add Commentary', value: 'commentary' },
              { name: 'Override Evaluation Score', value: 'override_score' }
            )
        )
        .addStringOption((opt) =>
          opt.setName('note').setDescription('Event detail, commentary, or override reason').setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt
            .setName('score')
            .setDescription('New score (0-100, only for override_score)')
            .setMinValue(0)
            .setMaxValue(100)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Open the Discord Scenario Creator modal (or pass fields directly)')
        .addStringOption((opt) => opt.setName('title').setDescription('Scenario title'))
        .addStringOption((opt) => opt.setName('category').setDescription('Category'))
        .addStringOption((opt) =>
          opt
            .setName('difficulty')
            .setDescription('Difficulty')
            .addChoices(
              { name: 'Beginner', value: 'Beginner' },
              { name: 'Intermediate', value: 'Intermediate' },
              { name: 'Advanced', value: 'Advanced' },
              { name: 'Expert', value: 'Expert' }
            )
        )
        .addStringOption((opt) => opt.setName('context').setDescription('Situation context'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('edit')
        .setDescription('Edit or publish an existing scenario')
        .addStringOption((opt) =>
          opt.setName('scenario_id').setDescription('Scenario ID').setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('status')
            .setDescription('Publish or set draft')
            .addChoices({ name: 'Published', value: 'published' }, { name: 'Draft', value: 'draft' })
        )
        .addIntegerOption((opt) =>
          opt.setName('cooldown').setDescription('Command cooldown in seconds')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete a scenario from the library')
        .addStringOption((opt) =>
          opt.setName('scenario_id').setDescription('Scenario ID').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('replay')
        .setDescription('Start a replay attempt of a completed scenario')
        .addStringOption((opt) =>
          opt.setName('session_id').setDescription('Completed session ID').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('assign')
        .setDescription('Assign a scenario to a staff member')
        .addStringOption((opt) =>
          opt.setName('scenario_id').setDescription('Scenario ID').setRequired(true)
        )
        .addUserOption((opt) => opt.setName('member').setDescription('Discord trainee'))
        .addStringOption((opt) => opt.setName('trainee').setDescription('Trainee username'))
    ),
];
