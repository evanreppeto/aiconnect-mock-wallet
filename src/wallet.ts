// The mock wallet itself: `window.aiwallet` as the wallet protocol describes it, answering from a script.

import type {
  ChatEvent, ChatResponse, WalletChatParams, WalletLink, WalletProvider,
} from '@tensorpass/aiconnect';
import type { FailureReply, Reply } from './replies.ts';

type Connected = Extract<WalletLink, { connected: true }>;

/** Picks the next reply from what the page sent. `index` counts the chats from 0. */
export type ReplyPicker = (chat: WalletChatParams, index: number) => Reply;

export interface MockWalletOptions {
  /** One reply for each model call, in order, or a function that picks each one. */
  script?: Reply[] | ReplyPicker;
  /** Whether the visitor approved the site on an earlier visit. True when left out. */
  approved?: boolean;
  /** Makes `connect` fail for a site that is not approved, such as `fail('site_declined')`. */
  connect?: FailureReply;
  /** The account that answers, over the default one. */
  account?: Partial<Omit<Connected, 'connected'>>;
  /** Milliseconds between two pieces of streamed text. 0 when left out. */
  pieceDelayMs?: number;
}

export interface MockWallet {
  /** The object a page reads as `window.aiwallet`. */
  readonly provider: WalletProvider;
  /** What the page sent with each chat, in order, copied as it was at the time. */
  readonly chats: readonly WalletChatParams[];
  /** Puts the wallet on the page and announces it. Returns a function that takes it off again. */
  install(): () => void;
  /** The visitor picks another account or model in the wallet. */
  switchAccount(account: Partial<Omit<Connected, 'connected'>>): void;
  /** The visitor removes the site in the wallet. */
  revoke(): void;
  /** Throws unless the page made exactly as many model calls as the script has replies. */
  assertScriptDone(): void;
}

/**
 * A wallet that answers from a script.
 *
 * This function is also sent to the browser as source text (playwright.ts), so its body uses nothing from
 * outside itself. Importing a type is fine. `test/playwright.test.ts` fails if a value slips in.
 */
export function createMockWallet(options: MockWalletOptions = {}): MockWallet {
  const { script = [], pieceDelayMs = 0 } = options;
  const chats: WalletChatParams[] = [];
  const listeners = new Set<(link: WalletLink) => void>();
  let approved = options.approved ?? true;
  let account = { providerName: 'Mock AI', model: 'mock-model', ...options.account };

  const link = (): WalletLink => (approved ? { connected: true, ...account } : { connected: false });
  const notify = () => listeners.forEach((listener) => listener(link()));

  // The SDK reads a wallet's errors by their fields, since the real wallet throws its own copy of the class.
  function walletError(message: string, status: number, code?: string, reason?: string): Error {
    return Object.assign(new Error(message), {
      name: 'WalletRequestError', status, ...(code ? { code } : {}), ...(reason ? { reason } : {}),
    });
  }
  const failed = (reply: FailureReply) => walletError(reply.message, reply.status, reply.code, reply.reason);

  function connect(): WalletLink {
    // The real wallet opens its window only right after a click or a key press. Node has no `userActivation`.
    const activation = (globalThis.navigator as Navigator | undefined)?.userActivation;
    if (!approved && activation && !activation.isActive) {
      throw walletError('Connect the site from a click.', 403, 'approval_needed');
    }
    if (!approved && options.connect) {
      throw failed(options.connect);
    }
    approved = true;
    return link();
  }

  function disconnect(): WalletLink {
    approved = false;
    notify();
    return link();
  }

  function nextReply(chat: WalletChatParams): Reply {
    const index = chats.push(chat) - 1;
    const reply = typeof script === 'function' ? script(chat, index) : script[index];
    if (!reply) {
      throw walletError(`The mock wallet has no reply for model call ${index + 1}. Add one to the script.`, 500);
    }
    return reply;
  }

  async function chat(
    params: unknown, onEvent: ((event: ChatEvent) => void) | undefined, signal: AbortSignal | undefined,
  ): Promise<ChatResponse> {
    signal?.throwIfAborted();
    if (!approved) {
      throw walletError('This site is not connected to AI Wallet.', 401, 'site_not_connected');
    }
    // The real wallet receives each request through `postMessage`, so anything that cannot be cloned fails there too.
    const reply = nextReply(structuredClone(params) as WalletChatParams);
    const text = reply.kind === 'failure' ? reply.after : reply.text;
    const { providerName, model } = account;
    const start = () => onEvent?.({ kind: 'start', providerName, model });

    // `start` goes out once, right before the first text. An answer that fails before any text sends none.
    const pieces = text.match(/\s*\S+\s*/g) ?? [];
    for (const [index, delta] of pieces.entries()) {
      await (pieceDelayMs ? new Promise((resolve) => setTimeout(resolve, pieceDelayMs)) : null);
      signal?.throwIfAborted();
      if (index === 0) {
        start();
      }
      onEvent?.({ kind: 'text', delta });
    }
    if (reply.kind === 'failure') {
      throw failed(reply);
    }
    if (reply.kind === 'stall') {
      return new Promise(() => undefined);
    }
    // An answer without text names who answers right before its result.
    if (pieces.length === 0) {
      start();
    }
    if (reply.kind === 'text') {
      return { message: { role: 'assistant', content: text }, finishReason: 'stop', model };
    }
    const toolCalls = reply.calls.map((call, index) => ({ id: `call_${chats.length}_${index + 1}`, ...call }));
    return { message: { role: 'assistant', content: text, toolCalls }, finishReason: 'toolCalls', model };
  }

  // Rejects with the signal's reason as soon as it aborts, whatever the answer is waiting for.
  function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    if (!signal) {
      return work;
    }
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }

  const provider: WalletProvider = Object.freeze({
    isAIWallet: true as const,
    name: 'Mock Wallet',
    host: 'extension' as const,
    async request(method: string, params?: unknown, onEvent?: (event: ChatEvent) => void, signal?: AbortSignal) {
      switch (method) {
        case 'status': return link();
        case 'connect': return connect();
        case 'disconnect': return disconnect();
        case 'chat': return untilAborted(chat(params, onEvent, signal), signal);
        default: throw walletError(`The mock wallet does not answer "${method}".`, 404);
      }
    },
    onLink(listener: (link: WalletLink) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });

  function install(): () => void {
    const page = globalThis as typeof globalThis & { aiwallet?: WalletProvider };
    const announce = () => page.dispatchEvent?.(new CustomEvent('aiwallet:announce', { detail: provider }));
    // The real wallet cannot be replaced once it is there. This one can, so each test installs its own.
    Object.defineProperty(page, 'aiwallet', { value: provider, configurable: true });
    page.addEventListener?.('aiwallet:request', announce);
    announce();
    return () => {
      page.removeEventListener?.('aiwallet:request', announce);
      if (page.aiwallet === provider) {
        delete page.aiwallet;
      }
    };
  }

  return {
    provider,
    chats,
    install,
    switchAccount(next) {
      account = { ...account, ...next };
      notify();
    },
    revoke: () => void disconnect(),
    assertScriptDone() {
      if (typeof script !== 'function' && chats.length !== script.length) {
        throw new Error(`The script has ${script.length} replies and the page made ${chats.length} model calls.`);
      }
    },
  };
}
