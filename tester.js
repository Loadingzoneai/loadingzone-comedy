/* 内部测试（只在预览站显示）：测试账号一键登录、右下角“提建议”、后台查看反馈 */
(function () {
  const preview = /^preview\.|\.vercel\.app$/.test(location.hostname);
  const NAME_KEY = 'lz_tester_name';
  const getName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
  const setName = (v) => { try { localStorage.setItem(NAME_KEY, v); } catch {} };

  if (preview) {
    // 会员登录页：加一个“内部测试账号”登录框
    const baseLogin = login;
    login = function () {
      const box = `<div class="tester-box"><h3>${t('内部测试账号','Internal test account')}</h3><p class="note">${t('给候场演员和工作人员测试用：填你的名字和测试口令，直接登录，不用收验证码。每个名字是一个独立的测试账号，付款只能用测试卡。','For Loading Zone performers and staff: enter your name and the test passcode to sign in without a code. Each name is its own test account; payments use test cards only.')}</p>
        <form id="tester-login"><div class="field"><label for="tester-name">${t('你的名字','Your name')}</label><input id="tester-name" maxlength="30" required value="${html(getName())}"></div>
        <div class="field"><label for="tester-code">${t('测试口令','Test passcode')}</label><input id="tester-code" required autocomplete="off"></div>
        <button class="btn primary" type="submit">${t('用测试账号登录','Sign in with test account')}</button><p class="note" id="tester-status" role="status"></p></form></div>`;
      if (sessionStorage.getItem('lz_member_token')) return baseLogin();
      return baseLogin().replace('<div id="member-login">', box + '<div id="member-login">');
    };

    // 右下角“提建议”
    function openFeedback() {
      if (document.getElementById('fb-panel')) return;
      const el = document.createElement('div');
      el.id = 'fb-panel'; el.className = 'fb-panel';
      el.innerHTML = `<form id="fb-form"><div class="fb-head"><strong>${t('提建议 / 报问题','Feedback / report a problem')}</strong><button type="button" class="fb-close" aria-label="${t('关闭','Close')}">×</button></div>
        <p class="note">${t('当前页面：','Current page: ')}${html(location.hash || '#home')}${t('。哪里不好用、看不懂、显示不对，都可以写。','. Tell us anything that is confusing, broken or looks wrong.')}</p>
        <label>${t('你的名字','Your name')}<input id="fb-name" maxlength="30" value="${html(getName())}"></label>
        <label>${t('建议内容','Your feedback')}<textarea id="fb-msg" rows="5" maxlength="2000" required placeholder="${t('例如：手机上会员页的价格看不清','e.g. the price on the membership page is hard to read on my phone')}"></textarea></label>
        <button class="btn primary" type="submit">${t('发送','Send')}</button><p class="note" id="fb-status" role="status"></p></form>`;
      document.body.appendChild(el);
      el.querySelector('.fb-close').onclick = () => el.remove();
      document.getElementById('fb-msg').focus();
    }
    function addFeedbackButton() {
      const old = document.getElementById('fb-open'); if (old) { old.textContent = '💬 ' + t('提建议', 'Feedback'); return; }
      if (!document.body) return;
      const b = document.createElement('button');
      b.id = 'fb-open'; b.type = 'button'; b.className = 'fb-open'; b.textContent = '💬 ' + t('提建议', 'Feedback');
      b.onclick = openFeedback;
      document.body.appendChild(b);
    }

    if (typeof document.addEventListener === 'function') {
      document.addEventListener('submit', async (e) => {
        if (e.target && e.target.id === 'tester-login') {
          e.preventDefault();
          const st = document.getElementById('tester-status'), btn = e.target.querySelector('button');
          btn.disabled = true; st.textContent = t('正在登录…', 'Signing in…');
          try {
            const name = document.getElementById('tester-name').value.trim();
            const r = await fetch('/api/member-profile?action=test-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, code: document.getElementById('tester-code').value }) });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error || '登录失败。');
            setName(d.name);
            sessionStorage.setItem('lz_member_token', d.access_token);
            render();
          } catch (err) { st.textContent = err.message; btn.disabled = false; }
        }
        if (e.target && e.target.id === 'fb-form') {
          e.preventDefault();
          const st = document.getElementById('fb-status'), btn = e.target.querySelector('button[type=submit]');
          btn.disabled = true; st.textContent = t('正在发送…', 'Sending…');
          try {
            const name = document.getElementById('fb-name').value.trim();
            if (name) setName(name);
            const r = await fetch('/api/member-profile?action=feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, page: location.hash || '#home', message: document.getElementById('fb-msg').value }) });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error || '发送失败。');
            e.target.innerHTML = `<div class="fb-head"><strong>${t('收到，谢谢！','Thanks, got it!')}</strong><button type="button" class="fb-close" aria-label="${t('关闭','Close')}">×</button></div><p>${t('你的建议已经发给候场团队。还有别的想法可以再点“提建议”。','Your feedback has been sent to the Loading Zone team. Tap Feedback again any time.')}</p>`;
            e.target.querySelector('.fb-close').onclick = () => document.getElementById('fb-panel').remove();
          } catch (err) { st.textContent = err.message; btn.disabled = false; }
        }
      });
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addFeedbackButton); else addFeedbackButton();
      const baseWireT = wire; wire = function () { baseWireT(); addFeedbackButton(); };
    }
  }

  // 后台：查看测试反馈（预览站和官网后台都能看）
  const baseAdmin = admin;
  admin = function () {
    return baseAdmin().replace('<hr><h3>会员资料</h3>', `<hr><h3>测试反馈</h3><p class="note">演员在预览站点“提建议”发来的意见。处理完可以标记为已处理。</p><button class="btn" id="fb-admin-load" type="button">读取反馈</button><div id="fb-admin"></div><hr><h3>会员资料</h3>`);
  };
  let fbRows = [];
  async function fbCall(action, payload) {
    if (typeof ensureAdminToken === 'function') await ensureAdminToken();
    const token = sessionStorage.getItem('lz_admin_access_token');
    const r = await fetch('/api/member-profile?action=' + action, payload ? { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : { headers: { Authorization: 'Bearer ' + token } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || '读取失败。');
    return d;
  }
  function drawFeedback() {
    const box = document.getElementById('fb-admin'); if (!box) return;
    const open = fbRows.filter((f) => f.status !== 'done').length;
    box.innerHTML = fbRows.length ? `<p class="note">共 ${fbRows.length} 条，${open} 条未处理。</p><div class="member-table-wrap"><table class="member-table"><thead><tr><th>时间</th><th>谁</th><th>页面</th><th>建议</th><th>状态</th></tr></thead><tbody>${fbRows.map((f) => `<tr data-fid="${html(f.id)}"><td>${html(dateLabel(f.created_at))}</td><td>${html(f.name || '—')}</td><td>${html(f.page || '')}</td><td style="white-space:pre-wrap;min-width:260px">${html(f.message)}</td><td><label class="check"><input type="checkbox" data-fb-done ${f.status === 'done' ? 'checked' : ''}> 已处理</label></td></tr>`).join('')}</tbody></table></div>` : '<p class="note">还没有反馈。</p>';
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('click', async (e) => {
      if (e.target && e.target.id === 'fb-admin-load') {
        const box = document.getElementById('fb-admin'); box.textContent = '正在读取…';
        try { fbRows = (await fbCall('feedback-list')).feedback || []; drawFeedback(); } catch (err) { box.textContent = err.message; }
      }
    });
    document.addEventListener('change', async (e) => {
      if (!e.target || !e.target.matches || !e.target.matches('[data-fb-done]')) return;
      const row = e.target.closest('tr'), id = row.dataset.fid, status = e.target.checked ? 'done' : 'new';
      try { await fbCall('feedback-status', { id, status }); const f = fbRows.find((x) => x.id === id); if (f) f.status = status; drawFeedback(); } catch (err) { e.target.checked = !e.target.checked; alert(err.message); }
    });
  }
  try { const r = (location.hash.slice(1).split('?')[0] || 'home'); if (r === 'login' || r === 'admin') render(); } catch {}
})();
