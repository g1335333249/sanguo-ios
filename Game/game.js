'use strict';
const copy = (x) => JSON.parse(JSON.stringify(x));
const area = (s, n) => s.regions[n - 1];
const geo = (n) => data.geo[n - 1];
const factionOf = (s, n) => s.factions[area(s, n).faction];
const actorByID = (r, id) => r.officers.find((u) => u.id === id);
const capital = (s) => s.factions[s.player].order[0];
const kernel = window.webkit?.messageHandlers?.strategy;
async function strategy(action, payload) {
  if (!kernel) return Rules[action](payload);
  return kernel.postMessage({ action, payload });
}
function newGame(scene, player, difficulty) {
  const game = copy(data.world[scene]);
  Object.assign(game, {
    scene,
    player,
    difficulty,
    month: 1,
    seed: 0x716ba072,
    log: [],
    directions: [0, 1, 2, 3, 4, 5],
  });
  game.focus = capital(game);
  return upgrade(game);
}
function record(s, type, params) {
  s.log.unshift({
    year: s.year,
    month: s.month,
    type,
    owner: area(s, params.no).faction,
    leader: factionOf(s, params.no)?.ruler,
    ...params,
  });
  s.log.length = Math.min(s.log.length, 300);
}
function playerGain(s, r, key, u, amount) {
  return key === 'support'
    ? Rules.relief(r.state, amount, s.difficulty, u, r.officers[0])
    : Rules.gain(r.state[key], amount, s.difficulty, u);
}
function develop(s, no, key, id, amount) {
  const r = area(s, no),
    actor = actorByID(r, id);
  if (
    !['land', 'water', 'support'].includes(key) ||
    !actor ||
    !Rules.available(actor) ||
    r.faction !== s.player
  )
    throw Error('invalid');
  const currency = key === 'support' ? 'food' : 'gold';
  if (
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > 100 ||
    amount > r.state[currency] ||
    r.state[key] >= 100
  )
    throw Error('invalid');
  const gain = playerGain(s, r, key, actor, amount);
  r.state[currency] -= amount;
  r.state[key] += gain;
  actor.flags |= 1;
  record(s, 'worked', { no, id, key, gain, amount, currency });
}

function transfer(s, from, to, ids, gold, food) {
  const a = area(s, from),
    b = area(s, to);
  const selected = ids.map((id) => actorByID(a, id));
  if (
    !geo(from).slots.includes(to) ||
    !b ||
    a.faction !== s.player ||
    (b.faction !== 255 && b.faction !== s.player) ||
    !ids.length ||
    new Set(ids).size !== ids.length ||
    selected.some((u) => !u || !Rules.available(u))
  )
    throw Error('invalid');
  for (const [key, n] of Object.entries({ gold, food })) {
    if (!Number.isInteger(n) || n < 0 || n > a.state[key] || n + b.state[key] > 30000)
      throw Error('invalid');
  }
  if (b.faction === 255) {
    b.faction = s.player;
    s.factions[s.player].order.push(to);
  }
  a.officers = a.officers.filter((o) => !ids.includes(o.id));
  for (const u of selected) u.flags |= 1;
  b.officers.push(...selected);
  a.state.gold -= gold;
  a.state.food -= food;
  b.state.gold += gold;
  b.state.food += food;
  record(s, 'moved', { no: from, to, ids, gold, food });
  reconcile(s);
  s.focus = to;
}
function context(s, r) {
  const f = s.factions[r.faction];
  const neighbors = geo(r.no)
    .slots.filter((n) => n && factionOf(s, n))
    .map((n) => {
      const other = factionOf(s, n),
        reg = area(s, n);
      return {
        no: n,
        faction: other.id,
        officers: reg.officers,
        food: reg.state.food,
        busy: false,
        relation: f.relations[other.id],
        pact: !!(other.pacts & (1 << f.id)) || other.marriage === f.id || f.marriage === other.id,
      };
    });
  const planned = neighbors.some((n) => n.no === r.planned && n.faction !== r.faction) ? r.planned : 0;
  return {
    no: r.no,
    faction: r.faction,
    flags: 0,
    food: r.state.food,
    gold: r.state.gold,
    planned,
    ruler: f.ruler,
    trait1: f.trait1,
    trait2: f.trait2,
    officers: r.officers,
    slots: geo(r.no).slots,
    joint: 0,
    jointOwner: 255,
    jointReady: false,
    directions: s.directions,
    neighbors,
  };
}

// ROM 03C5F0 and 03C70E, peaceful occupied provinces in ascending map order.
function settleSeason(s) {
  const f = Math.floor,
    harvest = s.month === 7,
    key = harvest ? 'food' : 'gold',
    rng = Rules.random(s.seed);
  for (const r of s.regions) {
    if (!r.officers.length) continue;
    const st = r.state,
      previous = st[key],
      population = f(Math.sqrt(st.population) / 2);
    let income;
    if (harvest) {
      const base = f(
        ((st.land + f(st.water / 2) + 15) * (population + 5 * Math.min(20, r.officers.length))) / 10,
      );
      income = f((base * (r.officers[0].charm + st.support + 5)) / 100);
    } else {
      let base = f(((st.land + 10) * (population + 15)) / 10);
      if (r.faction < 3) base = f((base * 125) / 100);
      income =
        rng.draw(100) + f((base * (f(st.support / 2) + f(s.factions[r.faction].credit / 4) + 10)) / 12);
    }
    st.support = Math.max(0, st.support - rng.draw(10));
    st[key] = (previous + income) & 65535;
    const troops = Rules.soldiers(r.officers),
      cost = f(troops / 2) + rng.draw(troops);
    if (cost > st[key]) {
      const penalty = Math.min(30, f((cost - st[key]) / (harvest ? 10 : 20)) & 255);
      for (const u of r.officers) {
        u.loyalty = Math.max(0, u.loyalty - penalty - rng.draw(5));
        u.troops = f((u.troops * (100 - penalty - rng.draw(5))) / 100);
        if (!u.troops) u.training = 100;
      }
      st[key] = harvest ? f((Rules.soldiers(r.officers) * (30 + rng.draw(71))) / 100) : rng.draw(cost);
    } else st[key] = Math.min(30000, st[key] - cost);
    if ((s.humans || [s.player]).includes(r.faction)) record(s, 'income', { no: r.no, key, change: st[key] - previous });
  }
  s.seed = rng.seed;
}
function groups(s) {
  return s.factions
    .filter((f) => f.order.length)
    .map((f) => ({
      id: f.id,
      capitalFirst: area(s, f.order[0]).officers[0].id === f.ruler,
      regions: f.order.map((no) => {
        const units = area(s, no).officers,
          u = units[0];
        return {
          no,
          count: units.length,
          troops: Rules.soldiers(units),
          busy: false,
          rating: Math.floor((u.might + u.intellect + u.charm) / 3),
        };
      }),
    }));
}
async function cpuRegion(s, r) {
  const mode = await strategy('priority', {
    seed: s.seed,
    trait: r.officers[0].trait2,
    flags: 0,
    controlled: false,
    directions: s.directions,
    shuffle: false,
  });
  s.seed = mode.end;
  const sequence = [
    [0, 5, 0, 9, 13],
    [0, 9, 13, 5, 9],
    [5, 0, 5, 9, 13],
  ][mode.profile];
  let extra = false;
  for (let i = 0; i < sequence.length; ) {
    let cmd;
    if (r.planned && !extra) {
      extra = true;
      cmd = 13;
    } else cmd = sequence[i++];
    if (cmd === 0) {
      const result = await strategy('local', {
        state: r.state,
        units: r.officers,
        difficulty: s.difficulty,
        seed: s.seed,
      });
      const changes = {};
      for (const key of ['gold', 'food', 'land', 'water', 'support', 'horses']) {
        if (result.state[key] !== r.state[key]) changes[key] = result.state[key] - r.state[key];
      }
      if (Object.keys(changes).length) record(s, 'cpu', { no: r.no, changes });
      r.officers = result.order.map((id) => actorByID(r, id));
      for (const id of result.acted) actorByID(r, id).flags |= 1;
      r.state = result.state;
      s.seed = result.seed;
      if (result.finished) break;
    }
    if (cmd === 5 || cmd === 9) cpuOrders(s, r, cmd === 5);
    if (cmd === 13) {
      const plan = await strategy('attack', { context: context(s, r), seed: s.seed });
      r.officers = plan.order.map((id) => actorByID(r, id));
      r.planned = plan.planned;
      s.seed = plan.seed;
      if (plan.chosen.length)
        record(s, plan.launch ? 'launch' : 'defer', {
          no: r.no,
          to: plan.target,
          ids: plan.chosen,
          count: plan.troops,
        });
      if (plan.launch) {
        const food = Math.min(r.state.food, plan.food);
        if (food && !allied(factionOf(s, r.no), factionOf(s, plan.target)))
          startWar(s, r.no, plan.target, plan.chosen, plan.gold, food);
        break;
      }
    }
  }
}
function campaignFinished(s) {
  if (!s.humans) return !!outcome(s);
  return !s.humans.some(id => s.factions[id].order.length) || s.factions.filter(f => f.order.length).length <= 1;
}
// Run against a copy and commit once. A failed bridge request cannot consume a turn.
async function nextMonth(original) {
  const s = copy(original);
  if (s.battle || s.court || campaignFinished(s)) throw Error('turn unavailable');
  if (!s.pending) {
    const order = await strategy('months', { groups: groups(s) });
    s.pending = [];
    s.lastProvince = capital(s);
    for (const f of order) {
      s.factions[f.id].order = f.regions;
      if (!(s.humans || [s.player]).includes(f.id))
        for (const [i, no] of f.regions.entries()) s.pending.push({ id: f.id, no, announce: i === 0 });
    }
  }
  while (s.pending.length) {
    const step = s.pending[0];
    const { id, no } = step;
    if (step.announce && area(s, no).faction === id) {
      step.announce = false;
      announceFaction(s, area(s, no));
      return s;
    }
    s.pending.shift();
    if (area(s, no).faction !== id) continue;
    await cpuRegion(s, area(s, no));
    if (s.battle || s.court || campaignFinished(s)) return s;
  }
  delete s.pending;
  delete s.lastProvince;
  refreshMarket(s);
  s.month++;
  if (s.month > 12) {
    s.year++;
    s.month = 1;
  }
  for (const r of s.regions) for (const u of r.officers) u.flags &= 254;
  if (s.month === 1 || s.month === 7) settleSeason(s);
  return s;
}
