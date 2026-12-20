'use strict';

const COLOR_HEX = {
  red: '#d64545',
  gold: '#f2c14e',
  blue: '#4e9af2',
  green: '#3fae6a',
  pink: '#f27bb5',
  purple: '#9b6ef2',
};

// 挂饰在树上的位置（百分比坐标，越靠下越宽）
const ORNAMENT_SPOTS = [
  [50, 13], [38, 24], [63, 27], [30, 40], [68, 42], [44, 50],
  [24, 58], [58, 60], [76, 58], [36, 70], [64, 72], [20, 80],
  [48, 82], [80, 80], [32, 92], [58, 92], [84, 90], [44, 34],
];

let cfg = { maxNameLength: 20, maxContentLength: 200, adminEnabled: false, colors: Object.keys(COLOR_HEX) };
let selectedColor = 'red';
let messages = [];
let adminToken = sessionStorage.getItem('adminToken') || '';
const liked = new Set(JSON.parse(localStorage.getItem('likedIds') || '[]'));

const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

function fmtTime(iso) {
  // SQLite 存的是 UTC，补上 Z 再按本地时区显示
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  return d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderCountdown() {
  const now = new Date();
  const year = now.getFullYear();
  let target = new Date(year, 11, 25);
  if (now > new Date(year, 11, 26)) target = new Date(year + 1, 11, 25);
  const el = $('countdown');
  if (now.getMonth() === 11 && now.getDate() === 25) {
    el.textContent = '🎅 今天就是圣诞节，圣诞快乐！';
    return;
  }
  const days = Math.ceil((target - now) / 86400000);
  el.textContent = `距离圣诞节还有 ${days} 天`;
}

function renderColors() {
  const row = $('colorRow');
  row.innerHTML = '';
  for (const color of cfg.colors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.style.background = COLOR_HEX[color] || '#ccc';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(color === selectedColor));
    btn.setAttribute('aria-label', color);
    btn.addEventListener('click', () => {
      selectedColor = color;
      renderColors();
    });
    row.appendChild(btn);
  }
}

function renderTree() {
  const tree = $('tree');
  tree.innerHTML = '';
  messages.slice(0, ORNAMENT_SPOTS.length).forEach((msg, i) => {
    const [x, y] = ORNAMENT_SPOTS[i];
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'ornament';
    dot.style.left = x + '%';
    dot.style.top = y + '%';
    dot.style.background = COLOR_HEX[msg.color] || COLOR_HEX.red;
    dot.title = `${msg.name}：${msg.content}`;
    const label = document.createElement('span');
    label.className = 'ornament-name' + (x < 50 ? ' left' : '');
    label.textContent = msg.name;
    dot.appendChild(label);
    dot.addEventListener('click', () => openBlessing(msg));
    tree.appendChild(dot);
  });
}

async function renderPending() {
  const box = $('pendingBox');
  if (!adminToken) { box.hidden = true; box.innerHTML = ''; return; }
  try {
    const { messages: pending } = await api('/api/admin/pending', {
      headers: { 'x-admin-token': adminToken },
    });
    box.innerHTML = '';
    box.hidden = pending.length === 0;
    if (!pending.length) return;
    const head = document.createElement('p');
    head.className = 'pending-head';
    head.textContent = `待审核 ${pending.length} 条`;
    box.appendChild(head);
    for (const msg of pending) {
      const row = document.createElement('div');
      row.className = 'pending-row';
      const text = document.createElement('span');
      text.textContent = `${msg.name}：${msg.content}`;
      const ok = document.createElement('button');
      ok.type = 'button'; ok.className = 'like'; ok.textContent = '通过';
      ok.addEventListener('click', async () => {
        await api(`/api/admin/messages/${msg.id}/approve`, {
          method: 'POST', body: '{}', headers: { 'x-admin-token': adminToken },
        });
        await loadMessages();
      });
      const no = document.createElement('button');
      no.type = 'button'; no.className = 'del'; no.textContent = '删除';
      no.addEventListener('click', async () => {
        await api(`/api/messages/${msg.id}`, {
          method: 'DELETE', headers: { 'x-admin-token': adminToken },
        });
        await loadMessages();
      });
      row.append(text, ok, no);
      box.appendChild(row);
    }
  } catch { box.hidden = true; }
}

function renderMessages() {
  renderPending();
  const box = $('messages');
  box.innerHTML = '';
  $('empty').hidden = messages.length > 0;
  $('count').textContent = messages.length ? `· 共 ${messages.length} 条` : '';
  $('treeCount').textContent = `🎄 树上已挂 ${messages.length} 颗`;

  for (const msg of messages) {
    const card = document.createElement('article');
    card.className = 'msg';
    card.dataset.msgId = msg.id;
    card.style.borderTopColor = COLOR_HEX[msg.color] || COLOR_HEX.red;

    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = msg.name;

    const what = document.createElement('div');
    what.className = 'what folded';
    what.textContent = msg.content;

    let foldBtn = null;
    if (msg.content.length > 60) {
      foldBtn = document.createElement('button');
      foldBtn.type = 'button';
      foldBtn.className = 'fold-btn';
      foldBtn.textContent = '展开全文';
      foldBtn.addEventListener('click', () => {
        const folded = what.classList.toggle('folded');
        foldBtn.textContent = folded ? '展开全文' : '收起';
      });
    }

    const meta = document.createElement('div');
    meta.className = 'meta';

    const time = document.createElement('span');
    time.textContent = fmtTime(msg.created_at);

    const like = document.createElement('button');
    like.type = 'button';
    like.className = 'like' + (liked.has(msg.id) ? ' liked' : '');
    like.textContent = `♥ ${msg.likes}`;
    like.addEventListener('click', async () => {
      const wasLiked = liked.has(msg.id);
      // 先本地立刻反馈，再同步服务器
      if (wasLiked) { liked.delete(msg.id); msg.likes = Math.max(msg.likes - 1, 0); }
      else { liked.add(msg.id); msg.likes += 1; }
      localStorage.setItem('likedIds', JSON.stringify([...liked]));
      like.className = 'like pop' + (liked.has(msg.id) ? ' liked' : '');
      like.textContent = `♥ ${msg.likes}`;
      try {
        const { message } = await api(`/api/messages/${msg.id}/${wasLiked ? 'unlike' : 'like'}`, { method: 'POST', body: '{}' });
        Object.assign(msg, message);
        like.textContent = `♥ ${msg.likes}`;
      } catch (err) {
        alert(err.message);
      }
    });

    meta.append(time, like);

    if (adminToken) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '删除';
      del.addEventListener('click', async () => {
        if (!confirm(`删掉 ${msg.name} 的这条留言？`)) return;
        try {
          await api(`/api/messages/${msg.id}`, {
            method: 'DELETE',
            headers: { 'x-admin-token': adminToken },
          });
          messages = messages.filter((m) => m.id !== msg.id);
          renderMessages();
          renderTree();
        } catch (err) {
          alert(err.message);
        }
      });
      meta.appendChild(del);
    }

    card.append(who, what, ...(foldBtn ? [foldBtn] : []), meta);
    box.appendChild(card);
  }
}

let sheetState = 'peek'; // collapsed=只看树 peek=留言板+树 full=完整留言
function setSheetState(state) {
  sheetState = state;
  document.body.classList.toggle('sheet-collapsed', state === 'collapsed');
  document.body.classList.toggle('sheet-peek', state === 'peek');
  $('handleText').textContent =
    state === 'full' ? '下滑看圣诞树' :
    state === 'peek' ? '上拉看完整留言' : '上拉呼出留言板';
}
function setSheet(collapsed) { setSheetState(collapsed ? 'collapsed' : 'full'); }

let blessingId = null;
function closeBlessing() {
  blessingId = null;
  const overlay = $('blessingOverlay');
  overlay.classList.add('closing');
  setTimeout(() => {
    overlay.hidden = true;
    overlay.classList.remove('closing');
  }, 260);
}
function openBlessing(msg) {
  if (blessingId === msg.id) { closeBlessing(); return; } // 再点一次取消
  blessingId = msg.id;
  $('blessingWho').textContent = msg.name;
  $('blessingWhat').textContent = msg.content;
  $('blessingOverlay').hidden = false;
}
$('blessingClose').addEventListener('click', closeBlessing);
$('blessingOverlay').addEventListener('click', (e) => {
  if (e.target === $('blessingOverlay')) closeBlessing(); // 点外面取消
});

$('sheetHandle').addEventListener('click', () => {
  setSheetState(sheetState === 'full' ? 'peek' : 'full');
});

document.addEventListener('touchmove', (e) => {
  if (!drag) return;
  const dy = e.touches[0].clientY - drag.y;
  if (!drag.inSheet) return;
  // 完整展开且列表不在顶部：让列表自己滚
  if (sheetState === 'full' && drag.inMessages && drag.scrollTop > 0) return;
  if (sheetState === 'full' && drag.inMessages && dy < 0) return;
  if (Math.abs(dy) < 6 && !drag.active) return;
  drag.active = true;
  sheetEl.classList.add('dragging');
  const visible = Math.min(sheetEl.offsetHeight, Math.max(56, drag.startVisible - dy));
  applySheetVisible(visible);
  if (e.cancelable) e.preventDefault();
}, { passive: false });
document.addEventListener('touchend', (e) => {
  if (!drag) return;
  const dy = e.changedTouches[0].clientY - drag.y;
  const wasActive = drag.active;
  const inSheet = drag.inSheet;
  drag = null;
  sheetEl.classList.remove('dragging');
  sheetEl.style.transform = '';
  if (wasActive) {
    const visible = Math.min(sheetEl.offsetHeight, Math.max(56, sheetVisiblePx(sheetState) - dy));
    const states = ['collapsed', 'peek', 'full'];
    let best = states[0], bestDiff = Infinity;
    for (const st of states) {
      const diff = Math.abs(sheetVisiblePx(st) - visible);
      if (diff < bestDiff) { bestDiff = diff; best = st; }
    }
    setSheetState(best);
    return;
  }
  if (Math.abs(dy) < 70) return;
  if (!inSheet && dy < 0) setSheetState('collapsed');
  if (!inSheet && dy > 0) setSheetState('full');
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (touchY === null) return;
  const dy = e.changedTouches[0].clientY - touchY;
  touchY = null;
  if (Math.abs(dy) < 70) return;
  const inSheet = e.target.closest && e.target.closest('.right');
  const inMessages = e.target.closest && e.target.closest('.messages');
  if (dy < 0 && !inSheet) setSheetState('collapsed'); // 树上上滑 -> 只看树
  if (dy > 0 && !inSheet) setSheetState('full');      // 树上下滑 -> 完整留言
  if (dy < 0 && inSheet) setSheetState('full');       // 下栏上拉 -> 完整留言
  // 整个下栏都是下滑判定区（留言列表滚到顶时也算）
  if (dy > 0 && inSheet && (!inMessages || touchScrollTop <= 0)) setSheetState('collapsed');
}, { passive: true });

async function loadMessages() {
  const data = await api('/api/messages?limit=200');
  messages = data.messages;
  renderMessages();
  renderTree();
}

function updateCounter() {
  const len = $('content').value.length;
  $('counter').textContent = `${len} / ${cfg.maxContentLength}`;
}

$('content').addEventListener('input', updateCounter);

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('submitBtn');
  const msgEl = $('formMsg');
  btn.disabled = true;
  msgEl.textContent = '';
  try {
    const result = await api('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        name: $('name').value,
        content: $('content').value,
        color: selectedColor,
      }),
    });
    $('content').value = '';
    updateCounter();
    msgEl.textContent = result.pending ? '已收到，审核通过后挂上树 🎄' : '挂上去了 🎄';
    await loadMessages();
    document.querySelector('.wall').scrollIntoView({ behavior: 'smooth' }); // 评论后滑到留言墙
  } catch (err) {
    msgEl.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('adminBtn').addEventListener('click', () => {
  if (adminToken) {
    adminToken = '';
    sessionStorage.removeItem('adminToken');
    $('adminBtn').textContent = '管理员';
    $('adminBtn').classList.remove('active');
    renderMessages();
    return;
  }
  if (!cfg.adminEnabled) {
    alert('管理员删除还没启用：部署时在配置里设 ADMIN_TOKEN 就能用。');
    return;
  }
  const token = prompt('输入管理员令牌（部署时配置的 ADMIN_TOKEN）');
  if (!token) return;
  adminToken = token;
  sessionStorage.setItem('adminToken', token);
  $('adminBtn').textContent = '退出管理';
  $('adminBtn').classList.add('active');
  renderMessages();
});

// ---------- 飘雪 ----------
function snow() {
  const canvas = $('snow');
  const ctx = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    const count = Math.min(140, Math.floor(innerWidth / 9));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: 1 + Math.random() * 2.4,
      speed: 0.4 + Math.random() * 1.1,
      sway: Math.random() * Math.PI * 2,
    }));
  }
  resize();
  addEventListener('resize', resize);
  (function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of flakes) {
      f.y += f.speed;
      f.sway += 0.01;
      f.x += Math.sin(f.sway) * 0.4;
      if (f.y > canvas.height) { f.y = -4; f.x = Math.random() * canvas.width; }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  })();
}

// ---------- 启动 ----------
(async () => {
  snow();
  renderCountdown();
  try {
    cfg = { ...cfg, ...(await api('/api/config')) };
    document.title = cfg.siteTitle;
    $('clubName').textContent = cfg.clubName;
    $('siteTitle').textContent = cfg.siteTitle.replace(cfg.clubName, '').replace(/^[·\s-]+/, '') || cfg.siteTitle;
    $('subtitle').textContent = cfg.subtitle;
    $('name').maxLength = cfg.maxNameLength;
    $('content').maxLength = cfg.maxContentLength;
  } catch { /* 配置拉不到就用默认值 */ }
  if (adminToken) {
    $('adminBtn').textContent = '退出管理';
    $('adminBtn').classList.add('active');
  }
  renderColors();
  updateCounter();
  loadMessages().catch((err) => {
    $('empty').hidden = false;
    $('empty').textContent = `留言加载失败：${err.message}`;
  });
})();
