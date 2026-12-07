'use strict';
const http = require('node:http');
const { randomBytes, randomInt, createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const engine = require('./engine.cjs');

function fail(status, code) {
  throw Object.assign(new Error(code), { status });
}
const hash = (token) => createHash('sha256').update(token).digest('hex');
function openServer(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS tickets(key TEXT PRIMARY KEY, code TEXT NOT NULL)',
  );
  const fetch = db.prepare('SELECT body FROM rooms WHERE code = ?');
  const save = db.prepare('UPDATE rooms SET rev=?, body=? WHERE code=? AND rev=?');
  function response(r, key) {
    const me = r.seats.find((s) => s.key === key);
    const info = {
      code: r.code,
      rev: r.rev,
      scene: r.scene,
      seats: r.seats.map((s) => s.faction),
      started: !!r.game,
    };
    if (!me) return info;
    return {
      ...info,
      me: me.faction,
      host: me === r.seats[0],
      actor: r.game ? engine.actor(r.game) : null,
      game: r.game ? engine.view(r.game, me.faction) : null,
    };
  }
  async function route(req, url, data) {
    const match = /^\/v1\/rooms(?:\/([A-F0-9]{8})(?:\/(join|start|command|leave))?)?$/.exec(url.pathname);
    if (!match) fail(404, 'roomMissing');
    const [, code, action] = match;
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const key = /^[0-9a-f]{64}$/.test(token) ? hash(token) : null;
    if (req.method === 'GET') {
      const row = code && !action && fetch.get(code);
      if (!row) fail(404, 'roomMissing');
      const r = JSON.parse(row.body);
      if (key && !r.seats.some((s) => s.key === key)) fail(403, 'seatMissing');
      if (key && url.searchParams.get('since') === String(r.rev)) return null;
      return response(r, key);
    }
    if (req.method !== 'POST' || !key) fail(403, 'seatMissing');
    const ticket = db.prepare('SELECT code FROM tickets WHERE key=?').get(key);
    if ((!code || action === 'join') && ticket) {
      if (code && ticket.code !== code) fail(409, 'seatUsed');
      return response(JSON.parse(fetch.get(ticket.code).body), key);
    }
    if (!code || action === 'join') {
      const row = code && fetch.get(code);
      if (code && !row) fail(404, 'roomMissing');
      const r = row
        ? JSON.parse(row.body)
        : { code: randomBytes(4).toString('hex').toUpperCase(), scene: data.scene, rev: 0, seats: [] };
      if (!Number.isInteger(r.scene) || !engine.factions(r.scene).includes(data.faction))
        fail(400, 'invalidFaction');
      if (r.game || r.seats.some((s) => s.faction === data.faction)) fail(409, 'seatUsed');
      r.seats.push({ key, faction: data.faction });
      r.rev++;
      db.exec('BEGIN IMMEDIATE');
      try {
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
    if (me.last && me.last === data.id) return response(r, key);
    if (data.rev !== r.rev) fail(409, 'staleRoom');
    if (action === 'leave' && !r.game) {
      db.exec('BEGIN IMMEDIATE');
      try {
        r.seats = r.seats.filter((s) => s !== me);
        db.prepare('DELETE FROM tickets WHERE key=?').run(key);
        if (!r.seats.length) db.prepare('DELETE FROM rooms WHERE code=?').run(code);
        else save.run(++r.rev, JSON.stringify(r), code, data.rev);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return { left: true };
    }
    if (typeof data.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(data.id)) fail(400, 'invalidCommand');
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
      if (req.url === '/health') return reply(200, { ok: true, protocol: 1 });
      let body = '',
        size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 16384) fail(413, 'invalidCommand');
        body += chunk.toString();
      }
      let data;
      try {
        data = JSON.parse(body || '{}');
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
