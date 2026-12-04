'use strict';
// Browser counterpart of StrategyKit. Native builds dispatch these calls to Swift.
const Rules = (() => {
  const div = (a, b) => Math.trunc(a / b);
  const soldiers = (units) => units.reduce((n, u) => n + u.troops, 0) & 65535;
  const available = (u) => !(u.flags & 1) && !(u.condition & 15);
  function random(seed) {
    return {
      seed,
      draw(bound) {
        if (bound < 2) return 0;
        this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0;
        return ((this.seed >>> 16) & 32767) % bound;
      },
    };
  }
  function root(n) {
    let rem = ((n + 1) << 16) >> 16,
      part = 0;
    for (let i = 0; i < 8; i++) {
      rem <<= 2;
      part = part * 2 + 1;
      if (rem > part << 16) {
        rem -= part << 16;
        part++;
      } else part--;
    }
    return part / 2;
  }
  function sorted(units, key) {
    const list = units.slice();
    for (let i = 1; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (list[j][key] > list[i][key]) [list[i], list[j]] = [list[j], list[i]];
    return list;
  }
  function gain(level, amount, difficulty, unit) {
    const effective = div(amount * (100 - div(level, 2)), 100);
    const ability = unit.intellect + div(unit.charm, 2);
    return Math.min(
      100 - level,
      Math.max(0, root(div(root(ability * effective), div(difficulty + 1, 2))) - difficulty),
    );
  }
  function relief(state, amount, difficulty, actor, governor) {
    const denom = root(state.population) * (7 + difficulty);
    const charm = div(governor.charm + actor.charm, 2);
    return Math.min(
      100 - state.support,
      denom === 0 ? 255 : div(charm * root(100 * amount), denom) & 255,
    );
  }
  function civic({ seed, gold, level, irrigation, intellect, charm, difficulty }) {
    const rng = random(seed),
      spend = div(root(gold), 2);
    const acted =
      level < 100 &&
      gold > level &&
      rng.draw(100) < (irrigation ? 105 : 110) - level &&
      spend >= 4 * difficulty;
    if (acted) {
      gold -= spend;
      level += gain(level, spend, difficulty, { intellect, charm });
    }
    return { seed: rng.seed, level, gold, acted };
  }
  function local({ state, units, difficulty, seed }) {
    const s = { ...state },
      rng = random(seed);
    const roster = (rng.draw(100) < 30 ? sorted(units, 'intellect') : units).map((u) => ({ ...u }));
    const troops = soldiers(roster),
      queue = roster.slice(1).filter(available);
    if (roster.length === 1 || (queue.length && available(roster[0]))) queue.push(roster[0]);
    const start = queue.length ? rng.draw(5) : 0;
    for (let i = 0; i <= difficulty && queue.length; i++) {
      const u = queue[0],
        cmd = (start + i) % 5;
      if (cmd === 0) {
        const reserve = div(s.food * 2, 3) - troops;
        if (s.support >= 100 || reserve <= 20) continue;
        const spend = Math.min(100, 120 - s.support, reserve);
        s.support += relief(s, spend, difficulty, u, roster[0]);
        s.food -= spend;
      } else if (cmd <= 2) {
        const key = cmd === 2 ? 'water' : 'land';
        const r = civic({
          ...u,
          level: s[key],
          irrigation: cmd === 2,
          gold: s.gold,
          difficulty,
          seed: rng.seed,
        });
        rng.seed = r.seed;
        if (!r.acted) continue;
        s.gold = r.gold;
        s[key] = r.level;
      } else if (cmd === 3) {
        if (!s.shop || div(s.food, 5) <= troops) continue;
        const amount = Math.min(div(s.food, 4), div((30000 - s.gold) * s.price, 100));
        if (amount <= 200) continue;
        s.gold += div(amount * 100, s.price);
        s.food -= amount;
      } else {
        if (!s.shop || rng.draw(100) < 60 + div(s.horses, 3) || s.gold <= 500 || s.land <= 70) continue;
        const amount = Math.min(100 - s.horses, root(div(s.gold, 50)));
        if (!amount) continue;
        s.horses += amount;
        s.gold -= amount * 100;
      }
      u.flags |= 1;
      queue.shift();
    }
    return {
      state: s,
      order: roster.map((u) => u.id),
      acted: roster.filter((u) => u.flags & 1).map((u) => u.id),
      finished: queue.length === 0,
      seed: rng.seed,
    };
  }
  function defense(e, attacker) {
    let score = div(e.officers[0].troops * 13, 10);
    for (const o of e.officers.slice(1)) {
      if (o.condition & 112 || (o.flags & 2 && o.contact === attacker) || o.loyalty + o.trait0 < 105)
        score = Math.max(0, score - div(o.troops * 2, 3));
      else score = (score + div(o.troops * 12, 10)) & 65535;
    }
    return score;
  }
  const quality = (u) => div((u.troops ? Math.min(100, div(u.arms, u.troops)) : 100) + u.training, 10);
  function assess(c, e, ids, joint = false) {
    const units = ids.map((id) => c.officers.find((u) => u.id === id)),
      leader = units[0];
    const def = div(Math.min(450, defense(e, c.faction)) * (85 + quality(e.officers[0])), 100);
    let off = div(soldiers(units) * (50 + quality(leader)), 100);
    if (leader.id === c.ruler) off = div(off * 70, 100);
    off += div(Math.max(0, soldiers(c.officers) - 500), 2);
    if (joint) off *= 2;
    return { def, off, pass: off >= def || div(def, 2) >= e.food };
  }
  function attack({ context: c, seed }) {
    const plan = {
      launch: false,
      target: 0,
      chosen: [],
      troops: 0,
      gold: 0,
      food: 0,
      planned: c.planned,
      order: c.officers.map((u) => u.id),
      seed,
    };
    const rng = random(seed);
    function draw(n) {
      const r = rng.draw(n);
      plan.seed = rng.seed;
      return r;
    }
    const total = soldiers(c.officers);
    if (div(c.food, 3) <= total) return plan;
    let e;
    if (c.planned) {
      e = c.neighbors.find((n) => n.no === c.planned && n.faction !== c.faction && !n.busy);
      if (!e) throw Error('invalidPlan');
    } else {
      if (draw(100) >= (c.trait2 < 60 ? div(c.trait2, 3) + 2 : c.trait2)) return plan;
      if (c.flags & 4 && (c.flags & 3) !== 2) return plan;
      let minimum = 200;
      for (const slot of c.directions) {
        const n = c.neighbors.find((u) => u.no === c.slots[slot]);
        if (!n || n.faction === c.faction || n.busy) continue;
        if (div(soldiers(n.officers), 2) > n.food) {
          e = n;
          break;
        }
        const score = defense(n, c.faction);
        if (score < minimum) {
          minimum = score;
          e = n;
        }
      }
      if (!e) return plan;
      let veto = div(100 - e.relation, 2);
      if (e.pact) {
        if (c.flags & 4) {
          plan.target = e.no;
          return plan;
        }
        veto += div(c.trait1, 5) + 5;
      }
      if (draw(100) < veto) return plan;
    }
    plan.target = e.no;
    const units = sorted(c.officers, 'troops');
    plan.order = units.map((u) => u.id);
    let leader;
    const include = draw(100) >= 80;
    for (const [i, u] of units.entries()) {
      if (
        (!i && !include) ||
        !available(u) ||
        u.troops < (i ? 15 : 80) ||
        (u.id !== c.ruler && u.loyalty < 75)
      )
        continue;
      if (!leader) leader = u;
      plan.chosen.push(u.id);
      plan.troops += u.troops;
      if (
        plan.chosen.length === 5 ||
        plan.troops > div(total * 2, 3) ||
        div(plan.troops, 3) > soldiers(e.officers)
      )
        break;
    }
    if (!leader) return plan;
    const joint = c.joint === e.no && c.jointOwner === e.faction && (c.jointReady || draw(100) < 70);
    const { def, off } = assess(c, e, plan.chosen, joint);
    if (def > off && div(def, 2) < e.food) {
      if (div(def, 3) < off && units.length > 2) plan.planned = e.no;
      return plan;
    }
    plan.launch = true;
    plan.gold = Math.min(div(c.gold, 5), Math.max(300, 4 * plan.troops));
    plan.food = div(plan.troops * 5, joint ? 2 : 4) + draw(div(plan.troops, 2));
    return plan;
  }
  function priority({ seed, trait, flags, controlled, directions, shuffle }) {
    const rng = random(seed),
      order = directions.slice();
    if (shuffle)
      for (let k = 0; k < 3; k++) {
        const a = rng.draw(6),
          b = rng.draw(6);
        [order[a], order[b]] = [order[b], order[a]];
      }
    const profile = controlled && flags & 3 ? (flags & 3) - 1 : trait < 80 ? 0 : 1 + rng.draw(2);
    return { order, profile, end: rng.seed };
  }
  function months({ groups }) {
    const order = [];
    for (const group of [...groups].sort((a, b) => a.id - b.id)) {
      const list = group.regions.slice();
      if (!list.length) continue;
      if (group.capitalFirst && !list[0].busy) {
        for (let i = 1; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++)
            if ((list[j].busy ? 0 : list[j].rating) > list[i].rating)
              [list[i], list[j]] = [list[j], list[i]];
      }
      order.push({
        id: group.id,
        regions: list.map((r) => r.no),
        score: list.reduce((n, r) => (r.busy ? n : n + r.troops + 10 * r.count), 0) & 65535,
      });
    }
    for (let i = 0; i < order.length; i++)
      for (let j = i + 1; j < order.length; j++)
        if (order[j].score < order[i].score) [order[i], order[j]] = [order[j], order[i]];
    return order;
  }
  return {
    sorted,
    root,
    assess,
    gain,
    relief,
    civic,
    local,
    attack,
    priority,
    months,
    available,
    soldiers,
    random,
  };
})();
if (typeof module !== 'undefined') module.exports = Rules;
