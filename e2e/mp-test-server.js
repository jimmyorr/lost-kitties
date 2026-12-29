import http from 'node:http';
import crypto from 'node:crypto';
import workerDefault, { LostKittiesRoom } from '../worker/src/index.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function createServerSocketAdapter(socket, doInstance) {
  let attachment = null;
  let closed = false;
  let buffer = Buffer.alloc(0);

  const safeWrite = (frame) => {
    if (socket.destroyed || socket.writableEnded) return;
    try {
      socket.write(frame);
    } catch {
      /* ignore write errors on resetting sockets */
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    doInstance._removeSocket(ws);
    doInstance.webSocketClose(ws);
  };

  const ws = {
    serializeAttachment(val) {
      attachment = JSON.parse(JSON.stringify(val));
    },
    deserializeAttachment() {
      return attachment ? JSON.parse(JSON.stringify(attachment)) : null;
    },
    send(data) {
      if (closed || socket.destroyed) return;
      const buf = Buffer.from(String(data), 'utf8');
      safeWrite(encodeFrame(0x1, buf));
    },
    close(code = 1000, reason = '') {
      if (closed) return;
      closed = true;
      const reasonBuf = Buffer.from(String(reason), 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      if (!socket.destroyed && !socket.writableEnded) {
        safeWrite(encodeFrame(0x8, payload));
        socket.end();
      }
      doInstance._removeSocket(ws);
    },
  };

  socket.on('error', () => {
    cleanup();
    if (!socket.destroyed) socket.destroy();
  });

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;

      let payload = buffer.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        if (!closed) {
          cleanup();
          if (!socket.destroyed) socket.end();
        }
        return;
      }
      if (opcode === 0x9) {
        safeWrite(encodeFrame(0xa, payload));
        continue;
      }
      if (opcode === 0x1) {
        doInstance.webSocketMessage(ws, payload.toString('utf8'));
      }
    }
  });

  socket.on('close', cleanup);

  return ws;
}

class MemoryRoomInstance {
  constructor() {
    this.map = new Map();
    this.sockets = new Set();
    this.alarmTimer = null;
    const ctx = {
      storage: {
        get: async (k) => this.map.get(k),
        put: async (k, v) => {
          this.map.set(k, JSON.parse(JSON.stringify(v)));
        },
        delete: async (k) => this.map.delete(k),
        deleteAll: async () => this.map.clear(),
        setAlarm: async (ts) => {
          clearTimeout(this.alarmTimer);
          const delay = Math.max(0, Math.min(Number(ts) - Date.now(), 60_000));
          this.alarmTimer = setTimeout(() => {
            this.room.alarm();
          }, delay);
        },
        deleteAlarm: async () => {
          clearTimeout(this.alarmTimer);
          this.alarmTimer = null;
        },
      },
      acceptWebSocket: (ws) => {
        this.sockets.add(ws);
      },
      getWebSockets: () => [...this.sockets],
    };
    this.room = new LostKittiesRoom(ctx, { ALLOWED_ORIGINS: '*' });
    this.room._removeSocket = (ws) => this.sockets.delete(ws);
  }

  close() {
    clearTimeout(this.alarmTimer);
    for (const ws of [...this.sockets]) ws.close();
  }
}

/**
 * Start a real local HTTP + WebSocket test server backed directly by the
 * `LostKittiesRoom` Durable Object class in `worker/src/index.js`.
 */
export async function startLocalMpServer() {
  const instances = new Map();
  const getInstance = (name) => {
    let inst = instances.get(name);
    if (!inst) {
      inst = new MemoryRoomInstance();
      instances.set(name, inst);
    }
    return inst;
  };

  const env = {
    ALLOWED_ORIGINS: '*',
    ROOMS: {
      idFromName: (name) => name,
      get: (name) => ({
        fetch: (request) => getInstance(name).room.fetch(request),
      }),
    },
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const url = `http://127.0.0.1${req.url}`;
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const response = await workerDefault.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
  });

  server.on('upgrade', async (req, socket) => {
    socket.on('error', () => {
      if (!socket.destroyed) socket.destroy();
    });
    const key = req.headers['sec-websocket-key'];
    const url = new URL(`http://127.0.0.1${req.url}`);
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (!key || parts[0] !== 'api' || parts[1] !== 'rooms' || !parts[2]) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const code = parts[2].toUpperCase();
    const inst = getInstance(code);
    const ws = createServerSocketAdapter(socket, inst.room);
    inst.sockets.add(ws);
    ws.serializeAttachment({ seat: null, token: null, joined: false, name: '' });
    const existing = await inst.room.loadRoom();
    if (!existing) inst.room.rejectNotFound(ws);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    /** Change a room's stored state directly, for example to bring the end of a round closer. */
    editRoom: async (code, edit) => {
      const { room } = instances.get(code);
      edit(await room.loadRoom());
    },
    close: async () => {
      for (const inst of instances.values()) inst.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
