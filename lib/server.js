const send = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
};
function config() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SECRET_KEY;
  const pub = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !pub) throw Object.assign(new Error('服务尚未完成配置。'), {status:503});
  return {url, key, pub};
}
async function db(path, options = {}) {
  const {url,key} = config();
  const response = await fetch(url + '/rest/v1/' + path, {...options, headers:{apikey:key, Authorization:'Bearer '+key, 'Content-Type':'application/json', ...options.headers}});
  if (!response.ok) throw Object.assign(new Error('数据库暂不可用，请稍后重试。'), {status:503});
  return response.status === 204 ? null : response.json();
}
async function user(req, admin = false) {
  const {url,pub} = config();
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) throw Object.assign(new Error('请先登录。'), {status:401});
  const r = await fetch(url+'/auth/v1/user', {headers:{apikey:pub, Authorization:'Bearer '+match[1]}});
  if (!r.ok) throw Object.assign(new Error('登录已过期，请重新登录。'), {status:401});
  const u = await r.json();
  if (!u.id || (!u.email && !u.phone)) throw Object.assign(new Error('请先登录。'), {status:401});
  if (admin && !u.email) throw Object.assign(new Error('请使用管理员邮箱登录。'), {status:403});
  if (admin && !(process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s=>s.trim()).includes(u.email.toLowerCase())) throw Object.assign(new Error('没有管理员权限。'), {status:403});
  return u;
}
// 找到这个登录账号对应的会员：本人账号，或已关联的第二种登录方式（手机 / 邮箱）。
// 第一次用另一种方式登录时，按入会时填写的手机号或邮箱自动关联到同一张会员卡（只在唯一匹配时关联）。
function phoneVariants(phone) {
  const p = String(phone || '').replace(/\D/g, '');
  if (!p) return [];
  const v = [p, '+' + p];
  if (p.startsWith('61')) v.push('0' + p.slice(2));
  return v;
}
async function memberFor(u, select) {
  const id = encodeURIComponent(u.id);
  let rows = await db('members?or=(user_id.eq.' + id + ',linked_user_id.eq.' + id + ')&select=' + select + '&limit=1');
  if (rows[0]) return rows[0];
  let cands = [];
  if (u.phone) {
    const v = phoneVariants(u.phone);
    if (v.length) cands = await db('members?linked_user_id=is.null&phone=in.(' + v.map(x => '"' + encodeURIComponent(x) + '"').join(',') + ')&select=id,user_id&limit=2');
  } else if (u.email) {
    cands = await db('members?linked_user_id=is.null&email=ilike.' + encodeURIComponent(String(u.email).replace(/[%_*]/g, '')) + '&select=id,user_id&limit=2');
  }
  cands = (cands || []).filter(c => c.user_id && c.user_id !== u.id);
  if (cands.length !== 1) return null;
  await db('members?id=eq.' + cands[0].id + '&linked_user_id=is.null', {method:'PATCH', headers:{Prefer:'return=minimal'}, body:JSON.stringify({linked_user_id:u.id})});
  rows = await db('members?id=eq.' + cands[0].id + '&select=' + select + '&limit=1');
  return rows[0] || null;
}
module.exports = {send,config,db,user,memberFor,phoneVariants};
