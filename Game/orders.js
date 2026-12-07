'use strict';
const divisions = {
  intelligence: ['enemy', 'officers', 'list1', 'list2', 'holdings'],
  military: ['levy', 'organize', 'train', 'war'],
  staff: ['seek', 'enlist', 'dismiss', 'appoint', 'reward'],
  market: ['sell', 'buy', 'steed', 'equip'],
  civic: ['landCmd', 'waterCmd', 'supportCmd', 'tax'],
  embassy: ['ally', 'wed', 'present', 'breakPact', 'surrender'],
  plots: ['plant', 'tigers', 'rebel', 'turncoat', 'forge'],
  movementGroup: ['relocate', 'supply'],
};
const branch = (k) => Object.keys(divisions).find((d) => divisions[d].includes(k));
const floor = Math.floor;
const bounded = (x) => Math.min(100, Math.max(0, x));
const army = (r) => Rules.soldiers(r.officers);
const weaponLevel = (u) => (u.troops ? bounded(floor(u.arms / u.troops)) : 100);
const allied = (f, g) =>
  !!(f.pacts & (1 << g.id) || g.pacts & (1 << f.id) || f.marriage === g.id || g.marriage === f.id);
function upgrade(s) {
  if (s.edition >= 2) return s;
  const extra = reserves[s.scene];
  for (const r of s.regions) Object.assign(r, copy(extra.regions[r.no - 1]));
  for (const f of s.factions) f.adviser = extra.advisers[f.id];
  for (const e of s.log) {
    e.owner = area(s, e.no).faction;
    e.leader = factionOf(s, e.no)?.ruler;
  }
  s.edition = 2;
  return s;
}
function refreshMarket(s) {
  const rng = Rules.random(s.seed);
  for (const r of s.regions) {
    r.state.shop = data.world[s.scene].regions[r.no - 1].state.shop || rng.draw(3) === 0;
    const p = r.state.price + (rng.draw(2) ? 1 : -1) * rng.draw(10);
    r.state.price = p < 20 || p > 70 ? 30 + rng.draw(31) : p;
  }
  s.seed = rng.seed;
}
function endPact(f, g) {
  f.pacts &= ~(1 << g.id);
  g.pacts &= ~(1 << f.id);
  if (f.marriage === g.id) f.marriage = 255;
  if (g.marriage === f.id) g.marriage = 255;
}
function hostility(f, g, n) {
  f.relations[g.id] = bounded(f.relations[g.id] + n);
  g.relations[f.id] = bounded(g.relations[f.id] + n);
}
// Rebuild ownership after migration, defection, surrender or battle. The ruler leads the capital.
function reconcile(s) {
  for (const r of s.regions) if (!r.officers.length) r.faction = 255;
  for (const f of s.factions) {
    const lands = s.regions.filter((r) => r.faction === f.id);
    const seat = lands.find((r) => actorByID(r, f.ruler));
    if (lands.length && !seat) throw Error('missing ruler');
    if (seat) {
      const i = seat.officers.findIndex((u) => u.id === f.ruler);
      seat.officers.unshift(...seat.officers.splice(i, 1));
    }
    f.order = Array.from(
      new Set(
        [seat?.no, ...f.order, ...lands.map((r) => r.no)].filter(
          (n) => n && area(s, n).faction === f.id,
        ),
      ),
    );
    if (!lands.some((r) => actorByID(r, f.adviser))) f.adviser = -1;
    if (!seat) for (const other of s.factions) if (other !== f) endPact(f, other);
  }
  for (const r of s.regions)
    for (const u of r.officers)
      if (u.flags & 2 && (u.contact === r.faction || !s.factions[u.contact]?.order.length)) {
        u.flags &= ~6;
        u.contact = 255;
      }
}
function leaveService(r, u) {
  Object.assign(u, { troops: 0, arms: 0, training: 0, loyalty: 0, flags: 1, contact: 255 });
  r.wandering.push(u);
}
const levyMax = (r) =>
  Math.max(
    0,
    Math.min(
      3000,
      r.state.food,
      floor(r.state.gold / 10),
      r.state.population - 500,
      floor((r.state.population - army(r)) / 2),
      r.officers.length * 100 - army(r),
    ),
  );
const drill = (r, u) => floor((u.might * 2) / Rules.root(army(r) + 1));
const canChoose = (k, u) => Rules.available(u) && (k !== 'equip' || u.arms < 10000);
function orderSpec(s, r, k, m) {
  const f = s.factions[r.faction],
    st = r.state,
    category = branch(k);
  const me = r.officers,
    fields = [],
    limits = [];
  const pick = (key, options) => {
    fields.push({ key, options });
    return options.find((a) => a.value === m[key])?.value ?? options[0]?.value;
  };
  const modes = (items) =>
    pick(
      'method',
      items.map((value) => ({ value, label: value })),
    );
  const unit = (arr) =>
    pick(
      'subject',
      arr.map((u) => ({ value: u.id, u })),
    );
  const district = (arr) =>
    pick(
      'dest',
      arr.map((b) => ({ value: b.no, region: b })),
    );
  const rulers = (arr, key = 'other') =>
    pick(
      key,
      arr.map((g) => ({ value: g.id, faction: g })),
    );
  const count = (label, max, key = 'qty', min = 1) =>
    limits.push({ key, label, min, max: Math.max(0, max) });
  const foreign = s.factions.filter((g) => g !== f && g.order.length);
  const outsiders = s.regions.filter((b) => b.faction !== 255 && b.faction !== f.id);
  const nonRulers = (b) => b.officers.filter((u) => u.id !== factionOf(s, b.no).ruler);
  const freeOrder = ['appoint', 'dismiss'].includes(k);
  const actors = me.filter(
    (u) =>
      canChoose(k, u) &&
      (k !== 'enlist' || m.method !== 'letter' || u === me[0]) &&
      (k !== 'tax' || u === me[0]) &&
      (k !== 'plant' || u !== me[0]),
  );
  const actor = actors.find((u) => u.id === m.id) || actors[0];
  let reason = !freeOrder && !actors.length ? 'idle' : null;
  if (category === 'market' && !st.shop) reason = 'absent';
  if (k === 'levy') count('newSoldiers', levyMax(r));
  if (k === 'train' && (!army(r) || me.every((u) => u.training >= 100))) reason = 'drillLimit';
  if (k === 'tax' && !actors.length) reason = 'governorUsed';
  if (k === 'tax' && s.month >= 7 && s.month <= 9) reason = 'taxSeason';
  if (k === 'tax' && r.taxYear === s.year) reason = 'taxDone';
  if (k === 'appoint') {
    const role = modes(['governor', 'adviser']);
    if (role === 'governor') {
      const n = district(
        s.regions.filter((b) => b.faction === f.id && !actorByID(b, f.ruler) && b.officers.length > 1),
      );
      unit(n ? area(s, n).officers.slice(1) : []);
    } else
      unit(
        f.order
          .flatMap((n) => area(s, n).officers)
          .filter((u) => u.id !== f.ruler && u.intellect >= 80 && u.id !== f.adviser),
      );
  }
  if (k === 'dismiss') {
    if (modes(['serving', 'adviser']) === 'adviser') {
      if (f.adviser < 0) reason = 'noTargets';
    } else unit(nonRulers(r));
  }
  if (k === 'enlist') {
    const pool = (b) => [
      ...b.wandering,
      ...(b.faction !== 255 && b.faction !== f.id ? nonRulers(b) : []),
    ];
    const n = district([r, ...s.regions.filter((b) => b !== r)].filter((b) => pool(b).length));
    unit(n ? pool(area(s, n)) : []);
  }
  if (k === 'reward') unit(nonRulers(r).filter((u) => m.method === 'teach' || u.loyalty < 100));
  if (['enlist', 'reward'].includes(k)) {
    const mode = modes(
      k === 'reward' ? ['gold', 'steed', 'teach'] : ['persuade', 'letter', 'gold', 'steed'],
    );
    if (mode === 'gold') count('gold', Math.min(st.gold, 100), 'qty', k === 'enlist' ? 100 : 1);
    if (mode === 'steed' && !st.horses) reason = 'noHorse';
    if (
      mode === 'teach' &&
      (!actor || actor.intellect < 80 || actor.intellect <= (actorByID(r, m.subject)?.intellect ?? 0))
    )
      reason = 'noTeacher';
  }
  if (k === 'sell') count('food', Math.min(st.food, floor(((30000 - st.gold) * st.price) / 100)));
  if (k === 'buy') count('food', Math.min(30000 - st.food, floor((st.gold * st.price) / 100)));
  if (k === 'steed') count('horses', Math.min(100 - st.horses, floor(st.gold / 100)));
  if (k === 'equip') count('gold', Math.min(st.gold, 100 - floor((actor?.arms || 0) / 100)));
  if (k === 'supply') {
    const n = district(s.regions.filter((b) => b !== r && b.faction === f.id));
    if (n)
      for (const p of ['gold', 'food']) count(p, Math.min(st[p], 30000 - area(s, n).state[p]), p, 0);
  }
  if (category === 'embassy' || k === 'tigers') {
    const candidates = foreign.filter((g) =>
      k === 'breakPact'
        ? allied(f, g)
        : k === 'ally'
          ? !allied(f, g)
          : k === 'wed'
            ? g.marriage === 255 && f.marriage === 255
            : true,
    );
    const id = rulers(candidates);
    if (k === 'tigers')
      rulers(
        foreign.filter((g) => g.id !== id),
        'second',
      );
    if (k === 'present') count('gold', Math.min(st.gold, 1000));
  }
  if (['plant', 'rebel', 'turncoat', 'forge'].includes(k)) {
    const targets = (b) => (k === 'rebel' ? nonRulers(b).slice(0, 1) : nonRulers(b));
    const n = district(
      outsiders.filter(
        (b) =>
          k === 'plant' ||
          (targets(b).length && (k !== 'rebel' || b.officers[0].id !== factionOf(s, b.no).ruler)),
      ),
    );
    if (k !== 'plant') unit(n ? targets(area(s, n)) : []);
  }
  if (fields.some((x) => !x.options.length)) reason = reason || 'noTargets';
  if (limits.some((x) => x.max < x.min)) reason = reason || 'noQuota';
  return { fields, limits, reason, actors, actor, freeOrder };
}
function validateOrder(s, r, k, m, owner) {
  const spec = orderSpec(s, r, k, m);
  if (
    r.faction !== owner ||
    spec.reason ||
    (!spec.freeOrder && !spec.actors.some((u) => u.id === m.id)) ||
    spec.fields.some((x) => !x.options.some((o) => o.value === m[x.key])) ||
    spec.limits.some((x) => !Number.isInteger(m[x.key]) || m[x.key] < x.min || m[x.key] > x.max)
  )
    throw Error('invalid order');
  return spec;
}
function redistribute(r, allocation, added) {
  if (
    !Array.isArray(allocation) ||
    allocation.length !== r.officers.length ||
    allocation.some((n) => !Number.isInteger(n) || n < 0 || n > 100) ||
    allocation.reduce((a, b) => a + b, 0) !== army(r) + added
  )
    throw Error('invalid allocation');
  let pool = added,
    experience = 0;
  r.officers.forEach((u, i) => {
    const take = Math.max(0, u.troops - allocation[i]);
    pool += take;
    experience += take * u.training;
  });
  r.officers.forEach((u, i) => {
    const next = allocation[i];
    if (next > u.troops)
      u.training = floor((u.training * u.troops + floor(experience / pool) * (next - u.troops)) / next);
    u.troops = next;
    if (!next) u.training = 100;
  });
}
function changeAllegiance(land, faction) {
  land.faction = faction;
  land.planned = 0;
  for (const officer of land.officers) {
    officer.flags |= 1;
    officer.loyalty = 65;
  }
}
function issue(s, no, k, m, owner = s.player) {
  const r = area(s, no),
    spec = validateOrder(s, r, k, m, owner),
    f = s.factions[r.faction],
    st = r.state;
  const u = spec.freeOrder ? null : actorByID(r, m.id),
    b = m.dest ? area(s, m.dest) : r,
    g = s.factions[m.other ?? b.faction];
  const v = actorByID(b, m.subject) || b.wandering.find((o) => o.id === m.subject);
  const n = m.qty,
    rng = Rules.random(s.seed);
  const chance = (p) => rng.draw(100) < bounded(p);
  const before = copy(st);
  const report = {
    no,
    owner: f.id,
    leader: f.ruler,
    k,
    id: u?.id,
    subject: m.subject,
    dest: m.dest,
    other: m.other,
    second: m.second,
    method: m.method,
    ok: true,
    changes: {},
  };
  const spendGift = () => {
    if (m.method === 'gold') {
      st.gold -= n;
      return floor(n / 5);
    }
    if (m.method === 'steed') {
      st.horses--;
      return 25;
    }
    return 0;
  };
  const spy = (agent) => {
    agent.flags |= 2;
    agent.contact = f.id;
  };
  const success = (p) => (report.ok = chance(p));
  switch (k) {
    case 'organize':
    case 'levy': {
      const add = k === 'levy' ? n : 0;
      redistribute(r, m.allocation, add);
      if (add) {
        st.support = Math.max(
          0,
          floor((st.support * (st.population - add)) / st.population) - rng.draw(floor(add / 50)),
        );
        st.gold -= 10 * add;
        st.food -= add;
        st.population -= add;
        report.changes.troops = add;
      }
      break;
    }
    case 'train': {
      const ids = m.ids || [m.id];
      if (
        !ids.length ||
        !ids.includes(m.id) ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !spec.actors.some((o) => o.id === id))
      )
        throw Error('train');
      const gain = ids.reduce((a, id) => a + drill(r, actorByID(r, id)), 0);
      report.ids = ids;
      report.changes.training = Math.min(gain, 100 - Math.min(...r.officers.map((o) => o.training)));
      for (const o of r.officers) {
        o.training = bounded(o.training + gain);
        if (ids.includes(o.id)) o.flags |= 1;
      }
      break;
    }
    case 'sell':
      st.food -= n;
      st.gold += floor(n / st.price) * 100;
      break;
    case 'buy':
      st.food += n;
      st.gold -= Math.ceil((n * 100) / st.price);
      break;
    case 'steed':
      st.horses += n;
      st.gold -= 100 * n;
      break;
    case 'equip':
      st.gold -= n;
      report.changes.stock = Math.min(10000 - u.arms, n * 100);
      u.arms += report.changes.stock;
      break;
    case 'tax':
      const base = Math.max(7, floor(Rules.root(st.population) / 10)) + f.credit + st.support;
      st.gold = Math.min(30000, st.gold + floor(((100 + rng.draw(901)) * base) / 200));
      st.food = Math.min(30000, st.food + floor(((50 + rng.draw(451)) * base) / 200));
      st.support = bounded(st.support - 10);
      f.credit = bounded(f.credit - 5);
      r.taxYear = s.year;
      break;
    case 'supply':
      if (!m.gold && !m.food) throw Error('empty');
      for (const p of ['gold', 'food']) {
        st[p] -= m[p];
        b.state[p] += m[p];
      }
      break;
    case 'seek':
      if (!r.hidden.length) {
        report.ok = false;
        break;
      }
      if (success(discovery(u, rng))) {
        const found = r.hidden.splice(rng.draw(r.hidden.length), 1)[0];
        found.loyalty = 0;
        r.wandering.push(found);
        report.subject = found.id;
      }
      break;
    case 'enlist': {
      const free = b.wandering.includes(v),
        bonus = spendGift();
      if (success(recruitOdds(s, f, u, v, free, m.method, rng))) {
        const list = free ? b.wandering : b.officers;
        list.splice(list.indexOf(v), 1);
        v.flags = 1;
        v.loyalty = free ? 40 : bounded(45 + floor(u.charm / 4) + bonus);
        v.contact = 255;
        r.officers.push(v);
      }
      break;
    }
    case 'appoint':
      if (m.method === 'governor') b.officers.unshift(...b.officers.splice(b.officers.indexOf(v), 1));
      else f.adviser = m.subject;
      break;
    case 'dismiss':
      if (m.method === 'adviser') {
        report.subject = f.adviser;
        f.adviser = -1;
      } else {
        r.officers.splice(r.officers.indexOf(v), 1);
        leaveService(r, v);
      }
      break;
    case 'reward': {
      spendGift();
      if (m.method === 'teach') {
        v.intellect++;
        report.changes.intellect = 1;
      }
      const gain = Math.min(
        100 - v.loyalty,
        m.method === 'teach'
          ? 0
          : floor(((m.method === 'steed' ? 100 : n) * r.officers[0].charm) / 400) +
              rng.draw(2) +
              (owner === s.player ? 0 : 1 + rng.draw(s.difficulty)),
      );
      v.loyalty += gain;
      report.changes.loyalty = gain;
      break;
    }
    case 'ally':
    case 'wed':
      if (success(35 + (u.charm + f.credit) / 2 - g.relations[f.id] - (k === 'wed' ? 12 : 0))) {
        if (k === 'wed') {
          f.marriage = g.id;
          g.marriage = f.id;
        }
        f.pacts |= 1 << g.id;
        g.pacts |= 1 << f.id;
        hostility(f, g, -25);
      }
      break;
    case 'present': {
      st.gold -= n;
      const target = area(s, g.order[0]).state;
      target.gold = Math.min(30000, target.gold + n);
      const d = g.relations[f.id];
      hostility(f, g, -Math.max(1, floor((n * (u.charm + 50)) / 2000)));
      report.changes.enmity = g.relations[f.id] - d;
      break;
    }
    case 'breakPact':
      endPact(f, g);
      hostility(f, g, 35);
      f.credit = bounded(f.credit - 10);
      break;
    case 'surrender': {
      const power = (h) => h.order.reduce((a, i) => a + army(area(s, i)) + 50, 0);
      if (success(power(f) > 2 * power(g) ? (u.charm + f.credit - g.relations[f.id]) / 3 : 0))
        for (const i of g.order) changeAllegiance(area(s, i), f.id);
      else hostility(f, g, 8);
      break;
    }
    case 'plant':
      if (success(u.intellect * 0.8 + 20 - b.officers[0].intellect * 0.3)) {
        r.officers.splice(r.officers.indexOf(u), 1);
        b.officers.push(u);
        spy(u);
      }
      break;
    case 'tigers':
      if (success(u.intellect - g.credit / 2)) {
        const h = s.factions[m.second];
        endPact(g, h);
        hostility(g, h, 40);
      }
      break;
    case 'rebel':
    case 'turncoat':
    case 'forge':
      if (
        success(
          u.intellect +
            (k === 'forge' ? 40 : k === 'rebel' ? -5 : 10) -
            v.loyalty * 0.7 -
            v.intellect * 0.25,
        )
      ) {
        if (k === 'rebel') changeAllegiance(b, f.id);
        if (k === 'turncoat') spy(v);
        if (k === 'forge') {
          const loss = Math.min(v.loyalty, 10 + rng.draw(21));
          v.loyalty -= loss;
          report.changes.loyalty = -loss;
        }
      }
      break;
    default:
      throw Error('unknown order');
  }
  if (u) u.flags |= 1;
  for (const p of Object.keys(before)) if (before[p] !== st[p]) report.changes[p] = st[p] - before[p];
  if (['appoint', 'dismiss', 'enlist', 'surrender', 'plant', 'rebel'].includes(k)) reconcile(s);
  record(s, 'order', report);
  s.seed = rng.seed;
}

// 00FC50 / 014680. The odds draw and the choice of a hidden officer are separate.
function discovery(u, rng) {
  return bounded(floor(u.charm / 2) + floor(u.intellect / 3) - rng.draw(20));
}
// 00FCB6, 00FDA8 and 00FE7C. Special family flags are not yet represented.
function recruitOdds(s, f, u, v, free, method, rng) {
  if (!free && v.flags & 2) return v.contact === f.id ? 100 : 0;
  const appeal = {
    letter: v.intellect + v.charm,
    steed: 3 * v.might - v.charm,
    gold: 2 * (100 - v.trait0) + v.trait2 - v.charm,
    persuade: 2 * f.credit + u.charm,
  };
  const base = free
    ? 120 - floor(Math.abs(affinities[f.ruler] - affinities[v.id]) / 2) - rng.draw(10)
    : 100 - v.loyalty;
  let p = floor((base * Math.max(0, appeal[method] + f.credit)) / (50 * (s.difficulty + 3)));
  if (!free && u.id === f.ruler) p = floor(p * 1.1);
  return bounded(p);
}
// The personnel/military command cycles at 016064 / 015FCC. Officer choice,
// reward targets and troop distribution are still approximations.
function cpuOrders(s, r, staff) {
  const f = s.factions[r.faction],
    st = r.state;
  const draw = (n) => {
    const rng = Rules.random(s.seed),
      v = rng.draw(n);
    s.seed = rng.seed;
    return v;
  };
  if (draw(100) < 30) r.officers = Rules.sorted(r.officers, staff ? 'charm' : 'might');
  const avail = () => r.officers.filter(Rules.available);
  if (!avail().length) return;
  const start = draw(4),
    len = staff ? 1 + s.difficulty : 2 + floor(s.difficulty / 2);
  for (let i = 0; i < len; i++) {
    const who = avail()[0];
    if (!who) return;
    const use = (k, m) => issue(s, r.no, k, { id: who.id, ...m }, f.id);
    const cmd = (start + i) % 4;
    if (staff) {
      if (cmd === 0 && Rules.available(r.officers[0])) {
        const unit = r.officers.find(
          (v) => v.id !== f.ruler && v.loyalty < 100 && draw(100) < 120 - v.loyalty,
        );
        if (!unit) continue;
        const qty = Math.min(100, 5 * (100 - unit.loyalty), st.gold);
        if (st.horses || qty >= 10)
          use('reward', {
            id: r.officers[0].id,
            subject: unit.id,
            method: st.horses ? 'steed' : 'gold',
            qty,
          });
      }
      if (cmd === 1 && r.wandering.length)
        use('enlist', { dest: r.no, subject: r.wandering[0].id, method: 'persuade' });
      if (cmd === 2 && r.hidden.length) use('seek', {});
      if (cmd === 3 && draw(100) >= 90) {
        const tutor = actorByID(r, f.adviser),
          student = r.officers.find((v) => v.intellect + 1 < (tutor?.intellect || 0));
        if (student) student.intellect++;
      }
    } else if (cmd === 0) {
      const ids = avail()
        .filter((v) => v.training < 100)
        .slice(0, s.difficulty + 1)
        .map((o) => o.id);
      if (army(r) && ids.length) use('train', { id: ids[0], ids });
    } else if (cmd === 1 || cmd === 2) {
      const total = army(r);
      let qty = 0;
      if (cmd === 1) {
        if (
          total > floor((st.food * 2) / 5) ||
          (total > Rules.root(st.population) * 10 && draw(100) >= floor(st.land / 5))
        )
          continue;
        qty = Math.min(floor(st.gold / 15), levyMax(r), st.food - 2 * total);
        if (qty <= 10) continue;
      } else if (draw(100) < 33 || !total) continue;
      r.officers = Rules.sorted(Rules.sorted(r.officers, 'might'), 'troops');
      let rest = total + qty,
        share = 60;
      const allocation = r.officers.map((v, index) => {
        const n = Math.min(
          100,
          Math.max(rest - (r.officers.length - index - 1) * 100, floor((rest * share) / 100)),
        );
        rest -= n;
        if (n < 100) share = Math.min(100, share + 10);
        return n;
      });
      use(cmd === 1 ? 'levy' : 'organize', { qty, allocation });
    } else if (st.shop && st.support >= 50 && st.gold >= 400) {
      for (const u of avail().slice(0, s.difficulty + 1)) {
        const qty = u.troops - floor(u.arms / 100);
        if (qty > 0 && qty <= st.gold) use('equip', { id: u.id, qty });
      }
    }
  }
}
