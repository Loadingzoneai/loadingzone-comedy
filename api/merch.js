/**
 * 周边商店（一个接口处理所有周边请求，避免超过 Vercel 函数数量上限）
 *   GET  /api/merch                    上架商品 + 运费设置（公开）
 *   POST /api/merch?action=checkout    下单并创建 Stripe 付款页（可不登录；会员登录后按会员价）
 *   GET  /api/merch?action=admin       管理员：全部商品、设置、最近订单
 *   POST /api/merch?action=product     管理员：新增 / 修改商品（body.id 存在则修改）
 *   POST /api/merch?action=delete      管理员：删除商品
 *   POST /api/merch?action=order       管理员：修改订单状态 / 备注
 *   POST /api/merch?action=settings    管理员：运费、自取说明
 */
const { send, user, db, memberFor } = require('../lib/server');
const { testStripeKey } = require('../lib/stripe-key');
const M = require('../lib/merch');

const PRODUCT_FIELDS = 'id,name,name_en,description,image_url,price_cents,member_price_cents,options,stock,active,sort';
const cleanEmail = (v) => String(v || '').trim().toLowerCase();
function originFor(req) {
  const origin = String(req.headers.origin || '');
  if (/^https:\/\/(www\.|preview\.)?loadingzonecomedy\.(au|com)$/.test(origin)) return origin;
  if (/^https:\/\/loadingzone-comedy(-[a-z0-9-]+)?\.vercel\.app$/.test(origin)) return origin;
  return '';
}
function body(req) { try { return typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch { return {}; } }
async function loadSettings() {
  const row = (await db('site_content?content_key=eq.merchSettings&select=content_value&limit=1'))[0];
  return { ...M.DEFAULT_SETTINGS, ...((row && row.content_value) || {}) };
}

module.exports = async function (req, res) {
  const action = String((req.query && req.query.action) || new URL(req.url || '/', 'http://x').searchParams.get('action') || '');
  try {
    if (req.method === 'GET' && !action) {
      const [products, s] = await Promise.all([db('merch_products?active=eq.true&select=' + PRODUCT_FIELDS + '&order=sort.asc,created_at.desc'), loadSettings()]);
      return send(res, 200, { products, settings: { shippingCents: s.shippingCents, pickupNote: s.pickupNote, cities: M.CITIES }, open: testStripeKey().ok });
    }

    if (req.method === 'POST' && action === 'checkout') {
      const stripe = testStripeKey();
      if (!stripe.ok) return send(res, 503, { error: '周边购买即将开放。' });
      const origin = originFor(req);
      if (!origin) return send(res, 403, { error: 'This site is not allowed to start checkout.' });
      const b = body(req);
      const fulfilment = b.fulfilment === 'shipping' ? 'shipping' : b.fulfilment === 'pickup' ? 'pickup' : '';
      if (!fulfilment) return send(res, 400, { error: '请选择现场自取或邮寄。' });
      const pickupCity = fulfilment === 'pickup' ? String(b.pickupCity || '') : null;
      if (fulfilment === 'pickup' && !M.CITIES[pickupCity]) return send(res, 400, { error: '请选择自取城市。' });
      const name = String(b.name || '').replace(/\s+/g, ' ').trim();
      if (!name || name.length > 60) return send(res, 400, { error: '请填写名字。' });
      const phone = String(b.phone || '').replace(/[\s()-]/g, '');
      if (!/^\+?\d{8,15}$/.test(phone)) return send(res, 400, { error: '请填写有效的电话号码。' });
      // 会员登录后自动按会员价；没登录也可以买
      let u = null, m = null;
      if (/^Bearer\s+\S+/i.test(String(req.headers.authorization || ''))) {
        try { u = await user(req); m = await memberFor(u, 'id,email,subscription_status,current_period_end'); } catch (_) { u = null; m = null; }
      }
      const member = !!m && m.subscription_status === 'active' && Date.parse(m.current_period_end) > Date.now();
      const email = (u && u.email) || cleanEmail(b.email) || (m && m.email) || '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return send(res, 400, { error: '请填写有效的邮箱，用来接收订单确认。' });
      const ids = [...new Set((Array.isArray(b.items) ? b.items : []).map((i) => String(i && i.id || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
      if (!ids.length) return send(res, 400, { error: '购物车是空的。' });
      const [products, s] = await Promise.all([db('merch_products?id=in.(' + ids.join(',') + ')&select=' + PRODUCT_FIELDS), loadSettings()]);
      let q;
      try { q = M.quote(products, b.items, { member, fulfilment, settings: s }); } catch (e) { return send(res, 400, { error: e.message }); }
      const order = (await db('merch_orders', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
        user_id: u ? u.id : null, member, email, full_name: name, phone, items: q.lines, subtotal_cents: q.subtotal, shipping_cents: q.shipping, total_cents: q.total, fulfilment, pickup_city: pickupCity
      }) }))[0];
      const p = new URLSearchParams();
      p.set('mode', 'payment');
      p.set('success_url', origin + '/#shop?order=success&no=' + encodeURIComponent(order.order_number));
      p.set('cancel_url', origin + '/#shop?order=cancelled');
      p.set('customer_email', email);
      p.set('locale', 'auto');
      q.lines.forEach((l, i) => {
        p.set(`line_items[${i}][quantity]`, String(l.qty));
        p.set(`line_items[${i}][price_data][currency]`, 'aud');
        p.set(`line_items[${i}][price_data][unit_amount]`, String(l.unit_cents));
        p.set(`line_items[${i}][price_data][product_data][name]`, '候场喜剧周边 · ' + l.name + (l.option ? '（' + l.option + '）' : '') + (l.member_price ? ' · 会员价' : ''));
      });
      if (q.shipping) {
        const i = q.lines.length;
        p.set(`line_items[${i}][quantity]`, '1');
        p.set(`line_items[${i}][price_data][currency]`, 'aud');
        p.set(`line_items[${i}][price_data][unit_amount]`, String(q.shipping));
        p.set(`line_items[${i}][price_data][product_data][name]`, '澳洲境内邮寄运费');
        p.set('shipping_address_collection[allowed_countries][0]', 'AU');
      }
      for (const [k, v] of Object.entries({ kind: 'merch', order_id: order.id, order_number: order.order_number })) { p.set('metadata[' + k + ']', v); p.set('payment_intent_data[metadata][' + k + ']', v); }
      const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + stripe.key, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': 'merch-' + order.id }, body: p });
      const session = await r.json();
      if (!r.ok || !session.url) { console.error('[merch] stripe', r.status, session && session.error && session.error.message); return send(res, 502, { error: '暂时无法打开付款页，请稍后再试。' }); }
      await db('merch_orders?id=eq.' + order.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ stripe_session_id: session.id }) });
      return send(res, 200, { url: session.url, order: order.order_number });
    }

    // ----- 以下为管理员 -----
    if (!['admin', 'product', 'delete', 'order', 'settings'].includes(action)) return send(res, 404, { error: 'Not found' });
    await user(req, true);
    if (req.method === 'GET' && action === 'admin') {
      const [products, orders, s] = await Promise.all([
        db('merch_products?select=' + PRODUCT_FIELDS + '&order=sort.asc,created_at.desc'),
        db('merch_orders?status=neq.pending&select=id,order_number,member,email,full_name,phone,items,subtotal_cents,shipping_cents,total_cents,fulfilment,pickup_city,shipping_address,status,admin_note,created_at,paid_at&order=created_at.desc&limit=500'),
        loadSettings()
      ]);
      return send(res, 200, { products, orders, settings: s, statuses: M.STATUS });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    const b = body(req);
    if (action === 'product') {
      let value; try { value = M.product(b); } catch (e) { return send(res, 400, { error: e.message }); }
      const id = String(b.id || '');
      const rows = /^[0-9a-f-]{36}$/i.test(id)
        ? await db('merch_products?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(value) })
        : await db('merch_products', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(value) });
      return send(res, 200, { product: rows[0] });
    }
    if (action === 'delete') {
      const id = String(b.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid product.' });
      await db('merch_products?id=eq.' + id, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return send(res, 200, { ok: true });
    }
    if (action === 'order') {
      const id = String(b.id || ''), status = String(b.status || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !M.STATUS[status] || status === 'pending') return send(res, 400, { error: '无效的订单状态。' });
      const rows = await db('merch_orders?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status, admin_note: String(b.note || '').slice(0, 500) || null, updated_at: new Date().toISOString() }) });
      return send(res, 200, { order: rows[0] || null });
    }
    if (action === 'settings') {
      let value; try { value = M.settings(b); } catch (e) { return send(res, 400, { error: e.message }); }
      await db('site_content?on_conflict=content_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ content_key: 'merchSettings', content_value: value }) });
      return send(res, 200, { settings: value });
    }
    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    return send(res, e.status || 503, { error: e.message || '周边服务暂时不可用。' });
  }
};
