(() => {
  if (window.gameAudio) return;
  const key = 'doubleLoss.audio.v1';
  const settings = { musicEnabled: true, effectsEnabled: true, musicVolume: 25, effectsVolume: 42 };
  try {
    const saved = JSON.parse(localStorage.getItem(key)) || {};
    for (const [name, fallback] of Object.entries(settings)) {
      const value = saved[name];
      if (typeof value === 'boolean' && typeof fallback === 'boolean') settings[name] = value;
      if (typeof fallback === 'number' && Number.isInteger(value) && value >= 0 && value <= 100) settings[name] = value;
    }
  } catch { /* Use defaults if storage is unavailable. */ }

  function player(file) {
    const audio = new Audio();
    audio.preload = 'none';
    audio.src = 'assets/audio/' + file;
    return audio;
  }
  const music = player('bgm/Meadow Thoughts.ogg');
  const click = player('sfx/click2.ogg');
  const coin = player('sfx/coin_drop.ogg');
  music.loop = true;
  let unlocked = false;
  let starting = false;
  let activeEffect;
  let effectGain = 1;
  let lastEffect = -Infinity;
  let fade = 1;
  let frame;

  function syncVolume() {
    music.volume = settings.musicVolume / 100 * fade;
    if (activeEffect) activeEffect.volume = settings.effectsVolume / 100 * effectGain;
  }
  function updateMusic() {
    if (!settings.musicEnabled || !settings.musicVolume) {
      cancelAnimationFrame(frame);
      music.pause();
      return;
    }
    if (!unlocked || starting || !music.paused || music.error) return;
    starting = true;
    fade = 0;
    syncVolume();
    music.play().then(() => {
      const start = performance.now();
      function step(now) {
        if (music.paused) return;
        fade = Math.min(1, Math.max(0, (now - start) / 700));
        syncVolume();
        if (fade < 1) frame = requestAnimationFrame(step);
      }
      frame = requestAnimationFrame(step);
    }).catch(() => { /* A later gesture can retry if autoplay was blocked. */ })
      .finally(() => { starting = false; });
  }
  function effect(audio, rate, gain) {
    const now = performance.now();
    if (!unlocked || !settings.effectsEnabled || !settings.effectsVolume || audio.error || now - lastEffect < 85) return;
    lastEffect = now;
    activeEffect?.pause();
    activeEffect = audio;
    effectGain = gain;
    syncVolume();
    audio.currentTime = 0;
    audio.playbackRate = rate;
    audio.play().catch(() => { /* Gameplay continues when a sound cannot play. */ });
  }
  window.gameAudio = {
    coin(kind) {
      effect(coin, kind === 'deduction' ? 0.9 : kind === 'share' ? 1.1 : 1, kind === 'deposit' ? 0.8 : 0.65);
    }
  };

  function unlock(event) {
    if (!event.isTrusted) return;
    unlocked = true;
    updateMusic();
  }
  for (const type of ['pointerup', 'keydown', 'click']) document.addEventListener(type, unlock, true);
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    // Give coin sounds the foreground on decisions that move coins.
    if (button.dataset.action === 'confirm' || button.dataset.action === 'settle') return;
    effect(click, 1, 0.55);
  }, true);

  const toggle = document.getElementById('audio-toggle');
  const panel = document.getElementById('audio-settings');
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  };
  for (const channel of ['music', 'effects']) {
    const enabled = document.getElementById(channel + '-enabled');
    const volume = document.getElementById(channel + '-volume');
    const output = panel.querySelector('output[for="' + volume.id + '"]');
    enabled.checked = settings[channel + 'Enabled'];
    volume.value = settings[channel + 'Volume'];
    output.value = volume.value + '%';
    function update() {
      settings[channel + 'Enabled'] = enabled.checked;
      settings[channel + 'Volume'] = volume.valueAsNumber;
      output.value = volume.value + '%';
      syncVolume();
      updateMusic();
      if (!settings.effectsEnabled || !settings.effectsVolume) activeEffect?.pause();
      try { localStorage.setItem(key, JSON.stringify(settings)); } catch { /* Keep the in-memory preference. */ }
    }
    enabled.onchange = update;
    volume.oninput = update;
  }
})();
