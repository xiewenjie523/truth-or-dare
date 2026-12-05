'use strict';
/* 真心话大冒险 · 联机版 —— 前端逻辑 */

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const S = {
  name: localStorage.getItem('td:name') || '',
  code: null,
  token: null,
  meId: null,
  snap: null,
  sig: '',
  es: null,
  pingTimer: null,
  chatDraft: '',
  customDraft: '',
  histOpen: {},
  localHist: {},
  seenDice: {},
  rolling: false,
  atBottom: true
};

const PHASE_STEP = { roll: 1, reroll: 2, decide: 2, choose_punishment: 3, choose_source: 4, round: 5 };

/* ------------------------- 网络 ------------------------- */

async function post(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  let j = {};
  try { j = await r.json(); } catch (e) {}
  return { status: r.status, ok: !!j.ok, data: j };
}

async function act(type, extra) {
  const r = await post('/api/action', Object.assign({ room: S.code, token: S.token, type }, extra || {}));
  if (!r.ok) toast((r.data && r.data.error) || '操作失败');
  return r.ok;
}

/* ------------------------- 首页 ------------------------- */

function homeMsg(t) { $('#homeMsg').textContent = t || ''; }

function bindHome() {
  $('#nameInput').value = S.name;
  $('#nameInput').addEventListener('input', (e) => {
    S.name = e.target.value.trim();
    localStorage.setItem('td:name', S.name);
  });

  $('#createBtn').addEventListener('click', createRoom);
  $('#joinBtn').addEventListener('click', () => {
    const code = $('#joinCode').value.trim().toUpperCase();
    if (!code) return homeMsg('请输入邀请码');
    joinRoom(code, S.name);
  });
  $('#joinCode').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#joinBtn').click();
  });
  $('#joinCode').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
}

async function createRoom() {
  const name = ($('#nameInput').value || '').trim() || '玩家1';
  localStorage.setItem('td:name', name);
  S.name = name;
  homeMsg('正在创建房间…');
  const r = await post('/api/create', { name });
  if (!r.ok) return homeMsg((r.data && r.data.error) || '创建失败，请重试');
  enterRoom(r.data.code, r.data.token);
}

async function joinRoom(code, name) {
  const nm = (name || '').trim() || '玩家2';
  localStorage.setItem('td:name', nm);
  S.name = nm;
  const token = localStorage.getItem('td:tok:' + code) || '';
  homeMsg('正在加入房间 ' + code + '…');
  const r = await post('/api/join', { code, name: nm, token });
  if (!r.ok) return homeMsg((r.data && r.data.error) || '加入失败');
  enterRoom(r.data.code, r.data.token);
}

function enterRoom(code, token) {
  S.code = code;
  S.token = token;
  localStorage.setItem('td:tok:' + code, token);

  const url = new URL(location.href);
  url.searchParams.set('room', code);
  history.replaceState(null, '', url.toString());

  $('#home').classList.add('hidden');
  $('#room').classList.remove('hidden');
  $('#codeText').textContent = code;

  loadLocalHist();
  openStream();
  startPing();
}

function loadLocalHist() {
  try {
    const raw = localStorage.getItem('td:hist:' + S.code);
    S.localHist = raw ? JSON.parse(raw) : {};
  } catch (e) {
    S.localHist = {};
  }
}

function saveLocalHist() {
  try {
    localStorage.setItem('td:hist:' + S.code, JSON.stringify(S.localHist));
  } catch (e) { /* 空间不足时忽略 */ }
}

/* ------------------------- SSE / 心跳 ------------------------- */

function setConn(text, good) {
  const n = $('#connState');
  n.textContent = text;
  n.classList.toggle('bad', !good);
}

function openStream() {
  if (S.es) { S.es.close(); S.es = null; }
  setConn('连接中…', true);
  const es = new EventSource('/api/stream?room=' + encodeURIComponent(S.code) + '&token=' + encodeURIComponent(S.token));
  S.es = es;
  es.onopen = () => setConn('已连接', true);
  es.onmessage = (e) => {
    try { applySnapshot(JSON.parse(e.data)); } catch (err) {}
  };
  es.onerror = () => {
    setConn('连接断开，重连中…', false);
    // EventSource 会自动重连；若身份失效则回首页
    post('/api/ping', { room: S.code, token: S.token }).then((r) => {
      if (r.status === 403) {
        toast('房间已失效，请重新进入');
        setTimeout(() => location.replace('/'), 1200);
      }
    });
  };
}

function startPing() {
  if (S.pingTimer) clearInterval(S.pingTimer);
  const ping = () => {
    if (!S.code || !S.token) return;
    post('/api/ping', { room: S.code, token: S.token });
  };
  ping();
  S.pingTimer = setInterval(ping, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });
}

/* ------------------------- 状态应用 ------------------------- */

function applySnapshot(snap) {
  const sig = JSON.stringify(Object.assign({}, snap, { t: 0 }));
  if (sig === S.sig) return;
  S.sig = sig;
  S.snap = snap;

  if (snap.me) {
    S.meId = snap.me.id;
    $('#pillMe').querySelector('.nm') || null;
  }
  storeHistory(snap);
  render();
}

function storeHistory(snap) {
  let changed = false;
  (snap.history || []).forEach((h) => {
    const key = h.key || (h.round + '-' + h.endedAt);
    if (!S.localHist[key]) {
      S.localHist[key] = Object.assign({}, h, { key });
      changed = true;
    }
  });
  if (changed) saveLocalHist();
}

function me() { return S.snap ? S.snap.players.find((p) => p.id === S.snap.me.id) : null; }
function peer() { return S.snap ? S.snap.players.find((p) => p.id !== S.snap.me.id) : null; }
function nameOf(id) {
  const p = S.snap && S.snap.players.find((x) => x.id === id);
  return p ? p.name : '对方';
}

/* ------------------------- 渲染 ------------------------- */

function render() {
  const snap = S.snap;
  if (!snap) return;

  /* 顶栏在线状态 */
  const meP = me(), peerP = peer();
  const pillMe = $('#pillMe');
  pillMe.classList.toggle('off', !!meP && !meP.online);
  pillMe.querySelector('.nm').textContent = (meP ? meP.name : '我') + '（我）';

  const pillPeer = $('#pillPeer');
  if (!peerP) {
    pillPeer.classList.add('off');
    pillPeer.querySelector('.nm').textContent = '等待加入';
  } else {
    pillPeer.classList.toggle('off', !peerP.online);
    pillPeer.querySelector('.nm').textContent = peerP.name;
  }

  /* 横幅 */
  const banner = $('#banner');
  let bannerText = '';
  let bannerKind = 'info';
  if (!peerP) {
    bannerText = '房间还差 1 人：把邀请码 ' + snap.code + ' 或链接发给好友';
  } else if (!peerP.online) {
    bannerText = '⚠ ' + peerP.name + ' 已离线（已离开网页），等对方回到页面即可继续';
    bannerKind = 'warn';
  } else if (snap.notice) {
    bannerText = snap.notice;
  }
  if (bannerText) {
    banner.textContent = bannerText;
    banner.classList.remove('hidden', 'info', 'warn');
    banner.classList.add(bannerKind === 'warn' ? 'warn' : 'info');
  } else {
    banner.classList.add('hidden');
  }

  /* 舞台 */
  const stage = $('#stage');
  const focusId = document.activeElement && document.activeElement.id;
  if (focusId === 'chatInput') S.chatDraft = document.activeElement.value;
  if (focusId === 'customInput') S.customDraft = document.activeElement.value;
  const chatNode = $('#chatList');
  S.atBottom = !chatNode || (chatNode.scrollHeight - chatNode.scrollTop - chatNode.clientHeight < 40);

  stage.innerHTML = '';
  const view = viewForPhase(snap);
  view.forEach((n) => stage.appendChild(n));

  /* 历史 */
  renderHistory();

  /* 草稿恢复 + 焦点 */
  const chatInput = $('#chatInput');
  if (chatInput) chatInput.value = S.chatDraft;
  const customInput = $('#customInput');
  if (customInput) customInput.value = S.customDraft;
  if (focusId === 'chatInput' && chatInput) focusEnd(chatInput);
  if (focusId === 'customInput' && customInput) focusEnd(customInput, true);

  const list = $('#chatList');
  if (list && S.atBottom) list.scrollTop = list.scrollHeight;
}

function focusEnd(node, isTextarea) {
  node.focus();
  const len = node.value.length;
  try { node.setSelectionRange(len, len); } catch (e) {}
}

function viewForPhase(snap) {
  switch (snap.phase) {
    case 'roll': return viewRoll(snap, false);
    case 'reroll': return viewRoll(snap, true);
    case 'decide': return viewDecide(snap);
    case 'choose_punishment': return viewPunish(snap);
    case 'choose_source': return viewSource(snap);
    case 'round': return viewRound(snap);
    default: return [el('div', 'card', '等待中…')];
  }
}

/* ---- 骰子 ---- */
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function makeDie() {
  const die = el('div', 'die empty');
  for (let i = 0; i < 9; i++) die.appendChild(el('span', 'pip'));
  die.dataset.val = '0';
  return die;
}

function setDieFace(die, v) {
  die.classList.toggle('empty', !v);
  die.dataset.val = v || '0';
  const on = new Set(PIPS[v] || []);
  [...die.children].forEach((pip, i) => pip.classList.toggle('on', on.has(i)));
}

function animateDie(die, finalValue, done) {
  die.classList.add('rolling');
  let t = 0;
  const iv = setInterval(() => {
    setDieFace(die, 1 + Math.floor(Math.random() * 6));
    t += 80;
    if (t > 480) {
      clearInterval(iv);
      die.classList.remove('rolling');
      setDieFace(die, finalValue);
      if (done) done();
    }
  }, 80);
}

/* ---- 阶段 1/2：掷骰子 ---- */
function viewRoll(snap, isReroll) {
  const meP = me(), peerP = peer();
  const wrap = el('div', 'card');

  const title = el('h2', 'phase-title');
  title.appendChild(el('span', 'num', String(isReroll ? 2 : 1)));
  title.appendChild(el('span', null, isReroll ? '双方再掷一次' : '掷骰子定输赢'));
  wrap.appendChild(title);

  const hint = el('p', 'hint');
  if (isReroll) {
    hint.innerHTML = '原先胜利方（<strong>' + nameOf(snap.originalWinnerId) +
      '</strong>）再次胜利 → <strong>大冒险</strong>；否则 → <strong>真心话</strong>。点数相同则再掷一次。';
  } else {
    hint.textContent = '双方各掷一次，点数大的一方获胜；点数相同则重新掷骰子。';
  }
  wrap.appendChild(hint);

  const row = el('div', 'dice-row');
  const slots = [
    { p: meP || { name: '我', id: 'me' }, self: true },
    { p: peerP || { name: '对方', id: 'peer' }, self: false }
  ];

  slots.forEach(({ p, self }) => {
    const slot = el('div', 'dice-slot' + (self ? ' self' : ''));
    slot.appendChild(el('div', 'who', p.name || (self ? '我' : '对方')));
    const die = makeDie();
    const valNode = el('div', 'die-val');
    const value = snap.dice[p.id] || null;
    const seenKey = (self ? 'me:' : 'peer:') + (isReroll ? 'r' : 'f');
    if (value) {
      if (S.seenDice[seenKey] !== value) {
        S.seenDice[seenKey] = value;
        animateDie(die, value);
      } else {
        setDieFace(die, value);
      }
      valNode.textContent = value + ' 点';
      if (snap.lastDice && snap.lastDice.winnerId === p.id && !isReroll) slot.classList.add('winner');
    } else {
      valNode.textContent = '未掷出';
      S.seenDice[seenKey] = null;
    }
    slot.appendChild(die);
    slot.appendChild(valNode);
    row.appendChild(slot);
  });
  wrap.appendChild(row);

  /* 上一局的点数对比（重掷时展示） */
  if (snap.lastDice) {
    const a = Object.keys(snap.lastDice.values)[0];
    const b = Object.keys(snap.lastDice.values)[1];
    const line = el('p', 'hint');
    line.style.marginTop = '10px';
    line.textContent = '上一回合点数：' +
      nameOf(a) + ' ' + snap.lastDice.values[a] + ' : ' + snap.lastDice.values[b] + ' ' + nameOf(b) +
      (snap.lastDice.tie ? '（平局，已重掷）' : '');
    wrap.appendChild(line);
  }

  const actions = el('div', 'actions');
  actions.style.marginTop = '14px';
  const myDice = snap.dice[snap.me.id];
  const bothOnline = snap.players.length === 2 && snap.players.every((p) => p.online);

  if (!snap.players.some((p) => p.id !== snap.me.id)) {
    actions.appendChild(waiting('等待对方加入房间…'));
  } else if (!bothOnline) {
    actions.appendChild(waiting('对方已离线，等对方回到网页…'));
  } else if (myDice) {
    actions.appendChild(waiting('你已掷出 ' + myDice + ' 点，等待对方…'));
  } else {
    const btn = el('button', 'btn primary big', '🎲 掷骰子');
    btn.addEventListener('click', async () => {
      if (S.rolling) return;
      S.rolling = true;
      btn.disabled = true;
      btn.textContent = '掷出中…';
      const die = $('#stage .dice-slot.self .die');
      const finish = () => { S.rolling = false; };
      if (die) animateDie(die, 1, finish);
      setTimeout(async () => {
        S.rolling = false;
        await act('roll');
      }, die ? 480 : 0);
    });
    actions.appendChild(btn);
  }
  wrap.appendChild(actions);

  return [wrap];
}

function waiting(text) {
  const d = el('div', 'waiting');
  d.appendChild(el('i', 'spin'));
  d.appendChild(el('span', null, text));
  return d;
}

/* ---- 阶段 2：胜者选择 ---- */
function viewDecide(snap) {
  const wrap = el('div', 'card');
  const title = el('h2', 'phase-title');
  title.appendChild(el('span', 'num', '2'));
  title.appendChild(el('span', null, '获胜方选择'));
  wrap.appendChild(title);

  const isWinner = snap.me.id === snap.winnerId;
  const hint = el('p', 'hint');
  hint.innerHTML = isWinner
    ? '你是本回合的<strong>获胜方</strong>，请选择一种方式决定惩罚。'
    : '<strong>' + nameOf(snap.winnerId) + '</strong> 获胜，正在选择…';
  wrap.appendChild(hint);

  const choices = el('div', 'choices two');
  const mk = (num, ttl, sub, route, enabled) => {
    const b = el('button', 'choice');
    b.disabled = !enabled;
    b.appendChild(el('div', 'badge', num));
    const box = el('div');
    box.appendChild(el('div', 'ttl', ttl));
    box.appendChild(el('div', 'sub', sub));
    b.appendChild(box);
    if (enabled) b.addEventListener('click', () => act('choose_route', { route }));
    return b;
  };
  choices.appendChild(mk('1', '令对方选择惩罚方式', '由 ' + nameOf(snap.loserId) + ' 自己选「真心话」或「大冒险」', 'ask', isWinner));
  choices.appendChild(mk('2', '双方再掷一次骰子', '原先胜利方再次胜利 → 大冒险，否则 → 真心话', 'reroll', isWinner));
  wrap.appendChild(choices);
  return [wrap];
}

/* ---- 阶段 3：被要求方选择惩罚 ---- */
function viewPunish(snap) {
  const wrap = el('div', 'card');
  const title = el('h2', 'phase-title');
  title.appendChild(el('span', 'num', '3'));
  title.appendChild(el('span', null, '选择惩罚方式'));
  wrap.appendChild(title);

  const isLoser = snap.me.id === snap.loserId;
  wrap.appendChild(el('p', 'hint',
    isLoser ? nameOf(snap.winnerId) + ' 让你选择惩罚方式，挑一个吧。'
            : '等待 ' + nameOf(snap.loserId) + ' 选择惩罚方式…'));

  const choices = el('div', 'choices two');
  const mk = (cls, ttl, sub, kind, enabled) => {
    const b = el('button', 'choice ' + cls);
    b.disabled = !enabled;
    b.appendChild(el('div', 'badge', kind === 'truth' ? '真' : '冒'));
    const box = el('div');
    box.appendChild(el('div', 'ttl', ttl));
    box.appendChild(el('div', 'sub', sub));
    b.appendChild(box);
    if (enabled) b.addEventListener('click', () => act('choose_punishment', { kind }));
    return b;
  };
  choices.appendChild(mk('truth', '真心话', '回答一个问题（随机抽取或自定义）', 'truth', isLoser));
  choices.appendChild(mk('dare', '大冒险', '完成一个任务（随机抽取或自定义）', 'dare', isLoser));
  wrap.appendChild(choices);
  return [wrap];
}

/* ---- 阶段 4：出题方（胜者）出题 ---- */
function viewSource(snap) {
  const wrap = el('div', 'card');
  const kind = snap.punishment || 'truth';
  const isAuthor = snap.me.id === snap.winnerId;
  const label = kind === 'truth' ? '真心话' : '大冒险';

  const title = el('h2', 'phase-title');
  title.appendChild(el('span', 'num', '4'));
  title.appendChild(el('span', null, '出题：' + label));
  wrap.appendChild(title);

  wrap.appendChild(el('p', 'hint', isAuthor
    ? '你是出题方，可选择随机抽取（抽掉即从题库删除）或自己写。'
    : '等待 ' + nameOf(snap.winnerId) + ' 出题…'));

  if (!isAuthor) {
    const d = el('div', 'waiting');
    d.appendChild(el('i', 'spin'));
    d.appendChild(el('span', null, '题库剩余：真心话 ' + snap.bank.truth + ' 条 / 大冒险 ' + snap.bank.dare + ' 条'));
    wrap.appendChild(d);
    return [wrap];
  }

  const choices = el('div', 'choices two');
  const b1 = el('button', 'choice ' + kind);
  b1.appendChild(el('div', 'badge', '抽'));
  const box1 = el('div');
  box1.appendChild(el('div', 'ttl', '随机抽' + (kind === 'truth' ? '题' : '命令')));
  box1.appendChild(el('div', 'sub', '剩余 ' + snap.bank[kind] + ' 条，抽中后从题库删除'));
  b1.appendChild(box1);
  b1.addEventListener('click', () => act('choose_source', { source: 'random' }));
  choices.appendChild(b1);

  const b2 = el('button', 'choice');
  b2.appendChild(el('div', 'badge', '写'));
  const box2 = el('div');
  box2.appendChild(el('div', 'ttl', '自定义' + (kind === 'truth' ? '问题' : '命令')));
  box2.appendChild(el('div', 'sub', '与题库重复时，题库中的那条会被删除'));
  b2.appendChild(box2);
  b2.addEventListener('click', () => { b2.disabled = true; showCustom(kind, wrap); });
  choices.appendChild(b2);
  wrap.appendChild(choices);

  return [wrap];
}

function showCustom(kind, wrap) {
  const old = $('#customBox');
  if (old) old.remove();
  const box = el('div', 'card');
  box.id = 'customBox';
  box.style.marginTop = '12px';
  const ta = el('textarea');
  ta.id = 'customInput';
  ta.rows = 3;
  ta.maxLength = 200;
  ta.placeholder = kind === 'truth' ? '写下你要问对方的问题…' : '写下你要对方做的命令…';
  ta.value = S.customDraft;
  ta.style.cssText = 'width:100%;padding:12px 14px;font:inherit;font-size:16px;color:inherit;' +
    'background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.12);border-radius:12px;resize:vertical;outline:none;';
  ta.addEventListener('input', () => { S.customDraft = ta.value; });
  box.appendChild(ta);

  const row = el('div', 'actions');
  row.style.marginTop = '10px';
  const ok = el('button', 'btn primary', '提交');
  ok.addEventListener('click', async () => {
    const text = ta.value.trim();
    if (!text) return toast('内容不能为空');
    ok.disabled = true;
    const r = await act('choose_source', { source: 'custom', text });
    if (r) S.customDraft = '';
    else ok.disabled = false;
  });
  const cancel = el('button', 'btn ghost', '取消');
  cancel.addEventListener('click', () => {
    box.remove();
    S.customDraft = '';
    const b2 = [...document.querySelectorAll('.choice')].find((n) => n.textContent.includes('自定义'));
    if (b2) b2.disabled = false;
  });
  row.appendChild(ok);
  row.appendChild(cancel);
  box.appendChild(row);
  wrap.appendChild(box);
  ta.focus();
}

/* ---- 阶段 5：答题 / 聊天 / 结束 ---- */
function viewRound(snap) {
  const out = [];
  const q = snap.question || { kind: snap.punishment || 'truth', text: '（无题目）', source: 'random', authorId: snap.winnerId };
  const kind = q.kind;

  const qcard = el('div', 'qcard ' + kind);
  qcard.appendChild(el('span', 'kind', kind === 'truth' ? '真心话 · QUESTION' : '大冒险 · DARE'));
  qcard.appendChild(el('div', 'qtext', q.text));
  const meta = el('div', 'qmeta');
  meta.appendChild(el('span', null, '出题：' + nameOf(q.authorId)));
  meta.appendChild(el('span', null, q.source === 'random' ? '随机抽取' : '自定义'));
  meta.appendChild(el('span', null, '答题：' + nameOf(snap.loserId)));
  if (q.removedDuplicate) meta.appendChild(el('span', null, '（已从题库删除重复条目）'));
  qcard.appendChild(meta);
  out.push(qcard);

  /* 聊天区 */
  const chat = el('div', 'card chat-card');
  const head = el('div', 'chat-head');
  head.appendChild(el('span', null, '第 ' + snap.round + ' 轮 · 自由聊天（记录会被折叠保存）'));
  head.appendChild(el('span', null, '题库剩余 ' + snap.bank.truth + '/' + snap.bank.dare));
  chat.appendChild(head);

  const list = el('div', 'chat-list');
  list.id = 'chatList';
  if (!snap.messages.length) {
    list.appendChild(el('div', 'chat-empty', '还没有消息，说点什么吧～'));
  } else {
    snap.messages.forEach((m) => {
      const mine = m.authorId === snap.me.id;
      const wrapMsg = el('div', 'msg' + (mine ? ' mine' : ''));
      wrapMsg.appendChild(el('div', 'nm', nameOf(m.authorId)));
      wrapMsg.appendChild(el('div', 'bubble', m.text));
      list.appendChild(wrapMsg);
    });
  }
  chat.appendChild(list);

  const inputRow = el('div', 'chat-input-row');
  const input = el('input');
  input.type = 'text';
  input.id = 'chatInput';
  input.maxLength = 500;
  input.placeholder = '发消息…（发言会清除双方的「结束」标记）';
  input.value = S.chatDraft;
  input.autocomplete = 'off';
  input.addEventListener('input', () => { S.chatDraft = input.value; });
  const send = el('button', 'btn primary', '发送');
  const doSend = async () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    S.chatDraft = '';
    const ok = await act('chat', { text });
    if (!ok) { input.value = text; S.chatDraft = text; }
  };
  send.addEventListener('click', doSend);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSend(); });
  inputRow.appendChild(input);
  inputRow.appendChild(send);
  chat.appendChild(inputRow);

  /* 结束此轮 */
  const endRow = el('div', 'end-row');
  const myVote = snap.endVotes.includes(snap.me.id);
  const peerP = peer();
  const peerVote = peerP ? snap.endVotes.includes(peerP.id) : false;

  const stateText = el('div', 'end-state');
  stateText.innerHTML = '结束确认：我 ' +
    (myVote ? '<span class="yes">已确认</span>' : '未确认') + ' · ' +
    (peerP ? peerP.name : '对方') + ' ' +
    (peerVote ? '<span class="yes">已确认</span>' : '未确认');

  const btn = el('button', 'btn ' + (myVote ? 'ghost' : 'primary'), myVote ? '取消结束' : '此轮结束');
  btn.addEventListener('click', () => act(myVote ? 'cancel_vote' : 'end_vote'));

  endRow.appendChild(btn);
  endRow.appendChild(stateText);
  chat.appendChild(endRow);
  out.push(chat);

  return out;
}

/* ---- 历史折叠 ---- */
function renderHistory() {
  const box = $('#history');
  box.innerHTML = '';
  const snap = S.snap;
  if (!snap) return;

  const merged = {};
  Object.keys(S.localHist).forEach((k) => { merged[k] = S.localHist[k]; });
  (snap.history || []).forEach((h) => {
    const key = h.key || (h.round + '-' + h.endedAt);
    merged[key] = Object.assign({}, h, { key });
  });
  const items = Object.values(merged).sort((a, b) => (a.endedAt || 0) - (b.endedAt || 0));
  if (!items.length) return;

  const h2 = el('h2');
  h2.appendChild(el('span', null, '历史记录（点击展开聊天）'));
  h2.appendChild(el('span', null, items.length + ' 轮'));
  box.appendChild(h2);

  items.forEach((it) => {
    const fold = el('div', 'fold' + (S.histOpen[it.key] ? ' open' : ''));
    const btn = el('button', 'fold-head');
    btn.appendChild(el('span', 'tag ' + it.kind, it.kind === 'truth' ? '真心话' : '大冒险'));
    btn.appendChild(el('span', 'q', it.question || '（无题目）'));
    btn.appendChild(el('span', 'caret', '▶'));
    btn.addEventListener('click', () => {
      S.histOpen[it.key] = !S.histOpen[it.key];
      renderHistory();
    });
    fold.appendChild(btn);

    const body = el('div', 'body');
    body.appendChild(el('div', 'qfull', '第 ' + it.round + ' 轮 · ' + (it.question || '（无题目）')));
    const log = el('div', 'log');
    if (!it.messages || !it.messages.length) {
      log.appendChild(el('div', 'empty', '这一轮没有聊天记录'));
    } else {
      it.messages.forEach((m) => {
        const row = el('div', 'row');
        const b = el('b', null, (m.authorName || '某人') + '：');
        row.appendChild(b);
        row.appendChild(document.createTextNode(m.text));
        log.appendChild(row);
      });
    }
    body.appendChild(log);
    if (it.endedAt) {
      body.appendChild(el('div', 'time', '结束于 ' + new Date(it.endedAt).toLocaleString()));
    }
    fold.appendChild(body);
    box.appendChild(fold);
  });
}

/* ---- toast ---- */
let toastTimer = null;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.remove('hidden');
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.classList.add('hidden'), 220);
  }, 2200);
}

/* ------------------------- 房间操作 ------------------------- */

function bindRoom() {
  $('#copyBtn').addEventListener('click', async () => {
    const link = location.origin + '/?room=' + S.code;
    try {
      await navigator.clipboard.writeText(link);
      toast('邀请链接已复制：' + link);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = link;
      ta.style.cssText = 'position:fixed;top:-999px;';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('邀请链接已复制'); }
      catch (err) { toast('请手动复制链接：' + link); }
      ta.remove();
    }
  });

  $('#leaveBtn').addEventListener('click', () => {
    if (!confirm('确定退出房间？（聊天记录已保存在本机）')) return;
    if (S.es) S.es.close();
    if (S.pingTimer) clearInterval(S.pingTimer);
    location.replace('/');
  });
}

/* ------------------------- 启动 ------------------------- */

(function boot() {
  bindHome();
  bindRoom();

  const params = new URLSearchParams(location.search);
  const code = (params.get('room') || '').trim().toUpperCase();
  const savedToken = code ? localStorage.getItem('td:tok:' + code) : null;

  if (code && savedToken && S.name) {
    joinRoom(code, S.name);
  } else if (code) {
    $('#joinCode').value = code;
    $('#nameInput').value = S.name;
    homeMsg('输入昵称即可加入房间 ' + code);
    $('#nameInput').focus();
  } else {
    $('#nameInput').value = S.name;
  }
})();
