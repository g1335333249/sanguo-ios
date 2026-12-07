'use strict';

// One audience is committed before any response. Reloading reopens the same audience.
function missionFor(s, region) {
  const sender = s.factions[region.faction];
  const envoy = region.officers
    .filter((u) => u.id !== sender.ruler && Rules.available(u))
    .sort((a, b) => b.charm - a.charm)[0];
  if (!envoy) return null;
  const neighbors = [
    ...new Set(
      sender.order
        .flatMap((n) => geo(n).slots)
        .filter(Boolean)
        .map((n) => area(s, n).faction),
    ),
  ].filter((id) => id !== 255 && id !== sender.id && s.factions[id].order.length);
  if (!neighbors.length) return null;
  const rng = Rules.random(s.seed);
  const roll = (n) => {
    const result = rng.draw(n);
    s.seed = rng.seed;
    return result;
  };
  if (roll(100) >= 35) return null;
  const recipient = s.factions[neighbors[roll(neighbors.length)]];
  const alliedNow = allied(sender, recipient);
  let kind = 'ally';
  if (alliedNow) {
    kind = sender.marriage === 255 && recipient.marriage === 255 && roll(3) === 0 ? 'wed' : 'present';
  } else if (recipient.relations[sender.id] >= 65 && roll(2) === 0) kind = 'present';
  const gold = kind === 'present' ? Math.min(region.state.gold, 30 + roll(101)) : 0;
  if (kind === 'present' && !gold) return null;
  envoy.flags |= 1;
  return {
    kind,
    sender: sender.id,
    recipient: recipient.id,
    from: region.no,
    to: recipient.order[0],
    envoy: envoy.id,
    gold,
    phase: 'ride',
  };
}

function announceFaction(s, region) {
  const mission = missionFor(s, region);
  const from = s.lastProvince || capital(s);
  s.lastProvince = region.no;
  s.court = mission || { kind: 'turn', sender: region.faction, from, to: region.no, phase: 'ride' };
}
function answerMission(s, reply) {
  const visit = s.court;
  if (
    !visit ||
    visit.kind === 'turn' ||
    visit.phase !== 'audience' ||
    !['accept', 'decline', 'detain'].includes(reply)
  )
    throw Error('invalid audience');
  const sender = s.factions[visit.sender],
    recipient = s.factions[visit.recipient];
  const home = area(s, visit.from),
    host = area(s, visit.to),
    envoy = actorByID(home, visit.envoy);
  if (reply === 'accept') {
    if (visit.kind === 'surrender') {
      for (const no of recipient.order) changeAllegiance(area(s,no), sender.id);
      reconcile(s);
    } else if (visit.kind === 'present') {
      const value = Math.min(visit.gold, home.state.gold, 30000 - host.state.gold);
      home.state.gold -= value;
      host.state.gold += value;
      visit.gold = value;
      hostility(sender, recipient, -Math.max(1, floor(value / 10)));
    } else {
      sender.pacts |= 1 << recipient.id;
      recipient.pacts |= 1 << sender.id;
      if (visit.kind === 'wed') {
        sender.marriage = recipient.id;
        recipient.marriage = sender.id;
      }
      hostility(sender, recipient, -25);
    }
  } else if (reply === 'detain') {
    if (s.humans && visit.envoy === sender.ruler) throw Error('ruler');
    endPact(sender, recipient);
    hostility(sender, recipient, 35);
    recipient.credit = bounded(recipient.credit - 8);
    if (envoy && home.officers.length > 1) {
      home.officers.splice(home.officers.indexOf(envoy), 1);
      (host.captives ||= []).push({ officer: envoy, owner: sender.id });
      reconcile(s);
    }
  } else hostility(sender, recipient, 4);
  visit.reply = reply;
  visit.phase = 'result';
  record(s, 'embassy', { ...visit, no: visit.from, owner: sender.id, leader: sender.ruler });
}
function releaseEnvoy(s, no, id) {
  const host = area(s, no),
    index = host.captives?.findIndex((c) => c.officer.id === id) ?? -1;
  if (host.faction !== s.player || index < 0) throw Error('invalid captive');
  const captive = host.captives.splice(index, 1)[0],
    faction = s.factions[captive.owner];
  if (faction.order.length) {
    area(s, faction.order[0]).officers.push(captive.officer);
    hostility(faction, s.factions[s.player], -8);
  } else leaveService(host, captive.officer);
}
function arrive(s) {
  const visit = s.court;
  if (!visit || visit.phase !== 'ride') throw Error('invalid arrival');
  if (visit.kind === 'turn') {
    delete s.court;
    return;
  }
  visit.phase = 'audience';
  if (!(s.humans || [s.player]).includes(visit.recipient)) {
    const sender = s.factions[visit.sender],
      recipient = s.factions[visit.recipient];
    const rng = Rules.random(s.seed),
      score = 60 + floor(sender.credit / 3) - floor(recipient.relations[sender.id] / 2);
    const response = visit.kind === 'present' || rng.draw(100) < score ? 'accept' : 'decline';
    s.seed = rng.seed;
    answerMission(s, response);
  }
}
