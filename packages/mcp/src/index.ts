#!/usr/bin/env node
import { handleJsonRpcMessage } from './server.js';

const MAX_LINE_BYTES = 2 * 1024 * 1024;
const abortController = new AbortController();
let chunks: Buffer[] = [];
let bufferedBytes = 0;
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
      if (bufferedBytes + rem.length > MAX_LINE_BYTES) {
        chunks = [];
        bufferedBytes = 0;
        discardingOversized = true;
        writeJson({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: message exceeds max size' },
        });
        return;
      }
      chunks.push(Buffer.from(rem));
      bufferedBytes += rem.length;
      return;
    }
    const piece = buf.subarray(offset, nl);
    if (bufferedBytes + piece.length > MAX_LINE_BYTES) {
      chunks = [];
      bufferedBytes = 0;
      offset = nl + 1;
      writeJson({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request: message exceeds max size' },
      });
      continue;
    }
    const full =
      chunks.length === 0 ? piece : Buffer.concat([...chunks, piece], bufferedBytes + piece.length);
    chunks = [];
    bufferedBytes = 0;
    offset = nl + 1;
    enqueueLine(full.toString('utf8'));
  }
});

process.stdin.on('end', () => {
  if (!discardingOversized && bufferedBytes > 0) {
    const full = Buffer.concat(chunks, bufferedBytes);
    chunks = [];
    bufferedBytes = 0;
    enqueueLine(full.toString('utf8'));
  }
  // Allow queued async JSON-RPC requests to complete before closing/aborting
  void queue.finally(() => abortController.abort());
});
