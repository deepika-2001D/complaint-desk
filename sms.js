const twilio = require('twilio');
const { sms } = require('./db');
const { afterFailure } = require('./logic');

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
const retryMs = (Number(process.env.RETRY_SECONDS) || 30) * 1000;

// Trial account: must be a Twilio template name.
// After upgrading, replace the next line with:
// const smsBody = job => `Your complaint ${job.complaintId} is ${job.status}. We hope to resolve it soon.`;
const smsBody = job => 'sms_customer_support';

async function send(doc) {
  const job = doc.data();
  try {
    if (job.sid) {
      const m = await client.messages(job.sid).fetch().catch(() => null);
      if (m && ['sent', 'delivered'].includes(m.status)) return doc.ref.update({ state: 'sent', error: null });
      if (m && ['failed', 'undelivered'].includes(m.status))
        return doc.ref.update(afterFailure(job, `${m.status} ${m.errorCode || ''}`, retryMs));
      return doc.ref.update({ nextAt: Date.now() + 15000 });
    }
    if (process.env.SIMULATE_SMS_FAIL === 'true') throw new Error('Simulated failure');
    const m = await client.messages.create({ from: process.env.TWILIO_FROM, to: job.to, body: smsBody(job) });
    await doc.ref.update({ sid: m.sid, nextAt: Date.now() + 15000 });
  } catch (e) {
    await doc.ref.update(afterFailure(job, e.message, retryMs));
  }
}

let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const snap = await sms.where('state', '==', 'pending').get();
    for (const d of snap.docs) if (d.data().nextAt <= Date.now()) await send(d);
  } catch (e) { console.error('SMS worker:', e.message); }
  busy = false;
}
module.exports = () => setInterval(tick, 5000);