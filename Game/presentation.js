'use strict';
const sound = (() => {
  const players = new Map(),
    effects = new Map();
  let active = '',
    started = !!(window.webkit?.messageHandlers?.strategy || window.HegemonyRoom),
    background = false,
    muted = false;
  try {
    muted = (window.initialStore?.muted ?? localStorage.getItem('bw1.muted')) === '1';
  } catch {}
  function audio(name, music) {
    const bank = music ? players : effects;
    if (!bank.has(name)) {
      const filename = name + (music ? '.m4a' : '.wav');
      const a = new Audio(window.packedAudio?.[filename] || 'Audio/' + filename);
      a.loop = music;
      a.volume = music ? 0.63 : 0.8;
      bank.set(name, a);
    }
    return bank.get(name);
  }
  function play() {
    if (started && !muted && !background && !document.hidden && active) {
      const a = audio(active, true);
      if (a.paused) a.play().catch(() => {});
    }
  }
  let rider = null;
  function syncHooves() {
    if (!rider?.isConnected || !started || muted || background || document.hidden) return;
    const run = rider.getAnimations().find((animation) => animation.animationName === 'dispatchRide');
    if (!run || !['pending', 'running'].includes(run.playState)) return;
    const a = audio('hooves', false);
    if (a.paused) {
      a.loop = true;
      a.currentTime = a.duration > 0 ? (Number(run.currentTime) / 1000) % a.duration : 0;
      a.play().catch(() => {});
    }
  }
  function endRide() {
    rider = null;
    effects.get('hooves')?.pause();
  }
  function startRide(horse) {
    if (!horse || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    rider = horse;
    const finish = (e) => {
      if (rider === horse && e.animationName === 'dispatchRide') endRide();
    };
    horse.addEventListener('animationend', finish);
    horse.addEventListener('animationcancel', finish);
    syncHooves();
  }
  function scene(name) {
    if (active !== name) {
      players.get(active)?.pause();
      active = name;
    }
    play();
  }
  function toggle() {
    muted = !muted;
    write('muted', muted ? '1' : '0');
    if (muted) {
      for (const a of [...players.values(), ...effects.values()]) a.pause();
    } else {
      play();
      syncHooves();
    }
  }
  function touch() {
    started = true;
    play();
    syncHooves();
  }
  document.addEventListener('pointerup', touch, true);
  document.addEventListener('keydown', touch, true);
  function syncVisibility() {
    if (background || document.hidden) {
      for (const a of [...players.values(), ...effects.values()]) a.pause();
    } else {
      play();
      syncHooves();
    }
  }
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('gamepaused', () => { background = true; syncVisibility(); });
  window.addEventListener('gameresumed', () => { background = false; syncVisibility(); });
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('[data-action]');
      if (!b || b.disabled || !started || muted || b.dataset.action === 'sound') return;
      const key = b.dataset.action.split(':')[0];
      const a = audio(
        ['close', 'decline', 'retreat'].includes(key)
          ? 'cancel'
          : ['unit', 'group', 'style', 'in', 'out', 'tile'].includes(key)
            ? 'cursor'
            : 'confirm',
        false,
      );
      a.currentTime = 0;
      a.play().catch(() => {});
    },
    true,
  );
  return { scene, toggle, startRide, endRide, muted: () => muted };
})();
let fastCourt = false,
  courtTimer = 0,
  sceneGeneration = 0;
function courtStatus(v) {
  const sender = person(game.factions[v.sender].ruler);
  if (v.kind === 'turn') return tr('rulerTurn', { sender, land: place(v.to) });
  const receiver = person(game.factions[v.recipient].ruler);
  const args = {
    sender,
    receiver,
    envoy: person(v.envoy),
    gold: v.gold,
    kind: tr(v.kind),
    land: place(v.to),
  };
  if (v.reply) return tr('reportVisit', { ...args, reply: tr('reply_' + v.reply) });
  return tr(v.phase === 'audience' ? 'proposal_' + v.kind : 'riderVisit', args);
}
function courtBox() {
  const v = game.court,
    hearing = v.phase === 'audience',
    result = v.phase === 'result';
  const speech = hearing
    ? '<div class="audienceCourt"><img class="courtEnvoy" src="' +
      art('envoy.png') +
      '" alt=""><div class="scroll"><small>' +
      place(v.from) +
      '　' +
      person(game.factions[v.sender].ruler) +
      '</small><h2>' +
      portrait({ id: v.envoy }, 'envoyFace') +
      person(v.envoy) +
      '</h2><p>' +
      courtStatus(v) +
      '</p></div></div>'
    : '';
  const actions = hearing
    ? ['accept', 'detain', 'decline']
        .map((k) => btn('answer:' + k, tr('reply_' + k), k === 'accept' ? 'primary' : 'minor',
          k === 'detain' && game.humans && v.envoy === game.factions[v.sender].ruler))
        .join('')
    : btn('fastCourt', tr('skipVisits'), 'minor') +
      btn('nextVisit', tr(result ? 'done' : 'nextVisit'), 'primary');
  return (
    '<section class="courtOverlay" role="dialog" aria-modal="true">' +
    (hearing ? speech : !result ? '<div class="courier"><i class="riderSprite"></i></div>' : '') +
    '<footer class="courtRibbon"><div><small>' +
    date(game) +
    '　' +
    tr(hearing ? 'audience' : result ? 'envoyResult' : 'monthRoad') +
    '</small><strong>' +
    (hearing ? tr('replyPrompt') : courtStatus(v)) +
    '</strong></div><nav>' +
    languageButton() +
    actions +
    '</nav></footer></section>'
  );
}
async function stepCourt(action, option) {
  if (!game.court) return;
  const next = copy(game),
    visit = next.court;
  if (action === 'answer') {
    if (visit.recipient !== next.player || visit.phase !== 'audience') return;
    answerMission(next, option);
  } else {
    if (visit.phase === 'audience') return;
    if (action === 'fastCourt') fastCourt = true;
    if (visit.phase === 'ride') arrive(next);
    else delete next.court;
  }
  if (!next.court && next.pending) {
    openModal('busy');
    const advanced = await nextMonth(next);
    commit(advanced, false);
    if (!modal) openModal('logs', { filter: 0 });
  } else commit(next, false);
}
function frameVisit() {
  const v = game.court,
    horse = document.querySelector('.courier');
  if (!v || !horse) return;
  document.documentElement.style.setProperty('--riders', 'url("' + art('courier-gallop.png') + '")');
  atlas.focus(v.to, 1);
  const box = el('atlas').getBoundingClientRect(),
    from = atlas.project(v.from),
    to = atlas.project(v.to);
  const xy = (q) => [box.left + q[0], box.top + q[1]];
  const [x, y] = xy(from),
    [endX, endY] = xy(to);
  const startX = Math.abs(x - endX) + Math.abs(y - endY) < 4 ? endX - 45 : x;
  horse.style.setProperty('--sx', startX + 'px');
  horse.style.setProperty('--sy', y + 'px');
  horse.style.setProperty('--ex', endX + 'px');
  horse.style.setProperty('--ey', endY + 'px');
  horse.style.setProperty('--face', endX < startX ? -1 : 1);
}
function mountScene() {
  const generation = ++sceneGeneration;
  if (modal?.type === 'court') {
    frameVisit();
    requestAnimationFrame(() => {
      if (generation === sceneGeneration) frameVisit();
    });
    const visit = game.court;
    if (visit.phase === 'ride' && !fastCourt) sound.startRide(document.querySelector('.courier'));
    if (!net.room?.game && visit.phase !== 'audience')
      courtTimer = setTimeout(
        () => {
          if (
            !locked &&
            modal?.type === 'court' &&
            game.court === visit &&
            generation === sceneGeneration
          )
            dispatch('nextVisit');
        },
        fastCourt ? 100 : visit.phase === 'ride' ? 1500 : 1900,
      );
  }
  if (modal?.type === 'battle') mountField();
  else if (!game.battle) fieldCamera.view = null;
}
window.addEventListener('resize', () => {
  if (document.querySelector('.courier')) requestAnimationFrame(frameVisit);
});
