// The replies a script is made of. Each one is plain data, so the same script runs in a Node test and
// crosses into a browser page as JSON.

import type { WalletFailureCode, WalletRefusal } from '@tensorpass/aiconnect';

/** A tool the scripted model asks for. */
export interface ScriptedCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface TextReply {
  kind: 'text';
  text: string;
}

export interface ToolCallReply {
  kind: 'toolCalls';
  calls: ScriptedCall[];
  /** What the model says before it calls the tools. */
  text: string;
}

export interface FailureReply {
  kind: 'failure';
  code: WalletFailureCode;
  status: number;
  message: string;
  reason?: WalletRefusal;
  /** What streamed before the failure. */
  after: string;
}

export interface StallReply {
  kind: 'stall';
  text: string;
}

export type Reply = TextReply | ToolCallReply | FailureReply | StallReply;

/** The model answers in text. */
export function say(text: string): TextReply {
  return { kind: 'text', text };
}

/** The model calls one tool. */
export function callTool(name: string, args: Record<string, unknown> = {}, text = ''): ToolCallReply {
  return { kind: 'toolCalls', calls: [{ name, arguments: args }], text };
}

/** The model calls several tools in one answer. */
export function callTools(calls: ScriptedCall[], text = ''): ToolCallReply {
  return { kind: 'toolCalls', calls, text };
}

/** The answer streams `text`, then never ends. Use it to test a Stop button. */
export function stall(text = ''): StallReply {
  return { kind: 'stall', text };
}

interface Failure {
  status: number;
  message: string;
  reason?: WalletRefusal;
}

// The failures AI Wallet sends a page, with the HTTP style status the wallet protocol gives each one:
// https://tensorpass.app/docs/protocol/wallet-provider#errors
// Where the protocol passes on "the provider's own" status, this table holds a typical one.
export const WALLET_FAILURES = {
  plan_inactive: { status: 402, message: 'The TensorPass plan has no active subscription.' },
  plan_budget_spent: { status: 429, message: 'The TensorPass plan has used its budget for the month.' },
  plan_level_not_included: { status: 403, message: 'The plan does not include this level of intelligence.' },
  account_signed_out: { status: 401, message: 'The provider refused the account\'s sign in.' },
  account_key_invalid: { status: 401, message: 'The provider refused the API key.' },
  account_no_credit: { status: 402, message: 'The account has no credit left.' },
  account_limit: { status: 429, message: 'The account reached its provider\'s limit for now.' },
  conversation_too_long: { status: 413, message: 'The conversation is longer than the model reads.' },
  provider_down: { status: 503, message: 'The provider is out of service.' },
  provider_unreachable: { status: 502, message: 'The provider could not be reached.' },
  model_unavailable: { status: 404, message: 'The provider does not offer this model.' },
  provider_refused: { status: 400, message: 'The provider refused the request.' },
  answer_interrupted: { status: 502, message: 'The answer stopped in the middle.' },
  site_busy: { status: 429, message: 'This site has too many chats running.' },
  site_daily_limit: { status: 429, message: 'This site used its tokens for the day.' },
  wallet_locked: { status: 403, message: 'AI Wallet is locked. Unlock it to continue.' },
  wallet_not_set_up: { status: 403, message: 'AI Wallet is not set up yet.' },
  no_account: { status: 403, message: 'AI Wallet has no AI account connected.' },
  account_removed: { status: 499, message: 'The account was removed during the answer.' },
  site_not_connected: { status: 401, message: 'This site is not connected to AI Wallet.' },
  approval_needed: { status: 403, message: 'Connect the site from a click.' },
  site_declined: { status: 403, message: 'The visitor declined this site.', reason: 'declined' },
  wallet_window_closed: { status: 403, message: 'The visitor closed the wallet window.', reason: 'closed' },
  wallet_stopped: { status: 503, message: 'The wallet stopped before it answered.', reason: 'interrupted' },
  answer_stopped: { status: 499, message: 'The visitor stopped the answer in the wallet.' },
  wallet_updated: { status: 410, message: 'AI Wallet was updated. Reload the page.' },
  wallet_error: { status: 502, message: 'AI Wallet hit an internal error.' },
} as const satisfies Partial<Record<WalletFailureCode, Failure>>;

/** A failure code the mock wallet can play. */
export type PlayableFailure = keyof typeof WALLET_FAILURES;

/** The request fails the way AI Wallet fails it. `after` streams some of the answer first. */
export function fail(code: PlayableFailure, { after = '' }: { after?: string } = {}): FailureReply {
  const failure: Failure = WALLET_FAILURES[code];
  return { kind: 'failure', code, ...failure, after };
}
