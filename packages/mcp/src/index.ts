#!/usr/bin/env node
import readline from 'node:readline';
import { handleJsonRpcMessage, type JsonRpcRequest } from './server.js';

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed: JsonRpcRequest;
  try {
    parsed = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }) + '\n'
    );
    return;
  }
  const resp = await handleJsonRpcMessage(parsed);
  if (resp) {
    process.stdout.write(JSON.stringify(resp) + '\n');
  }
});
