const vm = require('node:vm'),
  fs = require('node:fs');
const ctx = vm.createContext({ assert: require('node:assert/strict'), window: {}, console });
for (const f of ['data', 'reserves', 'rules', 'orders', 'battlefields', 'diplomacy', 'battle', 'game']) {
  vm.runInContext(fs.readFileSync(__dirname + '/../Game/' + f + '.js', 'utf8'), ctx, { filename: f });
}
vm.runInContext('(' + test.toString() + ')()', ctx).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
async function test() {
  const initial = () => newGame(0, 2, 1);
  function check(s) {
    const ids = [];
    for (const r of s.regions) {
      assert.equal(r.officers.length === 0, r.faction === 255);
      if (r.faction !== 255) assert(s.factions[r.faction].order.includes(r.no));
      for (const k of ['food', 'gold', 'population'])
        assert(r.state[k] >= 0 && Number.isInteger(r.state[k]));
      for (const u of [...r.officers, ...r.hidden, ...r.wandering]) {
        ids.push(u.id);
        assert(u.troops >= 0 && u.troops <= 100);
      }
    }
    assert.equal(new Set(ids).size, ids.length);
    for (const f of s.factions) {
      if (f.order.length) assert.equal(area(s, f.order[0]).officers[0].id, f.ruler);
      for (const i of f.order) assert.equal(area(s, i).faction, f.id);
    }
    return ids.length;
  }
  // The same visit must be resumable before and after a decision, without paying twice.
  const audienceBase = initial(),
    sender = area(audienceBase, 19),
    recipient = area(audienceBase, 21);
  const agent = sender.officers.find((o) => o.id !== audienceBase.factions[sender.faction].ruler);
  audienceBase.court = {
    kind: 'present',
    sender: sender.faction,
    recipient: recipient.faction,
    from: 19,
    to: 21,
    envoy: agent.id,
    gold: 60,
    phase: 'ride',
  };
  arrive(audienceBase);
  for (const reply of ['accept', 'detain', 'decline']) {
    const saved = copy(audienceBase);
    answerMission(saved, reply);
    assert.equal(saved.court.phase, 'result');
    assert.throws(() => answerMission(saved, reply));
    assert.equal(area(saved, 21).state.gold - recipient.state.gold, reply === 'accept' ? 60 : 0);
    assert.equal(area(saved, 19).state.gold - sender.state.gold, reply === 'accept' ? -60 : 0);
    if (reply === 'detain') {
      assert(!actorByID(area(saved, 19), agent.id));
      assert.equal(area(saved, 21).captives[0].officer.id, agent.id);
      releaseEnvoy(saved, 21, agent.id);
      assert(actorByID(area(saved, 19), agent.id));
    }
  }
  const legacy = {
    from: 19,
    to: 20,
    turn: 0,
    food: [20, 30],
    day: 1,
    terrain: Array(35).fill('field'),
    units: [buildUnit(agent, 14, 0), buildUnit(agent, 20, 1)],
  };
  assert.equal(castleOf(legacy), 20);
  assert(adjacentTile(legacy, 14).includes(15));
  assert(!destinations(legacy, legacy.units[0]).has(16));
  const field = deployment(19, 20);
  assert.equal(field.castle, 73);
  assert.equal(field.terrain.length, 156);
  assert.equal(field.terrain.filter((t) => t === 'river').length, 16);
  for (let province = 1; province <= 41; province++) {
    for (const from of geo(province).slots.filter(Boolean)) {
      const field = deployment(from, province);
      assert(field.attack.length >= 5 && field.defend.length >= 5);
      assert.equal(field.defend[0], field.castle);
      assert(!field.attack.some((p) => field.defend.includes(p)));
    }
  }

  const old = copy(data.world[0]);
  Object.assign(old, { scene: 0, player: 2, month: 8, log: [{ no: 21 }] });
  area(old, 21).state.gold = 79;
  upgrade(old);
  assert.equal(old.log[0].owner, 2);
  assert.equal(area(old, 21).state.gold, 79);
  const migrated = JSON.stringify(old);
  assert.equal(JSON.stringify(upgrade(old)), migrated);
  // 189, January, province 19. Reference before/after Yuan Shu's solo drill.
  const drillGame = newGame(0, 4, 1);
  const province = area(drillGame, 19);
  // The observed first player turn was after officer 103 had left this province.
  province.officers = province.officers.filter((u) => u.id !== 103);
  assert.equal(army(province), 160);
  issue(drillGame, 19, 'train', { id: 4 });
  assert.equal(province.officers.length, 7);
  for (const unit of province.officers) {
    assert.equal(unit.training, 23);
    assert.equal(Rules.available(unit), unit.id !== 4);
  }
  const s = initial(),
    r = area(s, 21),
    id = 54;
  assert.equal(levyMax(r), 100);
  const qty = 20,
    allocation = r.officers.map((u) => u.troops + (u.id === id ? qty : 0));
  const snapshot = JSON.stringify(s);
  assert.throws(() => issue(s, 21, 'levy', { id, qty, allocation: [1] }));
  assert.equal(snapshot, JSON.stringify(s));
  issue(s, 21, 'levy', { id, qty, allocation });
  assert.equal(army(r), 230);
  assert.equal(r.state.gold, 800);
  assert.equal(r.state.food, 480);
  assert.equal(actorByID(r, id).training, 3);
  assert.equal(r.state.population, 5980);
  assert.throws(() => issue(s, 21, 'seek', { id }));
  issue(s, 21, 'train', { id: 55, ids: [55, 56] });
  assert.equal(actorByID(r, id).training, 26);
  assert(!Rules.available(actorByID(r, 56)));
  const s2 = initial(),
    a = area(s2, 21),
    to = geo(21).slots.find((n) => n && area(s2, n).faction === 255);
  const total = check(s2);
  transfer(s2, 21, to, [a.officers[0].id], 200, 30);
  assert.equal(capital(s2), to);
  issue(s2, 21, 'supply', { id: 54, dest: to, food: 100, gold: 60 });
  assert.equal(a.state.food, 370);
  assert.equal(total, check(s2));
  async function advance(s) {
    let next = await nextMonth(s);
    while (next.court) {
      arrive(next);
      if (next.court?.phase === 'audience') answerMission(next, 'decline');
      delete next.court;
      next = await nextMonth(next);
    }
    return next;
  }
  let count = 0,
    defense = 0;
  const exercised = new Set();
  for (let sc = 0; sc < 6; sc++) {
    let base = newGame(sc, 0, 1);
    const length = check(base);
    for (const land of base.regions) {
      if (land.faction === 255) continue;
      for (const k of Object.values(divisions).flat()) {
        if (branch(k) === 'intelligence' || k.endsWith('Cmd') || ['war', 'relocate'].includes(k))
          continue;
        const t = copy(base),
          p = area(t, land.no);
        t.player = p.faction;
        let m = {};
        if (k === 'breakPact')
          t.factions[p.faction].pacts |= 1 << t.factions.find((h) => h.id !== p.faction).id;
        const spec = orderSpec(t, p, k, m);
        if (spec.reason) continue;
        m.id = spec.actor?.id;
        for (const field of spec.fields) m[field.key] = field.options[0].value;
        for (const q of spec.limits) m[q.key] = q.max;
        if (['levy', 'organize'].includes(k)) {
          let total = army(p) + (m.qty || 0);
          m.allocation = p.officers.map((u) => {
            let v = Math.min(100, total);
            total -= v;
            return v;
          });
        }
        if (k === 'supply' && !m.gold && !m.food) continue;
        issue(t, p.no, k, m);
        assert.equal(length, check(t));
        count++;
        exercised.add(k);
      }
    }
    for (let i = 0; i < 18 && !outcome(base); i++) {
      base = await advance(base);
      while (base.battle) {
        defense++;
        const saved = copy(base);
        automateWar(base, true);
        automateWar(saved, true);
        assert.equal(JSON.stringify(base), JSON.stringify(saved));
        if (outcome(base)) break;
        base = await advance(base);
      }
      assert.equal(length, check(base));
    }
  }
  assert(defense > 0);
  const duel = initial();
  const attacker = geo(21)
    .slots.map((n) => n && area(duel, n))
    .find((r) => r && r.faction !== 2 && r.faction !== 255 && army(r) > 0);
  duel.pending = [];
  startWar(duel, attacker.no, 21, [attacker.officers.find((u) => u.troops).id], 0, 10);
  assert.equal(duel.battle.playerSide, 1);
  finishWar(duel, 1);
  const resumed = await nextMonth(copy(duel));
  assert.equal(resumed.month, 2);
  assert(!resumed.pending);
  assert.equal(exercised.size, 24);
  console.log(count + ' orders, ' + defense + ' interrupted turns, 6 scenarios');
}
