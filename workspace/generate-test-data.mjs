import { generateConversation } from './chain-generator-standalone.mjs';

const conversations = [];
for (let i = 0; i < 3; i++) {
  const { messages, chains } = generateConversation({ seed: 5000 + i, numMessages: 100, numChains: 4 });
  const labeled = messages.map(m => ({
    id: m.id,
    text: m.text,
    isChain: m.chainId !== null,
    chainId: m.chainId,
    isAnchor: m.isAnchor || false
  }));
  conversations.push({ id: `conv-${i + 1}`, labeledMessages: labeled, chains });
}

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const outDir = path.join(os.homedir(), 'workspace', 'v24d-test-data');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'v24b-labeled-conversations.json');
fs.writeFileSync(outFile, JSON.stringify(conversations, null, 2));
console.log('Generated 3 labeled conversations');
console.log(`Total messages: ${conversations.reduce((s, c) => s + c.labeledMessages.length, 0)}`);
console.log(`Total chains: ${conversations.reduce((s, c) => s + c.chains.length, 0)}`);
console.log(`Saved to: ${outFile}`);
