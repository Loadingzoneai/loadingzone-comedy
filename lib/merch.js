/* 周边商店：商品校验、订单计算、付款后处理（标记已付款、扣库存、发确认邮件） */
const CITIES = { melbourne: '墨尔本', sydney: '悉尼' };
const STATUS = { pending: '待付款', paid: '已付款', ready: '可领取 / 已备货', fulfilled: '已完成', cancelled: '已取消' };
const DEFAULT_SETTINGS = { shippingCents: 1000, pickupNote: '在你选择的城市的下一场候场喜剧演出现场领取，凭订单号或下单邮箱领取。' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => 'A$' + (Number(c || 0) / 100).toFixed(2);
const safeUrl = (v) => { try { const u = new URL(String(v || '')); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };

// 管理员提交的商品
function product(input) {
  const b = input || {};
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) throw new Error('请填写商品名称。');
  const cents = (v, label, optional) => {
    if (optional && (v === '' || v == null)) return null;
    const n = Math.round(Number(v) * 100);
    if (!Number.isFinite(n) || n < 50 || n > 100000) throw new Error(label + '需要在 A$0.50 到 A$1000 之间。');
    return n;
  };
  const price = cents(b.price, '价格');
  const member = cents(b.memberPrice, '会员价', true);
  if (member != null && member > price) throw new Error('会员价不能高于普通价格。');
  const options = String(Array.isArray(b.options) ? b.options.join(',') : (b.options || '')).split(/[,，、]/).map((s) => s.trim()).filter(Boolean).slice(0, 20).map((s) => s.slice(0, 30));
  let stock = null;
  if (b.stock !== '' && b.stock != null) { stock = Math.floor(Number(b.stock)); if (!Number.isFinite(stock) || stock < 0 || stock > 100000) throw new Error('库存需要是 0 或正整数，不限量请留空。'); }
  const image = b.image ? safeUrl(b.image) : '';
  if (b.image && !image) throw new Error('图片链接无效。');
  return {
    name, name_en: String(b.nameEn || '').trim().slice(0, 80) || null,
    description: String(b.description || '').trim().slice(0, 1000) || null,
    image_url: image || null, price_cents: price, member_price_cents: member, options, stock,
    active: b.active === true, sort: Math.max(0, Math.min(9999, Math.floor(Number(b.sort) || 0))), updated_at: new Date().toISOString()
  };
}

function settings(input) {
  const b = input || {};
  const ship = Math.round(Number(b.shipping) * 100);
  if (!Number.isFinite(ship) || ship < 0 || ship > 10000) throw new Error('运费需要在 A$0 到 A$100 之间。');
  return { shippingCents: ship, pickupNote: String(b.pickupNote || '').trim().slice(0, 300) || DEFAULT_SETTINGS.pickupNote };
}

// 按服务器上的商品价格计算订单（忽略浏览器传来的价格）
function quote(products, cart, { member, fulfilment, settings: s }) {
  if (!Array.isArray(cart) || !cart.length) throw new Error('购物车是空的。');
  if (cart.length > 30) throw new Error('一次最多 30 种商品。');
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines = [];
  for (const raw of cart) {
    const p = byId.get(String(raw && raw.id || ''));
    if (!p || !p.active) throw new Error('有商品已下架，请刷新页面后重新选择。');
    const qty = Math.floor(Number(raw.qty));
    if (!(qty >= 1 && qty <= 20)) throw new Error('每件商品数量需要在 1 到 20 之间。');
    const option = String(raw.option || '');
    if (p.options && p.options.length && !p.options.includes(option)) throw new Error('请为「' + p.name + '」选择款式 / 尺码。');
    const unit = member && p.member_price_cents ? p.member_price_cents : p.price_cents;
    lines.push({ id: p.id, name: p.name, option: option || null, qty, unit_cents: unit, member_price: unit !== p.price_cents });
  }
  for (const p of products) {
    if (p.stock == null) continue;
    const want = lines.filter((l) => l.id === p.id).reduce((a, l) => a + l.qty, 0);
    if (want > p.stock) throw new Error('「' + p.name + '」库存不足，目前还剩 ' + p.stock + ' 件。');
  }
  const subtotal = lines.reduce((a, l) => a + l.unit_cents * l.qty, 0);
  const shipping = fulfilment === 'shipping' ? (s && Number.isFinite(s.shippingCents) ? s.shippingCents : DEFAULT_SETTINGS.shippingCents) : 0;
  return { lines, subtotal, shipping, total: subtotal + shipping };
}

function orderEmailHtml(o) {
  const addr = o.shipping_address || {};
  const a = addr.address || {};
  const where = o.fulfilment === 'shipping'
    ? `邮寄到：${esc([addr.name, a.line1, a.line2, a.city, a.state, a.postal_code].filter(Boolean).join('，'))}`
    : `现场自取：${esc(CITIES[o.pickup_city] || o.pickup_city || '')}。${esc(o.pickup_note || DEFAULT_SETTINGS.pickupNote)}`;
  const rows = (o.items || []).map((l) => `<tr><td style="padding:6px 0">${esc(l.name)}${l.option ? '（' + esc(l.option) + '）' : ''} × ${l.qty}</td><td style="padding:6px 0;text-align:right">${money(l.unit_cents * l.qty)}</td></tr>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#f4efe6;font-family:-apple-system,'PingFang SC','Noto Sans SC',Arial,sans-serif;color:#171717"><div style="max-width:560px;margin:0 auto;padding:28px 16px">
<p style="font-size:16px">${esc(o.full_name)}，你好：</p><p style="font-size:15px;line-height:1.7">谢谢你购买候场喜剧周边！你的订单已付款成功。</p>
<div style="background:#fff;border-radius:16px;padding:18px 20px;margin:18px 0"><div style="font-weight:800;margin-bottom:8px">订单号 ${esc(o.order_number)}</div>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${rows}
${o.shipping_cents ? `<tr><td style="padding:6px 0;color:#777">运费</td><td style="padding:6px 0;text-align:right;color:#777">${money(o.shipping_cents)}</td></tr>` : ''}
<tr><td style="padding:10px 0 0;border-top:1px solid #eee;font-weight:800">合计</td><td style="padding:10px 0 0;border-top:1px solid #eee;text-align:right;font-weight:800">${money(o.total_cents)}</td></tr></table></div>
<p style="font-size:14px;line-height:1.7">${where}</p>
<p style="font-size:12px;color:#888;border-top:1px solid #ddd;padding-top:14px">候场喜剧 Loading Zone Comedy · 如有问题请回复本邮件或联系 info@loadingzonecomedy.com</p></div></body></html>`;
}

async function sendOrderEmail(o) {
  if (!(process.env.SMTP_USER && process.env.SMTP_PASS)) return false;
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT || 465), secure: true, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  await transport.sendMail({
    from: process.env.MAIL_FROM || `候场喜剧 Loading Zone Comedy <${process.env.SMTP_USER}>`,
    to: o.email, replyTo: process.env.MAIL_REPLY_TO || 'info@loadingzonecomedy.com',
    subject: '候场喜剧周边｜订单 ' + o.order_number + ' 已付款',
    html: orderEmailHtml(o),
    text: `${o.full_name}，你好：\n\n你的周边订单 ${o.order_number} 已付款成功，合计 ${money(o.total_cents)}。\n` + (o.items || []).map((l) => `- ${l.name}${l.option ? '（' + l.option + '）' : ''} × ${l.qty}`).join('\n') + `\n\n${o.fulfilment === 'shipping' ? '我们会尽快寄出。' : '请在你选择的城市的演出现场凭订单号领取。'}\n\n候场喜剧 Loading Zone Comedy`
  });
  return true;
}

/* Stripe 付款完成：只处理一次（pending → paid），扣库存，发邮件 */
async function markPaid(db, session) {
  const id = (session.metadata || {}).order_id;
  if (!id || session.payment_status !== 'paid') return null;
  const ship = session.shipping_details || (session.collected_information && session.collected_information.shipping_details) || null;
  const rows = await db('merch_orders?id=eq.' + encodeURIComponent(id) + '&status=eq.pending', {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString(), shipping_address: ship })
  });
  const o = rows && rows[0];
  if (!o) return null; // 已经处理过
  const need = {};
  for (const l of o.items || []) need[l.id] = (need[l.id] || 0) + l.qty;
  for (const [pid, qty] of Object.entries(need)) {
    const p = (await db('merch_products?id=eq.' + encodeURIComponent(pid) + '&select=stock&limit=1'))[0];
    if (p && p.stock != null) await db('merch_products?id=eq.' + encodeURIComponent(pid), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ stock: Math.max(0, p.stock - qty) }) });
  }
  try { const s = (await db("site_content?content_key=eq.merchSettings&select=content_value&limit=1"))[0]; o.pickup_note = s && s.content_value && s.content_value.pickupNote; } catch (_) {}
  try { await sendOrderEmail(o); } catch (e) { console.error('[merch] email', e.message); }
  return o;
}

module.exports = { CITIES, STATUS, DEFAULT_SETTINGS, product, settings, quote, markPaid, orderEmailHtml, money };
