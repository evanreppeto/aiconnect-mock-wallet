# aiconnect-mock-wallet

A scripted stand-in for AI Wallet, so you can test a site built with [TensorPass AI Connect](https://github.com/tensorpass/aiconnect) in CI, with no browser extension, no AI account and no cost.

You script what the model says. Your tools, your approval rules and the SDK's own conversation loop run for real.

This is an independent project. TensorPass does not make or endorse it.

## Why

AI Wallet is a browser extension that holds a person's own AI account, so it cannot run in CI. Sites that want tests write a fake `window.aiwallet` by hand. Those fakes are short, and they tend to cover the happy path: the answer arrives, the visitor approves. The cases that hurt are the others, such as a visitor who runs out of credit right after an order went through.

This package gives you those cases as one line each.

## Install

Not on npm yet. From a clone:

```bash
npm install
npm test
```

It needs Node.js 22.18 or later, and `@tensorpass/aiconnect` 0.1.26 or later in the 0.1 line.

## Use it in a Node test

```ts
import { callTool, createMockWallet, say, toolResults } from 'aiconnect-mock-wallet';

const wallet = createMockWallet({
  script: [
    callTool('search_books', { mood: 'calm' }), // the model's first answer calls your tool
    say('Try Piranesi.'),                       // its second one, once it has the result
  ],
});
const uninstall = wallet.install(); // window.aiwallet is now on the page

// ... run your chat, then check what your site sent back to the model:
toolResults(wallet.chats[1]); // [{ name: 'search_books', text: '["Piranesi"]', toolCallId: 'call_1_1' }]
wallet.assertScriptDone();
uninstall();
```

[`examples/callbackChat.test.ts`](examples/callbackChat.test.ts) is a full one. It checks that a callback the visitor declines is never requested, and that one they approve is requested once even when the next answer fails.

## Use it in Playwright

```ts
import { expect, test } from '@playwright/test';
import { fail } from 'aiconnect-mock-wallet';
import { installMockWallet } from 'aiconnect-mock-wallet/playwright';

test('a visitor who declines the site can try again', async ({ page }) => {
  await installMockWallet(page, { approved: false, connect: fail('site_declined') });
  await page.goto('/');
  // ... click your connect button, then check what your page shows
});
```

Call it before `page.goto`. The wallet starts over each time the page loads.

## The script

One entry answers one model call.

| Reply | What happens |
| --- | --- |
| `say(text)` | The model answers in text, streamed a word at a time. |
| `callTool(name, args, text?)` | The model calls one of your tools, after saying `text`. |
| `callTools(calls, text?)` | It calls several in one answer. |
| `fail(code, { after? })` | The wallet fails with one of its [documented codes](https://tensorpass.app/docs/protocol/wallet-provider), such as `account_no_credit` or `answer_interrupted`. `after` streams some text first. |
| `stall(text?)` | The answer starts and never ends, to test a Stop button. |

In Node, `script` can also be a function that picks each reply from what the page sent.

Other options: `approved` (true by default), `connect` (a `fail(...)` for the connect step), `account` (its name, its model and what it reads) and `pieceDelayMs`. On the wallet, `switchAccount()` and `revoke()` play what a visitor does in the wallet while your page is open.

## Design choices

1. **Replies are data, not functions.** A Playwright test runs in Node and the wallet runs in the browser. Data crosses as JSON, where a function would need a bridge back to the test. It also makes a script easy to read in a failing test.
2. **It is as strict as the real wallet where that catches bugs.** `connect()` outside a click is refused, a chat from a site that is not connected is refused, and a request that cannot be cloned fails, because the real one travels through `postMessage`.
3. **`createMockWallet` is one function that stands alone.** Playwright receives its source text, so there is no second bundle to build or to keep in step. The cost is that its body may not use anything from outside, and `test/playwright.test.ts` fails if it does.
4. **The tests run against the real SDK, not a copy of its types.** One of them compares the failure table with the SDK's own list of codes, so a release that adds a code fails here first.
5. **It is a separate package.** TensorPass [chose not to put a test wallet in the SDK](https://github.com/tensorpass/aiconnect/issues/403). Only tests need one, so it does not have to be there.

## What it does not do

- It plays no dictation, no free answers and no sign in without a wallet.
- It does not check the size, the number or the rate of requests as the real wallet does.
- It cannot tell you whether a real model would call your tool. It tells you what your site does when one does.

MIT licence.
