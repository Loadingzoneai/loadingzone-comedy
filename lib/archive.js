// 演出结束后自动归入“过往演出”。
// 每天由 Vercel 定时任务调用一次（/api/site-content?task=archive）：
//  - 后台手动添加的近期演出：开演 6 小时后，从“近期演出”移到“过往演出”；
//  - Eventbrite 上已结束的演出：自动加进“过往演出”（开放麦不加）；
//  - 演出类放在“演出”部分的最后，特别企划 / 活动放在整个列表最后；
//  - 已经归档过的不会重复加（后台删掉的也不会再加回来）。
const OPEN_MIC = /开放麦|open\s*mic/i;
const SPECIAL = /她在场|候场公益|抓马|拍卖会|派对|企划|工作坊|体验课|音乐会|K歌|沙龙|小赛|大赛|品牌合作|手作|观影|拾荒|万圣|圣诞|跨年/i;
const GRACE_MS = 6 * 3600 * 1000;
const LOOKBACK_MS = 60 * 24 * 3600 * 1000;
const ORGANIZER = '75417874333';

function category(title) { return SPECIAL.test(String(title || '')) ? 'special' : 'show'; }
// Eventbrite 标题去掉“候场邀约|”“候场喜剧 ”等前缀和“- 2月14日墨尔本站”之类的日期尾巴
function cleanTitle(t) {
  return String(t || '').replace(/^\s*候场(邀约|喜剧)\s*[|｜]?\s*/, '').replace(/\s*[-–—]\s*\d{1,2}月\d{1,2}日.*$/, '').trim();
}
function insert(items, item) {
  if (item.category === 'special') return [...items, item];
  let at = -1;
  items.forEach((x, i) => { if ((x.category || category(x.title)) !== 'special') at = i; });
  return [...items.slice(0, at + 1), item, ...items.slice(at + 1)];
}

// content: {shows:{items}, gallery:{items}, memberFree:{titles}, archiveLog:{ids}}; ebEvents: Eventbrite 已结束的活动
function plan(content, ebEvents, now = Date.now()) {
  const shows = (content.shows && content.shows.items) || [];
  let gallery = (content.gallery && content.gallery.items) || [];
  const done = new Set(((content.archiveLog && content.archiveLog.ids) || []).concat(gallery.map(x => x.id)));
  const titles = (content.memberFree && content.memberFree.titles) || {};
  // 只自动归档 since 之后结束的演出（之前的已经手动整理好了）
  const since = Date.parse((content.archiveLog && content.archiveLog.since) || 0) || 0;
  const added = [];
  const keep = [];
  // 巡演综合海报：最后一场结束后放一张综合海报；各城市单场不再单独加
  for (const tour of ((content.tours && content.tours.items) || [])) {
    for (const m of tour.members || []) done.add(m);
    const after = Date.parse(tour.after);
    if (!tour.id || done.has(tour.id) || !Number.isFinite(after) || after > now) continue;
    const item = { id: tour.id, title: tour.title, start: tour.start || tour.after, timeZone: tour.timeZone || null, venue: '', description: '', image: tour.image || '', ticketUrl: '', published: true, pinned: false, category: tour.category || category(tour.title) };
    gallery = insert(gallery, item); added.push(item); done.add(tour.id);
  }
  for (const s of shows) {
    const t = Date.parse(s.start);
    if (!s.start || !Number.isFinite(t) || t + GRACE_MS > now) { keep.push(s); continue; }
    if (!s.published || OPEN_MIC.test(s.title) || t < since) { keep.push(s); continue; }
    const id = 'show-' + s.id;
    if (!done.has(id) && !done.has(s.id)) {
      const item = { id, title: s.title, start: s.start, timeZone: s.timeZone || null, venue: s.venue || '', description: '', image: s.image || '', ticketUrl: '', published: true, pinned: false, category: category(s.title) };
      gallery = insert(gallery, item); added.push(item); done.add(id);
    }
  }
  for (const e of ebEvents || []) {
    const id = 'eb-' + e.id;
    const t = Date.parse(e.end || e.start);
    if (done.has(id) || OPEN_MIC.test(e.title) || !Number.isFinite(t) || t > now || t < since || now - t > LOOKBACK_MS) continue;
    const title = titles[id] || cleanTitle(e.title) || e.title;
    const item = { id, title, start: e.start, timeZone: e.timeZone || null, venue: e.venue || '', description: '', image: e.image || '', ticketUrl: '', published: true, pinned: false, category: category(title) };
    gallery = insert(gallery, item); added.push(item); done.add(id);
  }
  return { added, shows: keep, gallery, removedShows: shows.length - keep.length, log: [...done].filter(x => /^(show|eb|tour)-/.test(x)).slice(-500) };
}

async function ebEnded(token) {
  if (!token) return [];
  const q = new URLSearchParams({ status: 'ended,completed', order_by: 'start_desc', expand: 'logo', page_size: '50' });
  const r = await fetch('https://www.eventbriteapi.com/v3/organizers/' + ORGANIZER + '/events/?' + q, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('Eventbrite ' + r.status);
  const d = await r.json();
  return (d.events || []).filter(e => String(e.organizer_id) === ORGANIZER && e.listed === true).map(e => ({
    id: e.id, title: (e.name && e.name.text) || '', start: e.start && e.start.utc, end: e.end && e.end.utc,
    timeZone: e.start && e.start.timezone, image: (e.logo && ((e.logo.original && e.logo.original.url) || e.logo.url)) || ''
  }));
}

async function run() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('CMS not configured');
  const h = { apikey: key, Authorization: 'Bearer ' + key };
  const r = await fetch(url + '/rest/v1/site_content?content_key=in.(shows,gallery,memberFree,archiveLog,tours)&select=content_key,content_value', { headers: h });
  if (!r.ok) throw new Error('content read failed');
  const content = {}; for (const row of await r.json()) content[row.content_key] = row.content_value || {};
  const token = process.env.EVENTBRITE_PRIVATE_TOKEN || process.env.EVENTBRITE_TOKEN || process.env.EVENTBRITE_API_KEY || '';
  let eb = []; let ebError = '';
  try { eb = await ebEnded(token); } catch (err) { ebError = err.message; }
  const p = plan(content, eb);
  const rows = [];
  if (p.added.length) rows.push({ content_key: 'gallery', content_value: { ...(content.gallery || {}), items: p.gallery } });
  if (p.removedShows) rows.push({ content_key: 'shows', content_value: { ...(content.shows || {}), items: p.shows } });
  rows.push({ content_key: 'archiveLog', content_value: { ...(content.archiveLog || {}), ids: p.log, lastRun: new Date().toISOString(), lastAdded: p.added.map(x => x.title) } });
  const w = await fetch(url + '/rest/v1/site_content?on_conflict=content_key', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(rows.map(x => ({ ...x, updated_by: 'auto-archive' }))) });
  if (!w.ok) throw new Error('content write failed');
  return { added: p.added.map(x => x.title), removedFromUpcoming: p.removedShows, eventbriteError: ebError || undefined };
}

module.exports = { plan, run, category, cleanTitle };
