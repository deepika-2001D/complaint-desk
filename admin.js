const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');
const { NEXT, MAX_ATTEMPTS } = require('./logic');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hash = v => crypto.createHash('sha256').update(v).digest();
const ID = /^CMP(\d{3,}|-[0-9A-F]{6})$/;
const CSS = `*{box-sizing:border-box}body{margin:0;padding:24px;font:14px/1.5 system-ui,sans-serif;background:#f6f7fb;color:#1f2540}
h1{text-align:center;margin:0 0 22px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px;align-items:start}
section{background:var(--t);border-radius:20px;padding:14px;border-top:8px solid var(--c)}
h2{display:flex;justify-content:space-between;margin:0 0 12px;font-size:16px;color:var(--c)}
h2 b{background:var(--c);color:#fff;border-radius:99px;padding:0 12px}
.new{--c:#2563eb;--t:#e3edff}.work{--c:#c2620a;--t:#fff0dc}.done{--c:#15803d;--t:#dff6e6}.fail{--c:#c81e3a;--t:#fde4e8}
article{background:#fff;border-left:6px solid var(--c);border-radius:6px 18px;padding:14px;margin-bottom:12px;overflow-wrap:anywhere}
small{display:block;color:#667}p{margin:8px 0}.sms{font-size:12px}.bad{color:#c81e3a;font-weight:600}
button{width:100%;margin-top:10px;padding:10px;border:0;border-radius:99px;background:var(--c);color:#fff;font-weight:600;cursor:pointer}`;

const smsLine = j => {
  const what = esc(j.status) + ' SMS: ';
  if (j.state === 'sent') return `<div class="sms">✓ ${what}sent</div>`;
  if (j.state === 'failed') return `<div class="sms bad">⚑ ${what}failed. ${esc(j.error)}</div>`;
  return `<div class="sms">⏳ ${what}${j.error ? `retry ${j.attempts} of ${MAX_ATTEMPTS - 1}: ${esc(j.error)}` : 'sending'}</div>`;
};

module.exports = () => {
  const app = express();
  app.use((req, res, next) => {
    const want = 'Basic ' + Buffer.from(`${process.env.ADMIN_USER}:${process.env.ADMIN_PASS}`).toString('base64');
    if (crypto.timingSafeEqual(hash(req.headers.authorization || ''), hash(want))) return next();
    res.set('WWW-Authenticate', 'Basic realm="Complaint desk"').status(401).send('Sign in required');
  });
  app.use(express.urlencoded({ extended: false }));

  app.get('/', async (req, res, next) => {
    try {
      const [cs, js] = await Promise.all([db.complaints.orderBy('createdAt', 'desc').get(), db.sms.orderBy('createdAt').get()]);
      const jobs = js.docs.map(x => x.data());
      const all = cs.docs.map(x => ({ id: x.id, ...x.data() })).filter(c => c.name);
      const card = (c, button) => `<article><b>${c.id}</b> · ${esc(c.name)}<small>${esc(c.phone)}</small>
<p>${esc(c.issue)}</p>${c.hasPhoto ? `<a href="/photo/${c.id}" target="_blank">📷 View photo</a>` : ''}
${jobs.filter(j => j.complaintId === c.id).map(smsLine).join('')}
${button && NEXT[c.status] ? `<form method="post" action="/advance/${c.id}"><input type="hidden" name="from" value="${c.status}"><button>Move to ${NEXT[c.status]}</button></form>` : ''}</article>`;
      const failed = new Set(jobs.filter(j => j.state === 'failed').map(j => j.complaintId));
      const lanes = [
        ['new', 'Complaints', all.filter(c => c.status === 'Open'), true],
        ['work', 'In Progress', all.filter(c => c.status === 'In Progress'), true],
        ['done', 'Solved / Resolved', all.filter(c => c.status === 'Resolved'), false],
        ['fail', 'SMS Failed', all.filter(c => failed.has(c.id)), false]
      ];
      res.send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="10"><title>Help Desk</title><style>${CSS}</style>
<h1>Help Desk</h1><main>${lanes.map(([cls, title, list, button]) => `<section class="${cls}"><h2>${title}<b>${list.length}</b></h2>${list.map(c => card(c, button)).join('') || '<p>Nothing here.</p>'}</section>`).join('')}</main>`);
    } catch (e) { next(e); }
  });

  app.post('/advance/:id', async (req, res, next) => {
    if (req.get('sec-fetch-site') === 'cross-site') return res.sendStatus(403);
    try { await db.advance(req.params.id, req.body.from); res.redirect('/'); }
    catch (e) { next(e); }
  });

  app.get('/photo/:id', (req, res) => {
    if (!ID.test(req.params.id)) return res.sendStatus(404);
    res.sendFile(path.resolve('uploads', req.params.id + '.jpg'), e => e && !res.headersSent && res.sendStatus(404));
  });

  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Admin page: http://localhost:${port}`));
};