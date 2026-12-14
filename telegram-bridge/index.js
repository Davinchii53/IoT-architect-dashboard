import 'dotenv/config';
import mqtt from 'mqtt';
import TelegramBot from 'node-telegram-bot-api';

const { TELEGRAM_BOT_TOKEN, OWNER_CHAT_ID } = process.env;
if (!TELEGRAM_BOT_TOKEN) {
  console.error('Error: TELEGRAM_BOT_TOKEN is missing in .env');
  process.exit(1);
}

const ROOM = 'kos_kamar_01';
const CONFIG_TOPIC = `smartkos/${ROOM}/config`;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

let cfg = { enabled: true, quiet_start: '22:00', quiet_end: '06:00', threshold_db: 65, breach_duration_s: 5 };
let inQuiet = null; // null until initial retained config or first tick initializes it
let sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
let breaches = [];

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
};

const isQuietActive = (c = cfg, now = new Date()) => {
  if (!c.enabled) return false;
  const start = toMinutes(c.quiet_start);
  const end = toMinutes(c.quiet_end);
  if (start === end) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
};

const formatTs = (ts) => {
  if (typeof ts === 'string' && ts.trim()) return ts.trim();
  const d = typeof ts === 'number' && Number.isFinite(ts) ? new Date(ts < 1e12 ? ts * 1000 : ts) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const client = mqtt.connect('mqtt://broker.emqx.io:1883');
const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });
const isOwner = (msg) => Boolean(OWNER_CHAT_ID) && String(msg.chat.id) === String(OWNER_CHAT_ID);
const publishCfg = () => client.publish(CONFIG_TOPIC, JSON.stringify(cfg), { retain: true });

const sendLongMessage = async (chatId, text) => {
  const MAX = 3800;
  if (text.length <= MAX) return bot.sendMessage(chatId, text);
  let chunk = '';
  for (const line of text.split('\n')) {
    if ((chunk + '\n' + line).length > MAX) {
      await bot.sendMessage(chatId, chunk);
      chunk = line;
    } else {
      chunk = chunk ? `${chunk}\n${line}` : line;
    }
  }
  if (chunk) await bot.sendMessage(chatId, chunk);
};

const sendQuietSummary = () => {
  const list = breaches.splice(0);
  if (!OWNER_CHAT_ID) return;
  const header = `📋 Quiet Hours Summary (${sessionWindow.start} - ${sessionWindow.end})\nTotal breaches: ${list.length}`;
  if (list.length === 0) {
    bot.sendMessage(OWNER_CHAT_ID, `${header}\n✅ No noise breaches detected.`);
    return;
  }
  const lines = list.map((b, i) => {
    const tag = b.buffered ? ' [BUFFERED]' : '';
    return `${i + 1}. ${b.ts} — ${b.room} | Avg ${b.db_avg} dB, Peak ${b.db_peak} dB (limit ${b.threshold_db} dB, ${b.duration_s}s)${tag}`;
  });
  sendLongMessage(OWNER_CHAT_ID, `${header}\n\n${lines.join('\n')}`).catch((err) =>
    console.error('Failed to send summary:', err.message)
  );
};

const syncQuietState = (isInitial = false) => {
  const active = isQuietActive();
  if (inQuiet === null || isInitial) {
    inQuiet = active;
    sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
    return;
  }
  if (!inQuiet && active) {
    breaches = [];
    sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
    console.log(`Quiet hours started (${sessionWindow.start} - ${sessionWindow.end})`);
  } else if (inQuiet && !active) {
    console.log(`Quiet hours ended — sending summary (${breaches.length} breach(es))`);
    sendQuietSummary();
  }
  inQuiet = active;
};

setInterval(() => syncQuietState(false), 5000);

client.on('connect', () => {
  client.subscribe([CONFIG_TOPIC, 'smartkos/+/alert']);
  console.log('MQTT connected');
});

client.on('message', (topic, raw) => {
  let data;
  try { data = JSON.parse(raw.toString()); } catch { return; }
  if (!data || typeof data !== 'object') return;
  if (topic.endsWith('/config')) {
    const wasUninitialized = inQuiet === null;
    cfg = { ...cfg, ...data };
    syncQuietState(wasUninitialized);
    return;
  }
  if (topic.endsWith('/alert')) {
    const entry = {
      room: data.room || topic.split('/')[1],
      ts: formatTs(data.ts),
      db_avg: data.db_avg,
      db_peak: data.db_peak,
      threshold_db: data.threshold_db,
      duration_s: data.duration_s,
      buffered: Boolean(data.buffered),
    };
    if (isQuietActive()) {
      if (inQuiet !== true) {
        inQuiet = true;
        sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
      }
      breaches.push(entry);
      console.log(`Compiled breach #${breaches.length} (${entry.room} at ${entry.ts})`);
    } else if (entry.buffered && OWNER_CHAT_ID) {
      bot.sendMessage(
        OWNER_CHAT_ID,
        `🚨 Late breach in ${entry.room} [BUFFERED]\nTime: ${entry.ts}\nAvg: ${entry.db_avg} dB | Peak: ${entry.db_peak} dB (limit ${entry.threshold_db} dB, ${entry.duration_s}s)`
      );
    }
  }
});

bot.on('polling_error', (err) => console.error('Telegram polling error:', err.message));
bot.onText(/^\/id(?:@\w+)?$/, (msg) => bot.sendMessage(msg.chat.id, `Chat ID: ${msg.chat.id}`));

bot.onText(/^\/status(?:@\w+)?$/, (msg) => {
  if (!isOwner(msg)) return;
  const active = isQuietActive();
  bot.sendMessage(
    msg.chat.id,
    `Room: ${ROOM}\nEnabled: ${cfg.enabled}\nQuiet: ${cfg.quiet_start} - ${cfg.quiet_end} (${active ? 'ACTIVE' : 'inactive'})\nLimit: ${cfg.threshold_db} dB for ${cfg.breach_duration_s}s\nCompiled breaches: ${breaches.length}`
  );
});

bot.onText(/^\/quiet(?:@\w+)?(?:\s+(.*))?$/, (msg, m) => {
  if (!isOwner(msg)) return;
  const [start, end, extra] = (m[1] || '').trim().split(/\s+/);
  if (extra || !TIME_RE.test(start || '') || !TIME_RE.test(end || '')) {
    return bot.sendMessage(msg.chat.id, 'Usage: /quiet HH:MM HH:MM (00:00-23:59)');
  }
  cfg = { ...cfg, quiet_start: start, quiet_end: end };
  publishCfg();
  syncQuietState(false);
  bot.sendMessage(msg.chat.id, `Quiet hours set: ${start} - ${end}`);
});

bot.onText(/^\/limit(?:@\w+)?(?:\s+(.*))?$/, (msg, m) => {
  if (!isOwner(msg)) return;
  const [dbRaw, secRaw, extra] = (m[1] || '').trim().split(/\s+/);
  const db = Number(dbRaw);
  const sec = Number(secRaw);
  if (extra || !dbRaw || !/^\d+$/.test(secRaw || '') || !Number.isFinite(db) || db < 30 || db > 120 || sec < 1 || sec > 300) {
    return bot.sendMessage(msg.chat.id, 'Usage: /limit <30-120 dB> <1-300 sec>');
  }
  cfg = { ...cfg, threshold_db: db, breach_duration_s: sec };
  publishCfg();
  bot.sendMessage(msg.chat.id, `Limit set: ${db} dB for ${sec}s`);
});

console.log('Telegram bridge started (quiet-hours summary mode)');
