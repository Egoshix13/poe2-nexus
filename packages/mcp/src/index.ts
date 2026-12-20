#!/usr/bin/env node
import { handleJsonRpcMessage } from './server.js';

const MAX_LINE_BYTES = 2 * 1024 * 1024;
const abortController = new AbortController();
let buffer: Buffer = Buffer.alloc(0);
let discardingOversized = false;
let queue: Promise<void> = Promise.resolve();

function writeJson(payload: unknown) {
  if (!process.stdout.writable || process.stdout.destroyed) return;
  try {
    process.stdout.write(JSON.stringify(payload) + '\n');
  } catch {
    // Broken pipe handled on stdout error event
  }
}

process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') {
    abortController.abort();
    process.exit(0);
  }
});

process.stdin.on('error', () => {
  abortController.abort();
  process.exit(0);
});

function enqueueLine(rawLine: string) {
  const trimmed = rawLine.trim();
  if (!trimmed) return;
  queue = queue.then(async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      writeJson({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      });
      return;
    }
    try {
      const resp = await handleJsonRpcMessage(parsed, abortController.signal);
      if (resp) writeJson(resp);
    } catch {
      writeJson({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal error' },
      });
    }
  });
}

process.stdin.on('data', (chunk: Buffer | string) => {
  const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
  let offset = 0;
  while (offset < buf.length) {
    const nl = buf.indexOf(0x0a, offset);
    if (discardingOversized) {
      if (nl === -1) return;
      discardingOversized = false;
      offset = nl + 1;
      continue;
    }
    if (nl === -1) {
      const rem = buf.subarray(offset);
      if (buffer.length + rem.length > MAX_LINE_BYTES) {
        buffer = Buffer.alloc(0);
        discardingOversized = true;
        writeJson({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: message exceeds max size' },
        });
        return;
      }
      buffer = buffer.length === 0 ? Buffer.from(rem) : Buffer.concat([buffer, rem]);
      return;
    }
    const piece = buf.subarray(offset, nl);
    if (buffer.length + piece.length > MAX_LINE_BYTES) {
      buffer = Buffer.alloc(0);
      offset = nl + 1;
      writeJson({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request: message exceeds max size' },
      });
      continue;
    }
    const full = buffer.length === 0 ? piece : Buffer.concat([buffer, piece]);
    buffer = Buffer.alloc(0);
    offset = nl + 1;
    enqueueLine(full.toString('utf8'));
  }
});

process.stdin.on('end', () => {
  if (!discardingOversized && buffer.length > 0) {
    enqueueLine(buffer.toString('utf8'));
    buffer = Buffer.alloc(0);
  }
  abortController.abort();
});
