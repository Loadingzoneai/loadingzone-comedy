/* 内部测试（只在预览站开放）：
 * - 测试登录：演员输入名字 + 测试口令，直接登录一个测试账号，不用收验证码。
 *   每个名字一个独立账号（info+lztest-xxxx@loadingzonecomedy.com），互不影响，可以各自测试入会和购买。
 * - 意见反馈：网站右下角“提建议”，写进 site_feedback 表，后台可以查看。 */
const crypto = require('crypto');
const { send, config, db, user } = require('./server');

const isPreview = () => process.env.VERCEL_ENV === 'preview';
const testerEmail = (name) => 'info+lztest-' + crypto.createHash('sha1').update(name.toLowerCase()).digest('hex').slice(0, 10) + '@loadingzonecomedy.com';
const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 30);
function sameCode(a, b) {
  const x = Buffer.from(String(a || '').trim()), y = Buffer.from(String(b || '').trim());
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

async function testLogin(req, res, body) {
  if (!isPreview() || !process.env.TESTER_CODE) return send(res, 404, { error: '测试登录只在预览站开放。' });
  const name = cleanName(body.name);
  if (!name) return send(res, 400, { error: '请填写你的名字。' });
  if (!sameCode(body.code, process.env.TESTER_CODE)) return send(res, 403, { error: '测试口令不对。' });
  const { url, key, pub } = config();
  const email = testerEmail(name);
  const admin = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  // 账号不存在就建一个（已存在时 Supabase 返回 422，忽略）
  const created = await fetch(url + '/auth/v1/admin/users', { method: 'POST', headers: admin, body: JSON.stringify({ email, email_confirm: true, user_metadata: { full_name: name, tester: true } }) });
  // 同一个名字同时点两次登录时，第二次创建可能报错（账号刚被第一次建好）：不管创建结果，直接去登录，失败再重试一次
  void created;
  // 生成一次性登录凭证并立即兑换成登录状态（不发邮件）
  const attempt = async () => {
    const link = await fetch(url + '/auth/v1/admin/generate_link', { method: 'POST', headers: admin, body: JSON.stringify({ type: 'magiclink', email }) });
    const l = await link.json().catch(() => ({}));
    const hashed = l.hashed_token || (l.properties && l.properties.hashed_token);
    if (!link.ok || !hashed) return null;
    const v = await fetch(url + '/auth/v1/verify', { method: 'POST', headers: { apikey: pub, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', token_hash: hashed }) });
    const s = await v.json().catch(() => ({}));
    return v.ok && s.access_token ? s.access_token : null;
  };
  let token = await attempt();
  if (!token) { await new Promise((r) => setTimeout(r, 600)); token = await attempt(); }
  if (!token) return send(res, 503, { error: '暂时无法登录测试账号，请稍后再试。' });
  return send(res, 200, { access_token: token, name, email });
}

async function feedback(req, res, body) {
  const message = String(body.message || '').trim().slice(0, 2000);
  if (!message) return send(res, 400, { error: '请写下你的建议。' });
  await db('site_feedback', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    name: cleanName(body.name) || null,
    page: String(body.page || '').slice(0, 200) || null,
    message,
    device: String(req.headers['user-agent'] || '').slice(0, 300) || null
  }) });
  return send(res, 200, { ok: true });
}

async function listFeedback(req, res) {
  await user(req, true);
  const rows = await db('site_feedback?select=id,created_at,name,page,message,device,status&order=created_at.desc&limit=500');
  return send(res, 200, { feedback: rows });
}
async function markFeedback(req, res, body) {
  await user(req, true);
  const id = String(body.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['new', 'done'].includes(body.status)) return send(res, 400, { error: 'Invalid' });
  await db('site_feedback?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: body.status }) });
  return send(res, 200, { ok: true });
}

module.exports = { testLogin, feedback, listFeedback, markFeedback, testerEmail, isPreview };
