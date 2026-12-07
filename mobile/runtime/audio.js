(() => {
  if (window.gameAudio) return;
  const key = storageKey('audio.v1');
  const defaults = { musicEnabled: true, effectsEnabled: true, musicVolume: 25, effectsVolume: 42 };
  const settings = { ...defaults };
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
  toggle.onclick = () => { if (!panel.open) panel.showModal(); toggle.setAttribute('aria-expanded','true'); };
  panel.addEventListener('close', () => toggle.setAttribute('aria-expanded','false'));
  for (const id of ['audio-close','audio-done']) document.getElementById(id).onclick = () => panel.close();
  let pressedBackdrop = false;
  panel.addEventListener('pointerdown', event => { pressedBackdrop = event.target === panel && outsidePanel(event); });
  panel.addEventListener('click', event => { if (pressedBackdrop && event.target === panel && outsidePanel(event)) panel.close(); });
  function outsidePanel(event) {
    const rect = panel.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  }
  const refreshControls = [];
  function saveAudio() {
    syncVolume();
    updateMusic();
    if (!settings.effectsEnabled || !settings.effectsVolume) activeEffect?.pause();
    try { localStorage.setItem(key,JSON.stringify(settings)); } catch { /* Keep in-memory preferences. */ }
  }
  for (const channel of ['music','effects']) {
    const enabled = document.getElementById(channel + '-enabled');
    const volume = document.getElementById(channel + '-volume');
    const output = panel.querySelector('output[for="' + volume.id + '"]');
    function render() {
      enabled.checked = settings[channel+'Enabled'];
      volume.value = settings[channel+'Volume'];
      volume.disabled = !enabled.checked;
      output.value = volume.value + '%';
    }
    refreshControls.push(render);
    function update() {
      settings[channel+'Enabled'] = enabled.checked;
      settings[channel+'Volume'] = volume.valueAsNumber;
      render();
      saveAudio();
    }
    enabled.onchange = update;
    volume.oninput = update;
    render();
  }
  const textSettings = document.getElementById('text-settings');
  if (textSettings) {
    const options = [...textSettings.querySelectorAll('input')];
    const textSizeKey = storageKey('textSize');
    function setTextSize(value, persist = true) {
      const size = options.some(option => option.value === value) ? value : '100';
      const root = document.documentElement;
      root.dataset.textSize = size;
      root.style.setProperty('--text-size', size + '%');
      root.style.setProperty('--type-scale', Number(size) / 100);
      for (const option of options) option.checked = option.value === size;
      if (persist) {
        try { localStorage.setItem(textSizeKey, size); } catch { /* Keep the current size. */ }
      }
    }
    let savedSize;
    try { savedSize = localStorage.getItem(textSizeKey); } catch { /* Use the default. */ }
    setTextSize(savedSize, false);
    textSettings.addEventListener('change', event => setTextSize(event.target.value));
    document.getElementById('audio-default').addEventListener('click', () => setTextSize('100'));
    for (const button of document.querySelectorAll('[data-open-text-settings]')) {
      button.addEventListener('click', () => {
        toggle.click();
        textSettings.querySelector(':checked')?.focus({ preventScroll: true });
      });
    }
  }

  document.getElementById('audio-default').onclick = () => {
    Object.assign(settings,defaults);
    refreshControls.forEach(render => render());
    saveAudio();
  };
})();
