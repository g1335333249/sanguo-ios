'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({ window: {} });
for (const name of [
  'data',
  'reserves',
  'rules',
  'orders',
  'battlefields',
  'diplomacy',
  'battle',
  'game',
]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../Game', name + '.js'), 'utf8'), context, {
    filename: name,
  });
}
const rules = vm.runInContext(
  '({newGame, data, area, issue, develop, transfer, startWar, fight, endSide, autoStep, automateWar, finishWar, releaseEnvoy, nextMonth, announceFaction, arrive, answerMission, validateOrder, orderSpec, branch, campaignFinished})',
  context,
);
const { area } = rules;
function factions(scene) {
  return rules.data.world[scene]?.factions.filter((f) => f.order.length).map((f) => f.id) || [];
}
function start(scene, seats, seed) {
  const game = rules.newGame(scene, seats[0], 1);
  game.humans = seats;
  game.seed = seed;
  return game;
}
const finished = rules.campaignFinished;
function actor(g) {
  if (finished(g)) return null;
  if (g.court) return g.court.recipient;
  if (g.battle) return area(g, g.battle.turn ? g.battle.to : g.battle.from).faction;
  return g.player;
}
function nextHuman(g) {
  return g.humans.slice(g.humans.indexOf(g.player) + 1).find((id) => g.factions[id].order.length);
}
async function advance(g) {
  // The monthly queue is saved whenever a human must decide an audience or battle.
  const visits = g.visits;
  if (!g.factions[g.player].order.length) g.player = g.humans.find((id) => g.factions[id].order.length);
  do {
    g = await rules.nextMonth(g);
    if (g.court) {
      const v = g.court;
      visits.push({ ...v });
      rules.arrive(g);
      if (g.court?.phase === 'result') delete g.court;
    }
    if (g.battle || g.court || finished(g)) break;
  } while (g.pending);
  g.visits = visits;
  if (!g.pending && !finished(g)) g.player = g.humans.find((id) => g.factions[id].order.length);
  return g;
}
async function command(g, seat, c) {
  if (actor(g) !== seat) throw Error('turn');
  g.visits = [];
  const w = g.battle;
  if (g.court) {
    if (c.type !== 'answer' || g.court.phase !== 'audience') throw Error('command');
    rules.answerMission(g, c.reply);
    delete g.court;
  } else if (w) {
    switch (c.type) {
      case 'fight':
        rules.fight(g, c.id, c.pos, c.mode);
        break;
      case 'endSide':
        rules.endSide(g);
        break;
      case 'retreat':
        rules.finishWar(g, 1 - w.turn);
        break;
      case 'automatic':
        do {
          rules.autoStep(g);
        } while (g.battle && actor(g) === seat);
        break;
      default:
        throw Error('command');
    }
    rules.automateWar(g);
  } else if (c.type === 'advance') {
    const next = nextHuman(g);
    if (next === undefined) return advance(g);
    g.player = next;
  } else {
    if (!Number.isInteger(c.no) || area(g, c.no)?.faction !== seat) throw Error('owner');
    const r = area(g, c.no);
    switch (c.type) {
      case 'order': {
        if (!rules.branch(c.k)) throw Error('order');
        const input = c.options;
        const spec = rules.orderSpec(g, r, c.k, input);
        const keys = ['id', ...spec.fields.map((f) => f.key), ...spec.limits.map((l) => l.key)];
        if (c.k === 'train') keys.push('ids');
        if (['levy', 'organize'].includes(c.k)) keys.push('allocation');
        const m = Object.fromEntries(
          keys.filter((k) => Object.hasOwn(input, k)).map((k) => [k, input[k]]),
        );
        if (['ally', 'wed', 'present', 'surrender'].includes(c.k) && g.humans.includes(m.other)) {
          rules.validateOrder(g, r, c.k, m, seat);
          r.officers.find((u) => u.id === m.id).flags |= 1;
          g.court = {
            kind: c.k,
            sender: seat,
            recipient: m.other,
            from: r.no,
            to: g.factions[m.other].order[0],
            envoy: m.id,
            gold: c.k === 'present' ? m.qty : 0,
            phase: 'audience',
          };
          g.visits.push({ ...g.court, phase: 'ride' });
        } else rules.issue(g, r.no, c.k, m, seat);
        break;
      }
      case 'develop':
        if (!Array.isArray(c.ids) || !c.ids.length || new Set(c.ids).size !== c.ids.length)
          throw Error('command');
        for (const id of c.ids) {
          if (r.state[c.key] === 100) break;
          rules.develop(g, r.no, c.key, id, c.amount);
        }
        break;
      case 'move':
        rules.transfer(g, r.no, c.to, c.ids, c.gold, c.food);
        break;
      case 'invade':
        rules.startWar(g, r.no, c.to, c.ids, c.gold, c.food);
        break;
      case 'release':
        rules.releaseEnvoy(g, r.no, c.id);
        break;
      default:
        throw Error('command');
    }
  }
  if (!g.court && !g.battle && !finished(g)) {
    if (g.pending) return advance(g);
    if (!g.factions[g.player].order.length) {
      const next = nextHuman(g);
      if (next === undefined) return advance(g);
      g.player = next;
    }
  }
  return g;
}
function view(g, seat) {
  const out = structuredClone(g);
  out.player = seat;
  out.focus = g.factions[seat].order[0] || 1;
  if (out.battle)
    out.battle.playerSide =
      area(g, out.battle.from).faction === seat ? 0 : area(g, out.battle.to).faction === seat ? 1 : -1;
  delete out.seed;
  delete out.pending;
  for (const r of out.regions) {
    r.hidden = [];
    for (const u of r.officers)
      if (u.contact !== seat) {
        u.flags &= ~2;
        u.contact = 255;
      }
  }
  return out;
}
module.exports = { start, factions, actor, command, view, finished };
