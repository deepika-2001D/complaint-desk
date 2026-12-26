const NEXT = { 'Open': 'In Progress', 'In Progress': 'Resolved' };
const MAX_ATTEMPTS = 4; // 1 send + 3 retries

function afterFailure(job, error, retryMs, now = Date.now()) {
  const attempts = job.attempts + 1;
  return { attempts, error: String(error).slice(0, 200), sid: null,
    state: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', nextAt: now + retryMs };
}

// Indian 10-digit numbers get +91; returns null if unusable
function toE164(text) {
  const d = String(text).replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(d)) return '+91' + d;
  return d.length >= 11 && d.length <= 15 ? '+' + d : null;
}
module.exports = { NEXT, MAX_ATTEMPTS, afterFailure, toE164 };