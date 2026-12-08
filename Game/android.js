'use strict';
// Only the packaged Android entry point has this origin-bound WebView message port.
const androidRoom = (() => {
  const port = window.HegemonyRoom;
  if (!port) return null;
  const pending = new Map();
  let serial = 0;
  port.onmessage = (event) => {
    const response = JSON.parse(event.data), entry = pending.get(response.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(response.id);
    if (response.error) entry.reject(new Error('connectFailed'));
    else entry.resolve(response);
  };
  return {
    postMessage(request) {
      const id = ++serial;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('connectFailed'));
        }, 25000);
        pending.set(id, { resolve, reject, timer });
        port.postMessage(JSON.stringify({ ...request, id }));
      });
    },
  };
})();

function gameBack() {
  if (locked) return true;
  if (net.screen === 'title') return false;
  if (net.screen) dispatch('net-back');
  else if (modal && (game.battle || game.court || game.pending || outcome(game))) dispatch('net-title');
  else if (modal) dispatch('close');
  else dispatch('menu');
  return true;
}
