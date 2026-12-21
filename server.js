'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const Fastify = require('fastify');

// ---------- 配置（全部走环境变量，改配置不用重新构建镜像） ----------
const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  siteTitle: process.env.SITE_TITLE || '圣诞留言板',
  clubName: process.env.CLUB_NAME || '',
  subtitle: process.env.SUBTITLE || '把想说的话，挂到圣诞树上',
  adminToken: process.env.ADMIN_TOKEN || '',
  dbPath: process.env.DB_PATH || path.join(__dirname, 'data', 'messages.db'),
  maxNameLength: Number(process.env.MAX_NAME_LENGTH || 20),
  maxContentLength: Number(process.env.MAX_CONTENT_LENGTH || 200),
  postLimitPerMinute: Number(process.env.POST_LIMIT_PER_MINUTE || 5),
};

const COLORS = ['red', 'gold', 'blue', 'green', 'pink', 'purple'];

// ---------- 数据库 ----------
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
const db = new DatabaseSync(config.dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'red',
    likes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'approved',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

try { db.exec("ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'"); } catch {}

const stmtList = db.prepare(
  'SELECT id, name, content, color, likes, created_at FROM messages WHERE status = \'approved\' ORDER BY id DESC LIMIT ?'
);
const stmtInsert = db.prepare(
  'INSERT INTO messages (name, content, color, status) VALUES (?, ?, ?, ?)'
);
const stmtPending = db.prepare(
  "SELECT id, name, content, color, likes, created_at FROM messages WHERE status = 'pending' ORDER BY id DESC"
);
const stmtApprove = db.prepare("UPDATE messages SET status = 'approved' WHERE id = ?");
const stmtGet = db.prepare(
  'SELECT id, name, content, color, likes, created_at FROM messages WHERE id = ?'
);
const stmtLike = db.prepare('UPDATE messages SET likes = likes + 1 WHERE id = ?');
const stmtUnlike = db.prepare('UPDATE messages SET likes = MAX(likes - 1, 0) WHERE id = ?');
const stmtDelete = db.prepare('DELETE FROM messages WHERE id = ?');

// ---------- 简单限频（内存版，单容器够用） ----------
const postHits = new Map(); // ip -> [timestamps]
function rateLimited(ip) {
  const now = Date.now();
  const hits = (postHits.get(ip) || []).filter((t) => now - t < 60_000);
  if (hits.length >= config.postLimitPerMinute) {
    postHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  postHits.set(ip, hits);
  return false;
}

function tokenOk(given) {
  if (!config.adminToken || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(config.adminToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- 内容审核：命中敏感词/广告的留言先进入待审，不直接公开 ----------
const BLOCKED_WORDS = [
  '傻逼', '煞笔', '妈的', '操你', '草泥马', '尼玛', '贱人', '婊子', '王八蛋',
  'fuck', 'shit', 'bitch',
  '赌博', '博彩', '色情', '裸聊', '约炮', '刷单', '兼职赚钱', '日赚', '贷款',
  '加微信', '微信号', '加qq', 'qq号', '联系电话', 'http://', 'https://', 'www.',
  // 政治敏感：领导人、政党、敏感事件与议题
  '习近平', '习主席', '习大大', 'xijinping', '毛泽东', '毛主席', '邓小平', '江泽民',
  '胡锦涛', '李克强', '温家宝', '李强', '王沪宁', '赵乐际', '蔡奇', '丁薛祥',
  '共产党', '中共', '总书记', '国家主席', '国务院', '中央军委', '政治局',
  '六四', '天安门事件', '法轮功', '台独', '藏独', '疆独', '港独', '分裂国家',
  '文化大革命', '文革', '大跃进', '反右运动', '镇压', '屠杀', '独裁', '专制',
  '维权', '上访', '抗议', '示威游行', '罢工', '革命', '推翻', '政变',
  '新疆集中营', '再教育营', '达赖', '热比娅', '刘晓波', '艾未未', '郭文贵',
  '特朗普', '拜登', '普京', '泽连斯基', '高市早苗', '石破茂', '岸田文雄',
  '钓鱼岛', '南海争端', '武统', '统一台湾', '一国两制', '反送中', '占中',
];
function maskSensitive(text) {
  let out = String(text);
  for (const w of BLOCKED_WORDS) {
    if (!w) continue;
    // 词表全是小写，必须不区分大小写匹配，否则 FUCK / XiJinPing 这类全漏
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    out = out.replace(re, '***');
  }
  out = out.replace(/1[3-9]\d{9}/g, '***********'); // 手机号
  return out;
}

// ---------- 服务 ----------
// 只信任本机 / 内网反代。trustProxy: true 会采信公网客户端伪造的
// X-Forwarded-For，换个假 IP 就能绕过限频；直连部署时 req.ip 是真实来源，
// 前面有本机反代时则取反代传来的访客 IP
const app = Fastify({ logger: true, bodyLimit: 16 * 1024, trustProxy: 'loopback, uniquelocal' });

app.get('/healthz', async () => ({ ok: true }));

app.get('/api/config', async () => ({
  siteTitle: config.siteTitle,
  clubName: config.clubName,
  subtitle: config.subtitle,
  maxNameLength: config.maxNameLength,
  maxContentLength: config.maxContentLength,
  adminEnabled: Boolean(config.adminToken),
  colors: COLORS,
}));

app.get('/api/messages', async (req) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  return { messages: stmtList.all(limit) };
});

app.post('/api/messages', async (req, reply) => {
  if (rateLimited(req.ip)) {
    return reply.code(429).send({ error: '发得太快啦，歇一分钟再挂下一颗' });
  }
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const content = String(body.content || '').trim();
  const color = COLORS.includes(body.color) ? body.color : 'red';

  if (!name) return reply.code(400).send({ error: '先写个昵称吧' });
  if (name.length > config.maxNameLength) {
    return reply.code(400).send({ error: `昵称最多 ${config.maxNameLength} 个字` });
  }
  if (!content) return reply.code(400).send({ error: '留言不能为空' });
  if (content.length > config.maxContentLength) {
    return reply.code(400).send({ error: `留言最多 ${config.maxContentLength} 个字` });
  }

  // 自动通过：敏感词打码后直接公开，不进人工审核
  const info = stmtInsert.run(maskSensitive(name), maskSensitive(content), color, 'approved');
  return reply.code(201).send({
    message: stmtGet.get(Number(info.lastInsertRowid)),
    pending: false,
  });
});

app.post('/api/messages/:id/like', async (req, reply) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return reply.code(400).send({ error: 'id 不对' });
  const info = stmtLike.run(id);
  if (!info.changes) return reply.code(404).send({ error: '这条留言不见了' });
  return { message: stmtGet.get(id) };
});

app.post('/api/messages/:id/unlike', async (req, reply) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return reply.code(400).send({ error: 'id 不对' });
  const info = stmtUnlike.run(id);
  if (!info.changes) return reply.code(404).send({ error: '这条留言不见了' });
  return { message: stmtGet.get(id) };
});

app.get('/api/admin/pending', async (req, reply) => {
  if (!tokenOk(req.headers['x-admin-token'])) {
    return reply.code(401).send({ error: '管理员令牌不对' });
  }
  return { messages: stmtPending.all() };
});

app.post('/api/admin/messages/:id/approve', async (req, reply) => {
  if (!tokenOk(req.headers['x-admin-token'])) {
    return reply.code(401).send({ error: '管理员令牌不对' });
  }
  const id = Number(req.params.id);
  const info = stmtApprove.run(id);
  if (!info.changes) return reply.code(404).send({ error: '这条留言不见了' });
  return { ok: true };
});

const deleteHits = new Map();
app.delete('/api/messages/:id', async (req, reply) => {
  const now = Date.now();
  const hits = (deleteHits.get(req.ip) || []).filter((t) => now - t < 60_000);
  if (hits.length >= 10) {
    return reply.code(429).send({ error: '删除尝试太频繁，歇一分钟' });
  }
  hits.push(now);
  deleteHits.set(req.ip, hits);
  if (!config.adminToken) {
    return reply.code(403).send({ error: '管理员删除未启用：先在配置里设 ADMIN_TOKEN' });
  }
  if (!tokenOk(req.headers['x-admin-token'])) {
    return reply.code(401).send({ error: '管理员令牌不对' });
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return reply.code(400).send({ error: 'id 不对' });
  const info = stmtDelete.run(id);
  if (!info.changes) return reply.code(404).send({ error: '这条留言不见了' });
  return { ok: true, deleted: id };
});

// ---------- 静态前端（public/，无构建步骤） ----------
const publicDir = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

app.get('/*', async (req, reply) => {
  const urlPath = req.url.split('?')[0];
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.join(publicDir, rel);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return reply.code(404).send({ error: 'not found' });
  }
  const ext = path.extname(filePath);
  reply.header('content-type', MIME[ext] || 'application/octet-stream');
  reply.header('cache-control', ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400');
  return reply.send(fs.createReadStream(filePath));
});

app
  .listen({ port: config.port, host: config.host })
  .then(() => {
    app.log.info(`圣诞留言板已启动: http://${config.host}:${config.port}`);
    if (!config.adminToken) {
      app.log.warn('未设 ADMIN_TOKEN，管理员删除功能处于关闭状态');
    }
  })
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
