'use strict';
const http = require('node:http');
const { randomInt, createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const engine = require('./engine.cjs');

function fail(status, code) {
  throw Object.assign(new Error(code), { status });
}
const hash = (token) => createHash('sha256').update(token).digest('hex');
function nickname(value) {
  if (value == null) return '神秘玩家';
  if (typeof value !== 'string') fail(400, 'badNickname');
  const name = value.trim();
  if ([...name].length > 20 || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(name))
    fail(400, 'badNickname');
  return name || '神秘玩家';
}
function openServer(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tickets(key TEXT PRIMARY KEY, code TEXT NOT NULL)',
  );
  const fetch = db.prepare('SELECT body FROM rooms WHERE code = ?');
  const save = db.prepare('UPDATE rooms SET rev=?, body=? WHERE code=? AND rev=?');
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_aliases(legacy TEXT PRIMARY KEY, code TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reminders(seq INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL,
      sender INTEGER NOT NULL, target INTEGER NOT NULL, turn INTEGER NOT NULL, name TEXT NOT NULL,
      stamp INTEGER NOT NULL, request TEXT NOT NULL, UNIQUE(code,sender));
    CREATE INDEX IF NOT EXISTS tickets_by_room ON tickets(code);
  `);
  // A random starting point and a full bounded probe also work when most codes are occupied.
  const exists = db.prepare('SELECT 1 FROM rooms WHERE code=?');
  function allocateCode() {
    const start = randomInt(1000000);
    for (let i = 0; i < 1000000; i++) {
      const code = String((start + i) % 1000000).padStart(6, '0');
      if (!exists.get(code)) return code;
    }
    fail(503, 'roomsFull');
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of db.prepare('SELECT code,body FROM rooms WHERE length(code)=8').all()) {
      const r = JSON.parse(row.body),
        old = row.code;
      r.code = allocateCode();
      r.rev++;
      db.prepare('UPDATE rooms SET code=?, rev=?, body=? WHERE code=?').run(
        r.code,
        r.rev,
        JSON.stringify(r),
        old,
      );
      db.prepare('UPDATE tickets SET code=? WHERE code=?').run(r.code, old);
      db.prepare('INSERT INTO room_aliases VALUES(?,?)').run(old, r.code);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  const notices = db.prepare(
    'SELECT seq,name FROM reminders WHERE code=? AND target=? AND turn=? AND seq>? ORDER BY seq',
  );
  function response(r, key, after = 0) {
    const me = r.seats.find((s) => s.key === key);
    const info = {
      code: r.code,
      rev: r.rev,
      scene: r.scene,
      seats: r.seats.map((s) => s.faction),
      started: !!r.game,
    };
    if (!me) return info;
    const actor = r.game ? engine.actor(r.game) : null;
    return {
      ...info,
      me: me.faction,
      host: me === r.seats[0],
      names: r.seats.map((s) => nickname(s.name)),
      actor,
      turn: r.turn ?? 0,
      playRev: r.playRev ?? r.rev,
      reminders: actor === me.faction ? notices.all(r.code, me.faction, r.turn ?? 0, after) : [],
      game: r.game ? engine.view(r.game, me.faction) : null,
    };
  }
  async function route(req, url, data) {
    const match =
      /^\/v1\/rooms(?:\/(\d{6}|[A-F0-9]{8})(?:\/(join|start|command|leave|dismiss|profile|nudge))?)?$/.exec(
        url.pathname,
      );
    if (!match) fail(404, 'roomMissing');
    const [, supplied, action] = match;
    let code = supplied;
    if (code?.length === 8) {
      code = db.prepare('SELECT code FROM room_aliases WHERE legacy=?').get(code)?.code;
      if (!code) fail(404, 'roomMissing');
    }
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const key = /^[0-9a-f]{64}$/.test(token) ? hash(token) : null;
    if (req.method === 'GET') {
      const row = code && !action && fetch.get(code);
      if (!row) fail(404, 'roomMissing');
      const r = JSON.parse(row.body);
      if (key && !r.seats.some((s) => s.key === key)) fail(403, 'seatMissing');
      const after = Number(url.searchParams.get('after')) || 0;
      if (key && url.searchParams.get('since') === String(r.rev)) {
        const reminders =
          r.game && engine.actor(r.game) === r.seats.find((s) => s.key === key).faction
            ? notices.all(code, engine.actor(r.game), r.turn ?? 0, after)
            : [];
        return reminders.length ? { signals: true, rev: r.rev, reminders } : null;
      }
      return response(r, key, after);
    }
    if (req.method !== 'POST' || !key) fail(403, 'seatMissing');
    if (!code || action === 'join') {
      db.exec('BEGIN IMMEDIATE');
      let r;
      try {
        const ticket = db.prepare('SELECT code FROM tickets WHERE key=?').get(key);
        if (ticket) {
          if (code && ticket.code !== code) fail(409, 'seatUsed');
          const existing = response(JSON.parse(fetch.get(ticket.code).body), key);
          db.exec('COMMIT');
          return existing;
        }
        const row = code && fetch.get(code);
        if (code && !row) fail(404, 'roomMissing');
        r = row ? JSON.parse(row.body) : { code: allocateCode(), scene: data.scene, rev: 0, seats: [] };
        if (!Number.isInteger(r.scene) || !engine.factions(r.scene).includes(data.faction))
          fail(400, 'invalidFaction');
        if (r.game || r.seats.some((s) => s.faction === data.faction)) fail(409, 'seatUsed');
        r.seats.push({ key, faction: data.faction, name: nickname(data.name) });
        r.rev++;
        if (row) save.run(r.rev, JSON.stringify(r), code, r.rev - 1);
        else db.prepare('INSERT INTO rooms VALUES(?,?,?)').run(r.code, r.rev, JSON.stringify(r));
        db.prepare('INSERT INTO tickets VALUES(?,?)').run(key, r.code);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return response(r, key);
    }
    const row = fetch.get(code);
    if (!row) fail(404, 'roomMissing');
    const r = JSON.parse(row.body),
      me = r.seats.find((s) => s.key === key);
    if (!me) fail(403, 'seatMissing');
    if (action === 'dismiss') {
      if (me !== r.seats[0]) fail(403, 'hostOnly');
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const table of ['tickets', 'room_aliases', 'reminders', 'rooms'])
          db.prepare('DELETE FROM ' + table + ' WHERE code=?').run(code);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return { left: true };
    }
    if (action === 'profile') {
      const name = nickname(data.name);
      if (name !== nickname(me.name)) {
        r.playRev ??= r.rev;
        me.name = name;
        if (!save.run(++r.rev, JSON.stringify(r), code, r.rev - 1).changes) fail(409, 'staleRoom');
      }
      return response(r, key);
    }
    if (action === 'nudge') {
      const target = r.game && engine.actor(r.game),
        turn = r.turn ?? 0;
      if (target == null || target === me.faction || data.target !== target || data.turn !== turn)
        fail(409, 'nudgeTurnChanged');
      if (typeof data.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(data.id)) fail(400, 'invalidCommand');
      const last = db.prepare('SELECT * FROM reminders WHERE code=? AND sender=?').get(code, me.faction);
      if (last?.request === data.id) return { nudged: true };
      const now = Date.now();
      if (last?.turn === turn && now - last.stamp < 15000) fail(429, 'nudgeCooldown');
      db.prepare(
        'INSERT OR REPLACE INTO reminders(code,sender,target,turn,name,stamp,request) VALUES(?,?,?,?,?,?,?)',
      ).run(code, me.faction, target, turn, nickname(me.name), now, data.id);
      return { nudged: true };
    }
    if (me.last && me.last === data.id) return response(r, key);
    if (data.rev !== r.rev) fail(409, 'staleRoom');
    if (action === 'leave' && !r.game) {
      db.exec('BEGIN IMMEDIATE');
      try {
        r.seats = r.seats.filter((s) => s !== me);
        db.prepare('DELETE FROM tickets WHERE key=?').run(key);
        if (!r.seats.length) {
          db.prepare('DELETE FROM room_aliases WHERE code=?').run(code);
          db.prepare('DELETE FROM rooms WHERE code=?').run(code);
        } else save.run(++r.rev, JSON.stringify(r), code, data.rev);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return { left: true };
    }
    if (typeof data.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(data.id)) fail(400, 'invalidCommand');
    const previousActor = r.game ? engine.actor(r.game) : null;
    if (action === 'start') {
      if (r.game || me !== r.seats[0] || r.seats.length < 2) fail(409, 'startDenied');
      r.game = engine.start(
        r.scene,
        r.seats.map((s) => s.faction),
        randomInt(2 ** 32),
      );
    } else if (action === 'command' && r.game) {
      if (engine.actor(r.game) !== me.faction) fail(403, 'wrongTurn');
      try {
        r.game = await engine.command(r.game, me.faction, data.command);
      } catch {
        fail(400, 'invalidCommand');
      }
    } else fail(400, 'invalidCommand');
    if (engine.actor(r.game) !== previousActor) r.turn = r.rev + 1;
    r.playRev = r.rev + 1;
    me.last = data.id;
    if (!save.run(++r.rev, JSON.stringify(r), code, data.rev).changes) fail(409, 'staleRoom');
    return response(r, key);
  }

  const server = http.createServer(async (req, res) => {
    const reply = (status, value) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end(value == null ? undefined : JSON.stringify(value));
    };
    try {
      if (req.method === 'OPTIONS') return reply(204, null);
      if (req.url === '/health') return reply(200, { ok: true, protocol: 2 });
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 16384) fail(413, 'invalidCommand');
        chunks.push(chunk);
      }
      let data;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        fail(400, 'invalidCommand');
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'invalidCommand');
      const result = await route(req, new URL(req.url, 'http://localhost'), data);
      reply(result == null ? 204 : 200, result);
    } catch (e) {
      if (!e.status) console.error(e);
      reply(e.status || 500, { error: e.status ? e.message : 'serverError' });
    }
  });
  server.on('close', () => db.close());
  return server;
}
if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  openServer(process.env.ROOM_DB || 'var/rooms.sqlite').listen(port, process.env.HOST || '0.0.0.0', () =>
    console.log('Room server listening on port', port),
  );
}
module.exports = { openServer };
