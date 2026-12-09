/* ¡Vamos! 西语消消乐 · 纯静态网页版游戏逻辑（教育版）
 * ============================================================
 *  - 渲染：Canvas 2D，逻辑坐标固定 1100×790，CSS 等比缩放。
 *  - 动画：requestAnimationFrame + 时间戳驱动，禁止 setTimeout 做帧动画。
 *  - 数据：words.js（课程词库）/ themes_data.js（文化主题词库）/ gameplay_data.js（词性+搭配+文化卡）。
 *  - 音效：Web Audio API 合成；TTS 用浏览器 speechSynthesis；两者不可用均静默降级。
 *  - 存储：localStorage 两个 key（错词本 / 文化卡），读写全部 try-catch。
 * 面向课程作业，中文注释、可读性优先。
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------
  // 1. 常量：与 game.py 第 0 节逐项对应
  // ---------------------------------------------------------------
  var W = 1100, H = 790;                                  // 窗口尺寸
  var TRACK_X = 46, TRACK_W = W - 92, TRACK_Y = 126,      // 顶部学习跑道
      TRACK_H = 8, TRACK_MARGIN = 66;
  var COLS = 8, ROWS = 4;                                 // 8 列 × 4 行 = 32 张牌
  var CARD_W = 112, CARD_H = 104, GAP_X = 16, GAP_Y = 14; // 卡片尺寸与间距
  var BOARD_X = Math.floor((W - (COLS * CARD_W + (COLS - 1) * GAP_X)) / 2); // 46
  var BOARD_Y = 168, CARD_RADIUS = 13, BOTTOM_Y = 648;
  var MATCH_DURATION = 420;   // 消除动画：淡出 + 轻微放大
  var WRONG_DURATION = 380;   // 失败抖动
  var FREEZE_DURATION = 420;  // 失败后冻结，防止连续误点
  var DEFINE_DURATION = 2600; // 释义卡片停留时间
  var JUMP_DURATION = 560;    // 小人一次跳跃约 560ms
  var PAIRS_TOTAL = 16;       // 每局 16 对

  // ---- 教育版新增常量 ----
  var ROUND_SECONDS = 90;                            // 单局倒计时 90 秒
  var TIMER_X = 46, TIMER_Y = 138, TIMER_W = 1008, TIMER_H = 5; // 倒计时条
  var PANEL_X = 46, PANEL_W = 600, PANEL_RIGHT = PANEL_X + PANEL_W; // 释义面板 740→600
  var SPEAKER_S = 24, SPEAKER_X = 610, SPEAKER_Y_OFF = 8;           // 🔈 喇叭按钮
  var ITEM_Y = 691, ITEM_BOMB_X = 678, ITEM_RAINBOW_X = 732, ITEM_R = 22; // 道具 token
  var COLLOC_W = 380, COLLOC_H = 84, COLLOC_CX = 550, COLLOC_CY = 286;
  var COLLOC_IN = 160, COLLOC_HOLD = 1500, COLLOC_OUT = 260;        // 搭配浮层节奏
  var BURST_N = 10, BURST_MS = 550;                                 // 粒子封顶 10
  var WB_MAX_ROWS = 10;                                             // 错词本一屏最多 10 行

  // 配色：温润纸感（暖白背景、暖灰描边、克制红黄、大面积留白）
  var C = {
    BG: '#F5F1E8', PANEL: '#FFFDFA', INK: '#2A3642', MUTED: '#8A8378',
    FAINT: '#B4AC9E', LINE: '#E4DED2', SHADOW: '#EAE3D5',
    RED: '#AC3E3C', YELLOW: '#B78D30', RED_TINT: '#FAEFED', YEL_TINT: '#FAF4E6',
    GREEN: '#6C9A7A', GREEN_TINT: '#ECF5EE', FAIL_RED: '#BE8282',
    SOFT_BG: '#FBF7EF', TRACK_BG: '#E9E3D6',
    CORAL: '#D66A5C', CORAL_DK: '#B04A40', SKIN: '#F0C4A0', HAIR: '#4E4442',
    BROWN: '#6B4A38'   // 炸弹图标深褐
  };
  var HOVER_BG = '#F4EFE4';        // 按钮悬停底色
  var CARD_PAD = 10;               // 游戏牌离屏 surface 四周留白（容纳烘焙阴影）
  var SHADOW_RGB = '74,58,40';     // 暖棕阴影基色

  // ---- 词性配色：只在西语牌上体现；中文牌保持暖白 + 黄 accent ----
  var POS_STYLE = {
    m:     { g0: '#F3F7FB', g1: '#EDF2F8', accent: '#4E7C9C' }, // 阳性名词 蓝
    f:     { g0: '#FDF4F6', g1: '#F9EDF1', accent: '#B06A80' }, // 阴性名词 粉
    v:     { g0: '#F4FAF5', g1: '#ECF5EE', accent: '#6C9A7A' }, // 动词 绿
    adj:   { g0: '#FDF8EE', g1: '#FAF4E6', accent: '#B78D30' }, // 形容词 金
    other: { g0: '#FFFDFB', g1: '#FBF6EC', accent: '#AC3E3C' }  // 其他/未收录 红
  };
  var POS_LABEL = { m: '阳性名词', f: '阴性名词', v: '动词', adj: '形容词', other: '其他' };
  // cat 本身可能就是词性词（如 words.js 里 cat='形容词'），用于判断标签是否重复
  var POS_WORDS = ['阳性名词', '阴性名词', '动词', '形容词'];
  var ZH_CARD = { g0: '#FFFDFB', g1: '#FBF6EC', accent: '#B78D30' }; // 中文牌固定样式

  // 道具图标用的五色弧（低饱和）
  var RAINBOW_COLORS = ['#C98A7A', '#C6A06A', '#ADB07A', '#8FAE9E', '#8FA0B4'];


  // 系统字体栈：中文优先微软雅黑 / 苹方，不依赖任何字体文件
  var FONT_STACK = '"Microsoft YaHei","微软雅黑","PingFang SC",' +
                   '"Hiragino Sans GB","Heiti SC","SimHei",' +
                   'system-ui,-apple-system,"Segoe UI",sans-serif';

  // ---------------------------------------------------------------
  // 2. Canvas 初始化：内部逻辑坐标恒定 1100×790，用 DPR 提升清晰度
  //    页面缩放由 CSS 负责；点击时把屏幕坐标换算回逻辑坐标。
  // ---------------------------------------------------------------
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var DPR = Math.min(window.devicePixelRatio || 1, 2); // 限制上限，避免超大画布
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  // 独立测量用 context：字体栈一致，测得的宽度与具体绘制 context 无关
  var mcanvas = document.createElement('canvas');
  var mctx = mcanvas.getContext('2d');

  // 鼠标逻辑坐标（超出画布用 -999 表示“不在画面内”）
  var mouse = { x: -999, y: -999 };
  // 是否处于「按下」状态：用于主题卡的 pressed 视觉反馈
  var isPressed = false;

  // ---- 温润纸感背景：径向提亮 + 边缘暗角 + 纸纹颗粒（全部缓存，绝不每帧新建）----
  var bgGlow = null, bgVignette = null, bgPattern = null;
  function ensureBackdrop() {
    if (bgGlow) return;
    // ① 中央提亮
    bgGlow = ctx.createRadialGradient(550, 280, 40, 550, 280, 720);
    bgGlow.addColorStop(0, 'rgba(255,253,247,0.60)');
    bgGlow.addColorStop(0.55, 'rgba(255,253,247,0.15)');
    bgGlow.addColorStop(1, 'rgba(255,253,247,0)');
    // ② 边缘暗角
    bgVignette = ctx.createRadialGradient(550, 395, 360, 550, 395, 760);
    bgVignette.addColorStop(0, 'rgba(90,70,45,0)');
    bgVignette.addColorStop(1, 'rgba(90,70,45,0.05)');
    // ③ 纸纹颗粒：128×128 离屏，随机单像素灰点（密度约 6%，非网格）
    var tile = document.createElement('canvas');
    tile.width = 128; tile.height = 128;
    var t = tile.getContext('2d');
    var img = t.createImageData(128, 128);
    for (var i = 0; i < 128 * 128; i++) {
      if (Math.random() < 0.06) {
        var v = 150 + Math.floor(Math.random() * 60);
        img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v;
        img.data[i * 4 + 3] = 255;
      }
    }
    t.putImageData(img, 0, 0);
    bgPattern = ctx.createPattern(tile, 'repeat');
  }
  function drawBackground(c) {
    ensureBackdrop();
    c.fillStyle = C.BG;
    c.fillRect(0, 0, W, H);
    c.fillStyle = bgGlow;
    c.fillRect(0, 0, W, H);
    c.fillStyle = bgVignette;
    c.fillRect(0, 0, W, H);
    c.save();
    c.globalAlpha = 0.025;      // 纸纹极淡，只增质感
    c.fillStyle = bgPattern;
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  // #RRGGBB → rgba(r,g,b,a)，用于主题色淡填充 / 光环
  function hexA(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function hexRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    return { r: parseInt(h.substr(0, 2), 16), g: parseInt(h.substr(2, 2), 16), b: parseInt(h.substr(4, 2), 16) };
  }
  // 两个颜色按通道线性插值（倒计时条用，避免彩虹渐变）
  function mixHex(h1, h2, t) {
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var a = hexRgb(h1), b = hexRgb(h2);
    return 'rgb(' + Math.round(a.r + (b.r - a.r) * t) + ',' +
                    Math.round(a.g + (b.g - a.g) * t) + ',' +
                    Math.round(a.b + (b.b - a.b) * t) + ')';
  }

  // ---------------------------------------------------------------
  // 1.5 教育版数据层：词性元数据、TTS、错词本、文化卡（全部可降级）
  // ---------------------------------------------------------------
  var WORD_META = (window.WORD_META && typeof window.WORD_META === 'object') ? window.WORD_META : {};
  var CULTURE_CARDS = (window.CULTURE_CARDS && typeof window.CULTURE_CARDS === 'object') ? window.CULTURE_CARDS : {};

  // 取词性 + 搭配；未收录一律归 other，绝不臆测
  function wordMeta(es) {
    var m = WORD_META[es];
    var pos = (m && m.pos && POS_STYLE[m.pos]) ? m.pos : 'other';
    return { pos: pos, collocation: (m && m.collocation) ? String(m.collocation) : '' };
  }
  function posStyle(pos) { return POS_STYLE[pos] || POS_STYLE.other; }

  // ---- TTS：浏览器语音合成，不可用/被拒绝时静默跳过 ----
  var TTS_STATE = { calls: 0 };   // 供自检统计调用次数
  function ttsSpeak(text) {
    try {
      if (!text) return;
      var synth = window.speechSynthesis;
      var Utter = window.SpeechSynthesisUtterance;
      if (!synth || !Utter) return;
      TTS_STATE.calls++;
      try { synth.cancel(); } catch (e1) {}
      var u = new Utter(String(text));
      u.lang = 'es-ES';
      u.rate = 0.9;
      u.volume = 0.9;
      synth.speak(u);
    } catch (e) { /* 没有语音引擎：静默降级，绝不影响游戏 */ }
  }

  // ---- localStorage 封装：所有读写都 try/catch，坏数据当空 ----
  function lsGet(key) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }
  function lsSet(key, val) {
    try { window.localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  // ---- 错词本：key = themeId|es，艾宾浩斯间隔 [1,2,4,7,15] 天 ----
  var WB_KEY = 'duo_wrongbook_v1';
  var DAY_MS = 86400000;
  var WB_INTERVALS = [1, 2, 4, 7, 15];
  var wbCache = null;

  function wbLoad() {
    if (wbCache) return wbCache;
    var o = lsGet(WB_KEY);
    wbCache = (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    return wbCache;
  }
  function wbSave() { lsSet(WB_KEY, wbCache || {}); }
  function wbKey(themeId, es) { return themeId + '|' + es; }
  function wbCount() { return Object.keys(wbLoad()).length; }
  function wbEntries() {
    var o = wbLoad(), out = [];
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out.push(o[k]);
    return out;
  }
  // 记错：wrong++、streak 归零、下次复习推到 1 天后
  function wbAddWrong(themeId, word, now) {
    if (!word || !word.es) return null;
    var b = wbLoad();
    var k = wbKey(themeId, word.es);
    var meta = wordMeta(word.es);
    var e = b[k];
    if (!e) {
      e = { theme: themeId, es: word.es, zh: word.zh || '', cat: word.cat || '', note: word.note || '' };
      b[k] = e;
    }
    e.pos = meta.pos;
    e.collocation = meta.collocation;
    e.wrong = (e.wrong || 0) + 1;
    e.streak = 0;
    e.last = now;
    e.due = now + WB_INTERVALS[0] * DAY_MS;
    wbSave();
    return e;
  }
  // 记对：streak++，连续 3 次答对即移出错词本
  function wbMarkRight(themeId, es, now) {
    var b = wbLoad();
    var k = wbKey(themeId, es);
    var e = b[k];
    if (!e) return false;
    e.streak = (e.streak || 0) + 1;
    e.last = now;
    if (e.streak >= 3) { delete b[k]; wbSave(); return true; }
    var idx = Math.min(WB_INTERVALS.length - 1, e.streak);
    e.due = now + WB_INTERVALS[idx] * DAY_MS;
    wbSave();
    return false;
  }

  // ---- 文化卡收藏：key = themeId:cardId ----
  var CARDS_KEY = 'duo_cards_v1';
  var CARD_TOTAL = (function () {
    var n = 0;
    for (var k in CULTURE_CARDS) {
      if (Object.prototype.hasOwnProperty.call(CULTURE_CARDS, k)) n += CULTURE_CARDS[k].length;
    }
    return n || 24;
  })();
  var ownedCache = null;
  function cardsLoad() {
    if (ownedCache) return ownedCache;
    var a = lsGet(CARDS_KEY);
    ownedCache = Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
    return ownedCache;
  }
  function cardsSave() { lsSet(CARDS_KEY, ownedCache || []); }
  function cardOwned(themeId, cardId) { return cardsLoad().indexOf(themeId + ':' + cardId) >= 0; }
  function cardsOwnedCount() { return cardsLoad().length; }
  // 通关解锁：该主题内随机挑一张未拥有的
  function cardsUnlockRandom(themeId) {
    var list = CULTURE_CARDS[themeId];
    if (!list || !list.length) return null;
    var owned = cardsLoad();
    var pool = list.filter(function (c) { return owned.indexOf(themeId + ':' + c.id) < 0; });
    if (!pool.length) return null;
    var pick = pool[Math.floor(Math.random() * pool.length)];
    owned.push(themeId + ':' + pick.id);
    cardsSave();
    return pick;
  }


  function makeFont(size, weight) {
    return (weight ? weight + ' ' : '') + size + 'px ' + FONT_STACK;
  }
  function textWidth(text, size) {
    mctx.font = makeFont(size);
    return mctx.measureText(text).width;
  }
  // 对应 game.py 的 fit_text：从大到小找放得下的字号
  function fitFont(text, maxWidth, maxSize, minSize) {
    for (var s = maxSize; s >= minSize; s--) {
      if (textWidth(text, s) <= maxWidth) return { size: s, clip: false };
    }
    return { size: minSize, clip: true };
  }
  // 对应 game.py 的 clip_text：超长文本截断并加省略号
  function clipText(text, size, maxWidth) {
    if (textWidth(text, size) <= maxWidth) return text;
    var out = text;
    while (out.length && textWidth(out + '…', size) > maxWidth) out = out.slice(0, -1);
    return out + '…';
  }
  // 对应 game.py 的 wrap_text：中文按字符折行，西语按词边界折行，最多两行
  function wrapText(text, size, maxWidth, maxLines) {
    var lines = [], cur;
    if (text.indexOf(' ') === -1) {
      cur = '';
      for (var i = 0; i < text.length; i++) {
        var ch = text.charAt(i);
        if (textWidth(cur + ch, size) <= maxWidth) cur += ch;
        else { lines.push(cur); cur = ch; }
      }
      if (cur) lines.push(cur);
    } else {
      var words = text.split(/\s+/);
      cur = words[0];
      for (var j = 1; j < words.length; j++) {
        var trial = cur + ' ' + words[j];
        if (textWidth(trial, size) <= maxWidth) cur = trial;
        else { lines.push(cur); cur = words[j]; }
      }
      lines.push(cur);
    }
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = clipText(lines[maxLines - 1], size, maxWidth);
    }
    return lines;
  }

  // 圆角矩形路径 + 填充/描边助手（替代 pygame.draw.rect 的 border_radius）
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function fillRound(c, x, y, w, h, r, fill, stroke, lw) {
    roundRect(c, x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = lw || 1; c.strokeStyle = stroke; c.stroke(); }
  }

  // 对应 game.py 的 draw_text：anchor 支持 tl / ct / rt / center
  // 用 top 基线模拟 pygame 的 top-left blit
  function drawText(c, text, size, color, x, y, anchor, weight) {
    c.font = makeFont(size, weight);
    c.textBaseline = 'top';
    c.textAlign = 'left';
    var tw = c.measureText(text).width;
    var px = x, py = y;
    if (anchor === 'ct') px = x - tw / 2;
    else if (anchor === 'rt') px = x - tw;
    else if (anchor === 'center') { px = x - tw / 2; py = y - size * 0.6; }
    c.fillStyle = color;
    c.fillText(text, px, py);
  }

  // 逐字绘制并在每字后加 gap 像素（不使用 ctx.letterSpacing，兼容性更好）
  function drawSpacedText(c, text, x, y, size, color, gap, weight, anchor) {
    c.font = makeFont(size, weight);
    c.textBaseline = 'top';
    c.textAlign = 'left';
    c.fillStyle = color;
    var chars = String(text).split('');
    var i, total = 0;
    for (i = 0; i < chars.length; i++) {
      total += c.measureText(chars[i]).width;
      if (i < chars.length - 1) total += gap;
    }
    var px = x;
    if (anchor === 'ct') px = x - total / 2;
    else if (anchor === 'rt') px = x - total;
    var cx = px;
    for (i = 0; i < chars.length; i++) {
      c.fillText(chars[i], cx, y);
      cx += c.measureText(chars[i]).width + gap;
    }
    return total;
  }

  // 兜底词库：与 game.py 的 FALLBACK_WORDS 作用相同（词库异常时保证还能玩）
  var FALLBACK_WORDS = [
    { id: 1, es: 'hola', zh: '你好', cat: '问候语', note: 'Hola, me llamo Luisa. 你好，我叫路易莎。' },
    { id: 2, es: 'buenos días', zh: '早上好', cat: '问候语', note: 'Buenos días, soy estudiante. 早上好，我是学生。' },
    { id: 3, es: 'mucho gusto', zh: '很高兴认识你', cat: '问候语', note: 'Mucho gusto. Encantada. 幸会。' },
    { id: 4, es: 'yo', zh: '我', cat: '人称代词', note: '主格人称代词：yo / tú / él' },
    { id: 5, es: 'tú', zh: '你', cat: '人称代词', note: '¿Cómo te llamas? 你叫什么名字？' },
    { id: 6, es: 'nosotros', zh: '我们', cat: '人称代词', note: 'nosotros / nosotras 男/女复数' },
    { id: 7, es: 'ser', zh: '是（系动词）', cat: '动词', note: 'Soy de China. 我来自中国。' },
    { id: 8, es: 'estudiar', zh: '学习', cat: '动词', note: 'Yo estudio español. 我学西班牙语。' },
    { id: 9, es: 'profesor', zh: '老师', cat: '身份', note: '¿Eres profesor? 你是老师吗？' },
    { id: 10, es: 'estudiante', zh: '学生', cat: '身份', note: 'Soy estudiante de la facultad. 我是大学学生。' },
    { id: 11, es: 'español', zh: '西班牙语', cat: '语言', note: 'Estudio chino en la facultad. 我在大学学中文。' },
    { id: 12, es: 'China', zh: '中国', cat: '国家', note: 'Soy de China. 我来自中国。' },
    { id: 13, es: 'España', zh: '西班牙', cat: '国家', note: 'Ellos son de España. 他们来自西班牙。' },
    { id: 14, es: 'guay', zh: '酷的、棒极了', cat: '形容词', note: '¡Qué guay! 太棒了！' },
    { id: 15, es: 'también', zh: '也', cat: '副词', note: 'Yo también. 我也是。' },
    { id: 16, es: '¿de dónde?', zh: '从哪里', cat: '疑问词', note: '¿De dónde eres? 你来自哪里？' },
    { id: 17, es: 'facultad', zh: '学院、大学', cat: '地点', note: 'en la facultad 在大学里' },
    { id: 18, es: 'encantado', zh: '幸会（男）', cat: '问候语', note: 'Encantado / Encantada 男/女形式' },
    { id: 19, es: 'igualmente', zh: '彼此彼此', cat: '问候语', note: 'El gusto es mío. Igualmente. 我的荣幸。' },
    { id: 20, es: 'chino', zh: '中文；中国人', cat: '语言', note: 'Estudio chino. 我学中文。' }
  ];

  // ---------------------------------------------------------------
  // 3. 卡牌：预渲染到离屏 canvas（对应 game.py 的 card.surface）
  //    帧循环里只做 drawImage，不在每帧重新排版文字，60FPS 也不会卡。
  // ---------------------------------------------------------------
  function renderCard(wordId, kind, text) {
    var totalW = CARD_W + CARD_PAD * 2, totalH = CARD_H + CARD_PAD * 2;
    var off = document.createElement('canvas');
    off.width = totalW * DPR;
    off.height = totalH * DPR;
    var o = off.getContext('2d');
    o.scale(DPR, DPR);
    o.translate(CARD_PAD, CARD_PAD); // 原点回到卡片左上角
    var w = CARD_W, h = CARD_H, r = CARD_RADIUS;
    var isEs = (kind === 'es');
    // 西语牌按词性取色（蓝/粉/绿/金/红），中文牌固定暖白 + 黄 accent
    var skin = isEs ? posStyle(wordMeta(text).pos) : ZH_CARD;
    var accent = skin.accent;
    var tint = hexA(accent, isEs ? 0.10 : 0.12);

    // 暖白渐变卡体；双层阴影烘焙进 surface（各画一遍实体，最后描边不带阴影）
    // 环境层给「悬空感」，接触层给「贴垫感」，两层都烘进离屏图，帧循环只需 drawImage
    var grad = o.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, skin.g0);
    grad.addColorStop(1, skin.g1);
    o.save();
    o.shadowColor = 'rgba(' + SHADOW_RGB + ',0.07)';
    o.shadowBlur = 14; o.shadowOffsetY = 6;
    roundRect(o, 0, 0, w, h, r); o.fillStyle = grad; o.fill();
    o.restore();
    o.save();
    o.shadowColor = 'rgba(' + SHADOW_RGB + ',0.08)';
    o.shadowBlur = 2.5; o.shadowOffsetY = 1;
    roundRect(o, 0, 0, w, h, r); o.fillStyle = grad; o.fill();
    o.restore();
    roundRect(o, 0, 0, w, h, r); o.strokeStyle = C.LINE; o.lineWidth = 1; o.stroke();

    // 顶部 3px 色条，两端渐隐
    var bar = o.createLinearGradient(16, 0, w - 16, 0);
    bar.addColorStop(0, hexA(accent, 0));
    bar.addColorStop(0.16, accent);
    bar.addColorStop(0.84, accent);
    bar.addColorStop(1, hexA(accent, 0));
    o.fillStyle = bar;
    o.fillRect(16, 0, w - 32, 3);
    // 顶部内高光
    o.fillStyle = 'rgba(255,255,255,0.85)';
    o.fillRect(16, 1.5, w - 32, 1);

    // 语言胶囊：10.5px w500、字距 +0.5、高 17、圆角 8.5、tint 底、accent 字、左侧 3px 圆点
    var tag = isEs ? 'ES' : '中';
    var capH = 17, capY = 10, capX = 12;
    var dotD = 3, padL = 7, dotGap = 5, padR = 8;
    var txtW = textWidth(tag, 10.5) + (tag.length > 1 ? (tag.length - 1) * 0.5 : 0);
    var capW = padL + dotD + dotGap + txtW + padR;
    fillRound(o, capX, capY, capW, capH, 8.5, tint);
    o.fillStyle = accent;
    o.beginPath(); o.arc(capX + padL + dotD / 2, capY + capH / 2, dotD / 2, 0, Math.PI * 2); o.fill();
    drawSpacedText(o, tag, capX + padL + dotD + dotGap, capY + (capH - 10.5) / 2,
                   10.5, accent, 0.5, '500', 'tl');

    // 主文字：w500，先单行自动缩放；仍放不下就按词边界折两行
    var f = fitFont(text, w - 24, 25, 13);
    if (!f.clip) {
      o.font = makeFont(f.size, '500');
      o.textAlign = 'left';
      o.textBaseline = 'middle';
      o.fillStyle = C.INK;
      o.fillText(text, (w - o.measureText(text).width) / 2, (h + 14) / 2);
    } else {
      var lines = wrapText(text, 17, w - 20, 2);
      var lineH = 21;
      var top = (h + 18 - lineH * lines.length) / 2;
      o.font = makeFont(17, '500');
      o.textAlign = 'left';
      o.textBaseline = 'middle';
      o.fillStyle = C.INK;
      for (var i = 0; i < lines.length; i++) {
        o.fillText(lines[i], (w - o.measureText(lines[i]).width) / 2,
                   top + i * lineH + lineH / 2);
      }
    }
    return off;
  }

  function Card(wordId, kind, text) {
    this.wordId = wordId;   // 同一词条的 es / zh 共用 id
    this.kind = kind;       // 'es' 或 'zh'
    this.text = text;
    this.state = 'normal';  // normal / selected / matched / wrong
    this.animStart = 0;
    this.surface = renderCard(wordId, kind, text);
  }

  // ---------------------------------------------------------------
  // 4. 音效：Web Audio 合成柔和提示音，声卡不可用则静默降级
  //    对应 game.py 的 make_tone(freq, duration, volume)
  // ---------------------------------------------------------------
  var audioCtx = null;
  function getAudio() {
    if (audioCtx) return audioCtx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      return audioCtx;
    } catch (e) { return null; }
  }
  function unlockAudio() {
    var ac = getAudio();
    if (ac && ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
  }
  function playTone(freq, duration, volume, when, wave) {
    var ac = getAudio();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var rate = ac.sampleRate;
      var n = Math.floor(rate * duration);
      if (n <= 0) return;
      var buf = ac.createBuffer(1, n, rate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < n; i++) {
        // 两端渐入渐出，避免爆音；与 game.py 的 envelope 公式一致
        var env = Math.min(1, i / (rate * 0.012), (n - i) / (rate * 0.04));
        var ph = 2 * Math.PI * freq * i / rate;
        var s = Math.sin(ph);
        if (wave === 'triangle') {
          var t = freq * i / rate;
          s = 2 * Math.abs(2 * (t - Math.floor(t + 0.5))) - 1;
        }
        data[i] = volume * Math.max(0, env) * s;
      }
      var src = ac.createBufferSource();
      src.buffer = buf;
      var gain = ac.createGain();
      gain.gain.value = 1;
      src.connect(gain);
      gain.connect(ac.destination);
      src.start(ac.currentTime + (when || 0));
    } catch (e) { /* 声卡异常：静默降级，不影响游戏 */ }
  }

  // 低沉噪声爆（炸弹）：随机噪声 + 单极点低通，营造「闷响」
  function playNoise(duration, volume, cutoff) {
    var ac = getAudio();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var rate = ac.sampleRate;
      var n = Math.floor(rate * duration);
      if (n <= 0) return;
      var buf = ac.createBuffer(1, n, rate);
      var d = buf.getChannelData(0);
      var y = 0, a = Math.max(0.02, Math.min(1, cutoff || 0.14));
      for (var i = 0; i < n; i++) {
        var env = Math.min(1, i / (rate * 0.01), (n - i) / (rate * 0.09));
        y += ((Math.random() * 2 - 1) - y) * a;
        d[i] = volume * Math.max(0, env) * y;
      }
      var src = ac.createBufferSource();
      src.buffer = buf;
      var gain = ac.createGain();
      gain.gain.value = 1;
      src.connect(gain);
      gain.connect(ac.destination);
      src.start();
    } catch (e) {}
  }

  function soundOk()  { // 配对成功：双音上行
    playTone(660, 0.11, 0.085);
    playTone(990, 0.13, 0.07, 0.075);
  }
  function soundBad() { playTone(196, 0.16, 0.07); } // 失败：柔和低音
  function soundCombo(n) { // 连击：三音上行，音高随连击提升
    var base = 523 * Math.pow(2, Math.min(6, Math.max(0, n - 1)) / 12);
    playTone(base, 0.09, 0.06, 0);
    playTone(base * 1.25, 0.09, 0.055, 0.07);
    playTone(base * 1.5, 0.11, 0.05, 0.14);
  }
  function soundBomb()    { playNoise(0.26, 0.14, 0.12); playTone(90, 0.22, 0.07); }
  function soundUnlock()  { [523, 659, 784, 1046].forEach(function (f, i) { playTone(f, 0.14, 0.05, i * 0.08); }); }
  function soundFever()   { [392, 494, 587].forEach(function (f) { playTone(f, 0.30, 0.045); }); }

  // ---------------------------------------------------------------
  // 4.5 BGM：极轻柔的四和弦琶音循环（三角波 + 单极点低通），默认关闭
  //     整体先合成成 8 秒 loop buffer，用 src.loop 循环，不用定时器调度，稳定
  // ---------------------------------------------------------------
  var BGM_KEY = 'duo_bgm_v1';
  var bgmOn = false;
  var bgmNode = null;
  function bgmWanted() {
    try { return window.localStorage.getItem(BGM_KEY) === '1'; } catch (e) { return false; }
  }
  function bgmSave(on) {
    try { window.localStorage.setItem(BGM_KEY, on ? '1' : '0'); } catch (e) {}
  }
  function bgmStart() {
    var ac = getAudio();
    if (!ac || bgmNode) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var rate = Math.min(ac.sampleRate, 22050);
      var total = Math.floor(rate * 8);
      var buf = ac.createBuffer(1, total, rate);
      var d = buf.getChannelData(0);
      // Cmaj7 / Am7 / Fmaj7 / G，每个和弦 2 秒，琶音 4 音
      var chords = [[261.6, 329.6, 392.0, 493.9], [220.0, 261.6, 329.6, 392.0],
                    [174.6, 220.0, 261.6, 329.6], [196.0, 246.9, 293.7, 392.0]];
      var y = 0;
      for (var ci = 0; ci < 4; ci++) {
        var chord = chords[ci];
        var chordLen = total / 4;
        for (var ni = 0; ni < 4; ni++) {
          var f = chord[ni];
          var start = ci * chordLen + Math.floor(ni * (chordLen / 4));
          var len = Math.floor(chordLen / 4);
          for (var i = 0; i < len; i++) {
            var idx = start + i;
            if (idx >= total) break;
            var env = Math.min(1, i / (rate * 0.02), (len - i) / (rate * 0.12));
            var t = f * i / rate;
            var s = 2 * Math.abs(2 * (t - Math.floor(t + 0.5))) - 1; // 三角波
            y += (s - y) * 0.10;                                     // 单极点低通
            d[idx] += 0.05 * Math.max(0, env) * y;
          }
        }
      }
      var src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      var gain = ac.createGain();
      gain.gain.value = 1;
      src.connect(gain);
      gain.connect(ac.destination);
      src.start();
      bgmNode = { src: src, gain: gain };
    } catch (e) { bgmNode = null; }
  }
  function bgmStop() {
    if (!bgmNode) return;
    try { bgmNode.src.stop(); } catch (e) {}
    try { bgmNode.src.disconnect(); } catch (e) {}
    bgmNode = null;
  }
  function bgmToggle() {
    bgmOn = !bgmOn;
    bgmSave(bgmOn);
    if (bgmOn) bgmStart(); else bgmStop();
  }
  bgmOn = bgmWanted();


  // ---------------------------------------------------------------
  // 5. 游戏状态与核心规则
  // ---------------------------------------------------------------
  function shuffleInPlace(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function cardCenterX(i) { return BOARD_X + (i % COLS) * (CARD_W + GAP_X) + CARD_W / 2; }
  function cardCenterY(i) { return BOARD_Y + Math.floor(i / COLS) * (CARD_H + GAP_Y) + CARD_H / 2; }

  // 顶部小提示条（彩虹取消 / 解锁卡牌等），统一走这里
  var toast = { text: '', start: -100000, duration: 1600 };
  function showToast(text, now, duration) {
    toast.text = text || '';
    toast.start = now;
    toast.duration = duration || 1600;
  }

  function Game(words, themeId) {
    this.words = words;
    this.themeId = themeId || 'course';
    this.reset();
  }

  // 抽词：错词本优先（最多 6 个，随机），不足 16 再随机补齐
  Game.prototype.pickWords = function () {
    var all = this.words || [];
    // 全局复习模式：词池本身就是错词集合，直接洗牌取前 16 个
    if (this.themeId === 'review') {
      var copy = all.slice();
      shuffleInPlace(copy);
      return copy.slice(0, PAIRS_TOTAL);
    }
    var picked = [], usedEs = {}, usedId = {};
    var wrongPool = [];
    var entries = wbEntries();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (this.themeId !== 'review' && e.theme !== this.themeId) continue;
      for (var j = 0; j < all.length; j++) {
        if (all[j].es === e.es && !usedEs[all[j].es]) { wrongPool.push(all[j]); break; }
      }
    }
    shuffleInPlace(wrongPool);
    for (var a = 0; a < wrongPool.length && picked.length < 6; a++) {
      picked.push(wrongPool[a]);
      usedEs[wrongPool[a].es] = 1;
      usedId[wrongPool[a].id] = 1;
    }
    var rest = [];
    for (var b = 0; b < all.length; b++) {
      if (!usedEs[all[b].es] && !usedId[all[b].id]) rest.push(all[b]);
    }
    shuffleInPlace(rest);
    for (var c = 0; c < rest.length && picked.length < PAIRS_TOTAL; c++) picked.push(rest[c]);
    return picked;
  };

  Game.prototype.reset = function () {
    var chosen = this.pickWords();
    var cards = [];
    for (var k = 0; k < chosen.length; k++) {
      cards.push(new Card(chosen[k].id, 'es', chosen[k].es));
      cards.push(new Card(chosen[k].id, 'zh', chosen[k].zh));
    }
    shuffleInPlace(cards);
    this.cards = cards;
    this.wordById = {};
    for (var m = 0; m < chosen.length; m++) this.wordById[chosen[m].id] = chosen[m];

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.pairsDone = 0;        // 已配对对数（供跑道进度使用）
    this.startTime = null;     // 首帧 update 用 rAF 时间戳确立起点，避免时钟基准错位
    this.first = null;
    this.second = null;
    this.freezeUntil = 0;
    this.defineWord = null;
    this.defineStart = -100000; // 远过去 → 释义卡与搭配浮层初始都不显示
    this.won = false;
    this.winTime = 0;
    // 跑道小人：runnerX 平滑追向目标，配对成功触发一次跳跃
    this.runnerX = TRACK_X + TRACK_MARGIN;
    this.runnerTargetX = this.runnerX;
    this.runnerJumpStart = -10000; // 过去的时间点，表示没在跳
    this.runnerCheerUntil = 0;

    // ---- 教育版：倒计时 / Fever / 道具 / 特效 ----
    this.remain = ROUND_SECONDS * 1000; // 剩余毫秒
    this.lastTick = null;
    this.lastAction = 0;
    this.timeScale = 1;     // 1 或 1.5（拖沓/连续答错时加速消耗）
    this.idle = false;
    this.timeUp = false;
    this.wrongStreak = 0;   // 连续答错次数（配对成功清零）

    this.feverLevel = 0;    // 0 无 / 1 / 2（×2）/ 3（×3）
    this.feverMult = 1;
    this.feverStart = 0;
    this.feverAura = 0;     // 0..1，全画布暖光强度
    this.feverShowLevel = 0;
    this.feverBadgeAlpha = 0;

    this.bombs = 0;
    this.rainbows = 0;
    this.rainbowArmed = false;
    this.rainbowStart = 0;

    this.burst = null;      // 最近一次粒子爆发（同时只保留一个）
    this.comboPop = null;   // COMBO ×N 浮字
    this.wrongAdded = 0;    // 本局记入错词本的词数
    this.unlock = null;     // 通关解锁的文化卡
  };

  // 逻辑坐标 → 棋盘格子索引（精确到卡片内部，点空隙不会误选）
  Game.prototype.cellAt = function (x, y) {
    var col = Math.floor((x - BOARD_X) / (CARD_W + GAP_X));
    var row = Math.floor((y - BOARD_Y) / (CARD_H + GAP_Y));
    if (!(col >= 0 && col < COLS && row >= 0 && row < ROWS)) return null;
    var lx = x - (BOARD_X + col * (CARD_W + GAP_X));
    var ly = y - (BOARD_Y + row * (CARD_H + GAP_Y));
    if (lx >= 0 && lx < CARD_W && ly >= 0 && ly < CARD_H) return row * COLS + col;
    return null;
  };

  // Fever 档位：连击 ≥4 → ×2，≥6 → ×3（进入时给一次短和弦）
  Game.prototype.refreshFever = function (now) {
    var lvl = this.combo >= 6 ? 3 : (this.combo >= 4 ? 2 : 1);
    if (lvl !== this.feverLevel) {
      var entering = lvl > this.feverLevel;
      this.feverLevel = lvl;
      this.feverStart = now;
      if (entering && lvl > 1) soundFever();
    }
    this.feverMult = lvl;
    return lvl;
  };

  // 记错：只记「西语牌」对应的词
  Game.prototype.recordWrongOfCard = function (card, now) {
    if (!card || card.kind !== 'es') return;
    var w = this.wordById[card.wordId];
    if (!w) return;
    wbAddWrong(this.wbThemeFor(w), w, now);
    this.wrongAdded++;
  };

  // 错词本使用的主题键：复习模式的词来自不同主题，按词条自带的原始主题写回，
  // 绝不能把 'review' 写进存储（否则会污染成第七个主题）。
  Game.prototype.wbThemeFor = function (word) {
    if (this.themeId && this.themeId !== 'review') return this.themeId;
    if (word && word.theme) return word.theme;
    var es = word && word.es;
    var b = wbLoad();
    for (var k in b) {
      if (Object.prototype.hasOwnProperty.call(b, k) && b[k] && b[k].es === es) return b[k].theme;
    }
    return 'course';
  };

  // 一次成功配对：计分（含 Fever 倍率）、释义、TTS、特效、道具奖励、错词本记对
  Game.prototype.doMatch = function (i, j, now) {
    var a = this.cards[i], b = this.cards[j];
    if (!a || !b) return false;
    a.state = b.state = 'matched';
    a.animStart = b.animStart = now;

    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    var mult = this.refreshFever(now);
    this.score += 100 * this.combo * mult;

    var w = this.wordById[a.wordId] || null;
    this.defineWord = w;
    this.defineStart = now;
    this.pairsDone++;
    this.wrongStreak = 0;

    // 小人沿跑道前进并跳跃庆祝
    this.runnerTargetX = TRACK_X + TRACK_MARGIN +
      Math.floor((TRACK_W - 2 * TRACK_MARGIN) * this.pairsDone / PAIRS_TOTAL);
    this.runnerJumpStart = now;
    this.runnerCheerUntil = now + 700;

    spawnBurst(this, i, j, now);
    spawnComboPop(this, i, j, this.combo, now);
    soundOk();
    if (this.combo > 1) soundCombo(this.combo);

    // 道具奖励：连击到 3 的倍数给炸弹，到 5 的倍数给彩虹，各自上限 3
    if (this.combo % 3 === 0) this.bombs = Math.min(3, this.bombs + 1);
    if (this.combo % 5 === 0) this.rainbows = Math.min(3, this.rainbows + 1);

    if (w) {
      ttsSpeak(w.es);
      wbMarkRight(this.wbThemeFor(w), w.es, now);
    }
    return true;
  };

  Game.prototype.handleClick = function (x, y, now) {
    var idx = this.cellAt(x, y);
    if (idx === null || now < this.freezeUntil) return;
    var card = this.cards[idx];
    if (!card || card.state === 'matched' || card.state === 'wrong') return;
    this.lastAction = now;

    // 彩虹万能待选：点任意一张面朝上的牌，直接与其另一半配对
    if (this.rainbowArmed) { this.useRainbowOn(idx, now); return; }

    // 第一次点击：选中并高亮
    if (this.first === null) {
      this.first = idx;
      card.state = 'selected';
      return;
    }
    // 再点同一张：取消选中
    if (idx === this.first) {
      this.cards[this.first].state = 'normal';
      this.first = null;
      return;
    }

    this.second = idx;
    var a = this.cards[this.first], b = this.cards[this.second];
    var isPair = (a.wordId === b.wordId && a.kind !== b.kind);

    if (isPair) {
      this.doMatch(this.first, this.second, now);
    } else {
      // 配对失败：柔和红描边抖动，连击归零；不扣分，避免打击积极性
      a.state = b.state = 'wrong';
      a.animStart = b.animStart = now;
      this.combo = 0;
      this.wrongStreak++;
      this.freezeUntil = now + FREEZE_DURATION;
      // 记错：两张牌中只记西语牌
      this.recordWrongOfCard(a, now);
      this.recordWrongOfCard(b, now);
      soundBad();
    }
    this.first = null;
    this.second = null;
  };

  // ---- 炸弹：随机消掉场上最多 3 对（不计连击，每对 +100）----
  Game.prototype.useBomb = function (now) {
    if (this.bombs <= 0 || this.won || this.timeUp) return false;
    var groups = {}, k;
    for (var i = 0; i < this.cards.length; i++) {
      var c = this.cards[i];
      if (!c || c.state === 'matched') continue;
      (groups[c.wordId] = groups[c.wordId] || []).push(i);
    }
    var ready = [];
    for (k in groups) {
      if (Object.prototype.hasOwnProperty.call(groups, k)) {
        var g = groups[k];
        for (var q = 0; q + 1 < g.length; q += 2) ready.push([g[q], g[q + 1]]);
      }
    }
    if (!ready.length) return false;
    shuffleInPlace(ready);
    var take = ready.slice(0, 3);
    this.bombs--;
    var removed = 0;
    for (var r = 0; r < take.length; r++) {
      var i1 = take[r][0], i2 = take[r][1];
      var c1 = this.cards[i1], c2 = this.cards[i2];
      if (!c1 || !c2) continue;
      c1.state = c2.state = 'matched';
      c1.animStart = c2.animStart = now;
      this.pairsDone++;
      this.score += 100;
      removed++;
    }
    if (this.first !== null) {
      var f = this.cards[this.first];
      if (f && f.state === 'selected') f.state = 'normal';
      this.first = null;
    }
    this.rainbowArmed = false;
    // 一次大范围反馈：在棋盘中心放一簇粒子
    this.burst = {
      x: W / 2, y: BOARD_Y + (ROWS * CARD_H + (ROWS - 1) * GAP_Y) / 2, start: now,
      parts: (function () {
        var themeColor = (currentTheme && currentTheme.color) || C.RED;
        var pal = [themeColor, C.RED, C.YELLOW], arr = [];
        for (var p = 0; p < BURST_N; p++) {
          arr.push({
            ang: Math.PI * 2 * p / BURST_N,
            dist: 56 + Math.random() * 16,
            r: 1.6 + Math.random() * 0.9,
            color: pal[p % 3]
          });
        }
        return arr;
      })()
    };
    this.comboPop = null;
    soundBomb();
    this.lastAction = now;
    return removed > 0;
  };

  // ---- 彩虹：进入万能待选；点任意牌即与其另一半配对 ----
  Game.prototype.armRainbow = function (now) {
    if (this.rainbows <= 0 || this.won || this.timeUp) return false;
    this.rainbows--;
    this.rainbowArmed = true;
    this.rainbowStart = now;
    this.lastAction = now;
    return true;
  };
  Game.prototype.useRainbowOn = function (idx, now) {
    var card = this.cards[idx];
    if (!card || card.state === 'matched' || card.state === 'wrong') return;
    var partner = -1;
    for (var i = 0; i < this.cards.length; i++) {
      if (i === idx) continue;
      var c = this.cards[i];
      if (!c || c.state === 'matched') continue;
      if (c.wordId === card.wordId && c.kind !== card.kind) { partner = i; break; }
    }
    this.rainbowArmed = false;
    this.lastAction = now;
    if (partner < 0) {
      // 另一半已不在：取消本次使用并退还道具
      this.rainbows = Math.min(3, this.rainbows + 1);
      showToast('这张牌的另一半已经消除了', now);
      return;
    }
    if (this.first !== null) {
      var f = this.cards[this.first];
      if (f && f.state === 'selected') f.state = 'normal';
      this.first = null;
    }
    this.doMatch(Math.min(idx, partner), Math.max(idx, partner), now);
  };

  // 倒计时归零：剩余未消的西语牌全部记入错词本，并切到结束页
  Game.prototype.onTimeUp = function (now) {
    if (this.timeUp) return;
    this.timeUp = true;
    var n = 0;
    for (var i = 0; i < this.cards.length; i++) {
      var c = this.cards[i];
      if (!c || c.kind !== 'es') continue;
      var w = this.wordById[c.wordId];
      if (!w) continue;
      wbAddWrong(this.wbThemeFor(w), w, now);
      n++;
    }
    this.wrongAdded += n;
    enterGameOver(now);
  };

  Game.prototype.update = function (now) {
    // 首帧用 rAF 时间戳确立起点：与绘制使用同一时钟，避免不同时钟基准导致用时错乱
    if (this.startTime === null) {
      this.startTime = now;
      this.lastTick = now;
      this.lastAction = now;
    }

    // ---- 倒计时 ----
    if (!this.won && !this.timeUp) {
      this.idle = (now - this.lastAction) > 8000;                 // 超过 8s 无操作
      this.timeScale = (this.idle || this.wrongStreak >= 2) ? 1.5 : 1;
      if (this.lastTick !== null) {
        var dt = now - this.lastTick;
        if (dt > 0) this.remain -= Math.min(dt, 250) * this.timeScale; // 切后台不瞬间清空
      }
      this.lastTick = now;
      if (this.remain <= 0) { this.remain = 0; this.onTimeUp(now); }
    } else {
      this.lastTick = now;
    }

    // ---- Fever 档位与暖光淡入淡出 ----
    this.refreshFever(now);
    var fa = now - this.feverStart;
    if (this.feverLevel > 1) {
      this.feverShowLevel = this.feverLevel;
      this.feverAura = Math.min(1, Math.max(0, fa / 250));
      this.feverBadgeAlpha = Math.min(1, Math.max(0, fa / 200));
    } else {
      this.feverAura = Math.max(0, 1 - Math.max(0, fa) / 300);
      this.feverBadgeAlpha = Math.max(0, 1 - Math.max(0, fa) / 180);
    }

    // 彩虹待选超时自动取消（避免状态卡死）
    if (this.rainbowArmed && now - this.rainbowStart > 8000) this.rainbowArmed = false;

    // 小人平滑跑向目标位置（每帧靠近一点，形成奔跑感）
    if (this.runnerX < this.runnerTargetX) {
      this.runnerX = Math.min(this.runnerTargetX, this.runnerX + 3);
    }
    for (var i = 0; i < this.cards.length; i++) {
      var c = this.cards[i];
      if (!c) continue;
      var elapsed = now - c.animStart;
      if (c.state === 'matched' && elapsed >= MATCH_DURATION) this.cards[i] = null;
      else if (c.state === 'wrong' && elapsed >= WRONG_DURATION) c.state = 'normal';
    }
    // 全部消除后进入胜利画面，用时冻结在通关时刻
    if (!this.won && !this.timeUp && this.cards.every(function (c) { return c === null; })) {
      this.won = true;
      this.winTime = (now - this.startTime) / 1000;
      onWin(this, now);
    }
  };

  Game.prototype.elapsed = function (now) {
    if (this.startTime === null) return 0;
    return this.won ? this.winTime : (now - this.startTime) / 1000;
  };
  Game.prototype.remainRatio = function () {
    return Math.max(0, Math.min(1, this.remain / (ROUND_SECONDS * 1000)));
  };
  Game.prototype.remaining = function () {
    var n = 0;
    for (var i = 0; i < this.cards.length; i++) if (this.cards[i] !== null) n++;
    return Math.floor(n / 2);
  };

  // ---- 特效：配对成功时的一次粒子爆发（同时只保留最近一次，粒子封顶 10）----
  function spawnBurst(g, i, j, now) {
    var themeColor = (currentTheme && currentTheme.color) || C.RED;
    var pal = [themeColor, C.RED, C.YELLOW];
    var parts = [];
    for (var k = 0; k < BURST_N; k++) {
      parts.push({
        ang: -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6, // 主要向上散开
        dist: 46 + Math.random() * 26,                              // 径向 46–72px
        r: 1.5 + Math.random(),                                     // 半径 1.5–2.5px
        color: pal[k % 3]
      });
    }
    g.burst = {
      x: (cardCenterX(i) + cardCenterX(j)) / 2,
      y: (cardCenterY(i) + cardCenterY(j)) / 2,
      start: now,
      parts: parts
    };
  }
  function spawnComboPop(g, i, j, n, now) {
    g.comboPop = {
      x: (cardCenterX(i) + cardCenterX(j)) / 2,
      y: (cardCenterY(i) + cardCenterY(j)) / 2 - 10,
      n: n,
      start: now
    };
  }

  // ---- 通关：解锁一张该主题的文化卡（全部已拥有则不解锁）----
  function onWin(g, now) {
    var card = cardsUnlockRandom(g.themeId);
    if (card) {
      g.unlock = { card: card, start: now };
      soundUnlock();
    }
  }
  // 倒计时归零 → 切结束页（180ms 米白淡入沿用 transitionStart）
  function enterGameOver(now) {
    view = 'gameover';
    transitionStart = now;
  }



  // ---------------------------------------------------------------
  // 6. 绘制：逐项对应 game.py 第 7 节
  // ---------------------------------------------------------------

  // ---- 主题选择页：线条风图标（预渲染缓存）+ 3×2 卡片 ----
  // 同一 图标+颜色 只预渲染一次，帧循环里直接 drawImage，避免每帧重绘路径
  var iconCache = {};
  function getThemeIcon(icon, color, tint) {
    var key = icon + '|' + color + '|' + tint;
    if (iconCache[key]) return iconCache[key];
    var S = 80; // 80×80 逻辑画布，中心 (40,40) 作为图标原点
    var off = document.createElement('canvas');
    off.width = S * DPR;
    off.height = S * DPR;
    var o = off.getContext('2d');
    o.scale(DPR, DPR);
    o.translate(S / 2, S / 2);
    o.lineCap = 'round';
    o.lineJoin = 'round';
    drawThemeIconPath(o, icon, color, tint);
    iconCache[key] = off;
    return off;
  }

  // 6 种「双色实心」图标：先淡色实心填充（主题色 alpha 0.13），再 2px 主题色描边
  // 坐标以图标中心为原点，画布 80×80
  function drawThemeIconPath(o, icon, color, tint) {
    var LW = 2;                  // 统一描边宽度
    var solid = hexA(color, 0.13); // 淡色实心块
    o.lineCap = 'round';
    o.lineJoin = 'round';
    o.strokeStyle = color;
    o.lineWidth = LW;

    if (icon === 'book') {
      // 左页
      o.beginPath();
      o.moveTo(0, -18);
      o.quadraticCurveTo(-24, -22, -30, -12);
      o.lineTo(-30, 16);
      o.quadraticCurveTo(-20, 10, 0, 16);
      o.closePath();
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 右页（镜像）
      o.beginPath();
      o.moveTo(0, -18);
      o.quadraticCurveTo(24, -22, 30, -12);
      o.lineTo(30, 16);
      o.quadraticCurveTo(20, 10, 0, 16);
      o.closePath();
      o.fill(); o.stroke();
      // 书脊
      o.beginPath();
      o.moveTo(0, -18); o.lineTo(0, 16);
      o.lineWidth = LW; o.stroke();
      // 每页 2 条 1.6px 短横线
      o.lineWidth = 1.6;
      o.beginPath();
      o.moveTo(-22, -6); o.lineTo(-8, -6);
      o.moveTo(-22, 4); o.lineTo(-8, 4);
      o.moveTo(22, -6); o.lineTo(8, -6);
      o.moveTo(22, 4); o.lineTo(8, 4);
      o.stroke();
    } else if (icon === 'place') {
      // 外拱建筑
      o.beginPath();
      o.moveTo(-16, 18);
      o.lineTo(-16, -2);
      o.arc(0, -2, 16, Math.PI, Math.PI * 2);
      o.lineTo(16, 18);
      o.closePath();
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 内门洞：先用底盘 tint 填满形成「镂空」观感，再描边
      o.beginPath();
      o.moveTo(-8, 18);
      o.lineTo(-8, -2);
      o.arc(0, -2, 8, Math.PI, Math.PI * 2);
      o.lineTo(8, 18);
      o.closePath();
      o.fillStyle = tint; o.fill();
      o.lineWidth = LW; o.stroke();
      // 地平线
      o.beginPath();
      o.moveTo(-28, 18); o.lineTo(28, 18);
      o.lineWidth = LW; o.stroke();
    } else if (icon === 'sight') {
      // 桥顶：圆角长条实心
      roundRect(o, -30, -6, 60, 15, 2);
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 三个半圆拱
      var xs = [-18, 0, 18], si;
      o.beginPath();
      for (si = 0; si < xs.length; si++) {
        o.moveTo(xs[si] - 9, 8);
        o.arc(xs[si], 8, 9, Math.PI, Math.PI * 2);
      }
      o.lineWidth = LW; o.stroke();
      // 每拱两侧桥墩竖线
      o.beginPath();
      for (si = 0; si < xs.length; si++) {
        o.moveTo(xs[si] - 9, 8); o.lineTo(xs[si] - 9, 22);
        o.moveTo(xs[si] + 9, 8); o.lineTo(xs[si] + 9, 22);
      }
      o.stroke();
    } else if (icon === 'food') {
      // 盘
      o.beginPath(); o.arc(0, 0, 19, 0, Math.PI * 2);
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 内圈细线（不填充）
      o.beginPath(); o.arc(0, 0, 11, 0, Math.PI * 2);
      o.lineWidth = 1.5; o.stroke();
      // 右侧极简叉子：柄 + 三齿
      o.beginPath();
      o.moveTo(26, -16); o.lineTo(26, 16);
      o.moveTo(22, -16); o.lineTo(22, -8);
      o.moveTo(30, -16); o.lineTo(30, -8);
      o.lineWidth = LW; o.stroke();
    } else if (icon === 'football') {
      // 球
      o.beginPath(); o.arc(0, 0, 20, 0, Math.PI * 2);
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 正中正五边形（实心更浓）
      var verts = [], vi, vang;
      for (vi = 0; vi < 5; vi++) {
        vang = -Math.PI / 2 + vi * 2 * Math.PI / 5;
        verts.push({ x: Math.cos(vang) * 9, y: Math.sin(vang) * 9 });
      }
      o.beginPath();
      o.moveTo(verts[0].x, verts[0].y);
      for (vi = 1; vi < 5; vi++) o.lineTo(verts[vi].x, verts[vi].y);
      o.closePath();
      o.fillStyle = hexA(color, 0.22); o.fill();
      o.lineWidth = LW; o.stroke();
      // 5 顶点各向外引一条短线接到圆周
      o.beginPath();
      for (vi = 0; vi < 5; vi++) {
        vang = -Math.PI / 2 + vi * 2 * Math.PI / 5;
        o.moveTo(verts[vi].x, verts[vi].y);
        o.lineTo(Math.cos(vang) * 20, Math.sin(vang) * 20);
      }
      o.stroke();
    } else if (icon === 'people') {
      // 圆角画框
      roundRect(o, -22, -26, 44, 52, 6);
      o.fillStyle = solid; o.fill();
      o.lineWidth = LW; o.stroke();
      // 头
      o.beginPath(); o.arc(0, -8, 9, 0, Math.PI * 2);
      o.fillStyle = hexA(color, 0.30); o.fill();
      o.lineWidth = LW; o.stroke();
      // 肩线（半椭圆）
      o.beginPath();
      o.ellipse(0, 20, 14, 11, 0, Math.PI, Math.PI * 2);
      o.fillStyle = hexA(color, 0.15); o.fill();
      o.lineWidth = LW; o.stroke();
    }
  }

  // 主题选择页整体绘制：页眉 + 分隔线 + 3×2 卡片 + 页脚
  var CARD_CX = 312, CARD_CY = 232, CARD_R = 16; // 主题卡尺寸与圆角（v2：圆角 14→16）

  // 单张主题卡：双层柔和阴影 + 暖白垂直渐变 + 内高光 + 两端渐隐色条 + 双色实心图标
  // 「静态卡体」（阴影/渐变/描边/高光/色条）预渲染到离屏 canvas：
  // 主题页是静止菜单，若每帧对 6 张卡各画 2 层 shadowBlur，纯属浪费；
  // 这里把常态卡体缓存 6 张（≈10MB），hover/pressed 只有当前悬停的 1 张需要实时画。
  var CARD_PAD_SIDE = 24;   // 离屏四周留白，容纳模糊阴影，避免被裁切
  var CARD_PAD_TOP = 10;
  var CARD_PAD_BOT = 38;
  var themeCardCache = {};

  // 在 (0,0)-(CARD_CX,CARD_CY) 上绘制卡体（阴影会溢出到负坐标与外侧，需配合留白使用）
  function paintThemeCardBody(c, theme, hover, pressed) {
    var outline = hover ? '#D6CFC0' : C.LINE;
    // 双层阴影：A 环境层（大模糊给悬空感）+ B 接触层（小模糊给贴合感）
    var shA = pressed ? 'rgba(' + SHADOW_RGB + ',0.10)'
                      : (hover ? 'rgba(' + SHADOW_RGB + ',0.16)' : 'rgba(' + SHADOW_RGB + ',0.10)');
    var blA = pressed ? 12 : (hover ? 32 : 26);
    var offA = pressed ? 4 : (hover ? 14 : 10);
    var shB = hover ? 'rgba(' + SHADOW_RGB + ',0.10)' : 'rgba(' + SHADOW_RGB + ',0.09)';
    var blB = hover ? 4 : 3;
    var offB = hover ? 2 : 1;

    c.save();
    c.shadowColor = shA; c.shadowBlur = blA; c.shadowOffsetY = offA; c.shadowOffsetX = 0;
    roundRect(c, 0, 0, CARD_CX, CARD_CY, CARD_R);
    c.fillStyle = '#FFFDFB'; c.fill();
    c.restore();
    c.save();
    c.shadowColor = shB; c.shadowBlur = blB; c.shadowOffsetY = offB; c.shadowOffsetX = 0;
    roundRect(c, 0, 0, CARD_CX, CARD_CY, CARD_R);
    c.fillStyle = '#FFFDFB'; c.fill();
    c.restore();

    // 卡体：暖白垂直渐变 + 细描边（此刻阴影已归零，不会再发黑）
    var grad = c.createLinearGradient(0, 0, 0, CARD_CY);
    grad.addColorStop(0, '#FFFDFB');
    grad.addColorStop(1, '#FBF6EC');
    roundRect(c, 0, 0, CARD_CX, CARD_CY, CARD_R);
    c.fillStyle = grad; c.fill();
    c.strokeStyle = outline; c.lineWidth = 1; c.stroke();

    // 顶部 1px 内高光：营造「卡纸有厚度」的手感
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fillRect(16, 1.5, 280, 1);

    // 顶部主题色条：厚 3px（hover 4px），两端渐隐，避免生硬压条
    var bar = c.createLinearGradient(16, 0, 296, 0);
    bar.addColorStop(0, hexA(theme.color, 0));
    bar.addColorStop(0.14, theme.color);
    bar.addColorStop(0.86, theme.color);
    bar.addColorStop(1, hexA(theme.color, 0));
    c.fillStyle = bar;
    c.fillRect(16, 0, 280, hover ? 4 : 3);

    // pressed 时整卡压一层极淡暖色，模拟「按下去」的实体反馈
    if (pressed) {
      roundRect(c, 0, 0, CARD_CX, CARD_CY, CARD_R);
      c.fillStyle = 'rgba(' + SHADOW_RGB + ',0.03)';
      c.fill();
    }
  }

  // 常态卡体的离屏缓存（每个主题一张，最多 6 张）
  function getThemeCardBody(theme) {
    var key = theme.id;
    if (themeCardCache[key]) return themeCardCache[key];
    var offW = CARD_CX + CARD_PAD_SIDE * 2;
    var offH = CARD_PAD_TOP + CARD_CY + CARD_PAD_BOT;
    var off = document.createElement('canvas');
    off.width = offW * DPR;
    off.height = offH * DPR;
    var o = off.getContext('2d');
    o.scale(DPR, DPR);
    o.translate(CARD_PAD_SIDE, CARD_PAD_TOP); // 原点回到卡片左上角
    paintThemeCardBody(o, theme, false, false);
    themeCardCache[key] = off;
    return off;
  }

  function drawThemeCard(c, theme, x, y, tint, hover, pressed) {
    var dy = pressed ? 1 : (hover ? -4 : 0); // hover 上浮 4px，pressed 下沉 1px
    var cy = y + dy;
    var offW = CARD_CX + CARD_PAD_SIDE * 2;
    var offH = CARD_PAD_TOP + CARD_CY + CARD_PAD_BOT;

    if (hover || pressed) {
      // 只有当前悬停/按下的那一张需要实时画阴影，每帧最多 1 张
      c.save();
      c.translate(x - CARD_PAD_SIDE, cy - CARD_PAD_TOP);
      paintThemeCardBody(c, theme, hover, pressed);
      c.restore();
    } else {
      c.drawImage(getThemeCardBody(theme), x - CARD_PAD_SIDE, cy - CARD_PAD_TOP, offW, offH);
    }

    // ---- 词数角标：按实际词数自动计算 ----
    var badgeW = 60;
    fillRound(c, x + 236, cy + 14, badgeW, 20, 10, tint);
    drawText(c, theme.words.length + ' 词', 11, theme.color,
             x + 236 + badgeW / 2, cy + 18.5, 'ct', '500');

    // ---- 图标底盘（直径 72）+ 细环；hover 与图标一起放大 1.04 ----
    var icx = x + 156, icy = cy + 76;
    var icScale = hover ? 1.04 : 1;
    var rBase = 36 * icScale;
    c.fillStyle = tint;
    c.beginPath(); c.arc(icx, icy, rBase, 0, Math.PI * 2); c.fill();
    c.strokeStyle = hexA(theme.color, hover ? 0.30 : 0.20);
    c.lineWidth = 1;
    c.beginPath(); c.arc(icx, icy, rBase, 0, Math.PI * 2); c.stroke();

    // ---- 双色实心图标（80×80 画布，中心对齐底盘圆心）----
    var iw = 80 * icScale;
    c.drawImage(getThemeIcon(theme.icon, theme.color, tint), icx - iw / 2, icy - iw / 2, iw, iw);

    // ---- 中文主题名 / 西语副标题 / 简介 ----
    drawText(c, clipText(theme.name, 21, 264), 21, C.INK, x + 156, cy + 120, 'ct', '500');
    drawText(c, clipText(theme.subtitle, 11, 264), 11, theme.color, x + 156, cy + 150, 'ct', '500');
    var desc = theme.desc || '';
    if (desc.length > 30) desc = desc.slice(0, 30);
    drawText(c, clipText(desc, 12, 264), 12, C.MUTED, x + 156, cy + 176, 'ct', '400');
  }

  function drawThemeSelect(c, now) {
    // ---- 页眉：红黄双细线作锚点 + 主标题 + 字距舒展的西语副标题 ----
    fillRound(c, 48, 50, 3, 30, 2, C.RED);
    fillRound(c, 53, 50, 3, 30, 2, C.YELLOW);
    drawText(c, '选择主题', 34, C.INK, 68, 44, 'tl', '600');
    drawSpacedText(c, 'ELIGE UN TEMA', 69, 88, 12, C.FAINT, 1, '500', 'tl');
    drawSpacedText(c, '6 TEMAS', 1052, 88, 11, C.FAINT, 2, '500', 'rt');

    // ---- 分隔线 ----
    c.strokeStyle = C.LINE; c.lineWidth = 1;
    c.beginPath(); c.moveTo(48, 124); c.lineTo(1052, 124); c.stroke();

    // ---- 3 列 × 2 行卡片：列 x=48/394/740，行 y=158/422 ----
    for (var i = 0; i < THEMES.length && i < 6; i++) {
      var theme = THEMES[i];
      var col = i % 3, row = Math.floor(i / 3);
      var x = 48 + col * 346;
      var y = 158 + row * 264;
      var tint = THEME_TINTS[theme.id] || '#EDF0F2';
      var hover = mouse.x >= x && mouse.x <= x + CARD_CX &&
                  mouse.y >= y && mouse.y <= y + CARD_CY;
      drawThemeCard(c, theme, x, y, tint, hover, hover && isPressed);
    }

    // ---- 页脚：左侧「文化图鉴 x/24」进收藏页，右侧「错词本复习(n)」进错词本 ----
    c.strokeStyle = C.LINE; c.lineWidth = 1;
    c.beginPath(); c.moveTo(48, 672); c.lineTo(1052, 672); c.stroke();

    var fr = themeFooterRects();
    drawFooterPill(c, fr.collection);
    drawFooterPill(c, fr.wrongbook);
    drawText(c, '点击卡片开始 · 每局随机 16 对 · 90 秒倒计时', 11, C.FAINT, 550, 696, 'ct', '400');
    drawSpacedText(c, '¡ A   J U G A R !', 550, 722, 10, C.FAINT, 2, '500', 'ct');
  }

  // 页脚胶囊：绘制与命中共用同一份矩形，避免「画在这里、点在那里」
  function themeFooterRects() {
    var lText = '文化图鉴 ' + cardsOwnedCount() + '/' + CARD_TOTAL;
    var rText = '错词本复习 (' + wbCount() + ')';
    var h = 32, y = 684;
    var lw = 26 + textWidth(lText, 12);
    var rw = 26 + textWidth(rText, 12);
    return {
      collection: { x: 48, y: y, w: lw, h: h, text: lText, accent: C.YELLOW },
      wrongbook: { x: 1052 - rw, y: y, w: rw, h: h, text: rText, accent: C.RED }
    };
  }
  function drawFooterPill(c, r) {
    var hover = mouse.x >= r.x && mouse.x <= r.x + r.w &&
                mouse.y >= r.y && mouse.y <= r.y + r.h;
    fillRound(c, r.x, r.y, r.w, r.h, 16,
              hover ? HOVER_BG : C.SOFT_BG, hover ? '#D8D2C5' : C.LINE, 1);
    c.fillStyle = r.accent;
    c.beginPath(); c.arc(r.x + 14, r.y + r.h / 2, 3, 0, Math.PI * 2); c.fill();
    drawText(c, r.text, 12, C.INK, r.x + 23, r.y + 9, 'tl', '500');
  }

  function drawHud(c, g, now) {
    // 标题：红黄双细线作锚点 + 中文主标题 + 字距舒展的英文副标题
    fillRound(c, 46, 28, 3, 30, 2, C.RED);
    fillRound(c, 51, 28, 3, 30, 2, C.YELLOW);
    var title = '¡Vamos! 西语消消乐';
    drawText(c, title, 28, C.INK, 62, 26, 'tl', '600');
    drawSpacedText(c, 'SPANISH MATCHING', 63, 62, 11, C.FAINT, 2, '500', 'tl');

    // 当前主题胶囊：tint 底 + 6px 主题色小圆点 + 主题色文字，让人知道正在玩哪个主题
    var capX = 300, capW = 0;
    if (currentTheme) {
      var capTint = THEME_TINTS[currentTheme.id] || '#EDF0F2';
      var capColor = currentTheme.color || C.INK;
      var capText = currentTheme.name;
      capW = 17 + textWidth(capText, 11) + 10;
      capX = Math.max(300, 62 + textWidth(title, 28) + 18);
      if (capX + capW > 430) capX = 430 - capW; // 给 Fever 徽章留出位置
      fillRound(c, capX, 30, capW, 22, 11, capTint);
      c.fillStyle = capColor;
      c.beginPath(); c.arc(capX + 11, 41, 3, 0, Math.PI * 2); c.fill();
      drawText(c, capText, 11, capColor, capX + 17, 35.5, 'tl', '500');
    }

    // ---- Fever 徽章：连击 ≥4 出现，200ms 淡入 + scale .92→1，退出 180ms 淡出 ----
    if (g.feverShowLevel > 1 && g.feverBadgeAlpha > 0.01) {
      var fTxt = 'FEVER ×' + g.feverShowLevel;
      var fW = 14 + 6 + 5 + textWidth(fTxt, 11) + 12;
      var fX = Math.max(470, capX + capW + 10);
      if (fX + fW > 566) fX = 566 - fW;
      var fA = g.feverBadgeAlpha;
      var fScale = 0.92 + 0.08 * fA;
      var fTint = THEME_TINTS[currentTheme ? currentTheme.id : 'course'] || '#EDF0F2';
      c.save();
      c.globalAlpha = fA;
      c.translate(fX + fW / 2, 42);
      c.scale(fScale, fScale);
      c.translate(-(fX + fW / 2), -42);
      fillRound(c, fX, 30, fW, 24, 12, fTint);
      c.fillStyle = C.RED;
      c.beginPath(); c.arc(fX + 14, 42, 3, 0, Math.PI * 2); c.fill();
      drawText(c, fTxt, 11, C.RED, fX + 21, 36, 'tl', '600');
      c.restore();
    }

    // ---- 右侧四个数据块：得分 / 连击 / 剩余 / 倒计时，细竖线分隔 ----
    var ratio = g.remainRatio();
    var cs = Math.ceil(g.remain / 1000);
    var mm = String(Math.floor(cs / 60)).padStart(2, '0');
    var ss = String(cs % 60).padStart(2, '0');
    var stats = [
      ['得分', String(g.score), C.INK],
      ['连击', '×' + g.combo, (g.combo > 1 ? C.RED : C.INK)],
      ['剩余', g.remaining() + ' 对', C.INK],
      ['倒计时', mm + ':' + ss, (ratio <= 0.3 ? C.RED : C.INK)]
    ];
    var x0 = 588;
    for (var i = 0; i < stats.length; i++) {
      var x = x0 + i * 122;
      if (i) {
        c.strokeStyle = C.LINE; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x - 14, 28); c.lineTo(x - 14, 66); c.stroke();
      }
      drawText(c, stats[i][0], 11, C.FAINT, x, 29, 'tl', '400');
      drawText(c, stats[i][1], 22, stats[i][2], x, 46, 'tl', '600');
    }

    // ---- BGM 开关（♪）：默认关闭，状态存 localStorage ----
    var bgX = 1024, bgY = 33, bgS = 22;
    var bgHover = mouse.x >= bgX && mouse.x <= bgX + bgS && mouse.y >= bgY && mouse.y <= bgY + bgS;
    fillRound(c, bgX, bgY, bgS, bgS, bgS / 2,
              bgmOn ? (THEME_TINTS[currentTheme ? currentTheme.id : 'course'] || C.YEL_TINT)
                    : (bgHover ? HOVER_BG : C.SOFT_BG),
              bgmOn ? C.YELLOW : C.LINE, 1);
    drawText(c, '♪', 13, bgmOn ? C.YELLOW : C.FAINT, bgX + bgS / 2, bgY + 4, 'ct', '600');

    drawTimerBar(c, g, now);
    drawTrackAndRunner(c, g, now);
  }

  // 倒计时条：颜色按剩余比例在 GREEN→YELLOW→RED 之间做通道插值；<10% 呼吸
  function drawTimerBar(c, g, now) {
    var ratio = g.remainRatio();
    var x = TIMER_X, y = TIMER_Y, w = TIMER_W, h = TIMER_H, r = h / 2;
    fillRound(c, x, y, w, h, r, '#EDE8DC');
    var col;
    if (ratio > 0.5) col = C.GREEN;
    else if (ratio > 0.3) col = mixHex(C.YELLOW, C.GREEN, (ratio - 0.3) / 0.2);
    else if (ratio > 0.1) col = mixHex(C.RED, C.YELLOW, (ratio - 0.1) / 0.2);
    else col = C.RED;

    var fw = w * ratio;
    if (fw <= 0) return;
    var alpha = 1;
    if (ratio < 0.1) alpha = 0.80 + 0.20 * (0.5 + 0.5 * Math.sin(now / 260)); // 呼吸
    c.save();
    c.globalAlpha = alpha;
    fillRound(c, x, y, fw, h, r, col);
    // 填充顶部 1px 白色高光
    roundRect(c, x, y, fw, h, r);
    c.clip();
    c.fillStyle = 'rgba(255,255,255,0.40)';
    c.fillRect(x, y, fw, 1);
    c.restore();
  }


  // 画基础图形拼成的小人：影子、腿、身体、手臂、头、笑脸，无需图片资源
  function drawRunner(c, cx, footY, jumpH, cheer, now) {
    // 地面影子：跳得越高，影子越小
    var ss = Math.max(0.35, 1 - jumpH / 46);
    c.fillStyle = C.SHADOW;
    c.beginPath();
    c.ellipse(cx, TRACK_Y - 4 + 3, 15 * ss, 3 * ss, 0, 0, Math.PI * 2);
    c.fill();

    var by = footY - jumpH;   // 身体底部随跳跃上移
    var headR = 8;
    var headCy = by - 26;

    // 腿：跳跃时收起，落地时分开并轻微摆动
    c.strokeStyle = C.CORAL_DK; c.lineWidth = 3; c.lineCap = 'round';
    c.beginPath();
    if (jumpH > 6) {
      c.moveTo(cx - 4, by - 2); c.lineTo(cx - 8, by + 3);
      c.moveTo(cx + 4, by - 2); c.lineTo(cx + 8, by + 3);
    } else {
      var phase = Math.sin(now / 90) * 2;
      c.moveTo(cx - 3, by - 2); c.lineTo(cx - 5 + phase, by + 5);
      c.moveTo(cx + 3, by - 2); c.lineTo(cx + 5 - phase, by + 5);
    }
    c.stroke();

    // 身体：珊瑚红圆角外套 + 深色细描边
    fillRound(c, cx - 9, by - 20, 18, 19, 8, C.CORAL, C.CORAL_DK, 1);

    // 手臂：庆祝时上举成 V，平时自然下垂摆动
    c.strokeStyle = C.CORAL_DK; c.lineWidth = 3; c.beginPath();
    if (cheer) {
      c.moveTo(cx - 8, by - 16); c.lineTo(cx - 14, by - 27);
      c.moveTo(cx + 8, by - 16); c.lineTo(cx + 14, by - 27);
    } else {
      var swing = Math.sin(now / 90) * 3;
      c.moveTo(cx - 8, by - 16); c.lineTo(cx - 12, by - 6 + swing);
      c.moveTo(cx + 8, by - 16); c.lineTo(cx + 12, by - 6 - swing);
    }
    c.stroke();

    // 头（肤色）+ 头发（顶部弧）
    c.fillStyle = C.SKIN;
    c.beginPath(); c.arc(cx, headCy, headR, 0, Math.PI * 2); c.fill();
    c.strokeStyle = C.HAIR; c.lineWidth = 4;
    c.beginPath(); c.arc(cx, headCy, headR, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
    // 眼睛与笑脸
    c.fillStyle = C.HAIR;
    c.beginPath(); c.arc(cx - 3, headCy, 1, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(cx + 3, headCy, 1, 0, Math.PI * 2); c.fill();
    c.strokeStyle = C.HAIR; c.lineWidth = 1;
    c.beginPath(); c.ellipse(cx, headCy - 1 + 3.5, 4, 3.5, 0, 0.2, Math.PI - 0.2); c.stroke();
  }

  function drawTrackAndRunner(c, g, now) {
    var done = g.pairsDone;
    // 浅灰底槽
    fillRound(c, TRACK_X, TRACK_Y - TRACK_H / 2, TRACK_W, TRACK_H, TRACK_H / 2, C.TRACK_BG);
    // 绿色已完成段
    var innerX = TRACK_X + TRACK_MARGIN;
    var innerW = TRACK_W - 2 * TRACK_MARGIN;
    var filled = innerX - TRACK_X + Math.floor(innerW * done / PAIRS_TOTAL);
    if (filled > 0) {
      fillRound(c, TRACK_X, TRACK_Y - TRACK_H / 2, filled, TRACK_H, TRACK_H / 2, C.GREEN);
      // 完成段顶部 1px 白色高光，让绿色进度条有「实体」感
      c.save();
      roundRect(c, TRACK_X, TRACK_Y - TRACK_H / 2, filled, TRACK_H, TRACK_H / 2);
      c.clip();
      c.fillStyle = 'rgba(255,255,255,0.40)';
      c.fillRect(TRACK_X, TRACK_Y - TRACK_H / 2, filled, 1);
      c.restore();
    }
    // 里程碑小圆点（每 4 对一个）
    for (var i = 4; i < 16; i += 4) {
      var mx = innerX + Math.floor(innerW * i / 16);
      c.fillStyle = C.PANEL;
      c.beginPath(); c.arc(mx, TRACK_Y, 3, 0, Math.PI * 2); c.fill();
      c.strokeStyle = C.LINE; c.lineWidth = 1;
      c.beginPath(); c.arc(mx, TRACK_Y, 3, 0, Math.PI * 2); c.stroke();
    }
    // 起点 / 终点标签
    drawText(c, 'START', 11, C.FAINT, TRACK_X, TRACK_Y - 26, 'tl');
    drawText(c, '¡META!', 11, C.FAINT, TRACK_X + TRACK_W, TRACK_Y - 26, 'rt');

    // 跳跃高度：一次跳跃用抛物线（约 560ms，最高 26px），平时轻微上下浮动
    var age = now - g.runnerJumpStart;
    var jumpH;
    if (age >= 0 && age < JUMP_DURATION) {
      jumpH = Math.round(26 * Math.sin(Math.PI * age / JUMP_DURATION));
    } else {
      jumpH = Math.round(2 + 1.5 * Math.sin(now / 260));
    }
    var cheer = now < g.runnerCheerUntil;
    drawRunner(c, g.runnerX, TRACK_Y - TRACK_H / 2 + 2, jumpH, cheer, now);
  }

  // ---------------------------------------------------------------
  // 6.5 教育版绘制：特效 / 道具 / 搭配浮层 / 提示 / 三个新页面
  // ---------------------------------------------------------------

  // 粒子爆发：10 个封顶，550ms ease-out，alpha 0.9×(1-t)
  function drawBurst(c, g, now) {
    var b = g.burst;
    if (!b) return;
    var t = (now - b.start) / BURST_MS;
    if (t < 0 || t > 1) return;
    var ease = 1 - (1 - t) * (1 - t);
    var alpha = 0.9 * (1 - t);
    c.save();
    c.globalAlpha = Math.max(0, alpha);
    for (var i = 0; i < b.parts.length; i++) {
      var p = b.parts[i];
      var d = p.dist * ease;
      c.beginPath();
      c.arc(b.x + Math.cos(p.ang) * d, b.y + Math.sin(p.ang) * d, p.r, 0, Math.PI * 2);
      c.fillStyle = p.color;
      c.fill();
    }
    c.restore();
  }

  // COMBO ×N 浮字：600ms，0–80ms 淡入，400ms 后淡出，上浮 26px
  function drawComboPop(c, g, now) {
    var p = g.comboPop;
    if (!p) return;
    var t = (now - p.start) / 600;
    if (t < 0 || t > 1) return;
    var a = t < 0.133 ? t / 0.133 : (t > 0.667 ? (1 - t) / 0.333 : 1);
    var y = p.y - 26 * (1 - (1 - t) * (1 - t));
    c.save();
    c.globalAlpha = Math.max(0, Math.min(1, a));
    drawText(c, 'COMBO ×' + p.n, 16, (p.n >= 3 ? C.RED : C.INK), p.x, y, 'ct', '600');
    c.restore();
  }

  // 道具图标：炸弹（深褐圆 + 上弯引线 + 黄火花）
  function drawBombIcon(c, cx, cy, color) {
    c.beginPath();
    c.arc(cx, cy + 2, 8, 0, Math.PI * 2);
    c.fillStyle = color; c.fill();
    c.beginPath();
    c.moveTo(cx + 4, cy - 4);
    c.quadraticCurveTo(cx + 10, cy - 9, cx + 6, cy - 13);
    c.strokeStyle = color; c.lineWidth = 1.6; c.lineCap = 'round'; c.stroke();
    c.beginPath();
    c.arc(cx + 6, cy - 14, 1.8, 0, Math.PI * 2);
    c.fillStyle = (color === C.FAINT) ? C.FAINT : C.YELLOW;
    c.fill();
  }
  // 道具图标：彩虹（低饱和五色上半弧）
  function drawRainbowIcon(c, cx, cy, enabled) {
    for (var i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(cx, cy + 5, 15 - i * 2.2, Math.PI, Math.PI * 2);
      c.strokeStyle = enabled ? RAINBOW_COLORS[i] : C.FAINT;
      c.lineWidth = 1.9;
      c.stroke();
    }
  }

  // 两个道具 token（44px 圆），可用/不可用/待选三态 + 数量角标
  function drawItemToken(c, g, now, cx, kind) {
    var count = (kind === 'bomb') ? g.bombs : g.rainbows;
    var armed = (kind === 'rainbow' && g.rainbowArmed);
    var enabled = count > 0;
    var dx = mouse.x - cx, dy = mouse.y - ITEM_Y;
    var hover = Math.sqrt(dx * dx + dy * dy) <= ITEM_R;
    var cy = ITEM_Y;

    c.save();
    if (!enabled && !armed) c.globalAlpha = 0.45;
    // 底盘
    fillRound(c, cx - ITEM_R, cy - ITEM_R, ITEM_R * 2, ITEM_R * 2, ITEM_R,
              armed ? C.YEL_TINT : (hover && enabled ? HOVER_BG : C.SOFT_BG),
              armed ? C.YELLOW : C.LINE, armed ? 1.5 : 1);
    if (armed) {
      // 待选高亮：一圈极淡暖光
      c.save();
      c.shadowColor = hexA(C.YELLOW, 0.45);
      c.shadowBlur = 12;
      roundRect(c, cx - ITEM_R, cy - ITEM_R, ITEM_R * 2, ITEM_R * 2, ITEM_R);
      c.strokeStyle = hexA(C.YELLOW, 0.7); c.lineWidth = 1.5; c.stroke();
      c.restore();
    }
    // 图标
    var iconColor = enabled || armed ? C.BROWN : C.FAINT;
    if (kind === 'bomb') drawBombIcon(c, cx, cy, iconColor);
    else drawRainbowIcon(c, cx, cy, enabled || armed);
    c.restore();

    // 数量角标（0 不显示）
    if (count > 0) {
      c.beginPath();
      c.arc(cx + ITEM_R - 4, cy - ITEM_R + 4, 8.5, 0, Math.PI * 2);
      c.fillStyle = C.RED; c.fill();
      drawText(c, String(count), 11, '#FFFFFF', cx + ITEM_R - 4, cy - ITEM_R - 1, 'ct', '600');
    }
  }
  function drawItems(c, g, now) {
    drawItemToken(c, g, now, ITEM_BOMB_X, 'bomb');
    drawItemToken(c, g, now, ITEM_RAINBOW_X, 'rainbow');
    if (g.rainbowArmed) {
      drawText(c, '点任意一张牌，自动配对', 11, C.MUTED, ITEM_RAINBOW_X, ITEM_Y + ITEM_R + 5, 'ct', '400');
    }
  }

  // 「词组搭配」浮层：中心 (550,286)，380×84，淡入 160 / 停留 1500 / 淡出 260
  function drawCollocation(c, g, now) {
    var w = g.defineWord;
    if (!w) return;
    var meta = wordMeta(w.es);
    if (!meta.collocation) return;
    var age = now - g.defineStart;
    var total = COLLOC_IN + COLLOC_HOLD + COLLOC_OUT;
    if (age < 0 || age > total) return;
    var a = Math.min(1, age / COLLOC_IN, (total - age) / COLLOC_OUT);
    if (a <= 0) return;

    var x = COLLOC_CX - COLLOC_W / 2, y = COLLOC_CY - COLLOC_H / 2;
    var themeColor = (currentTheme && currentTheme.color) || C.RED;
    c.save();
    c.globalAlpha = a;
    // 单层阴影 + 暖白渐变
    c.save();
    c.shadowColor = 'rgba(' + SHADOW_RGB + ',0.12)';
    c.shadowBlur = 18; c.shadowOffsetY = 6; c.shadowOffsetX = 0;
    roundRect(c, x, y, COLLOC_W, COLLOC_H, 14);
    var grad = c.createLinearGradient(x, y, x, y + COLLOC_H);
    grad.addColorStop(0, '#FFFDFB');
    grad.addColorStop(1, '#FBF6EC');
    c.fillStyle = grad; c.fill();
    c.restore();
    roundRect(c, x, y, COLLOC_W, COLLOC_H, 14);
    c.strokeStyle = C.LINE; c.lineWidth = 1; c.stroke();
    // 左侧 4px 主题色竖条
    fillRound(c, x + 8, y + 14, 4, COLLOC_H - 28, 2, themeColor);
    drawText(c, clipText(w.es, 17, 300), 17, C.INK, x + 20, y + 14, 'tl', '600');
    drawText(c, clipText(meta.collocation, 13, 340), 13, themeColor, x + 20, y + 44, 'tl', '500');
    c.restore();
  }

  // 顶部小提示条（彩虹取消等）
  function drawToast(c, now) {
    var age = now - toast.start;
    if (!toast.text || age < 0 || age > toast.duration) return;
    var a = Math.min(1, age / 160, (toast.duration - age) / 260);
    if (a <= 0) return;
    var tw = textWidth(toast.text, 13) + 36;
    var x = 550 - tw / 2, y = 372;
    c.save();
    c.globalAlpha = a;
    fillRound(c, x, y, tw, 34, 17, C.PANEL, C.LINE, 1);
    drawText(c, toast.text, 13, C.INK, 550, y + 10, 'ct', '500');
    c.restore();
  }

  // 通关解锁文化卡浮层：emoji 大图 + 名称，1.2s 淡入淡出
  function drawUnlock(c, g, now) {
    if (!g.unlock) return;
    var age = now - g.unlock.start;
    if (age < 0 || age > 1200) return;
    var a = Math.min(1, age / 200, (1200 - age) / 200);
    if (a <= 0) return;
    var w = 340, h = 96, x = 550 - w / 2, y = 102;
    c.save();
    c.globalAlpha = a;
    c.save();
    c.shadowColor = 'rgba(' + SHADOW_RGB + ',0.14)';
    c.shadowBlur = 24; c.shadowOffsetY = 8; c.shadowOffsetX = 0;
    roundRect(c, x, y, w, h, 16);
    c.fillStyle = C.PANEL; c.fill();
    c.restore();
    roundRect(c, x, y, w, h, 16);
    c.strokeStyle = C.LINE; c.lineWidth = 1; c.stroke();
    drawText(c, '解锁文化卡牌', 11, C.MUTED, x + 20, y + 18, 'tl', '500');
    drawText(c, g.unlock.card.emoji || '🎴', 34, C.INK, x + 24, y + 42, 'tl', '400');
    drawText(c, clipText(g.unlock.card.name, 17, 230), 17, C.INK, x + 74, y + 46, 'tl', '600');
    c.restore();
  }

  function getThemeById(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return null;
  }

  // ---- 文化卡卡面：烘焙离屏缓存（主题 + 卡 + 是否已解锁）----
  var CULT_W = 220, CULT_H = 300, CULT_PAD = 14;
  var cultureFaceCache = {};
  function getCultureFace(themeId, card, owned) {
    var key = themeId + ':' + card.id + ':' + (owned ? 1 : 0);
    if (cultureFaceCache[key]) return cultureFaceCache[key];
    var off = document.createElement('canvas');
    off.width = (CULT_W + CULT_PAD * 2) * DPR;
    off.height = (CULT_H + CULT_PAD * 2) * DPR;
    var o = off.getContext('2d');
    o.scale(DPR, DPR);
    o.translate(CULT_PAD, CULT_PAD);

    var theme = getThemeById(themeId);
    var color = (theme && theme.color) || C.INK;
    var tint = THEME_TINTS[themeId] || '#EDF0F2';
    var w = CULT_W, h = CULT_H, r = 16;

    // 双层阴影
    o.save();
    o.shadowColor = 'rgba(' + SHADOW_RGB + ',0.10)';
    o.shadowBlur = 22; o.shadowOffsetY = 9;
    roundRect(o, 0, 0, w, h, r); o.fillStyle = '#FFFDFB'; o.fill();
    o.restore();
    o.save();
    o.shadowColor = 'rgba(' + SHADOW_RGB + ',0.08)';
    o.shadowBlur = 3; o.shadowOffsetY = 1;
    roundRect(o, 0, 0, w, h, r); o.fillStyle = '#FFFDFB'; o.fill();
    o.restore();

    // 卡体
    var grad = o.createLinearGradient(0, 0, 0, h);
    if (owned) { grad.addColorStop(0, '#FFFDFB'); grad.addColorStop(1, '#FBF6EC'); }
    else { grad.addColorStop(0, '#F6F2E8'); grad.addColorStop(1, '#EFE9DC'); }
    roundRect(o, 0, 0, w, h, r);
    o.fillStyle = grad; o.fill();
    o.strokeStyle = C.LINE; o.lineWidth = 1; o.stroke();
    // 顶部内高光 + 两端渐隐色条
    o.fillStyle = 'rgba(255,255,255,0.85)';
    o.fillRect(16, 1.5, w - 32, 1);
    var bar = o.createLinearGradient(16, 0, w - 16, 0);
    bar.addColorStop(0, hexA(color, 0));
    bar.addColorStop(0.16, color);
    bar.addColorStop(0.84, color);
    bar.addColorStop(1, hexA(color, 0));
    o.fillStyle = bar;
    o.fillRect(16, 0, w - 32, 3);

    if (owned) {
      // tint 圆盘 + emoji
      o.fillStyle = tint;
      o.beginPath(); o.arc(w / 2, 84, 54, 0, Math.PI * 2); o.fill();
      o.strokeStyle = hexA(color, 0.20); o.lineWidth = 1;
      o.beginPath(); o.arc(w / 2, 84, 54, 0, Math.PI * 2); o.stroke();
      drawText(o, card.emoji || '🎴', 60, C.INK, w / 2, 54, 'ct', '400');
      drawText(o, theme ? theme.name : '', 11, color, w / 2, 150, 'ct', '500');
      drawText(o, clipText(card.name, 20, 184), 20, C.INK, w / 2, 176, 'ct', '600');
      var lines = wrapText(card.desc || '', 12, 180, 2);
      for (var i = 0; i < lines.length; i++) {
        drawText(o, lines[i], 12, C.MUTED, w / 2, 206 + i * 17, 'ct', '400');
      }
    } else {
      // 未解锁：大问号 + 「待解锁」，不画锁图标
      drawText(o, '?', 64, C.FAINT, w / 2, 60, 'ct', '600');
      drawText(o, '待解锁', 20, C.MUTED, w / 2, 176, 'ct', '600');
      drawText(o, clipText('通关该主题即可解锁', 12, 184), 12, C.FAINT, w / 2, 206, 'ct', '400');
    }

    // 分隔线
    o.strokeStyle = C.LINE; o.lineWidth = 1;
    o.beginPath(); o.moveTo(24, 246); o.lineTo(w - 24, 246); o.stroke();
    // 底部状态胶囊
    var pillW = 64, pillH = 22;
    fillRound(o, w / 2 - pillW / 2, 262 - pillH / 2, pillW, pillH, pillH / 2,
              owned ? C.GREEN_TINT : '#F1ECE0');
    drawText(o, owned ? '已解锁' : '未解锁', 11, owned ? C.GREEN : C.FAINT,
             w / 2, 262 - 5.5, 'ct', '500');

    cultureFaceCache[key] = off;
    return off;
  }

  // ---- 文化图鉴页 ----
  var COLLECTION_CHIPS = [
    { id: 'course', label: '课程' }, { id: 'places', label: '城市' },
    { id: 'sights', label: '景点' }, { id: 'food', label: '美食' },
    { id: 'football', label: '足球' }, { id: 'people', label: '名人' }
  ];
  function collectionChipRects() {
    var out = [], x = 48, y = 100, h = 28;
    for (var i = 0; i < COLLECTION_CHIPS.length; i++) {
      var w = textWidth(COLLECTION_CHIPS[i].label, 12) + 26;
      out.push({ id: COLLECTION_CHIPS[i].id, label: COLLECTION_CHIPS[i].label, x: x, y: y, w: w, h: h });
      x += w + 8;
    }
    return out;
  }
  function drawCollection(c, now) {
    // 页眉
    fillRound(c, 48, 50, 3, 30, 2, C.RED);
    fillRound(c, 53, 50, 3, 30, 2, C.YELLOW);
    drawText(c, '文化图鉴', 34, C.INK, 68, 44, 'tl', '600');
    drawSpacedText(c, 'ARCHIVO CULTURAL', 69, 88, 12, C.FAINT, 1, '500', 'tl');
    drawText(c, '← 返回', 14, C.INK, 1052, 46, 'rt', '500');

    // 主题筛选 chip
    var rects = collectionChipRects();
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      var active = (r.id === collectionTheme);
      var hover = mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h;
      var th = getThemeById(r.id);
      var col = (th && th.color) || C.INK;
      var tint = THEME_TINTS[r.id] || '#EDF0F2';
      fillRound(c, r.x, r.y, r.w, r.h, 14,
                active ? tint : (hover ? HOVER_BG : C.SOFT_BG),
                active ? hexA(col, 0.35) : C.LINE, 1);
      drawText(c, r.label, 12, active ? col : C.MUTED, r.x + r.w / 2, r.y + 8, 'ct', '500');
    }

    // 进度
    var list = CULTURE_CARDS[collectionTheme] || [];
    var ownedN = 0;
    for (var k = 0; k < list.length; k++) if (cardOwned(collectionTheme, list[k].id)) ownedN++;
    drawText(c, '已收集 ' + ownedN + '/' + list.length, 12, C.MUTED, 1052, 106, 'rt', '500');
    drawText(c, '共 ' + cardsOwnedCount() + '/' + CARD_TOTAL + ' 张', 12, C.FAINT, 1052, 126, 'rt', '400');

    // 3 列网格
    for (var n = 0; n < list.length; n++) {
      var col2 = n % 3, row = Math.floor(n / 3);
      var cx = 180 + col2 * 260, cy = 146 + row * 330;
      // 注意：cardOwned 需要卡片 id，不是卡片对象
      var owned = cardOwned(collectionTheme, list[n].id);
      c.drawImage(getCultureFace(collectionTheme, list[n], owned),
                  cx - CULT_PAD, cy - CULT_PAD,
                  CULT_W + CULT_PAD * 2, CULT_H + CULT_PAD * 2);
    }
  }

  // ---- 错词本页 ----
  function wrongbookRows() {
    var list = wbEntries();
    // 最需要复习的排在前面：streak 少的优先，其次错误次数多的
    list.sort(function (a, b) {
      if ((a.streak || 0) !== (b.streak || 0)) return (a.streak || 0) - (b.streak || 0);
      return (b.wrong || 0) - (a.wrong || 0);
    });
    return list;
  }
  function drawWrongbook(c, now) {
    var list = wrongbookRows();
    var n = list.length;
    // 页眉
    fillRound(c, 48, 50, 3, 30, 2, C.RED);
    fillRound(c, 53, 50, 3, 30, 2, C.YELLOW);
    drawText(c, '错词本', 30, C.INK, 68, 46, 'tl', '600');
    drawSpacedText(c, 'MI LIBRETA DE ERRORES', 69, 84, 11, C.FAINT, 1, '500', 'tl');
    drawText(c, '← 返回', 14, C.INK, 1052, 46, 'rt', '500');

    // 「共 N 个错词」+「一键复习」
    drawText(c, '共 ' + n + ' 个错词', 13, C.MUTED, 940, 88, 'rt', '500');
    drawButton(c, 956, 78, 96, 30, '一键复习', 12, n > 0);

    // 分隔线
    c.strokeStyle = C.LINE; c.lineWidth = 1;
    c.beginPath(); c.moveTo(48, 124); c.lineTo(1052, 124); c.stroke();

    if (!n) {
      // 空状态：极简线性图标 + 两行文案
      var mx = 550, my = 336;
      c.strokeStyle = C.FAINT; c.lineWidth = 1.6; c.lineCap = 'round';
      roundRect(c, mx - 26, my - 20, 52, 44, 6); c.stroke();
      c.beginPath(); c.moveTo(mx - 26, my - 8); c.lineTo(mx + 26, my - 8); c.stroke();
      c.beginPath(); c.moveTo(mx - 10, my - 20); c.lineTo(mx - 10, my - 26);
      c.moveTo(mx + 10, my - 20); c.lineTo(mx + 10, my - 26); c.stroke();
      c.beginPath(); c.moveTo(mx - 14, my + 4); c.lineTo(mx + 2, my + 4);
      c.moveTo(mx - 14, my + 14); c.lineTo(mx + 8, my + 14); c.stroke();
      drawText(c, '还没有错词，继续保持！', 15, C.MUTED, 550, my + 52, 'ct', '500');
      drawText(c, '答错的词会自动收进这里', 12, C.FAINT, 550, my + 80, 'ct', '400');
      return;
    }

    var show = Math.min(n, WB_MAX_ROWS);
    for (var i = 0; i < show; i++) {
      var e = list[i];
      var y = 138 + i * 56;
      var st = posStyle(e.pos || 'other');
      drawText(c, String(i + 1), 11, C.FAINT, 48, y + 22, 'tl', '400');
      drawText(c, clipText(e.es || '', 18, 240), 18, C.INK, 88, y + 16, 'tl', '500');
      drawText(c, clipText(e.zh || '', 14, 190), 14, C.MUTED, 340, y + 20, 'tl', '400');
      c.beginPath(); c.arc(540, y + 28, 3.5, 0, Math.PI * 2);
      c.fillStyle = st.accent; c.fill();
      drawText(c, POS_LABEL[e.pos] || '其他', 12, C.MUTED, 550, y + 21, 'tl', '400');
      drawText(c, '连续答对 ' + (e.streak || 0) + '/3', 12, C.FAINT, 940, y + 21, 'rt', '400');
      // 「复习」pill
      var px = 982, py = y + 13, pw = 72, ph = 30;
      var hover = mouse.x >= px && mouse.x <= px + pw && mouse.y >= py && mouse.y <= py + ph;
      fillRound(c, px, py, pw, ph, ph / 2, hover ? HOVER_BG : C.SOFT_BG, C.LINE, 1);
      drawText(c, '复习', 12, C.INK, px + pw / 2, py + 8, 'ct', '500');
      // 行底线
      c.strokeStyle = C.LINE; c.lineWidth = 1;
      c.beginPath(); c.moveTo(48, y + 56); c.lineTo(1052, y + 56); c.stroke();
    }
    if (n > show) {
      drawText(c, '还有 ' + (n - show) + ' 个错词未显示 · 复习后会自动更新', 11, C.FAINT, 48, 726, 'tl', '400');
    }
  }

  // ---- 结算卡外框（胜利页 / 结束页共用几何：290,210,520,370 圆角 20）----
  function drawResultFrame(c) {
    // 半透明米白遮罩
    c.save();
    c.globalAlpha = 230 / 255;
    c.fillStyle = C.BG;
    c.fillRect(0, 0, W, H);
    c.restore();

    var bx = W / 2 - 260, by = H / 2 - 185, bw = 520, bh = 370, br = 20;
    c.save();
    c.shadowColor = 'rgba(' + SHADOW_RGB + ',0.14)';
    c.shadowBlur = 40; c.shadowOffsetY = 16; c.shadowOffsetX = 0;
    roundRect(c, bx, by, bw, bh, br);
    c.fillStyle = C.PANEL; c.fill();
    c.restore();
    c.save();
    c.shadowColor = 'rgba(' + SHADOW_RGB + ',0.10)';
    c.shadowBlur = 4; c.shadowOffsetY = 2; c.shadowOffsetX = 0;
    roundRect(c, bx, by, bw, bh, br);
    c.fillStyle = C.PANEL; c.fill();
    c.restore();
    roundRect(c, bx, by, bw, bh, br);
    c.fillStyle = C.PANEL; c.fill();
    c.strokeStyle = C.LINE; c.lineWidth = 1; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fillRect(bx + 22, by + 1.5, bw - 44, 1);

    // 顶部红带：厚 3px、两端渐隐
    var band = c.createLinearGradient(bx + 60, 0, bx + bw - 60, 0);
    band.addColorStop(0, hexA(C.RED, 0));
    band.addColorStop(0.2, C.RED);
    band.addColorStop(0.8, C.RED);
    band.addColorStop(1, hexA(C.RED, 0));
    c.fillStyle = band;
    c.fillRect(bx + 60, by, bw - 120, 3);
    return { bx: bx, by: by, bw: bw, bh: bh };
  }

  // ---- 倒计时归零：结束页 ----
  function drawGameOver(c, g, now) {
    var f = drawResultFrame(c);
    var bx = f.bx, by = f.by, bw = f.bw;
    drawText(c, '¡ S E   A C A B Ó !', 13, C.RED, W / 2, by + 34, 'ct', '500');
    drawText(c, '时间到', 30, C.INK, W / 2, by + 62, 'ct', '600');
    drawText(c, '再来一局，把握住节奏', 13, C.MUTED, W / 2, by + 112, 'ct', '400');

    var lines = [
      ['得分', String(g.score), C.INK],
      ['记住词数', String(g.pairsDone), C.INK],
      ['错词数', String(g.wrongAdded), C.RED]
    ];
    for (var i = 0; i < lines.length; i++) {
      var y = by + 158 + i * 40;
      drawText(c, lines[i][0], 13, C.MUTED, bx + 90, y, 'tl', '400');
      drawText(c, lines[i][1], 22, lines[i][2], bx + bw - 90, y - 5, 'rt', '600');
      if (i < 2) {
        c.strokeStyle = C.LINE; c.lineWidth = 1;
        c.beginPath(); c.moveTo(bx + 90, y + 26); c.lineTo(bx + bw - 90, y + 26); c.stroke();
      }
    }
    drawButton(c, W / 2 - 116, H / 2 + 110, 110, 42, '再来一次');
    drawButton(c, W / 2 + 6, H / 2 + 110, 110, 42, '← 返回主题', 14);
  }

  function drawBoard(c, g, now) {
    // ---- 桌垫：把 32 张牌归组成一块「垫子」，弱化 8×4 的表格感 ----
    var matX = 32, matY = 150, matW = 1036, matH = 496, matR = 20;
    fillRound(c, matX, matY, matW, matH, matR, C.SOFT_BG);
    // 1px 内描边（半像素对齐，避免发虚）
    roundRect(c, matX + 0.5, matY + 0.5, matW - 1, matH - 1, matR);
    c.strokeStyle = '#EDE7DB'; c.lineWidth = 1; c.stroke();
    // 顶部 14px 向下渐变内阴影，制造「垫子微微下陷」的深度
    var matShade = c.createLinearGradient(0, matY, 0, matY + 14);
    matShade.addColorStop(0, 'rgba(' + SHADOW_RGB + ',0.05)');
    matShade.addColorStop(1, 'rgba(' + SHADOW_RGB + ',0)');
    c.save();
    roundRect(c, matX, matY, matW, matH, matR);
    c.clip();
    c.fillStyle = matShade;
    c.fillRect(matX, matY, matW, 14);
    c.restore();

    var fullW = CARD_W + CARD_PAD * 2;   // 含阴影留白的离屏 surface 尺寸
    var fullH = CARD_H + CARD_PAD * 2;

    for (var i = 0; i < g.cards.length; i++) {
      var card = g.cards[i];
      if (!card) continue;
      var col = i % COLS, row = Math.floor(i / COLS);
      var x = BOARD_X + col * (CARD_W + GAP_X);
      var y = BOARD_Y + row * (CARD_H + GAP_Y);

      // ---- 配对成功：整体缩放 + 淡出 + 轻微上移（阴影随 surface 一起缩放）----
      if (card.state === 'matched') {
        var tm = Math.min(1, (now - card.animStart) / MATCH_DURATION);
        var scale = 1 + 0.12 * tm;
        c.save();
        c.globalAlpha = 1 - tm;
        c.translate(x + CARD_W / 2, y + CARD_H / 2 - 6 * tm);
        c.scale(scale, scale);
        c.drawImage(card.surface, -(CARD_W / 2 + CARD_PAD), -(CARD_H / 2 + CARD_PAD), fullW, fullH);
        c.restore();
        continue;
      }

      // ---- 失败抖动：正弦衰减，0.38 秒落回原位 ----
      if (card.state === 'wrong') {
        var tw = Math.min(1, (now - card.animStart) / WRONG_DURATION);
        x += Math.trunc(Math.sin(tw * 42) * 8 * (1 - tw));
      }

      var isSel = (card.state === 'selected');

      c.save();
      if (isSel) {
        // 选中：绕卡片中心放大 1.02 并上浮 2px
        c.translate(x + CARD_W / 2, y + CARD_H / 2);
        c.scale(1.02, 1.02);
        c.translate(-(x + CARD_W / 2), -(y + CARD_H / 2) - 2);
        // 柔红光环：先画一层带红色投影的淡红圆角矩形，卡片本体随后覆盖其上
        c.save();
        c.shadowColor = 'rgba(172,62,60,0.35)';
        c.shadowBlur = 12; c.shadowOffsetX = 0; c.shadowOffsetY = 0;
        roundRect(c, x - 1, y - 1, CARD_W + 2, CARD_H + 2, CARD_RADIUS + 1);
        c.fillStyle = 'rgba(172,62,60,0.06)';
        c.fill();
        c.restore();
      }

      // 卡片本体：surface 四周有 10px 留白（容纳烘焙阴影），反向偏移还原到卡片原位
      c.drawImage(card.surface, x - CARD_PAD, y - CARD_PAD, fullW, fullH);

      if (isSel) {
        // 选中：1.5px 柔红描边（替代原来的 2px 硬描边）
        fillRound(c, x - 1, y - 1, CARD_W + 2, CARD_H + 2, CARD_RADIUS + 1,
                  null, 'rgba(172,62,60,0.90)', 1.5);
      } else if (card.state === 'wrong') {
        // 失败：极淡红底 + 柔红描边，柔和提示而不刺眼
        roundRect(c, x, y, CARD_W, CARD_H, CARD_RADIUS);
        c.fillStyle = 'rgba(190,130,130,0.06)';
        c.fill();
        fillRound(c, x - 1, y - 1, CARD_W + 2, CARD_H + 2, CARD_RADIUS + 1,
                  null, 'rgba(190,130,130,0.80)', 1.5);
      }
      c.restore();
    }
  }

  // 按钮：暖白底 + 细描边；hover 上浮 1px 并带柔和投影，pressed 取消上浮收阴影
  // size 可选，默认 15px；enabled=false 时整体 45% 透明且不响应 hover
  function drawButton(c, x, y, w, h, label, size, enabled) {
    if (enabled === undefined) enabled = true;
    var hover = enabled && mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
    var press = hover && isPressed;
    var by = (hover && !press) ? y - 1 : y;
    var bg = hover ? HOVER_BG : C.SOFT_BG;
    var stroke = hover ? '#D8D2C5' : C.LINE;

    c.save();
    if (!enabled) c.globalAlpha = 0.45;

    // hover 且未按下时先画一层投影（按下则收掉，形成「压下去」的实感）
    if (hover && !press) {
      c.save();
      c.shadowColor = 'rgba(' + SHADOW_RGB + ',0.10)';
      c.shadowBlur = 10; c.shadowOffsetY = 4; c.shadowOffsetX = 0;
      roundRect(c, x, by, w, h, 10);
      c.fillStyle = bg; c.fill();
      c.restore();
    }

    roundRect(c, x, by, w, h, 10);
    c.fillStyle = bg; c.fill();
    c.strokeStyle = stroke; c.lineWidth = 1; c.stroke();
    drawText(c, label, size || 15, enabled ? C.INK : C.FAINT, x + w / 2, by + h / 2, 'center', '500');
    c.restore();
  }

  // 小喇叭图标（几何绘制，不依赖 emoji 字体）
  function drawSpeakerIcon(c, x, y, s, color) {
    var cx = x + s / 2, cy = y + s / 2;
    c.save();
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 1.4;
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx - 6, cy - 2.5);
    c.lineTo(cx - 2.5, cy - 2.5);
    c.lineTo(cx + 1.5, cy - 6);
    c.lineTo(cx + 1.5, cy + 6);
    c.lineTo(cx - 2.5, cy + 2.5);
    c.lineTo(cx - 6, cy + 2.5);
    c.closePath();
    c.fill();
    c.beginPath(); c.arc(cx + 2, cy, 5, -0.9, 0.9); c.stroke();
    c.beginPath(); c.arc(cx + 2, cy, 8.5, -0.9, 0.9); c.stroke();
    c.restore();
  }

  function drawBottom(c, g, now) {
    var by = BOTTOM_Y;
    // 面板宽 740→600，右侧让出两个道具 token 的位置
    fillRound(c, PANEL_X, by, PANEL_W, 86, 12, C.PANEL, C.LINE, 1);

    var word = g.defineWord;
    var age = now - g.defineStart;
    if (word && !g.won && !g.timeUp && age >= 0 && age <= DEFINE_DURATION) {
      var meta = wordMeta(word.es);
      // 柔和淡入淡出，避免释义卡片突然出现 / 消失
      var alpha = Math.min(1, age / 180, (DEFINE_DURATION - age) / 320);
      c.save();
      c.globalAlpha = Math.max(0, alpha);
      // 裁到面板圆角内，避免覆盖层把圆角切出直角
      roundRect(c, PANEL_X, by, PANEL_W, 86, 12);
      c.clip();
      c.fillStyle = C.PANEL;
      c.fillRect(PANEL_X, by, PANEL_W, 86);

      fillRound(c, 58, by + 11, 3, 64, 2, C.RED);                // 左细线锚点
      drawText(c, clipText(word.es, 22, 420), 22, C.INK, 74, by + 7, 'tl', '600'); // 西语词
      drawText(c, clipText(word.zh, 15, 420), 15, C.RED, 74, by + 39, 'tl', '500'); // 中文释义
      // 类别胶囊 + 词性小标签（都在面板右上）
      // 去重规则：① 词性为「其他」时无信息量，不画；② cat 与词性同名（或 cat 本身就是词性词）
      // 时只画 cat 胶囊，避免出现「形容词 形容词」；③ 其余情况两者都画（如 cat=美食 + 阴性名词）。
      var posLabel = POS_LABEL[meta.pos] || '其他';
      var catText = String(word.cat || '').trim();
      var catRight = 600;
      var catIsPos = (catText === posLabel) || (POS_WORDS.indexOf(catText) >= 0);
      var showPos = (posLabel !== '其他') && (catText !== '') && !catIsPos;
      if (catText) {
        var catW = textWidth(catText, 11) + 18;
        fillRound(c, catRight - catW, by + 10, catW, 20, 10, C.YEL_TINT);
        drawText(c, catText, 11, C.YELLOW, catRight - catW + 9, by + 14, 'tl', '500');
        if (showPos) {
          drawText(c, posLabel, 11, C.MUTED, catRight - catW - 10, by + 14, 'rt', '400');
        }
      } else if (posLabel !== '其他') {
        // 没有类别胶囊时，词性标签单独贴右
        drawText(c, posLabel, 11, C.MUTED, catRight, by + 14, 'rt', '400');
      }
      // 例句 / 笔记
      if (word.note) {
        drawText(c, clipText(word.note, 12, 560), 12, C.MUTED, 74, by + 64, 'tl', '400');
      }
      c.restore();
    } else {
      drawText(c, '点击两张卡片，找出西语与中文的对应关系', 14, C.MUTED,
               PANEL_X + PANEL_W / 2, by + 86 / 2 - 10, 'center', '400');
      drawText(c, '配对成功后，这里会显示释义、词性与搭配', 12, C.FAINT,
               PANEL_X + PANEL_W / 2, by + 86 / 2 + 14, 'center', '400');
    }

    // 🔊 重播发音按钮（24×24）
    var spHover = mouse.x >= SPEAKER_X && mouse.x <= SPEAKER_X + SPEAKER_S &&
                  mouse.y >= by + SPEAKER_Y_OFF && mouse.y <= by + SPEAKER_Y_OFF + SPEAKER_S;
    if (spHover) fillRound(c, SPEAKER_X, by + SPEAKER_Y_OFF, SPEAKER_S, SPEAKER_S, 7, HOVER_BG);
    drawSpeakerIcon(c, SPEAKER_X, by + SPEAKER_Y_OFF, SPEAKER_S, word ? C.MUTED : C.FAINT);

    // 道具 token
    drawItems(c, g, now);

    drawButton(c, 820, by + 22, 110, 42, '重新开始');
    drawButton(c, 946, by + 22, 110, 42, '← 返回主题', 14);
  }

  function drawVictory(c, g) {
    // 与结束页共用同一套结算卡外框（遮罩 + 双层阴影 + 顶部渐隐红带）
    var f = drawResultFrame(c);
    var bx = f.bx, by = f.by, bw = f.bw;

    // 祝贺语与标题
    drawText(c, '¡ M U Y   B I E N !', 13, C.RED, W / 2, by + 34, 'ct', '500');
    drawText(c, '全部配对完成', 30, C.INK, W / 2, by + 62, 'ct', '600');
    drawText(c, '你记住了 16 个西语单词', 13, C.MUTED, W / 2, by + 112, 'ct', '400');

    var secs = Math.floor(g.winTime);
    var mm = String(Math.floor(secs / 60)).padStart(2, '0');
    var ss = String(secs % 60).padStart(2, '0');
    var lines = [
      ['总分', String(g.score)],
      ['用时', mm + ':' + ss],
      ['最大连击', '×' + g.maxCombo]
    ];
    for (var i = 0; i < lines.length; i++) {
      var y = by + 158 + i * 40;
      drawText(c, lines[i][0], 13, C.MUTED, bx + 90, y, 'tl', '400');
      drawText(c, lines[i][1], 22, C.INK, bx + bw - 90, y - 5, 'rt', '600');
      if (i < 2) {
        c.strokeStyle = C.LINE; c.lineWidth = 1;
        c.beginPath(); c.moveTo(bx + 90, y + 26); c.lineTo(bx + bw - 90, y + 26); c.stroke();
      }
    }
    drawButton(c, W / 2 - 116, H / 2 + 110, 110, 42, '再玩一次');
    drawButton(c, W / 2 + 6, H / 2 + 110, 110, 42, '← 选其他主题', 14);
  }

  // ---------------------------------------------------------------
  // 7. 初始化、输入与主循环
  // ---------------------------------------------------------------
  // 主题底色调（按 id）：供卡片图标底盘 / 词数角标淡底使用
  var THEME_TINTS = {
    course: '#EDF0F2', places: '#FAEFED', sights: '#FAF4E6',
    food: '#ECF5EE', football: '#EAF1F5', people: '#EFECF4'
  };

  // 构造完整主题清单：第 1 项为课程词汇（手写），其余来自 themes_data.js
  function buildThemes() {
    var list = [];
    var courseWords = (window.SPANISH_WORDS && window.SPANISH_WORDS.length)
      ? window.SPANISH_WORDS : FALLBACK_WORDS;
    list.push({
      id: 'course', name: '课程词汇', subtitle: 'V O C A B U L A R I O',
      icon: 'book', color: '#41586B',
      desc: '课本复习资料里的 126 个高频词',
      words: courseWords
    });
    var extra = window.SPANISH_THEMES || [];
    for (var i = 0; i < extra.length; i++) list.push(extra[i]);
    return list;
  }
  var THEMES = buildThemes();

  // 视图状态机：'themes' 主题选择 / 'playing' 游戏 / 'collection' 文化图鉴
  //            / 'wrongbook' 错词本 / 'gameover' 倒计时归零结算
  var view = 'themes';
  var currentTheme = null;
  var collectionTheme = 'course'; // 文化图鉴当前筛选的主题
  var TRANSITION_DURATION = 180;  // 切换淡入时长（毫秒）
  var transitionStart = -10000;   // 过去的时间点，表示当前不在切换动画中
  var g = null;                   // 游戏实例，进入主题时才创建

  // 全局复习词池：把错词本里所有词收集成可玩的词条（不足 16 用各主题随机词补齐）
  // 每个词条保留原始 themeId，答错时才能写回它原本所属的主题
  function reviewPool() {
    var entries = wbEntries();
    var out = [], seen = {};
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e || !e.es || seen[e.es]) continue;
      seen[e.es] = 1;
      out.push({
        id: 'wb_' + i, es: e.es, zh: e.zh || '', cat: e.cat || '', note: e.note || '',
        theme: e.theme || 'course'
      });
    }
    shuffleInPlace(out);
    if (out.length >= PAIRS_TOTAL) return out.slice(0, PAIRS_TOTAL);

    // 补齐：从全部主题词库随机抽未出现过的词
    var all = [];
    for (var t = 0; t < THEMES.length; t++) {
      var ws = THEMES[t].words || [];
      for (var w = 0; w < ws.length; w++) {
        all.push({ w: ws[w], themeId: THEMES[t].id });
      }
    }
    shuffleInPlace(all);
    for (var j = 0; j < all.length && out.length < PAIRS_TOTAL; j++) {
      if (seen[all[j].w.es]) continue;
      seen[all[j].w.es] = 1;
      out.push({
        id: 'rv_' + j, es: all[j].w.es, zh: all[j].w.zh,
        cat: all[j].w.cat, note: all[j].w.note, theme: all[j].themeId
      });
    }
    return out.slice(0, PAIRS_TOTAL);
  }

  // 进入某主题：新建 Game 并切到游戏页，触发 180ms 淡入
  function enterTheme(theme, now) {
    if (!theme) return;
    currentTheme = theme;
    var words = (theme.words && theme.words.length) ? theme.words : FALLBACK_WORDS;
    if (theme.id === 'review') words = reviewPool();
    g = new Game(words, theme.id);
    view = 'playing';
    transitionStart = now;
  }
  // 同一主题再来一局（重新抽词 / 复习模式重新收集错词）
  function restartGame(now) {
    if (!currentTheme) { goThemes(now); return; }
    enterTheme(currentTheme, now);
  }
  // 返回主题选择页
  function goThemes(now) {
    view = 'themes';
    transitionStart = now;
  }
  // 进入文化图鉴
  function enterCollection(now) {
    view = 'collection';
    transitionStart = now;
  }
  // 进入错词本
  function enterWrongbook(now) {
    view = 'wrongbook';
    transitionStart = now;
  }
  // 一键复习：把全部错词组成一局（词池为空则不开局）
  function startReview(now) {
    if (wbCount() <= 0) return;
    enterTheme({
      id: 'review', name: '错词复习', subtitle: 'R E P A S O',
      icon: 'book', color: '#41586B',
      desc: '把错词本里的词再练一遍',
      words: reviewPool()
    }, now);
  }

  // 屏幕坐标 → 逻辑坐标：与 game.py 的鼠标点击判定使用同一套坐标系
  function toLogical(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (W / r.width),
      y: (e.clientY - r.top) * (H / r.height)
    };
  }
  function hit(p, x, y, w, h) {
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
  }

  canvas.addEventListener('mousemove', function (e) {
    var p = toLogical(e); mouse.x = p.x; mouse.y = p.y;
  });
  canvas.addEventListener('mouseleave', function () {
    mouse.x = -999; mouse.y = -999;
    isPressed = false;
  });
  canvas.addEventListener('pointerup', function () { isPressed = false; });
  canvas.addEventListener('pointercancel', function () { isPressed = false; });
  canvas.addEventListener('pointerdown', function (e) {
    var p = toLogical(e);
    mouse.x = p.x; mouse.y = p.y;
    isPressed = true;
    unlockAudio(); // 浏览器要求用户手势后才能播放音频
    var now = performance.now();

    // ---- 主题选择页：6 张主题卡 + 页脚两个入口 ----
    if (view === 'themes') {
      for (var i = 0; i < THEMES.length && i < 6; i++) {
        var col = i % 3, row = Math.floor(i / 3);
        var cardX = 48 + col * 346;   // 列 x = 48 / 394 / 740
        var cardY = 158 + row * 264;  // 行 y = 158 / 422
        if (hit(p, cardX, cardY, 312, 232)) { enterTheme(THEMES[i], now); return; }
      }
      var fr = themeFooterRects();
      if (hit(p, fr.collection.x, fr.collection.y, fr.collection.w, fr.collection.h)) {
        enterCollection(now); return;
      }
      if (hit(p, fr.wrongbook.x, fr.wrongbook.y, fr.wrongbook.w, fr.wrongbook.h)) {
        enterWrongbook(now); return;
      }
      return;
    }

    // ---- 文化图鉴：返回 + 主题筛选 chip ----
    if (view === 'collection') {
      if (hit(p, 972, 38, 80, 30)) { goThemes(now); return; }
      var chips = collectionChipRects();
      for (var c = 0; c < chips.length; c++) {
        var r = chips[c];
        if (hit(p, r.x, r.y, r.w, r.h)) { collectionTheme = r.id; return; }
      }
      return;
    }

    // ---- 错词本：返回 + 一键复习 + 行内复习 ----
    if (view === 'wrongbook') {
      if (hit(p, 972, 38, 80, 30)) { goThemes(now); return; }
      if (hit(p, 956, 78, 96, 30)) { startReview(now); return; }
      var rows = wrongbookRows();
      var showN = Math.min(rows.length, WB_MAX_ROWS);
      for (var k = 0; k < showN; k++) {
        var ry = 138 + k * 56;
        if (hit(p, 982, ry + 13, 72, 30)) {
          var th = getThemeById(rows[k].theme) || THEMES[0];
          enterTheme(th, now);
          return;
        }
      }
      return;
    }

    // ---- 倒计时结束页：再来一次 / 返回主题 ----
    if (view === 'gameover') {
      if (hit(p, W / 2 - 116, H / 2 + 110, 110, 42)) { restartGame(now); return; }
      if (hit(p, W / 2 + 6, H / 2 + 110, 110, 42)) { goThemes(now); return; }
      return;
    }

    // ---- 游戏页 ----
    if (!g) { goThemes(now); return; }
    if (g.won) {
      if (hit(p, W / 2 - 116, H / 2 + 110, 110, 42)) { restartGame(now); return; }
      if (hit(p, W / 2 + 6, H / 2 + 110, 110, 42)) { goThemes(now); return; }
      return;
    }

    // BGM 开关（♪）
    if (hit(p, 1024, 33, 22, 22)) { bgmToggle(); return; }
    // 🔈 重播发音
    if (hit(p, SPEAKER_X, BOTTOM_Y + SPEAKER_Y_OFF, SPEAKER_S, SPEAKER_S)) {
      if (g.defineWord) ttsSpeak(g.defineWord.es);
      return;
    }
    // 道具 token：炸弹 / 彩虹（圆形热区）
    var dbx = p.x - ITEM_BOMB_X, dby = p.y - ITEM_Y;
    if (Math.sqrt(dbx * dbx + dby * dby) <= ITEM_R) {
      if (g.bombs > 0) g.useBomb(now); else showToast('连击到 3 的倍数可获得炸弹', now);
      return;
    }
    var drx = p.x - ITEM_RAINBOW_X, dry = p.y - ITEM_Y;
    if (Math.sqrt(drx * drx + dry * dry) <= ITEM_R) {
      if (g.rainbows > 0) {
        if (!g.rainbowArmed) g.armRainbow(now);
      } else {
        showToast('连击到 5 的倍数可获得彩虹', now);
      }
      return;
    }
    // 底部按钮：重新开始 / 返回主题
    if (hit(p, 820, BOTTOM_Y + 22, 110, 42)) { g.reset(); return; }
    if (hit(p, 946, BOTTOM_Y + 22, 110, 42)) { goThemes(now); return; }

    g.handleClick(p.x, p.y, now);
  });

  // Fever 暖光：满画布一层极淡暖色（≤0.06），只加「热度」不加艳色
  function drawFeverAura(c, g) {
    if (!g || !(g.feverAura > 0.005)) return;
    c.save();
    c.globalAlpha = 0.06 * Math.min(1, g.feverAura);
    c.fillStyle = '#FFE2BE';
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  // 主循环：requestAnimationFrame 驱动，所有动画由时间戳控制，禁止 setTimeout 做帧动画
  function frame(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); // 每帧重置变换，避免状态残留
    ctx.clearRect(0, 0, W, H);
    // 温润纸感底图：暖白底 + 径向提亮 + 边缘暗角 + 纸纹颗粒（全部缓存复用）
    drawBackground(ctx);

    if (view === 'themes') {
      // 主题选择页：只画主题卡片，不需要跑道小人
      drawThemeSelect(ctx, now);
    } else if (view === 'collection') {
      drawCollection(ctx, now);
    } else if (view === 'wrongbook') {
      drawWrongbook(ctx, now);
    } else if (g) {
      // playing / gameover 共用同一套牌面；gameover 时冻结状态，不再推进倒计时
      if (view === 'playing') g.update(now);
      drawFeverAura(ctx, g);
      drawHud(ctx, g, now);
      drawBoard(ctx, g, now);
      drawBottom(ctx, g, now);
      drawBurst(ctx, g, now);
      drawComboPop(ctx, g, now);
      drawCollocation(ctx, g, now);
      if (view === 'playing' && g.won) drawVictory(ctx, g);
      if (view === 'gameover') drawGameOver(ctx, g, now);
      drawUnlock(ctx, g, now);
      drawToast(ctx, now);
    }

    // 切换淡入：用米白覆盖层从 alpha=1 渐隐到 0（约 180ms）
    var age = now - transitionStart;
    if (age >= 0 && age < TRANSITION_DURATION) {
      ctx.save();
      ctx.globalAlpha = 1 - age / TRANSITION_DURATION;
      ctx.fillStyle = C.BG;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
