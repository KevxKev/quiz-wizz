// A stand-in for YouTube's player, for tests: YouTube sends no video to automated browsers.
// `window.__stumbles`: this many times it answers with YouTube's error 5 instead of playing.
// `window.__refuses`: the videos it refuses for good (error 150), as YouTube does with blocked ones.
export const STAND_IN_API = `window.YT = { Player: function (el, config) {
  const box = document.createElement("div"), me = { muted: false, volume: 100, state: -1, time: 0, plays: 0, number: (window.__made = (window.__made ?? 0) + 1) };
  // window.__video: the player on stage, not one that runs ahead unseen.
  const all = (window.__players ??= []);
  if (!all.length && !("__video" in window)) Object.defineProperty(window, "__video", { get: () => window.__players.findLast((p) => !p.box.closest("[data-standby]"))?.me });
  all.push({ me, box });
  box.style.cssText = "height:100%;background:linear-gradient(120deg,#123c5c,#c2577a 45%,#f0b25a 70%,#2d1b58)";
  el.replaceWith(box);
  let clock = 0;
  const to = (state) => { me.state = state; config.events.onStateChange({ data: state, target: api }); };
  const stop = () => { clearInterval(clock); };
  const refused = () => (window.__refuses ?? []).includes(config.videoId) && (setTimeout(() => config.events.onError({ data: 150, target: api }), 150), true);
  const play = (at) => { stop(); if (refused()) return; if (window.__stumbles > 0) { window.__stumbles -= 1; setTimeout(() => config.events.onError({ data: 5, target: api }), 150); return; } me.time = at; me.plays += 1; to(3); setTimeout(() => { to(1); clock = setInterval(() => { me.time += 0.1; }, 100); }, 300); };
  const api = {
    cueVideoById: (o) => { stop(); me.time = o.startSeconds; to(5); }, loadVideoById: (o) => play(o.startSeconds),
    seekTo: (t) => { me.time = t; }, playVideo: () => { if (me.state !== 1 && me.state !== 3) play(me.time); }, stopVideo: () => { stop(); to(5); },
    mute: () => { me.muted = true; }, unMute: () => { me.muted = false; }, setVolume: (v) => { me.volume = v; }, getCurrentTime: () => me.time,
    getDuration: () => 0,
    destroy: () => { stop(); box.remove(); },
  };
  me.finish = () => { stop(); to(0); };
  setTimeout(() => { config.events.onReady({ data: 0, target: api }); refused(); }, 200); // YouTube refuses as soon as the player stands
  return api;
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;
