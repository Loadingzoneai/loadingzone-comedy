/* 周边商店：商品列表、购物车、下单；以及后台的周边商品和订单管理 */
(function () {
  const money = (c) => 'A$' + (Number(c || 0) / 100).toFixed(2).replace(/\.00$/, '');
  const CART_KEY = 'lz_cart';
  let shop = null;          // {products, settings, open}
  let shopLoading = null;
  let memberActive = false;
  let cart = [];
  // 结算表单的选择（取货方式、城市、联系方式）单独保存：切换语言或重画购物车时不会丢
  const co = { fulfil: 'pickup', city: '', name: '', phone: '', email: '' };
  try { Object.assign(co, JSON.parse(sessionStorage.getItem('lz_checkout') || '{}')); } catch {}
  const saveCo = () => { try { sessionStorage.setItem('lz_checkout', JSON.stringify(co)); } catch {} };
  try { cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]') || []; } catch { cart = []; }
  const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {} };
  const route = () => (location.hash.slice(1).split('?')[0] || 'home');
  const query = () => new URLSearchParams(location.hash.split('?')[1] || '');

  async function loadShop(force) {
    if (shop && !force) return shop;
    if (!shopLoading || force) shopLoading = fetch('/api/merch', { cache: 'no-store' }).then((r) => r.json()).then((d) => { shop = d; return d; }).catch(() => { shop = { products: [], settings: {}, open: false, error: true }; return shop; });
    return shopLoading;
  }
  async function checkMember() {
    const token = sessionStorage.getItem('lz_member_token');
    if (!token) { memberActive = false; return; }
    try { const r = await fetch('/api/member-profile', { headers: { Authorization: 'Bearer ' + token } }); const d = await r.json(); memberActive = !!(r.ok && d.active); } catch { memberActive = false; }
  }

  /* ---------- 页面 ---------- */
  window.extraPages = window.extraPages || {};
  window.extraPages.shop = function () {
    return `<section class="section"><div class="section-head"><div><div class="eyebrow">MERCH</div><h2>${t('候场周边', 'Merch')}</h2></div><p>${t('把候场带回家。可在演出现场自取，也可以澳洲境内邮寄；会员登录后自动按会员价结算。', 'Take Loading Zone home. Pick up at a show or get it posted within Australia. Members get member prices after signing in.')}</p></div><div id="shop-notice"></div><div id="shop-products"><p class="note">${t('正在加载…', 'Loading…')}</p></div><div id="shop-cart"></div></section>`;
  };
  // 会员福利并入会员页：#benefits 打开会员页并滚动到福利部分
  window.extraPages.benefits = function () { return membership(); };
  const baseMembership = membership;
  membership = function () { return baseMembership() + `<div id="member-benefits">${benefits()}</div>`; };

  function productCard(p) {
    const img = safeExternalUrl(p.image_url);
    const left = p.stock == null ? '' : p.stock === 0 ? `<span class="merch-stock out">${t('已售罄', 'Sold out')}</span>` : p.stock <= 5 ? `<span class="merch-stock">${t('仅剩 ', 'Only ')}${p.stock}${t(' 件', ' left')}</span>` : '';
    const memberLine = p.member_price_cents ? `<div class="merch-member-price${memberActive ? ' on' : ''}">${t('会员价 ', 'Member ')}${money(p.member_price_cents)}</div>` : '';
    return `<article class="merch-card" data-id="${html(p.id)}">${img ? `<img src="${html(img)}" alt="${html(p.name)}" loading="lazy">` : `<div class="poster-placeholder">LOADING ZONE<br>MERCH</div>`}<div class="merch-body"><h3>${html(lang === 'en' && p.name_en ? p.name_en : p.name)}</h3>${p.description ? `<p>${html(p.description)}</p>` : ''}<div class="merch-price${memberActive && p.member_price_cents ? ' struck' : ''}">${money(p.price_cents)}</div>${memberLine}${left}
      ${p.options && p.options.length ? `<label class="merch-opt">${t('款式 / 尺码', 'Option / size')}<select data-opt>${p.options.map((o) => `<option>${html(o)}</option>`).join('')}</select></label>` : ''}
      <div class="merch-actions"><input data-qty type="number" min="1" max="20" value="1" aria-label="${t('数量', 'Quantity')}"><button class="btn primary" type="button" data-add-cart ${p.stock === 0 ? 'disabled' : ''}>${t('加入购物车', 'Add to cart')}</button></div></div></article>`;
  }

  function cartMarkup() {
    if (!shop) return '';
    const byId = new Map((shop.products || []).map((p) => [p.id, p]));
    cart = cart.filter((c) => byId.has(c.id));
    saveCart();
    if (!cart.length) return '';
    const unit = (p) => (memberActive && p.member_price_cents ? p.member_price_cents : p.price_cents);
    const sub = cart.reduce((a, c) => a + unit(byId.get(c.id)) * c.qty, 0);
    const shipCents = Number((shop.settings || {}).shippingCents || 0);
    const cities = (shop.settings || {}).cities || { melbourne: '墨尔本', sydney: '悉尼' };
    const token = sessionStorage.getItem('lz_member_token');
    return `<div class="merch-cart"><h3>${t('购物车', 'Cart')}</h3><div class="merch-cart-lines">${cart.map((c, i) => { const p = byId.get(c.id); return `<div class="merch-line"><span>${html(p.name)}${c.option ? '（' + html(c.option) + '）' : ''} × ${c.qty}</span><span>${money(unit(p) * c.qty)} <button type="button" class="link-btn" data-remove="${i}">${t('删除', 'Remove')}</button></span></div>`; }).join('')}</div>
      <div class="merch-line"><span>${t('商品合计', 'Subtotal')}</span><span>${money(sub)}</span></div>
      <div class="merch-line"><span>${co.fulfil === 'shipping' ? t('邮寄运费', 'Postage') : t('现场自取', 'Pick-up')}</span><span>${co.fulfil === 'shipping' ? money(shipCents) : t('免运费', 'Free')}</span></div>
      <div class="merch-line total"><span>${t('合计', 'Total')}</span><span>${money(sub + (co.fulfil === 'shipping' ? shipCents : 0))}</span></div>
      ${memberActive ? `<p class="note">${t('你是候场会员，已按会员价计算。', 'You are a member — member prices applied.')}</p>` : `<p class="note">${t('会员可享会员价：', 'Members get member prices: ')}<a href="#login">${t('登录会员中心', 'sign in')}</a></p>`}
      ${shop.open ? `<form id="merch-checkout" class="join-form">
        <fieldset class="choice"><legend>${t('取货方式', 'Delivery')}</legend>
          <label><input type="radio" name="fulfil" value="pickup" ${co.fulfil === 'pickup' ? 'checked' : ''}> ${t('演出现场自取（免运费）', 'Pick up at a show (free)')}</label>
          <label><input type="radio" name="fulfil" value="shipping" ${co.fulfil === 'shipping' ? 'checked' : ''}> ${t('澳洲境内邮寄', 'Post within Australia')} · ${money(shipCents)}</label></fieldset>
        <div class="field" id="merch-city-field" ${co.fulfil === 'shipping' ? 'hidden' : ''}><label for="merch-city">${t('自取城市', 'Pick-up city')}</label><select id="merch-city">${Object.entries(cities).map(([k, v]) => `<option value="${k}" ${co.city === k ? 'selected' : ''}>${html(t(v, k[0].toUpperCase() + k.slice(1)))}</option>`).join('')}</select><p class="note">${html((shop.settings || {}).pickupNote || '')}</p></div>
        <p class="note" id="merch-ship-note" ${co.fulfil === 'shipping' ? '' : 'hidden'}>${t('收货地址在下一步付款页填写，目前只寄澳洲境内。', 'You will enter your address on the payment page (Australia only).')}</p>
        <div class="field"><label for="merch-name">${t('名字', 'Name')}</label><input id="merch-name" maxlength="60" required autocomplete="name" value="${html(co.name)}"></div>
        <div class="field"><label for="merch-phone">${t('电话', 'Phone')}</label><input id="merch-phone" type="tel" required autocomplete="tel" placeholder="04xx xxx xxx" value="${html(co.phone)}"></div>
        <div class="field"><label for="merch-email">${t('邮箱（接收订单确认）', 'Email (for your receipt)')}</label><input id="merch-email" type="email" required autocomplete="email" value="${html(co.email)}"></div>
        <button class="btn primary" type="submit">${t('前往付款', 'Continue to payment')}</button><p class="note" id="merch-status" role="status"></p></form>`
        : `<p class="note">${t('周边购买即将开放，敬请期待。', 'Merch checkout opens soon.')}</p>`}
      ${token ? '' : ''}</div>`;
  }

  async function renderShop() {
    const box = document.getElementById('shop-products');
    if (!box) return;
    await Promise.all([loadShop(), checkMember()]);
    if (route() !== 'shop') return;
    const q = query();
    const notice = document.getElementById('shop-notice');
    if (notice && q.get('order') === 'success') { notice.innerHTML = `<div class="member-status"><strong>${t('付款成功，谢谢支持！', 'Payment received — thank you!')}</strong><p>${t('订单号 ', 'Order ')}${html(q.get('no') || '')}${t('，确认邮件稍后发到你的邮箱。', '. A confirmation email is on its way.')}</p></div>`; cart = []; saveCart(); }
    if (notice && q.get('order') === 'cancelled') notice.innerHTML = `<p class="note">${t('已取消付款，购物车还在。', 'Payment cancelled. Your cart is still here.')}</p>`;
    const list = shop.products || [];
    box.innerHTML = list.length ? `<div class="merch-grid">${list.map(productCard).join('')}</div>` : `<p class="empty-state">${t('周边即将上架。', 'Merch coming soon.')}</p>`;
    drawCart();
  }
  function drawCart() {
    const c = document.getElementById('shop-cart'); if (!c) return;
    c.innerHTML = cartMarkup();
  }

  async function checkout(form) {
    const st = document.getElementById('merch-status'), btn = form.querySelector('button[type=submit]');
    btn.disabled = true; st.textContent = t('正在打开付款页…', 'Opening checkout…');
    try {
      const fulfilment = co.fulfil;
      const token = sessionStorage.getItem('lz_member_token');
      const r = await fetch('/api/merch?action=checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ items: cart, fulfilment, pickupCity: document.getElementById('merch-city').value, name: document.getElementById('merch-name').value, phone: document.getElementById('merch-phone').value, email: document.getElementById('merch-email').value }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || t('无法开始付款。', 'Could not start checkout.'));
      const u = new URL(d.url); if (u.origin !== 'https://checkout.stripe.com') throw new Error('付款地址无效。');
      location.assign(u.href);
    } catch (e) { st.textContent = e.message; btn.disabled = false; }
  }

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('click', (e) => {
      const add = e.target.closest && e.target.closest('[data-add-cart]');
      if (add) {
        const card = add.closest('.merch-card'); const id = card.dataset.id;
        const qty = Math.max(1, Math.min(20, Math.floor(Number(card.querySelector('[data-qty]').value) || 1)));
        const option = card.querySelector('[data-opt]') ? card.querySelector('[data-opt]').value : '';
        const found = cart.find((c) => c.id === id && (c.option || '') === option);
        if (found) found.qty = Math.min(20, found.qty + qty); else cart.push({ id, option, qty });
        saveCart(); drawCart();
        add.textContent = t('已加入 ✓', 'Added ✓'); setTimeout(() => { add.textContent = t('加入购物车', 'Add to cart'); }, 1200);
        return;
      }
      const rm = e.target.closest && e.target.closest('[data-remove]');
      if (rm) { cart.splice(Number(rm.dataset.remove), 1); saveCart(); drawCart(); }
    });
    document.addEventListener('change', (e) => {
      if (e.target && e.target.name === 'fulfil') { co.fulfil = e.target.value === 'shipping' ? 'shipping' : 'pickup'; saveCo(); drawCart(); }
      if (e.target && e.target.id === 'merch-city') { co.city = e.target.value; saveCo(); }
    });
    document.addEventListener('input', (e) => { const id = e.target && e.target.id; if (id === 'merch-name') co.name = e.target.value; if (id === 'merch-phone') co.phone = e.target.value; if (id === 'merch-email') co.email = e.target.value; if (/^merch-(name|phone|email)$/.test(id)) saveCo(); });
    document.addEventListener('submit', (e) => { if (e.target && e.target.id === 'merch-checkout') { e.preventDefault(); checkout(e.target); } });
  }

  /* ---------- 后台：周边管理 ---------- */
  const baseAdmin = admin;
  admin = function () {
    return baseAdmin().replace('<hr><h3>会员资料</h3>', `<hr><h3>周边商品与订单</h3><p class="note">新增商品默认不上架；勾选“上架”并保存后才会出现在周边页面。价格单位为澳元。</p><button class="btn" id="merch-admin-load" type="button">加载周边商品和订单</button><div id="merch-admin"></div><p class="note" id="merch-admin-status" role="status"></p><hr><h3>会员资料</h3>`);
  };
  let adminData = null;
  const adminToken = () => sessionStorage.getItem('lz_admin_access_token');
  async function adminCall(action, payload) {
    if (typeof ensureAdminToken === 'function') await ensureAdminToken();
    const r = await fetch('/api/merch?action=' + action, payload === undefined ? { headers: { Authorization: 'Bearer ' + adminToken() } } : { method: 'POST', headers: { Authorization: 'Bearer ' + adminToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || '请求失败。');
    return d;
  }
  const dollars = (c) => (c == null ? '' : (c / 100).toFixed(2));
  function productEditor(p, i) {
    p = p || {};
    return `<article class="editor-record merch-edit" data-pid="${html(p.id || '')}" data-i="${i}">
      <label>商品名称<input data-f="name" value="${html(p.name || '')}" maxlength="80"></label>
      <label>英文名称（可选）<input data-f="nameEn" value="${html(p.name_en || '')}" maxlength="80"></label>
      <label>价格（A$）<input data-f="price" type="number" step="0.01" min="0.5" value="${dollars(p.price_cents)}"></label>
      <label>会员价（A$，可留空）<input data-f="memberPrice" type="number" step="0.01" min="0.5" value="${dollars(p.member_price_cents)}"></label>
      <label>款式 / 尺码（用逗号分隔，没有就留空）<input data-f="options" value="${html((p.options || []).join(', '))}" placeholder="S, M, L, XL"></label>
      <label>库存（不限量留空）<input data-f="stock" type="number" min="0" value="${p.stock == null ? '' : p.stock}"></label>
      <label>排序（数字越小越靠前）<input data-f="sort" type="number" min="0" value="${p.sort || 0}"></label>
      <label>图片链接<input data-f="image" type="url" value="${html(p.image_url || '')}"></label>
      <label>上传图片<input data-merch-upload type="file" accept="image/*"></label>
      <img class="editor-preview" src="${html(safeExternalUrl(p.image_url) || '')}" alt="商品图片预览" ${safeExternalUrl(p.image_url) ? '' : 'hidden'}>
      <label>简介<textarea data-f="description" rows="2" maxlength="1000">${html(p.description || '')}</textarea></label>
      <label class="check"><input data-f="active" type="checkbox" ${p.active ? 'checked' : ''}>上架</label>
      <div class="cta-row editor-record-actions"><button class="btn primary" type="button" data-merch-save>保存这件商品</button>${p.id ? '<button class="btn danger" type="button" data-merch-delete>删除商品</button>' : ''}</div>
      <p class="note" data-merch-st role="status"></p></article>`;
  }
  function ordersTable(orders, statuses) {
    if (!orders.length) return '<p class="note">还没有已付款的订单。</p>';
    const cityName = { melbourne: '墨尔本', sydney: '悉尼' };
    const where = (o) => { if (o.fulfilment !== 'shipping') return '自取 · ' + (cityName[o.pickup_city] || o.pickup_city || ''); const a = (o.shipping_address && o.shipping_address.address) || {}; return '邮寄 · ' + [o.shipping_address && o.shipping_address.name, a.line1, a.line2, a.city, a.state, a.postal_code].filter(Boolean).join(', '); };
    return `<div class="member-table-wrap"><table class="member-table"><thead><tr><th>订单号</th><th>时间</th><th>买家</th><th>商品</th><th>金额</th><th>取货</th><th>状态</th><th>备注</th><th></th></tr></thead><tbody>${orders.map((o) => `<tr data-oid="${html(o.id)}"><td>${html(o.order_number)}${o.member ? ' <span class="status-pill on">会员</span>' : ''}</td><td>${html(dateLabel(o.paid_at || o.created_at))}</td><td>${html(o.full_name)}<br><small>${html(o.phone || '')}<br>${html(o.email)}</small></td><td style="white-space:normal;min-width:180px">${(o.items || []).map((l) => html(l.name + (l.option ? '（' + l.option + '）' : '') + ' × ' + l.qty)).join('<br>')}</td><td>${money(o.total_cents)}</td><td style="white-space:normal;min-width:160px">${html(where(o))}</td><td><select data-ost>${Object.entries(statuses).filter(([k]) => k !== 'pending').map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${html(v)}</option>`).join('')}</select></td><td><input data-onote value="${html(o.admin_note || '')}" maxlength="500"></td><td><button class="btn" type="button" data-osave>保存</button></td></tr>`).join('')}</tbody></table></div>
      <div class="cta-row"><button class="btn" type="button" id="merch-orders-csv">导出订单 CSV</button></div>`;
  }
  function renderMerchAdmin() {
    const box = document.getElementById('merch-admin'); if (!box || !adminData) return;
    const s = adminData.settings || {};
    box.innerHTML = `<h4>商品</h4><div id="merch-products">${adminData.products.map((p, i) => productEditor(p, i)).join('') || '<p class="note">还没有商品。</p>'}</div>
      <div class="cta-row"><button class="btn" type="button" id="merch-add">＋ 新增商品</button></div>
      <h4>运费与自取说明</h4><div class="editor-record"><label>澳洲境内邮寄运费（A$）<input id="merch-ship" type="number" step="0.01" min="0" value="${dollars(s.shippingCents)}"></label><label>现场自取说明<textarea id="merch-pickup-note" rows="2" maxlength="300">${html(s.pickupNote || '')}</textarea></label><div class="cta-row"><button class="btn primary" type="button" id="merch-settings-save">保存设置</button></div></div>
      <h4>订单（已付款）</h4>${ordersTable(adminData.orders || [], adminData.statuses || {})}`;
  }
  async function loadMerchAdmin() {
    const st = document.getElementById('merch-admin-status'); st.textContent = '正在加载…';
    try { adminData = await adminCall('admin'); renderMerchAdmin(); st.textContent = '已加载 ' + adminData.products.length + ' 件商品、' + adminData.orders.length + ' 个订单。'; } catch (e) { st.textContent = e.message; }
  }
  function readEditor(rec) {
    const v = (f) => { const el = rec.querySelector(`[data-f="${f}"]`); return el.type === 'checkbox' ? el.checked : el.value; };
    return { id: rec.dataset.pid || undefined, name: v('name'), nameEn: v('nameEn'), price: v('price'), memberPrice: v('memberPrice'), options: v('options'), stock: v('stock'), sort: v('sort'), image: v('image'), description: v('description'), active: v('active') };
  }
  function exportOrders() {
    const q = (v) => '"' + String(v == null ? '' : v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
    const rows = [['订单号', '付款时间', '会员', '名字', '电话', '邮箱', '商品', '商品合计', '运费', '总额', '取货方式', '自取城市', '收货地址', '状态', '备注']].concat((adminData.orders || []).map((o) => { const a = (o.shipping_address && o.shipping_address.address) || {}; return [o.order_number, o.paid_at, o.member ? '是' : '否', o.full_name, o.phone, o.email, (o.items || []).map((l) => l.name + (l.option ? '（' + l.option + '）' : '') + '×' + l.qty).join('; '), (o.subtotal_cents / 100).toFixed(2), (o.shipping_cents / 100).toFixed(2), (o.total_cents / 100).toFixed(2), o.fulfilment === 'shipping' ? '邮寄' : '自取', o.pickup_city || '', [a.line1, a.line2, a.city, a.state, a.postal_code].filter(Boolean).join(', '), (adminData.statuses || {})[o.status] || o.status, o.admin_note || '']; }));
    const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'loadingzone-merch-orders-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('click', async (e) => {
      const el = e.target; if (!el || !el.closest) return;
      if (el.id === 'merch-admin-load') return loadMerchAdmin();
      if (el.id === 'merch-add') { adminData.products.push({ active: false, sort: adminData.products.length }); renderMerchAdmin(); return; }
      if (el.id === 'merch-orders-csv') return exportOrders();
      if (el.id === 'merch-settings-save') { const st = document.getElementById('merch-admin-status'); try { const d = await adminCall('settings', { shipping: document.getElementById('merch-ship').value, pickupNote: document.getElementById('merch-pickup-note').value }); adminData.settings = d.settings; st.textContent = '设置已保存。'; } catch (err) { st.textContent = err.message; } return; }
      const rec = el.closest('.merch-edit');
      if (rec && el.matches('[data-merch-save]')) {
        const st = rec.querySelector('[data-merch-st]'); el.disabled = true; st.textContent = '正在保存…';
        try { const d = await adminCall('product', readEditor(rec)); adminData.products[Number(rec.dataset.i)] = d.product; rec.dataset.pid = d.product.id; st.textContent = d.product.active ? '已保存并上架。' : '已保存（未上架）。'; shop = null; } catch (err) { st.textContent = err.message; } finally { el.disabled = false; }
        return;
      }
      if (rec && el.matches('[data-merch-delete]')) {
        if (typeof confirm === 'function' && !confirm('确定删除这件商品吗？已有订单不受影响。')) return;
        try { await adminCall('delete', { id: rec.dataset.pid }); adminData.products.splice(Number(rec.dataset.i), 1); renderMerchAdmin(); shop = null; } catch (err) { rec.querySelector('[data-merch-st]').textContent = err.message; }
        return;
      }
      const row = el.closest('tr[data-oid]');
      if (row && el.matches('[data-osave]')) {
        el.disabled = true;
        try { const d = await adminCall('order', { id: row.dataset.oid, status: row.querySelector('[data-ost]').value, note: row.querySelector('[data-onote]').value }); const i = adminData.orders.findIndex((o) => o.id === row.dataset.oid); if (i >= 0 && d.order) adminData.orders[i] = d.order; el.textContent = '已保存'; setTimeout(() => { el.textContent = '保存'; }, 1200); } catch (err) { alert(err.message); } finally { el.disabled = false; }
      }
    });
    document.addEventListener('change', async (e) => {
      const input = e.target;
      if (!input || !input.matches || !input.matches('[data-merch-upload]')) return;
      const rec = input.closest('.merch-edit'), st = rec.querySelector('[data-merch-st]'), file = input.files && input.files[0];
      if (!file) return;
      input.disabled = true; st.textContent = '正在处理并上传图片…';
      try { const up = await cmsRequest('POST', await shrinkImage(file)); rec.querySelector('[data-f="image"]').value = up.url; const img = rec.querySelector('.editor-preview'); img.src = up.url; img.hidden = false; st.textContent = '图片已上传，点“保存这件商品”后生效。'; } catch (err) { st.textContent = err.message; } finally { input.disabled = false; input.value = ''; }
    });
  }

  /* ---------- 渲染钩子 ---------- */
  const baseWire = wire;
  wire = function () {
    baseWire();
    if (route() === 'shop') renderShop();
    if (route() === 'benefits') { const el = document.getElementById('member-benefits'); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 50); }
  };
  try { if (route() === 'shop' || route() === 'benefits' || route() === 'membership') render(); } catch {}
})();
