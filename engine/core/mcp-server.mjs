// Reels Studio v2.0 — Pure Zero-Dependency JSON-RPC 2.0 Stdio MCP Server

import readline from 'node:readline';
import { asReelsStudioError } from './errors.mjs';
import { redactDeep, redactText } from './paths.mjs';

const SUPPORTED_PROTOCOLS = new Set(['2025-03-26', '2024-11-05']);
const DEFAULT_PROTOCOL = '2024-11-05';

function sanitizeReelsStudioError(ace) {
  const raw = ace.toJSON();
  const out = {
    code: raw.code,
    message: redactText(raw.message || ''),
    hint: redactText(raw.hint || ''),
  };
  if (raw.detail !== undefined) {
    out.detail = redactDeep(raw.detail);
  }
  return out;
}

function makeError(id, code, message, data) {
  const err = { code, message: redactText(String(message || '')) };
  if (data !== undefined) err.data = redactDeep(data);
  return { jsonrpc: '2.0', id: id ?? null, error: err };
}

function makeResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

export async function handleJsonRpcMessage(msg, ctx) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return makeError(null, -32600, 'Invalid Request');
  }

  const { jsonrpc, id, method, params } = msg;
  if (jsonrpc !== '2.0' || typeof method !== 'string' || !method) {
    return makeError(id ?? null, -32600, 'Invalid Request');
  }

  const isNotification = id === undefined;

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return null;
  }

  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    const protocolVersion = typeof requested === 'string' && SUPPORTED_PROTOCOLS.has(requested)
      ? requested
      : DEFAULT_PROTOCOL;
    return makeResult(id, {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
      },
      serverInfo: {
        name: ctx.serverName || 'reels-studio',
        version: ctx.serverVersion || '2.0.0',
      },
    });
  }

  if (method === 'ping') {
    return makeResult(id, {});
  }

  if (method === 'tools/list') {
    const tools = (ctx.tools || []).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema || { type: 'object', properties: {} },
    }));
    return makeResult(id, { tools });
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments ?? {};
    const tool = (ctx.tools || []).find((t) => t.name === toolName);
    if (!tool) {
      return isNotification ? null : makeError(id, -32602, `Unknown tool: ${String(toolName)}`);
    }
    try {
      const out = await tool.handler(toolArgs);
      return isNotification
        ? null
        : makeResult(id, {
            content: [{ type: 'text', text: JSON.stringify(out) }],
            isError: false,
          });
    } catch (err) {
      const ace = asReelsStudioError(err);
      const safeErr = sanitizeReelsStudioError(ace);
      return isNotification
        ? null
        : makeResult(id, {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error: safeErr }) }],
            isError: true,
          });
    }
  }

  if (method === 'resources/list') {
    const resources = (ctx.resources || []).map((r) => ({
      uri: r.uri,
      name: r.name,
      description: r.description || '',
      mimeType: r.mimeType || 'text/markdown',
    }));
    return makeResult(id, { resources });
  }

  if (method === 'resources/read') {
    const uri = params?.uri;
    const resource = (ctx.resources || []).find((r) => r.uri === uri);
    if (!resource) {
      return isNotification ? null : makeError(id, -32002, `Resource not found: ${String(uri)}`);
    }
    try {
      const text = await resource.read();
      return isNotification
        ? null
        : makeResult(id, {
            contents: [
              {
                uri: resource.uri,
                mimeType: resource.mimeType || 'text/markdown',
                text,
              },
            ],
          });
    } catch (err) {
      const ace = asReelsStudioError(err);
      const safeErr = sanitizeReelsStudioError(ace);
      return isNotification ? null : makeError(id, -32603, safeErr.message, safeErr);
    }
  }

  return isNotification ? null : makeError(id, -32601, `Method not found: ${method}`);
}

export function startStdioMcpServer(ctx, io = {}) {
  const input = io.input || process.stdin;
  const output = io.output || process.stdout;

  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, crlfDelay: Infinity });
    let pending = Promise.resolve();

    rl.on('line', (rawLine) => {
      const line = rawLine.trim();
      if (!line) return;
      pending = pending.then(async () => {
        let parsed;
        try {
          parsed = JSON.parse(line);
        } catch {
          output.write(`${JSON.stringify(makeError(null, -32700, 'Parse error'))}\n`);
          return;
        }
        const reply = await handleJsonRpcMessage(parsed, ctx);
        if (reply !== null) {
          output.write(`${JSON.stringify(reply)}\n`);
        }
      });
    });

    rl.on('close', () => {
      pending.then(() => resolve());
    });
  });
}
