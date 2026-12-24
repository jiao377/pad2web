// Pad2Web content script v2.2.0
// 在页面里轮询 Gamepad API（Xbox 标准映射），把摇杆/按键翻译成抖音网页版的原生快捷键。
// 抖音 / TikTok 域名走“全键位都给抖音”的离散模式；其他站点保留平滑滚动。
(() => {
  'use strict';

  const VERSION = '2.2.0';

  const CONFIG = {
    deadzone: 0.55,            // 摇杆推动判定阈值
    releaseDeadzone: 0.25,     // 回中判定阈值
    scrollSpeedPxPerSec: 1500, // 普通网页摇杆满推滚动速度
    dPadStepPx: 160,           // 普通网页十字键单步滚动像素
    dPadRepeatDelayMs: 350,
    dPadRepeatIntervalMs: 110,
    discreteHoldRepeat: false, // 抖音模式：按住摇杆是否连续切换（默认关，一推一切）
    discreteRepeatDelayMs: 600,
    discreteRepeatIntervalMs: 420,
    // LB/RB 长按：快进与快退共用同一套倍速参数
    smoothSeek: true,          // true = 长按改倍速/拖进度；false = 连发 ←/→（一跳一跳）
    scrubDelayMs: 300,         // 按住多久（ms）后进入长按模式；短于此视为“点按”，松手时跳 5 秒
    seekRate: 2,               // 长按 LB/RB 的倍速（快进与快退一致）
    scrubFrameMs: 33,          // 快退时多久改一次 currentTime（ms）
    forwardRateBoost: true,    // 快进（RB）用 playbackRate 倍速（顺序解码，最顺）；暂停或设为 false 时走逐帧 seek
    rateMax: 16,               // playbackRate 上限（Chrome 最大 16）
    debug: false,              // true 时在控制台打印拖动过程
    seekHoldDelayMs: 400,      // 仅 smoothSeek=false 时生效：按住多久后开始连发
    seekHoldIntervalMs: 140,   // 仅 smoothSeek=false 时生效：连发间隔
    hudMs: 900,
  };

  const DISCRETE_HOSTS = ['douyin.com', 'tiktok.com', 'iesdouyin.com'];
  const host = location.hostname || '';
  const isDiscrete = DISCRETE_HOSTS.some((h) => host === h || host.endsWith('.' + h));

  // ---------- HUD（Shadow DOM，避免被站点样式污染） ----------
  let hudHost = null;
  let hudEl = null;
  let hudTimer = 0;

  function ensureHud() {
    if (hudHost) return;
    hudHost = document.createElement('div');
    hudHost.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    const root = hudHost.attachShadow({ mode: 'open' });
    hudEl = document.createElement('div');
    hudEl.style.cssText = [
      'position:fixed', 'right:18px', 'bottom:18px', 'padding:8px 14px', 'border-radius:999px',
      'font:500 13px/1.4 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif',
      'color:#fff', 'background:rgba(17,17,20,.82)', 'backdrop-filter:blur(6px)',
      'box-shadow:0 4px 18px rgba(0,0,0,.28)', 'opacity:0', 'transition:opacity .18s ease',
      'max-width:60vw', 'white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis',
    ].join(';');
    root.appendChild(hudEl);
    (document.body || document.documentElement).appendChild(hudHost);
  }

  function hud(text, ms = CONFIG.hudMs) {
    ensureHud();
    hudEl.textContent = text;
    hudEl.style.opacity = '1';
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => { if (hudEl) hudEl.style.opacity = '0'; }, ms);
  }

  // ---------- 按键表（抖音网页版原生快捷键） ----------
  // Z 点赞 / C 收藏 / 空格 暂停 / ↑↓ 切视频 / ←→ 快退快进 / H 播放器全屏
  // Shift+= 音量+ / Shift+- 音量-（部分版本）
  const KEY = {
    space:    { key: ' ',          code: 'Space',      keyCode: 32 },
    z:        { key: 'z',          code: 'KeyZ',       keyCode: 90 },
    c:        { key: 'c',          code: 'KeyC',       keyCode: 67 },
    h:        { key: 'h',          code: 'KeyH',       keyCode: 72 },
    m:        { key: 'm',          code: 'KeyM',       keyCode: 77 },
    f:        { key: 'f',          code: 'KeyF',       keyCode: 70 },
    left:     { key: 'ArrowLeft',  code: 'ArrowLeft',  keyCode: 37 },
    right:    { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    volUp:    { key: '+',          code: 'Equal',      keyCode: 187, shiftKey: true },
    volDown:  { key: '_',          code: 'Minus',      keyCode: 189, shiftKey: true },
  };

  function sendKey(k) {
    const target =
      document.activeElement && document.activeElement !== document.body
        ? document.activeElement
        : document.body || document.documentElement;
    const init = {
      key: k.key, code: k.code, keyCode: k.keyCode, which: k.keyCode,
      shiftKey: !!k.shiftKey,
      bubbles: true, cancelable: true, composed: true, view: window,
    };
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  function isTyping() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return el.isContentEditable;
  }

  // ---------- 普通网页的滚动 ----------
  let scrollEl = null;
  let scrollElAt = 0;

  function getScroller() {
    const now = performance.now();
    if (scrollEl && now - scrollElAt < 1000 && scrollEl.isConnected) return scrollEl;
    const de = document.scrollingElement || document.documentElement;
    if (de && de.scrollHeight > de.clientHeight + 4) {
      scrollEl = de; scrollElAt = now; return scrollEl;
    }
    let best = null;
    let bestArea = 0;
    for (const el of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
      if (el.scrollHeight > el.clientHeight + 40) {
        const oy = getComputedStyle(el).overflowY;
        if (/(auto|scroll|overlay)/.test(oy)) {
          const r = el.getBoundingClientRect();
          const area = r.width * r.height;
          if (area > bestArea) { best = el; bestArea = area; }
        }
      }
    }
    scrollEl = best || de;
    scrollElAt = now;
    return scrollEl;
  }

  function scrollByPx(dy) {
    const el = getScroller();
    if (el === document.scrollingElement || el === document.documentElement) window.scrollBy(0, dy);
    else el.scrollTop += dy;
  }

  // ---------- 动作 ----------
  function flip(dir) {
    if (dir > 0) sendKey({ key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    else sendKey({ key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 });
    hud(dir > 0 ? '下一条' : '上一条', 600);
  }

  function pressButton(n) {
    if (isDiscrete) {
      // 抖音 / TikTok：每个键都对应抖音自己的快捷键（8=Back 9=Menu 10=L3 11=R3 留空不绑定）
      switch (n) {
        case 0:  sendKey(KEY.space);   hud('暂停 / 播放', 600); break;        // A
        case 1:  sendKey(KEY.z);       hud('点赞 / 取消（Z）', 700); break;   // B
        case 2:  sendKey(KEY.c);       hud('收藏 / 取消（C）', 700); break;   // X
        case 3:  sendKey(KEY.h);       hud('全屏（H）', 700); break;          // Y
        // LB / RB（4 / 5）由 updateSeek 统一处理：短按跳 5 秒，长按拖动
        case 6:  sendKey(KEY.volDown); hud('音量 -', 500); break;             // LT
        case 7:  sendKey(KEY.volUp);   hud('音量 +', 500); break;             // RT
        case 12: flip(-1); break;                                             // 十字键上
        case 13: flip(1); break;                                              // 十字键下
        case 14: sendKey(KEY.left);    hud('快退 5 秒', 600); break;          // 十字键左
        case 15: sendKey(KEY.right);   hud('快进 5 秒', 600); break;          // 十字键右
        default: break;
      }
      return;
    }

    // 其他站点：仅保留通用功能
    switch (n) {
      case 0: sendKey(KEY.space); hud('Space', 600); break;
      case 1: history.back();     hud('后退', 600); break;
      case 2: sendKey(KEY.m);     hud('M', 600); break;
      case 3: sendKey(KEY.f);     hud('F', 600); break;
      default: break;
    }
  }

  // ---------- 主循环 ----------
  let prevButtons = [];
  let activePadId = null;
  let stickState = 'idle'; // 'idle' | 'down' | 'up'
  let nextRepeatAt = 0;
  let scrollAcc = 0;
  let dpadState = 0;
  let dpadNextAt = 0;
  let lastTs = 0;
  let hintShown = false;

  function shorten(id) {
    return String(id || '手柄').replace(/\(.*?\)/g, '').trim().slice(0, 32) || '手柄';
  }

  function poll(ts) {
    requestAnimationFrame(poll);

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) { if (p && p.connected) { pad = p; break; } }

    if (!pad) {
      if (activePadId !== null) { activePadId = null; hud('手柄已断开', 1400); }
      if (!hintShown && ts > 1200) {
        hintShown = true;
        hud('按一下手柄按键以接管（页面需在前台）', 3500);
      }
      lastTs = ts;
      return;
    }

    if (activePadId === null) {
      activePadId = pad.id;
      prevButtons = Array.from(pad.buttons, (b) => b.pressed || b.value > 0.5);
      hintShown = true;
      hud('手柄已连接：' + shorten(pad.id) + ' · v' + VERSION, 2200);
    }

    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (isTyping() || !document.hasFocus()) return;

    // 按键 / 扳机边沿检测
    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      const pressed = b.pressed || b.value > 0.5;
      const was = !!prevButtons[i];
      prevButtons[i] = pressed;
      if (pressed && !was) pressButton(i);
    }

    // 左摇杆（标准映射：axes[0]=左右，axes[1]=上下，+1=下/右）
    const x = pad.axes[0] || 0;
    const y = pad.axes[1] || 0;

    if (isDiscrete) {
      // LB / RB：短按跳 5 秒，按住则平滑拖动进度
      updateSeek(pad, 4, ts, dt);
      updateSeek(pad, 5, ts, dt);

      // 摇杆方向：右 / 下 → 下一条，左 / 上 → 上一条；斜推时取推动量更大的那根轴
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      let dir = 0;
      if (ax > ay) {
        if (ax > CONFIG.deadzone) dir = x > 0 ? 1 : -1;
      } else if (ay > CONFIG.deadzone) {
        dir = y > 0 ? 1 : -1;
      }
      if (dir === 0) {
        if (Math.max(ax, ay) < CONFIG.releaseDeadzone) stickState = 'idle';
        return;
      }
      const s = dir > 0 ? 'down' : 'up';
      if (stickState !== s) {
        stickState = s;
        flip(dir);
        nextRepeatAt = ts + CONFIG.discreteRepeatDelayMs;
      } else if (CONFIG.discreteHoldRepeat && ts >= nextRepeatAt) {
        flip(dir);
        nextRepeatAt = ts + CONFIG.discreteRepeatIntervalMs;
      }
      return;
    }

    // 普通网页：按推动量成比例平滑滚动
    const tilt = Math.abs(y) > CONFIG.releaseDeadzone ? y : 0;
    if (tilt !== 0) {
      scrollAcc += tilt * CONFIG.scrollSpeedPxPerSec * dt;
      if (Math.abs(scrollAcc) >= 1) {
        const dy = Math.trunc(scrollAcc);
        scrollAcc -= dy;
        scrollByPx(dy);
      }
    } else {
      scrollAcc = 0;
    }

    // 普通网页：十字键按住连续滚动
    const dpad = pad.buttons[12] && pad.buttons[12].pressed ? -1
      : pad.buttons[13] && pad.buttons[13].pressed ? 1 : 0;
    if (dpad !== 0) {
      if (dpadState !== dpad) {
        dpadState = dpad;
        dpadNextAt = ts + CONFIG.dPadRepeatDelayMs;
        scrollByPx(dpad * CONFIG.dPadStepPx);
      } else if (ts >= dpadNextAt) {
        dpadNextAt = ts + CONFIG.dPadRepeatIntervalMs;
        scrollByPx(dpad * CONFIG.dPadStepPx);
      }
    } else {
      dpadState = 0;
    }
  }

  // ---------- LB / RB：短按跳 5 秒，长按平滑拖动进度 ----------
  // 抖音的 ←/→ 一次就是硬跳 5 秒，连发只能得到“连着点箭头”的效果；
  // 想要顺滑就绕开按键，直接逐帧改当前视频的 currentTime。
  const seek = {
    4: { down: false, pressedAt: 0, scrubbing: false, acted: false, lastKeyAt: 0, lastApplyAt: 0, video: null,
         boosted: false, savedRate: 1 },
    5: { down: false, pressedAt: 0, scrubbing: false, acted: false, lastKeyAt: 0, lastApplyAt: 0, video: null,
         boosted: false, savedRate: 1 },
  };

  // 收集页面里所有 video：包含 open shadow DOM 与同源 iframe（抖音播放器不一定在最外层文档里）
  function collectVideos() {
    const out = [];
    const seen = new Set();
    const visit = (root, depth) => {
      let list;
      try { list = root.querySelectorAll('video'); } catch (e) { list = []; }
      for (const v of list) {
        if (!seen.has(v)) { seen.add(v); out.push(v); }
      }
      if (depth >= 3) return;
      let all;
      try { all = root.querySelectorAll('*'); } catch (e) { return; }
      for (const el of all) {
        if (el.shadowRoot) visit(el.shadowRoot, depth + 1);
        if (el.tagName === 'IFRAME') {
          let doc = null;
          try { doc = el.contentDocument; } catch (e) { doc = null; }
          if (doc) visit(doc, depth + 1);
        }
      }
    };
    visit(document, 0);
    return out;
  }

  // 选“当前正在看的那条视频”：视口内可见面积大、靠近视口中心、正在播放的优先；
  // 全都不满足时也兜底挑一个，不再依赖 duration 是否为有限值。
  function pickVideo(prev) {
    if (prev && prev.isConnected) {
      const r = prev.getBoundingClientRect();
      if (r.width >= 80 && r.height >= 80) return prev;
    }
    const vids = collectVideos();
    if (!vids.length) return null;
    const vw = innerWidth;
    const vh = innerHeight;
    let best = null;
    let bestScore = -1;
    for (const v of vids) {
      const r = v.getBoundingClientRect();
      const w = Math.max(0, Math.min(r.width, vw));
      const h = Math.max(0, Math.min(r.height, vh));
      let score = w * h;
      if (score <= 0) score = 1; // 不可见时的最低分兜底
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const near = 1 - Math.min(1, Math.abs(cx - vw / 2) / vw + Math.abs(cy - vh / 2) / vh);
      score *= 0.5 + near;
      if (!v.paused) score *= 2;
      if (v.readyState >= 1) score *= 1.2;
      if (score > bestScore) { best = v; bestScore = score; }
    }
    return best;
  }

  // 拖动范围：duration 拿不到时退回 seekable，再拿不到就不封顶
  function videoBounds(v) {
    let hi = Infinity;
    if (isFinite(v.duration) && v.duration > 0) {
      hi = v.duration - 0.05;
    } else {
      try {
        if (v.seekable && v.seekable.length) hi = v.seekable.end(v.seekable.length - 1) - 0.05;
      } catch (e) { /* ignore */ }
    }
    const lo = 0.03;
    return { lo, hi: Math.max(lo, hi) };
  }

  function seekJump(idx) {
    sendKey(idx === 4 ? KEY.left : KEY.right);
    hud(idx === 4 ? '快退 5 秒' : '快进 5 秒', 600);
  }

  function updateSeek(pad, idx, ts, dt) {
    const st = seek[idx];
    const dir = idx === 4 ? -1 : 1;
    const b = pad.buttons[idx];
    const down = !!(b && (b.pressed || b.value > 0.5));

    // 按下：先不动作，等看清是点按还是长按
    if (down && !st.down) {
      st.down = true;
      st.pressedAt = ts;
      st.scrubbing = false;
      st.acted = false;
      st.lastKeyAt = ts;
      st.lastApplyAt = 0;
      st.video = null;
      st.boosted = false;
      return;
    }

    if (down) { // 按住中
      const held = ts - st.pressedAt;

      if (!CONFIG.smoothSeek) { // 旧行为：连发 ←/→
        if (held >= CONFIG.seekHoldDelayMs && ts - st.lastKeyAt >= CONFIG.seekHoldIntervalMs) {
          st.lastKeyAt = ts;
          sendKey(idx === 4 ? KEY.left : KEY.right);
          if (!st.acted) {
            st.acted = true;
            hud(idx === 4 ? '快退中（连续）' : '快进中（连续）', 500);
          }
        }
        return;
      }

      if (!st.scrubbing && held >= CONFIG.scrubDelayMs) {
        st.scrubbing = true;
        st.acted = true;
        st.lastApplyAt = 0;
        st.video = pickVideo(null);
        if (st.video) {
          const r = Math.min(CONFIG.rateMax, Math.max(1, CONFIG.seekRate));
          const boost = CONFIG.forwardRateBoost && idx === 5 && !st.video.paused;
          hud(idx === 4
            ? '快退中（' + r + '×）'
            : (boost ? '快进中（' + r + '×）' : '快进中（逐帧 ' + r + '×）'), 600);
          console.info(
            '[Pad2Web] scrub start:', idx === 4 ? 'rewind' : 'forward',
            '| videos in page =', collectVideos().length,
            '| picked:', st.video.tagName, 'dur=', st.video.duration,
            'readyState=', st.video.readyState, 'paused=', st.video.paused,
            'rect=', st.video.getBoundingClientRect().toJSON()
          );
        } else {
          // 整个页面（含 shadow DOM / 同源 iframe）都没有 video —— 直播，或播放器不给摸
          hud('没找到 video，退回按键快进', 900);
          console.warn('[Pad2Web] no <video> found anywhere, falling back to key repeat');
        }
      }
      if (!st.scrubbing) return;

      if (!st.video || !st.video.isConnected) st.video = pickVideo(st.video);
      if (!st.video) {
        if (ts - st.lastKeyAt >= CONFIG.seekHoldIntervalMs) {
          st.lastKeyAt = ts;
          sendKey(idx === 4 ? KEY.left : KEY.right);
        }
        return;
      }

      const v = st.video;
      const rate = Math.min(CONFIG.rateMax, Math.max(1, CONFIG.seekRate));

      // 快进（RB）：把 playbackRate 拉到 seekRate —— 视频按顺序解码播放，画面连续，不触发 seek
      // 不动 muted：保持原声（Chrome 默认 preservesPitch，2× 只是变快不变调）
      if (CONFIG.forwardRateBoost && dir > 0 && !v.paused) {
        if (!st.boosted) {
          st.boosted = true;
          st.savedRate = v.playbackRate;
        }
        if (v.playbackRate !== rate) {
          try {
            v.preservesPitch = true;
            v.playbackRate = rate;
          } catch (e) { st.boosted = false; }
        }
        if (CONFIG.debug && ts - st.lastApplyAt >= 500) {
          st.lastApplyAt = ts;
          console.debug('[Pad2Web] rate:', v.playbackRate, 't=', v.currentTime.toFixed(2), 'muted=', v.muted);
        }
        return;
      }

      // 快退（LB），或快进但视频本身处于暂停：Chrome 不支持负 playbackRate，倒放只能靠 seek。
      // 不停播，直接在播放中每 scrubFrameMs 把 currentTime 往回推 rate × dt；快进在暂停态亦然。
      if (ts - st.lastApplyAt < CONFIG.scrubFrameMs) return;
      st.lastApplyAt = ts;
      const step = Math.max(dt, CONFIG.scrubFrameMs / 1000) * rate * dir;
      const { lo, hi } = videoBounds(v);
      const from = v.currentTime;
      v.currentTime = Math.min(hi, Math.max(lo, from + step));
      if (CONFIG.debug) {
        console.debug('[Pad2Web] seek t:', from.toFixed(2), '->', v.currentTime.toFixed(2), 'dur=', v.duration);
      }
      return;
    }

    // 松手
    if (st.down) {
      if (!st.acted) seekJump(idx); // 短按：跳 5 秒
      endScrub(st);
      st.down = false;
      st.scrubbing = false;
      st.acted = false;
    }
  }

  // 结束长按：恢复原来的播放倍速（muted / 播放状态全程未动）
  function endScrub(st) {
    const v = st.video;
    if (v && st.boosted) {
      try { v.playbackRate = st.savedRate || 1; } catch (e) { /* ignore */ }
    }
    st.boosted = false;
    st.video = null;
  }

  console.info('[Pad2Web] v' + VERSION + ' loaded on', location.hostname, isDiscrete ? '(抖音模式)' : '(滚动模式)');
  requestAnimationFrame(poll);
})();
