const admin = require('firebase-admin');
const { NEXT } = require('./logic');

admin.initializeApp({ credential: admin.credential.applicationDefault() });
const db = admin.firestore();
const complaints = db.collection('complaints');
const sms = db.collection('sms');

function createComplaint(data) {
  const counter = db.collection('meta').doc('counter');
  return db.runTransaction(async t => {
    let n = (await t.get(counter)).data()?.last || 0;
    let id;
    do { id = 'CMP' + String(++n).padStart(3, '0'); }
    while ((await t.get(complaints.doc(id))).exists); // skip IDs already used
    t.set(counter, { last: n });
    t.create(complaints.doc(id), { ...data, status: 'Open', createdAt: Date.now() });
    return id;
  });
}

async function getComplaint(id) {
  const s = await complaints.doc(id).get();
  return s.exists ? { id: s.id, ...s.data() } : null;
}

function advance(id, from) {
  return db.runTransaction(async t => {
    const ref = complaints.doc(id);
    const c = (await t.get(ref)).data();
    if (!c || c.status !== from || !NEXT[from]) return false;
    const status = NEXT[from];
    t.update(ref, { status });
    t.set(sms.doc(), { complaintId: id, to: c.phone, status, state: 'pending',
      attempts: 0, sid: null, error: null, nextAt: Date.now(), createdAt: Date.now() });
    return true;
  });
}
module.exports = { complaints, sms, createComplaint, getComplaint, advance };