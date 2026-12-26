const fs = require('fs');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion,
  downloadMediaMessage, DisconnectReason } = require('@whiskeysockets/baileys');
const db = require('./db');

const sessions = new Map();
const CATS = ['🚻 Washroom cleaning', '🪑 Broken furniture', '❄️ AC / Fan / Lights', '📶 Internet / Wi-Fi', '💻 Computer / Printer', '🚰 Drinking water', '🧹 Housekeeping', '✏️ Something else'];
const HELLO = '👋 Hi, this is *Help Desk*!\n_Your problem, our priority._ 🎯\n_Speak up, we’ll sort it out._ 🛠️\n\n👤 What is your *name*?';
const MENU = '*Kindly choose your problem:*\n\n' + CATS.map((c, i) => `${i + 1}⃣ ${c}`).join('\n');
const ICON = { 'Open': '🔴', 'In Progress': '🟡', 'Resolved': '🟢' };
const NOTE = {
  'In Progress': 'Your complaint is in progress. We hope to resolve it soon.',
  'Resolved': 'Your complaint is solved. We have sorted it out. Thank you!'
};

// Indian mobile: returns +91XXXXXXXXXX, or null if invalid
function validPhone(text) {
  if (!/^\+?[\d\s-]+$/.test(text)) return null;
  const match = text.replace(/[\s-]/g, '').match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  if (!match || /^(\d)\1{9}$/.test(match[1])) return null;
  return '+91' + match[1];
}

async function handle(sock, m) {
  const jid = m.key.remoteJid;
  if (m.key.fromMe || !m.message || !/@(s\.whatsapp\.net|lid)$/.test(jid)) return;
  const msg = m.message.ephemeralMessage?.message || m.message;
  if (msg.reactionMessage || msg.protocolMessage) return;
  const text = (msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || '').trim();
  const say = t => sock.sendMessage(jid, { text: t });
  const s = sessions.get(jid);
  const greet = () => { sessions.set(jid, { step: 'name' }); return say(HELLO); };

  if (/^cancel$/i.test(text)) { sessions.delete(jid); return say('❌ Cancelled. Send *hi* to start again.'); }
  if (/^(hi|hello|new)$/i.test(text)) return greet();
  if (/^cmp[-\s]?[0-9a-f]*$/i.test(text)) {
    if (!/^CMP(\d{3,}|-[0-9A-F]{6})$/i.test(text)) return say('❌ Invalid complaint ID. It looks like *CMP001*.');
    const c = await db.getComplaint(text.toUpperCase());
    if (!c || c.owner !== jid) return say('🔍 No complaint with that ID for your number.');
    return say(`📋 *${c.id}*\n\n• Status: ${ICON[c.status]} *${c.status}*\n• Name: ${c.name}\n• Issue: ${c.issue}`);
  }
  if (!s) return greet();

  if (s.step === 'name') {
    if (!/^[\p{L}\p{M} .']{2,40}$/u.test(text) || !/\p{L}/u.test(text))
      return say('❌ Please enter a valid name (letters only).');
    s.name = text; s.step = 'phone';
    return say(`📱 Thanks, ${s.name}! Your *10-digit mobile number* for updates?`);
  }
  if (s.step === 'phone') {
    const phone = validPhone(text);
    if (!phone) return say('❌ Please enter a valid mobile number.\nExample: *9876543210*');
    s.phone = phone; s.step = 'menu';
    return say(MENU);
  }
  if (s.step === 'menu') {
    if (!/^[1-8]$/.test(text)) return say(`❌ Please choose a valid option (*1 to 8*).\n\n${MENU}`);
    s.category = CATS[text - 1]; s.step = 'issue';
    return say(`✅ *${s.category}*\n\nPlease tell us in detail:\n📍 *Where?*\n❗ *What* happened?\n🕒 *Since when?*`);
  }
  if (s.step === 'issue') {
    if (text.length < 5 || text.length > 1000) return say('❌ Please enter more details (5 to 1000 characters).');
    s.issue = `${s.category}: ${text}`; s.step = 'photo';
    return say('📷 Send a photo of the problem, or type *skip*.');
  }
  if (s.step === 'photo') {
    let buffer = null;
    if (msg.imageMessage) {
      if (Number(msg.imageMessage.fileLength) > 5e6) return say('❌ Photo is over 5 MB. Send a smaller one or type *skip*.');
      buffer = await downloadMediaMessage(m, 'buffer', {});
    } else if (!/^skip$/i.test(text)) return say('❌ Please send a photo, or type *skip*.');
    s.step = 'saving';
    try {
      const id = await db.createComplaint({ owner: jid, phone: s.phone, name: s.name, issue: s.issue, hasPhoto: !!buffer });
      if (buffer) fs.writeFileSync(`uploads/${id}.jpg`, buffer);
      sessions.delete(jid);
      await say(`✅ *Complaint registered*\n\n• ID: *${id}*\n• Status: 🔴 Open\n• Photo: ${buffer ? 'Attached' : 'Not added'}\n\nSend the ID any time to check status.`);
    } catch (e) { s.step = 'photo'; throw e; }
  }
}

let current;
let watching = false;
function watchStatus() {
  if (watching) return;
  watching = true;
  db.complaints.onSnapshot(snap => snap.docChanges().forEach(ch => {
    const c = ch.doc.data();
    if (ch.type !== 'modified' || !c.owner) return;
    const note = NOTE[c.status] ? `\n\n${NOTE[c.status]}` : '';
    current.sendMessage(c.owner, { text: `🔔 *Status update*\n\n• ID: *${ch.doc.id}*\n• Status: ${ICON[c.status]} *${c.status}*${note}` })
      .catch(e => console.error('WhatsApp update failed:', e.message));
  }), e => console.error('Status watch:', e.message));
}

async function startBot() {
  fs.mkdirSync('uploads', { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({ version, auth: state, logger: pino({ level: 'silent' }) });
  current = sock;
  watchStatus();
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
    if (qr) qrcode.generate(qr, { small: true });
    if (connection === 'open') console.log('WhatsApp connected');
    if (connection === 'close') {
      if (lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut)
        return console.log('Logged out. Delete the auth folder and restart.');
      setTimeout(() => startBot().catch(console.error), 3000);
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      try { await handle(sock, m); }
      catch (e) {
        console.error(e);
        await sock.sendMessage(m.key.remoteJid, { text: '⚠️ Something went wrong. Please send that again.' }).catch(() => {});
      }
    }
  });
}
module.exports = startBot;
