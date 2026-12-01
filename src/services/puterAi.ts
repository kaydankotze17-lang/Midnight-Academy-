import {
  buildMemberRoleplayMessages,
  extractPuterResponseText,
  parseMemberRoleplayResponse,
  type AiMemberReplyInput,
} from '../core/aiRoleplay';
import type { Scenario, TrainingSession } from '../core/types';

interface BrowserPuterApi {
  ai?: {
    chat: (
      promptOrMessages: unknown,
      options?: {
        model?: string;
        temperature?: number;
        max_tokens?: number;
        normalize?: boolean;
      }
    ) => Promise<unknown>;
  };
  auth?: {
    isSignedIn?: () => boolean;
    signIn?: () => Promise<unknown>;
  };
}

declare global {
  interface Window {
    puter?: BrowserPuterApi;
  }
}

export function isPuterBrowserAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.puter?.ai?.chat === 'function';
}

export function isPuterSignedIn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.puter?.auth?.isSignedIn?.());
  } catch {
    return false;
  }
}

export async function signInPuterAccount(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.puter?.auth?.signIn) return false;
  await window.puter.auth.signIn();
  return isPuterSignedIn();
}

export async function generatePuterMemberReplies(params: {
  scenario: Scenario;
  session: TrainingSession;
  traineeInput: string;
  latestOutcome?: string;
  model?: string;
}): Promise<{ replies: AiMemberReplyInput[]; error?: string }> {
  if (!isPuterBrowserAvailable() || !window.puter?.ai?.chat) {
    return { replies: [], error: 'Puter.js is not loaded yet.' };
  }

  try {
    const messages = buildMemberRoleplayMessages({
      scenario: params.scenario,
      session: params.session,
      traineeInput: params.traineeInput,
      latestOutcome: params.latestOutcome,
    });

    const raw = await window.puter.ai.chat(messages, {
      ...(params.model ? { model: params.model } : {}),
      temperature: 0.85,
      max_tokens: 320,
      normalize: true,
    });

    const text = extractPuterResponseText(raw);
    const replies = parseMemberRoleplayResponse(text, params.scenario.members);
    return { replies };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'object' && err && 'error' in err
          ? String((err as { error?: unknown }).error)
          : 'Puter.js AI request failed';
    return { replies: [], error: message };
  }
}
