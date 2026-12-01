import { init } from '@heyputer/puter.js/src/init.cjs';
import {
  buildMemberRoleplayMessages,
  extractPuterResponseText,
  parseMemberRoleplayResponse,
  type AiMemberReplyInput,
} from '../core/aiRoleplay';
import type { Scenario, TrainingSession } from '../core/types';

let cachedClient: ReturnType<typeof init> | null = null;
let cachedToken: string | undefined;

export function isPuterBotConfigured(): boolean {
  return Boolean(process.env.PUTER_AUTH_TOKEN?.trim());
}

function getBotPuterClient() {
  const token = process.env.PUTER_AUTH_TOKEN?.trim();
  if (!token) return null;
  if (!cachedClient || cachedToken !== token) {
    cachedClient = init(token);
    cachedToken = token;
  }
  return cachedClient;
}

export async function generateDiscordPuterMemberReplies(params: {
  scenario: Scenario;
  session: TrainingSession;
  traineeInput: string;
  latestOutcome?: string;
}): Promise<AiMemberReplyInput[]> {
  const client = getBotPuterClient();
  if (!client) return [];

  try {
    const messages = buildMemberRoleplayMessages(params);
    const response = await client.ai.chat(messages, {
      temperature: 0.85,
      max_tokens: 320,
      normalize: true,
    });
    const text = extractPuterResponseText(response);
    return parseMemberRoleplayResponse(text, params.scenario.members);
  } catch (err) {
    console.error('Puter.js Discord AI reply failed, falling back to scenario script:', err);
    return [];
  }
}
