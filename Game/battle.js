'use strict';
const terrainNames = ['field', 'woods', 'hill', 'mountain', 'river', 'village', 'fort'];
const stepCost = { field: 1, village: 1, fort: 1, hill: 2, woods: 2, mountain: 3, river: 3 };
const legacyBattle = (w) => !w.width;
const castleOf = (w) => (legacyBattle(w) ? 20 : w.castle);
const sideUnits = (w, side) => w.units.filter((x) => x.side === side && x.count);
const onTile = (w, p) => w.units.find((x) => x.pos === p && x.count);
const tacticalPlayer = (s) => s.battle.playerSide;
function adjacentTile(w, p) {
  const cols = w.width || 7,
    rows = w.height || 5,
    x = p % cols,
    y = floor(p / cols);
  const offset = legacyBattle(w) ? (y % 2 ? 1 : -1) : x % 2 ? 1 : -1;
  const diagonals = legacyBattle(w)
    ? [
        [x + offset, y - 1],
        [x + offset, y + 1],
      ]
    : [
        [x - 1, y + offset],
        [x + 1, y + offset],
      ];
  return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], ...diagonals]
    .filter(([a, b]) => a >= 0 && a < cols && b >= 0 && b < rows)
    .map(([a, b]) => a + cols * b);
}
function deployment(from, to) {
  const [map, approaches] = battlefields[to - 1];
  const gate = geo(to).slots.indexOf(from) + 1;
  const cells = Array.from(map, Number),
    castle = cells.indexOf(6);
  function positions(code, anchor) {
    const list = cells.map((_, i) => i).filter((p) => Number(approaches[p]) === code);
    // Prefer the central approach square, then cluster troops in the same deployment zone.
    const mean = list
      .reduce((s, p) => [s[0] + (p % 13), s[1] + floor(p / 13)], [0, 0])
      .map((n) => n / list.length);
    const origin = anchor == null ? mean : [anchor % 13, floor(anchor / 13)];
    const distance = (p) => ((p % 13) - origin[0]) ** 2 + (floor(p / 13) - origin[1]) ** 2;
    return list.sort((a, b) => distance(a) - distance(b) || a - b);
  }
  return {
    terrain: cells.map((i) => terrainNames[i]),
    castle,
    attack: positions(gate),
    defend: positions(7, castle),
  };
}
// Weighted flood fill from one unit; only empty cells may be crossed.
function destinations(w, unit) {
  const budget = legacyBattle(w) ? 1 : 5,
    cost = new Map([[unit.pos, 0]]),
    queue = [unit.pos];
  for (let i = 0; i < queue.length; i++)
    for (const p of adjacentTile(w, queue[i])) {
      if (onTile(w, p)) continue;
      const n = cost.get(queue[i]) + (legacyBattle(w) ? 1 : stepCost[w.terrain[p]]);
      if (n > budget || n >= (cost.get(p) ?? Infinity)) continue;
      cost.set(p, n);
      queue.push(p);
    }
  cost.delete(unit.pos);
  return cost;
}

function buildUnit(u, pos, side) {
  return {
    id: u.id,
    side,
    pos,
    count: u.troops,
    steel: weaponLevel(u),
    might: u.might,
    skill: u.training,
    iq: u.intellect,
    done: false,
  };
}
function startWar(s, from, to, ids, gold, food) {
  const a = area(s, from),
    b = area(s, to),
    f = factionOf(s, from),
    g = factionOf(s, to);
  const force = ids.map((id) => actorByID(a, id));
  if (
    s.battle ||
    !geo(from).slots.includes(to) ||
    !g ||
    f === g ||
    allied(f, g) ||
    !ids.length ||
    ids.length > 5 ||
    new Set(ids).size !== ids.length ||
    force.some((u) => !u || !u.troops || !Rules.available(u)) ||
    !Number.isInteger(gold) ||
    !Number.isInteger(food) ||
    gold < 0 ||
    gold > a.state.gold ||
    food <= 0 ||
    food > a.state.food
  )
    throw Error('invalid expedition');
  a.planned = 0;
  a.state.food -= food;
  a.state.gold -= gold;
  hostility(f, g, 25);
  const spies = b.officers.filter((u) => u.flags & 2 && u.contact === a.faction && u.id !== g.ruler);
  for (const u of spies) {
    b.officers.splice(b.officers.indexOf(u), 1);
    a.officers.push(u);
    u.flags = 1;
    u.contact = 255;
    u.loyalty = 80;
  }
  const defense = b.officers
    .filter((u) => u.troops)
    .sort((u, v) => v.troops - u.troops)
    .slice(0, 5);
  const field = deployment(from, to);
  const w = (s.battle = {
    from,
    to,
    day: 1,
    turn: 0,
    playerSide: a.faction === s.player ? 0 : b.faction === s.player ? 1 : -1,
    gold,
    food: [food, b.state.food],
    spies: spies.map((u) => u.id),
    width: 13,
    height: 12,
    castle: field.castle,
    terrain: field.terrain,
    units: [
      ...force.map((u, i) => buildUnit(u, field.attack[i], 0)),
      ...defense.map((u, i) => buildUnit(u, field.defend[i], 1)),
    ],
  });
  for (const u of force) u.flags |= 1;
  if (!defense.length || !b.state.food) finishWar(s, 0);
  else automateWar(s);
}
function finishWar(s, winner) {
  const w = s.battle,
    a = area(s, w.from),
    b = area(s, w.to),
    f = factionOf(s, a.no),
    g = factionOf(s, b.no);
  const costs = [0, 0],
    force = [];
  for (const x of w.units) {
    const u = actorByID(x.side ? b : a, x.id);
    costs[x.side] += u.troops - x.count;
    u.troops = x.count;
    if (!x.side) force.push(u);
  }
  const victor = winner === 0 ? b : a;
  b.state.food = w.food[1];
  victor.state.food = Math.min(30000, victor.state.food + w.food[0]);
  victor.state.gold = Math.min(30000, victor.state.gold + w.gold);
  if (!winner) {
    const refuge = [...geo(b.no).slots, ...g.order].find(
      (n) => n && n !== b.no && area(s, n).faction === g.id,
    );
    for (const u of b.officers) {
      u.flags |= 1;
      if (refuge) area(s, refuge).officers.push(u);
      else leaveService(b, u);
    }
    a.officers = a.officers.filter((u) => !force.includes(u));
    b.officers = force;
    b.planned = 0;
    b.faction = f.id;
  }
  reconcile(s);
  record(s, 'battleResult', {
    no: a.no,
    to: b.no,
    owner: f.id,
    leader: f.ruler,
    defender: g.id,
    winner,
    day: w.day,
    costs,
    spies: w.spies,
  });
  if (w.playerSide >= 0) s.focus = winner === 0 && f.id === s.player ? b.no : capital(s) || b.no;
  delete s.battle;
}
function legalTile(w, x, p, mode, reachable) {
  if (!x || x.done || !x.count || x.side !== w.turn) return false;
  const target = onTile(w, p);
  if (target) return target.side !== x.side && adjacentTile(w, x.pos).includes(p);
  return ['strike', 'travel'].includes(mode) && (reachable || destinations(w, x)).has(p);
}
function fight(s, id, pos, mode) {
  const w = s.battle,
    x = w.units.find((x) => x.id === id);
  if (
    !x ||
    !x.count ||
    x.done ||
    x.side !== w.turn ||
    !['strike', 'charge', 'flame', 'wait'].includes(mode) ||
    (mode !== 'wait' && !legalTile(w, x, pos, mode))
  )
    throw Error('illegal move');
  x.done = true;
  const y = onTile(w, pos);
  if (mode === 'wait') {
  } else if (!y) x.pos = pos;
  else {
    const rng = Rules.random(s.seed);
    const hit = (a, b, factor) => {
      const defense =
        w.terrain[b.pos] === 'fort'
          ? 1.3
          : { mountain: 1.35, hill: 1.18, woods: 1.15, village: 1.1, river: 0.85 }[w.terrain[b.pos]] ||
            1;
      const helpers = adjacentTile(w, b.pos).filter((p) => onTile(w, p)?.side === a.side).length;
      const power = (80 + a.might + a.steel + a.skill) / (110 + b.might + b.steel + b.skill);
      return Math.max(
        1,
        floor(((((a.count + 10) * (16 + rng.draw(10) + 2 * helpers)) / 100) * power * factor) / defense),
      );
    };
    let attack = 0,
      counter = 0;
    if (mode === 'flame') {
      if (rng.draw(100) < bounded(35 + x.iq - y.iq / 2))
        attack = Math.max(1, floor(y.count * (w.terrain[pos] === 'woods' ? 0.38 : 0.21)));
    } else {
      attack = hit(x, y, mode === 'charge' ? 1.45 : 1);
      counter = hit(y, x, mode === 'charge' ? 1.05 : 0.55);
    }
    w.last = {
      id: x.id,
      foe: y.id,
      mode,
      hurt: Math.min(x.count, counter),
      loss: Math.min(y.count, attack),
    };
    x.count -= w.last.hurt;
    y.count -= w.last.loss;
    if (x.count && !y.count && mode !== 'flame') x.pos = pos;
    s.seed = rng.seed;
  }
  if (!sideUnits(w, 0).length) return finishWar(s, 1);
  if (!sideUnits(w, 1).length || onTile(w, castleOf(w))?.side === 0) return finishWar(s, 0);
  if (sideUnits(w, w.turn).every((o) => o.done)) endSide(s);
}
function endSide(s) {
  const w = s.battle;
  w.turn = 1 - w.turn;
  if (w.turn === 0) {
    for (let i = 0; i < 2; i++) {
      const size = sideUnits(w, i).reduce((a, x) => a + x.count, 0);
      w.food[i] = Math.max(0, w.food[i] - Math.ceil(size / 30));
    }
    if (!w.food[0] || w.day === 30) return finishWar(s, 1);
    if (!w.food[1]) return finishWar(s, 0);
    w.day++;
    for (const x of w.units) x.done = false;
  }
}
function autoStep(s) {
  const w = s.battle,
    x = sideUnits(w, w.turn).find((x) => !x.done);
  // Shortest open path to a hostile unit or the castle.
  const reach = destinations(w, x),
    queue = [x.pos],
    parent = new Map([[x.pos, null]]);
  for (const p of queue) {
    for (const q of adjacentTile(w, p)) {
      if (parent.has(q)) continue;
      parent.set(q, p);
      const y = onTile(w, q);
      if (y?.side === x.side) continue;
      if (y || (!x.side && q === castleOf(w))) {
        if (y && p === x.pos)
          return fight(s, x.id, q, x.iq >= 75 && x.count < y.count ? 'flame' : 'strike');
        let dest = y ? p : q;
        while (dest !== x.pos && !reach.has(dest)) dest = parent.get(dest);
        if (dest !== x.pos) return fight(s, x.id, dest, 'strike');
      } else if (x.pos !== castleOf(w)) queue.push(q);
    }
  }
  fight(s, x.id, x.pos, 'wait');
}
function automateWar(s, all = false) {
  while (s.battle) {
    const w = s.battle;
    const human = s.humans ? s.humans.includes(area(s, w.turn ? w.to : w.from).faction) : w.turn === tacticalPlayer(s);
    if (human && !all) break;
    autoStep(s);
  }
}
function outcome(s) {
  if (!s.factions[s.player].order.length) return 'lost';
  if (s.factions.every((f) => f.id === s.player || !f.order.length)) return 'won';
  return '';
}
