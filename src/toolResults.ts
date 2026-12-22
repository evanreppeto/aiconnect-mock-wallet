// Reads the tool results a page sent back to the model.

import type { ToolResultPart, WalletChatParams } from '@tensorpass/aiconnect';

export interface SentToolResult {
  toolCallId: string;
  name: string;
  /** The result as the tool returned it, or its text when it also holds images. */
  text: string;
}

// With its guards on, the SDK wraps each result in tags that carry a random salt, so a test that compared the raw
// content would have to know them. A result without the tags reads as it is.
const ENVELOPE = /^<tool-result-([^>]+)>\n([\s\S]*)\n<\/tool-result-\1>$/;

function textOf(content: string | ToolResultPart[]): string {
  return typeof content === 'string'
    ? content
    : content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}

/** Every tool result in one recorded chat, oldest first. */
export function toolResults(chat: WalletChatParams | undefined): SentToolResult[] {
  return (chat?.messages ?? []).flatMap((message) => {
    if (message.role !== 'tool') {
      return [];
    }
    const text = textOf(message.content);
    return [{ toolCallId: message.toolCallId, name: message.name, text: ENVELOPE.exec(text)?.[2] ?? text }];
  });
}
