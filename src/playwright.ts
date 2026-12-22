// Puts the mock wallet on a Playwright page before the page's own scripts run, as the real extension does.

import type { WalletChatParams } from '@tensorpass/aiconnect';
import type { Reply } from './replies.ts';
import { createMockWallet } from './wallet.ts';
import type { MockWallet, MockWalletOptions } from './wallet.ts';

/** The two methods of Playwright's `Page` used here, so this package does not depend on Playwright. */
export interface PageLike {
  addInitScript(script: { content: string }): Promise<unknown>;
  evaluate<Result>(script: string): Promise<Result>;
}

/** In a browser the script is a list, which crosses to the page as JSON. A function would need a bridge back. */
export interface PageWalletOptions extends Omit<MockWalletOptions, 'script'> {
  script?: Reply[];
}

export interface PageWallet {
  /** What the page sent with each chat since it last loaded. */
  chats(): Promise<WalletChatParams[]>;
  switchAccount(account: Parameters<MockWallet['switchAccount']>[0]): Promise<void>;
  revoke(): Promise<void>;
}

const HANDLE = '__aiConnectMockWallet';

/** Call it before `page.goto`. The wallet starts over, script included, each time the page loads. */
export async function installMockWallet(page: PageLike, options: PageWalletOptions = {}): Promise<PageWallet> {
  const content = `window.${HANDLE} = (${createMockWallet.toString()})(${JSON.stringify(options)});`
    + `window.${HANDLE}.install();`;
  await page.addInitScript({ content });
  return {
    chats: () => page.evaluate(`window.${HANDLE}.chats`),
    switchAccount: (account) => page.evaluate(`window.${HANDLE}.switchAccount(${JSON.stringify(account)})`),
    revoke: () => page.evaluate(`window.${HANDLE}.revoke()`),
  };
}
