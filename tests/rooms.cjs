'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { randomBytes } = require('node:crypto');
const { openServer } = require('../server/server.cjs');
const engine = require('../server/engine.cjs');
const key = () => randomBytes(32).toString('hex');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hegemony-rooms-'));
  let server, base;
  async function listen() {
    server = openServer(path.join(dir, 'rooms.sqlite'));
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    base = 'http://127.0.0.1:' + server.address().port + '/v1/rooms';
  }
  const close = () => new Promise((ok) => server.close(ok));
  async function api(route, t, body, status = 200) {
    const res = await fetch(base + route, {
      method: body ? 'POST' : 'GET',
      headers: t ? { authorization: 'Bearer ' + t } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const out = await res.text();
    assert.equal(res.status, status, out.slice(0, 160));
    return out ? JSON.parse(out) : null;
  }
  const host = key(),
    guest = key(),
    third = key();
  try {
    await listen();
    let r = await api('', host, { scene: 0, faction: 2 }),
      route = '/' + r.code;
    assert.equal((await api('', host, { scene: 0, faction: 2 })).code, r.code);
    await api(route + '/join', guest, { faction: 2 }, 409);
    await api(route + '/start', host, { rev: r.rev, id: key() }, 409);
    await api(route + '/join', guest, { faction: 4 });
    r = await api(route + '/join', third, { faction: 1 });
    assert.equal(r.seats.length, 3);
    await api(route + '/start', third, { rev: r.rev, id: key() }, 409);
    r = await api(route + '/start', host, { rev: r.rev, id: key() });
    assert.equal((await api(route)).game, undefined);
    assert.equal(r.game.seed, undefined);
    assert(r.game.regions.every((b) => !b.hidden.length));
    await api(route + '?since=' + r.rev, host, undefined, 204);
    const send = (token, command, status = 200, rev = r.rev) =>
      api(route + '/command', token, { rev, id: key(), command }, status);
    await send(guest, { type: 'advance' }, 403);
    await send(host, { type: 'order', no: 19, k: 'train', options: { id: 4 } }, 400);
    r = await send(host, { type: 'order', no: 21, k: 'train', options: { id: 55, ids: [55, 56] } });
    assert(r.game.regions[20].officers.find((u) => u.id === 55).flags & 1);
    const envoy = r.game.regions[20].officers.find((u) => !(u.flags & 1) && u.id !== 2);
    r = await send(host, {
      type: 'order',
      no: 21,
      k: 'present',
      options: { id: envoy.id, qty: 25, other: 4 },
    });
    assert.equal(r.actor, 4);
    assert.equal(r.game.court.phase, 'audience');
    const actorState = await api(route, guest);
    assert.equal(actorState.game.player, 4);
    const gold = r.game.regions[20].state.gold;
    const reply = { rev: r.rev, id: key(), command: { type: 'answer', reply: 'accept' } };
    r = await api(route + '/command', guest, reply);
    assert.equal(r.actor, 2);
    assert.equal(r.game.regions[20].state.gold, gold - 25);
    assert.equal((await api(route + '/command', guest, reply)).rev, r.rev);
    await send(host, { type: 'advance' }, 409, r.rev - 1);
    const date = r.game.month;
    const same = r.rev;
    const results = await Promise.all(
      [1, 2].map(() =>
        fetch(base + route + '/command', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + host },
          body: JSON.stringify({ rev: same, id: key(), command: { type: 'advance' } }),
        }),
      ),
    );
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    r = await api(route, guest);
    assert.equal(r.actor, 4);
    r = await send(guest, { type: 'advance' });
    assert.equal(r.actor, 1);
    r = await send(third, { type: 'advance' });
    const tokens = { 2: host, 4: guest, 1: third };
    for (let i = 0; r.game.month === date && i < 100; i++) {
      assert(r.game.court || r.game.battle);
      r = await send(
        tokens[r.actor],
        r.game.court ? { type: 'answer', reply: 'decline' } : { type: 'retreat' },
      );
    }
    assert.equal(r.game.month, date + 1);
    assert.equal(r.actor, 2);
    await close();
    await listen();
    const after = await api(route, third);
    assert.equal(after.rev, r.rev);
    assert.equal(after.game.month, r.game.month);
    assert.equal(after.me, 1);
    let demand = engine.start(0, [4, 2, 1], 22);
    demand = await engine.command(demand, 4, {
      type: 'order',
      no: 19,
      k: 'surrender',
      options: { id: 4, other: 2 },
    });
    assert.equal(engine.actor(demand), 2);
    await assert.rejects(engine.command(structuredClone(demand), 2, { type: 'answer', reply: 'detain' }));
    demand = await engine.command(demand, 2, { type: 'answer', reply: 'accept' });
    assert.equal(demand.factions[2].order.length, 0);
    assert.equal(demand.regions[20].faction, 4);
    const s = engine.start(0, [4, 2, 1], 123);
    let w = await engine.command(s, 4, {
      type: 'invade',
      no: 19,
      to: 21,
      ids: [s.regions[18].officers.find((u) => u.troops).id],
      gold: 0,
      food: 150,
    });
    assert(w.battle);
    assert.equal(engine.actor(w), 4);
    w = await engine.command(w, 4, { type: 'endSide' });
    assert.equal(engine.actor(w), 2);
    const def = w.battle.units.find((u) => u.side === 1);
    w = await engine.command(w, 2, { type: 'fight', mode: 'wait', id: def.id, pos: -1 });
    w = await engine.command(w, engine.actor(w), { type: 'retreat' });
    assert(!w.battle);
    console.log(
      'Three seats, permissions, durable reconnect, human diplomacy and battle, concurrent commands and monthly rollover passed.',
    );
  } finally {
    if (server?.listening) await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
