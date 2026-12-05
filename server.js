'use strict';
/**
 * 真心话大冒险 · 联机版 服务端
 * 零依赖：Node 原生 http + SSE（Server-Sent Events）实现房间同步与在线状态。
 * 运行：node server.js   (默认端口 5178，可用 PORT 环境变量覆盖)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT || 5178);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const PING_STALE_MS = 45 * 1000;      // 心跳超过该时长视为离线
const SWEEP_MS = 5000;                // 离线扫描周期
const ROOM_TTL_MS = 8 * 3600 * 1000;  // 空房间回收
const MAX_BODY = 16 * 1024;
const MAX_PLAYERS = 2;

/* ------------------------------ 题库 ------------------------------ */

const TRUTH_BANK = [
  '你最近一次哭，是因为什么？',
  '手机相册里最近一张照片是什么？说清楚它在什么场景拍的。',
  '你做过最后悔的一件事是什么？',
  '如果可以对一个人说一句真心话，你会对谁说、说什么？',
  '你手机里有没有瞒着别人的秘密？不用说明内容，说说它属于哪一类。',
  '你最近一次说谎，是对谁说的？',
  '你暗恋过身边的人吗？说说当时的一个细节。',
  '你最喜欢自己身上的哪个特点？最讨厌哪个？',
  '上一次让你心跳加速的场景是什么？',
  '你偷偷羡慕过在场之外的哪个人？为什么？',
  '你最短的一次恋爱或多长的单身，讲讲原因。',
  '你删掉过谁的联系方式？为什么？',
  '你最近一次觉得"自己很孤单"是在什么时候？',
  '你会为一件小事突然生气吗？举一个最近的例子。',
  '你有没有做过让自己觉得很丢脸、但很好笑的事？',
  '如果能重来一次，你最想改掉哪个决定？',
  '你觉得自己在别人眼里是什么形象？',
  '你多久没有真心笑过了？上一次是因为什么？',
  '你曾经偷偷查过某个人的社交账号吗？',
  '你最不敢让父母知道的一件事是什么？（说个大概）',
  '你给一个人取过什么只有自己知道的外号？',
  '你最想被谁夸奖？为什么是他/她？',
  '你做过最"社死"的一件事是什么？',
  '你最在意别人对你外貌的哪个评价？',
  '你有没有背地里吐槽过朋友？不用说是谁，说说吐槽的内容。',
  '你最近一次为钱发愁是什么时候？',
  '你有没有过"假装很开心"的时刻？当时发生了什么？',
  '你最喜欢的一个网络ID或小号，是做什么用的？',
  '你说过最伤人的一句话是什么？',
  '你有没有在朋友面前装过懂其实完全不懂的东西？',
  '你上一次道歉，是为了一件什么事？',
  '你最想删掉的一段聊天记录，是什么类型的？',
  '你有没有过喜欢的人却故意装作不喜欢？',
  '你最近一次失眠，脑子里在想什么？',
  '你最舍不得删的一张截图是什么内容？',
  '如果今晚必须发一条朋友圈且不能删，你会发什么？',
  '你有没有偷偷对比过自己和别人的生活？',
  '你最想对三年前的自己说一句什么话？',
  '你做过什么让自己意外的勇敢决定？',
  '你有什么一直没说出口的"谢谢"？'
];

const DARE_BANK = [
  '用播音腔念一段天气预报，内容越夸张越好。',
  '给微信列表里第三个人发一句"我有点想你了"，并截图分享结果。',
  '用一首歌的旋律唱出"我饿了"。',
  '模仿一位在场之外的熟人说话，说满 15 秒。',
  '对着镜头做一个你最丑的鬼脸，坚持 5 秒。',
  '把手机里最近一张表情包发出来，并解释为什么收藏它。',
  '用最严肃的语气连续夸奖自己 30 秒。',
  '把今天说的话换成方言版本重复一遍（任选三句）。',
  '随机打开一个 App，朗读其中一条通知。',
  '在房间里单脚站立 20 秒，中途不能扶任何东西。',
  '给好友发一条语音，内容只能是"嗯嗯嗯嗯嗯"。',
  '用五个形容词描述你现在坐的这把椅子。',
  '现场编一句 8 个字的广告语，为"真心话大冒险"代言。',
  '把你现在的桌面/桌面背景描述给别人听。',
  '用手机计时器倒计时 30 秒，期间保持微笑不说话。',
  '挑一条自己发过的朋友圈，朗读出来。',
  '学三种不同的动物叫，各叫两声。',
  '用一个动作表达"我今天很累"，让对方猜。',
  '把"我很厉害"连说十遍，一遍比一遍大声。',
  '随机给一个人发"我今天心情很好"，然后解释原因。',
  '用左手在纸上写出自己的名字，让对方评价。',
  '说出你最常用的三个口头禅，并且连说五遍。',
  '假装自己在采访对方，问三个你自己最好奇的问题。',
  '用一句话总结你这一年的关键词，并且解释它。',
  '把最近一次点的外卖完整念出来，包含金额。',
  '站立并用双手比一个大爱心，坚持 10 秒。',
  '数出房间里你能看到的所有红色物品。',
  '讲一个你听过的最冷的笑话。',
  '用夸张的语气给对方讲一个"我今天有多惨"的故事。',
  '把手机亮度调到最低再调回最亮，形容你的感受。',
  '说出三个你真心觉得对方身上的优点。',
  '现场写一句四个字的成语，送给对方（不能用成语词典）。',
  '闭眼复述对方刚才说的最后一句话。',
  '把"对不起"用一种很有感情的方式说三遍。',
  '用最快的语速念一遍你的身份证所在城市的名字。',
  '表演一个"突然收到红包"的表情，持续 5 秒。'
];

/* ------------------------------ 工具 ------------------------------ */

const norm = (s) => String(s || '').replace(/[\s\u3000\p{P}\p{S}]+/gu, '').toLowerCase();
const rand6 = () => 1 + Math.floor(Math.random() * 6);
const CODE_ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY23456789';

function genCode() {
  let out = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

function sanitizeName(raw, fallback) {
  let s = String(raw || '').replace(/[\r\n\t]/g, ' ').trim();
  if (!s) s = fallback;
  return s.slice(0, 12);
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

/* ------------------------------ 房间状态 ------------------------------ */

const rooms = new Map();

function freshState() {
  return {
    phase: 'roll',        // roll | reroll | decide | choose_punishment | choose_source | round
    round: 1,
    dice: {},             // playerId -> 点数（本轮已掷出的骰子）
    lastDice: null,       // { values: {id: n}, winnerId, loserId, tie }
    originalWinnerId: null,
    winnerId: null,
    loserId: null,
    route: null,          // 'ask' | 'reroll'（胜者的选择）
    punishment: null,     // 'truth' | 'dare'
    question: null,       // { kind, text, source, authorId, removedDuplicate }
    messages: [],
    endVotes: [],
    notice: ''
  };
}

function createRoom() {
  let code;
  do { code = genCode(); } while (rooms.has(code));
  const room = {
    code,
    createdAt: Date.now(),
    touchedAt: Date.now(),
    players: [],
    bank: { truth: TRUTH_BANK.slice(), dare: DARE_BANK.slice() },
    state: freshState(),
    history: []
  };
  rooms.set(code, room);
  return room;
}

const isOnline = (p) => p.streams.size > 0 && Date.now() - p.lastPing < PING_STALE_MS;

function findPlayer(room, token) {
  if (!room || !token) return null;
  return room.players.find((p) => p.id === token) || null;
}

function playerName(room, id) {
  const p = room.players.find((x) => x.id === id);
  return p ? p.name : '对方';
}

function snapshot(room, viewer) {
  const st = room.state;
  return {
    t: Date.now(),
    code: room.code,
    phase: st.phase,
    round: st.round,
    me: viewer ? { id: viewer.id, name: viewer.name } : null,
    players: room.players.map((p) => ({ id: p.id, name: p.name, online: isOnline(p) })),
    capacity: MAX_PLAYERS,
    dice: st.dice,
    lastDice: st.lastDice,
    winnerId: st.winnerId,
    loserId: st.loserId,
    originalWinnerId: st.originalWinnerId,
    route: st.route,
    punishment: st.punishment,
    question: st.question,
    messages: st.messages,
    endVotes: st.endVotes,
    notice: st.notice,
    bank: { truth: room.bank.truth.length, dare: room.bank.dare.length },
    history: room.history
  };
}

function sendSSE(res, payload) {
  try {
    res.write('data: ' + JSON.stringify(payload) + '\n\n');
  } catch (e) { /* 连接已断，忽略 */ }
}

function broadcast(room) {
  room.touchedAt = Date.now();
  for (const p of room.players) {
    if (!p.streams.size) continue;
    const snap = snapshot(room, p);
    for (const res of p.streams) sendSSE(res, snap);
  }
}

/* ------------------------------ 游戏动作 ------------------------------ */

function fail(msg) {
  return { ok: false, error: msg };
}

function requireBoth(room) {
  if (room.players.length < MAX_PLAYERS) return '等待对方加入房间…';
  const offline = room.players.filter((p) => !isOnline(p));
  if (offline.length) return '对方已离线，等对方回到网页再继续';
  return null;
}

function finishRound(room) {
  const st = room.state;
  room.history.push({
    key: st.round + '-' + Date.now(),
    round: st.round,
    kind: st.question ? st.question.kind : 'truth',
    question: st.question ? st.question.text : '',
    source: st.question ? st.question.source : '',
    authorId: st.question ? st.question.authorId : null,
    authorName: st.question ? playerName(room, st.question.authorId) : '',
    messages: st.messages.map((m) => ({
      authorId: m.authorId,
      authorName: playerName(room, m.authorId),
      text: m.text,
      at: m.at
    })),
    endedAt: Date.now()
  });
  const nextRound = st.round + 1;
  Object.assign(st, freshState(), { round: nextRound, lastDice: st.lastDice, notice: '本轮结束，可开始新一轮掷骰子' });
}

function handleAction(room, player, action) {
  const st = room.state;
  const isWinner = st.winnerId === player.id;
  const isLoser = st.loserId === player.id;
  const need2 = requireBoth(room);

  switch (action.type) {

    case 'roll': {
      if (st.phase !== 'roll' && st.phase !== 'reroll') return fail('现在不是掷骰子阶段');
      if (need2) return fail(need2);
      if (st.dice[player.id]) return fail('你本轮已经掷过了');
      st.dice[player.id] = rand6();

      const ids = room.players.map((p) => p.id);
      if (!ids.every((id) => st.dice[id])) {
        st.notice = player.name + ' 已掷出骰子，等对方…';
        break;
      }
      const values = {};
      ids.forEach((id) => { values[id] = st.dice[id]; });
      const [a, b] = ids;
      const tie = values[a] === values[b];
      const winner = tie ? null : (values[a] > values[b] ? a : b);
      const loser = tie ? null : (winner === a ? b : a);
      st.lastDice = { values, winnerId: winner, loserId: loser, tie };

      if (tie) {
        st.dice = {};
        st.notice = '双方点数相同（' + values[a] + ' : ' + values[b] + '），请重新掷骰子';
        break;
      }

      if (st.phase === 'roll') {
        st.winnerId = winner;
        st.loserId = loser;
        st.originalWinnerId = winner;
        st.phase = 'decide';
        st.notice = playerName(room, winner) + ' 以 ' + values[winner] + ' 比 ' + values[loser] + ' 获胜';
      } else {
        // reroll：原先胜利方再次胜利 -> 大冒险，否则 -> 真心话
        const stillWinner = winner === st.originalWinnerId;
        st.punishment = stillWinner ? 'dare' : 'truth';
        st.winnerId = st.originalWinnerId;
        st.loserId = st.originalWinnerId === ids[0] ? ids[1] : ids[0];
        st.phase = 'choose_source';
        st.notice = '重掷结果 ' + values[ids[0]] + ' : ' + values[ids[1]] + '，惩罚方式定为「' +
          (st.punishment === 'dare' ? '大冒险' : '真心话') + '」';
        st.dice = {};
      }
      break;
    }

    case 'choose_route': {
      if (st.phase !== 'decide') return fail('现在不能选择');
      if (!isWinner) return fail('只有获胜方可以选择');
      const route = action.route;
      if (route !== 'ask' && route !== 'reroll') return fail('无效选项');
      st.route = route;
      if (route === 'ask') {
        st.phase = 'choose_punishment';
        st.notice = playerName(room, st.loserId) + '，请选择惩罚方式';
      } else {
        st.phase = 'reroll';
        st.dice = {};
        st.notice = '双方再掷一次骰子：原先胜利方再次胜利为大冒险，否则为真心话';
      }
      break;
    }

    case 'choose_punishment': {
      if (st.phase !== 'choose_punishment') return fail('现在不能选择惩罚方式');
      if (!isLoser) return fail('只有被要求的一方可以选择');
      const kind = action.kind;
      if (kind !== 'truth' && kind !== 'dare') return fail('无效选项');
      st.punishment = kind;
      st.phase = 'choose_source';
      st.notice = '惩罚方式：' + (kind === 'truth' ? '真心话' : '大冒险') +
        '，由 ' + playerName(room, st.winnerId) + ' 出题';
      break;
    }

    case 'choose_source': {
      if (st.phase !== 'choose_source') return fail('现在不能出题');
      if (!isWinner) return fail('只有获胜方（出题方）可以出题');
      const kind = st.punishment;
      if (!kind) return fail('惩罚方式尚未确定');
      if (action.source === 'random') {
        const bank = room.bank[kind];
        if (!bank.length) return fail('题库已抽空，请改用自定义');
        const idx = Math.floor(Math.random() * bank.length);
        const text = bank.splice(idx, 1)[0];
        st.question = { kind, text, source: 'random', authorId: player.id, removedDuplicate: false };
      } else if (action.source === 'custom') {
        const text = String(action.text || '').replace(/\s+/g, ' ').trim();
        if (!text) return fail('内容不能为空');
        if (text.length > 200) return fail('内容不能超过 200 字');
        let removedDuplicate = false;
        const n = norm(text);
        const bank = room.bank[kind];
        for (let i = bank.length - 1; i >= 0; i--) {
          if (norm(bank[i]) === n) {
            bank.splice(i, 1);
            removedDuplicate = true;
          }
        }
        st.question = { kind, text, source: 'custom', authorId: player.id, removedDuplicate };
      } else {
        return fail('无效选项');
      }
      st.phase = 'round';
      st.messages = [];
      st.endVotes = [];
      st.notice = (st.question.kind === 'truth' ? '真心话' : '大冒险') + '开始，双方可自由聊天';
      break;
    }

    case 'chat': {
      if (st.phase !== 'round') return fail('现在不在答题/聊天环节');
      const text = String(action.text || '').replace(/\s+/g, ' ').trim();
      if (!text) return fail('消息不能为空');
      if (text.length > 500) return fail('消息不能超过 500 字');
      st.messages.push({
        id: crypto.randomUUID(),
        authorId: player.id,
        text,
        at: Date.now()
      });
      if (st.endVotes.length) {
        st.endVotes = [];
        st.notice = '有新发言，已清除「此轮结束」标记';
      }
      break;
    }

    case 'end_vote': {
      if (st.phase !== 'round') return fail('现在不能结束此轮');
      if (!st.endVotes.includes(player.id)) st.endVotes.push(player.id);
      const both = room.players.every((p) => st.endVotes.includes(p.id));
      if (both) {
        st.notice = '双方均已确认，本轮结束';
        finishRound(room);
      } else {
        st.notice = player.name + ' 已点击结束，等待对方…';
      }
      break;
    }

    case 'cancel_vote': {
      if (st.phase !== 'round') return fail('现在不在答题环节');
      st.endVotes = st.endVotes.filter((id) => id !== player.id);
      st.notice = player.name + ' 取消了「此轮结束」';
      break;
    }

    case 'ping':
      break;

    default:
      return fail('未知动作');
  }
  return { ok: true };
}

/* ------------------------------ HTTP ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!full.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = url.pathname;

  try {
    /* ---- SSE 事件流 ---- */
    if (pathname === '/api/stream') {
      const room = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
      const player = findPlayer(room, url.searchParams.get('token'));
      if (!room || !player) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('bad room/token'); }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 3000\n\n');
      player.streams.add(res);
      player.lastPing = Date.now();
      sendSSE(res, snapshot(room, player));
      broadcast(room);

      const beat = setInterval(() => {
        try { res.write(': beat\n\n'); } catch (e) {}
      }, 20000);

      const cleanup = () => {
        clearInterval(beat);
        player.streams.delete(res);
        broadcast(room);
      };
      req.on('close', cleanup);
      req.on('error', cleanup);
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, pathname);
    }

    if (req.method === 'POST' && pathname === '/api/create') {
      const body = await readJson(req);
      const room = createRoom();
      const player = {
        id: crypto.randomUUID(),
        name: sanitizeName(body.name, '玩家1'),
        streams: new Set(),
        lastPing: Date.now()
      };
      room.players.push(player);
      return json(res, 200, { ok: true, code: room.code, token: player.id });
    }

    if (req.method === 'POST' && pathname === '/api/join') {
      const body = await readJson(req);
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return json(res, 404, { ok: false, error: '房间不存在，请检查邀请码' });

      const existing = findPlayer(room, body.token);
      if (existing) {
        existing.name = sanitizeName(body.name, existing.name);
        existing.lastPing = Date.now();
        broadcast(room);
        return json(res, 200, { ok: true, code: room.code, token: existing.id, rejoin: true });
      }
      if (room.players.length >= MAX_PLAYERS) {
        return json(res, 409, { ok: false, error: '房间已满（最多 2 人）' });
      }
      const player = {
        id: crypto.randomUUID(),
        name: sanitizeName(body.name, '玩家' + (room.players.length + 1)),
        streams: new Set(),
        lastPing: Date.now()
      };
      room.players.push(player);
      broadcast(room);
      return json(res, 200, { ok: true, code: room.code, token: player.id });
    }

    if (req.method === 'POST' && pathname === '/api/action') {
      const body = await readJson(req);
      const room = rooms.get(String(body.room || '').toUpperCase());
      const player = findPlayer(room, body.token);
      if (!room || !player) return json(res, 403, { ok: false, error: '房间或身份已失效，请重新进入' });
      player.lastPing = Date.now();
      const result = handleAction(room, player, body);
      if (!result.ok) return json(res, 400, result);
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/ping') {
      const body = await readJson(req);
      const room = rooms.get(String(body.room || '').toUpperCase());
      const player = findPlayer(room, body.token);
      if (!room || !player) return json(res, 403, { ok: false });
      const before = room.players.map((p) => isOnline(p)).join(',');
      player.lastPing = Date.now();
      const after = room.players.map((p) => isOnline(p)).join(',');
      if (before !== after) broadcast(room);
      return json(res, 200, { ok: true, t: Date.now() });
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (err) {
    json(res, 500, { ok: false, error: '服务器错误: ' + err.message });
  }
});

/* 定时扫描：心跳超时导致的上线/离线变化要主动推送 */
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const changed = room.players.some((p) => p.streams.size > 0 && now - p.lastPing > PING_STALE_MS);
    if (changed) broadcast(room);
    if (!room.players.some((p) => p.streams.size > 0) && now - room.touchedAt > ROOM_TTL_MS) {
      rooms.delete(room.code);
    }
  }
}, SWEEP_MS);

server.listen(PORT, HOST, () => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  console.log('真心话大冒险 联机版已启动');
  console.log('  本机访问: http://localhost:' + PORT);
  ips.forEach((ip) => console.log('  局域网访问: http://' + ip + ':' + PORT));
  console.log('  题库: 真心话 ' + TRUTH_BANK.length + ' 条 / 大冒险 ' + DARE_BANK.length + ' 条');
});
