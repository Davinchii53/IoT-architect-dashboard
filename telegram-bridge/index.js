import 'dotenv/config';
import mqtt from 'mqtt';
import TelegramBot from 'node-telegram-bot-api';

const { TELEGRAM_BOT_TOKEN, OWNER_CHAT_ID } = process.env;
if (!TELEGRAM_BOT_TOKEN) {
  console.error('Error: TELEGRAM_BOT_TOKEN is missing');
  process.exit(1);
}

const ROOM = 'kos_kamar_01';
const CONFIG_TOPIC = `smartkos/${ROOM}/config`;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIMEZONE = process.env.TIMEZONE || 'Asia/Jakarta';
const END_GRACE_MS = 15_000;

const tzFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const getZonedParts = (date = new Date()) => {
  const parts = Object.fromEntries(tzFormatter.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    formatted: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
  };
};

let cfg = { enabled: true, quiet_start: '22:00', quiet_end: '06:00', threshold_db: 65, breach_duration_s: 5 };
let inQuiet = null;
let sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
let breaches = [];
let flushTimer = null;

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
};

const isQuietActive = (c = cfg, date = new Date()) => {
  if (!c.enabled) return false;
  const start = toMinutes(c.quiet_start);
  const end = toMinutes(c.quiet_end);
  if (start === end) return false;
  const { hour, minute } = getZonedParts(date);
  const cur = hour * 60 + minute;
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
};

const parseAlertDate = (rawTs) => {
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    return new Date(rawTs < 1e12 ? rawTs * 1000 : rawTs);
  }
  if (typeof rawTs === 'string') {
    const trimmed = rawTs.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
    if (m) {
      const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`);
      return Number.isFinite(ms) ? new Date(ms) : null;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
      const ms = Date.parse(trimmed);
      return Number.isFinite(ms) ? new Date(ms) : null;
    }
  }
  return null;
};

const formatTs = (rawTs) => {
  if (typeof rawTs === 'string' && rawTs.trim()) return rawTs.trim();
  return getZonedParts(parseAlertDate(rawTs) || new Date()).formatted;
};

const client = mqtt.connect('mqtt://broker.emqx.io:1883', { reconnectPeriod: 3000, keepalive: 30 });
const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });
const isOwner = (msg) => Boolean(OWNER_CHAT_ID) && String(msg.chat.id) === String(OWNER_CHAT_ID);
const publishCfg = () => client.publish(CONFIG_TOPIC, JSON.stringify(cfg), { retain: true });

const safeSend = (chatId, text) =>
  bot.sendMessage(chatId, text).catch((err) => console.error('Telegram send error:', err.message));

const sendLongMessage = async (chatId, text) => {
  const MAX = 3800;
  if (text.length <= MAX) return safeSend(chatId, text);
  let chunk = '';
  for (const line of text.split('\n')) {
    if ((chunk + '\n' + line).length > MAX) {
      await safeSend(chatId, chunk);
      chunk = line;
    } else {
      chunk = chunk ? `${chunk}\n${line}` : line;
    }
  }
  if (chunk) await safeSend(chatId, chunk);
};

const sendQuietSummary = () => {
  flushTimer = null;
  const list = breaches.splice(0);
  if (!OWNER_CHAT_ID) return;
  const header = `📋 Quiet Hours Summary (${sessionWindow.start} - ${sessionWindow.end})\nTotal breaches: ${list.length}`;
  if (list.length === 0) {
    safeSend(OWNER_CHAT_ID, `${header}\n✅ No noise breaches detected.`);
    return;
  }
  const lines = list.map((b, i) => {
    const tag = b.buffered ? ' [BUFFERED]' : '';
    return `${i + 1}. ${b.ts} — ${b.room} | Avg ${b.db_avg} dB, Peak ${b.db_peak} dB (limit ${b.threshold_db} dB, ${b.duration_s}s)${tag}`;
  });
  sendLongMessage(OWNER_CHAT_ID, `${header}\n\n${lines.join('\n')}`);
};

const syncQuietState = (isInitial = false) => {
  const active = isQuietActive();
  if (inQuiet === null || isInitial) {
    inQuiet = active;
    sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
    return;
  }
  if (active) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    sessionWindow = { start: cfg.quiet_start, end: cfg.quiet_end };
    if (!inQuiet) {
      console.log(`Quiet hours started (${sessionWindow.start} - ${sessionWindow.end})`);
    }
  } else if (inQuiet && !active) {
    if (flushTimer) clearTimeout(flushTimer);
    console.log(`Quiet hours ended — flushing summary in ${END_GRACE_MS / 1000}s (${breaches.length} breach(es) so far)`);
    flushTimer = setTimeout(sendQuietSummary, END_GRACE_MS);
  }
  inQuiet = active;
};

setInterval(() => syncQuietState(false), 5000);

client.on('connect', () => {
  client.subscribe([CONFIG_TOPIC, 'smartkos/+/alert']);
  console.log('MQTT connected');
});
client.on('reconnect', () => console.log('MQTT reconnecting...'));
client.on('error', (err) => console.error('MQTT error:', err.message));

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
    const rawTs = data.ts ?? data.time;
    const dbAvg = data.db_avg ?? data.db;
    const entry = {
      room: data.room || topic.split('/')[1],
      ts: formatTs(rawTs),
      db_avg: dbAvg,
      db_peak: data.db_peak ?? dbAvg,
      threshold_db: data.threshold_db ?? cfg.threshold_db,
      duration_s: data.duration_s ?? data.breach_duration_s,
      buffered: Boolean(data.buffered),
    };
    const alertDate = parseAlertDate(rawTs);
    const activeNow = isQuietActive();
    const activeAtAlert = alertDate ? isQuietActive(cfg, alertDate) : false;

    if (activeNow || (flushTimer && activeAtAlert) || (!activeNow && activeAtAlert && !entry.buffered)) {
      const duplicate = breaches.some((b) => b.room === entry.room && b.ts === entry.ts && b.duration_s === entry.duration_s);
      if (!duplicate) {
        breaches.push(entry);
        console.log(`Compiled breach #${breaches.length} (${entry.room} at ${entry.ts})`);
      }
    } else if (entry.buffered && OWNER_CHAT_ID) {
      safeSend(
        OWNER_CHAT_ID,
        `🚨 Late breach in ${entry.room} [BUFFERED]\nTime: ${entry.ts}\nAvg: ${entry.db_avg} dB | Peak: ${entry.db_peak} dB (limit ${entry.threshold_db} dB, ${entry.duration_s}s)`
      );
    } else {
      console.log(`Alert ignored outside quiet hours (${entry.room} at ${entry.ts})`);
    }
  }
});

bot.on('polling_error', (err) => console.error('Telegram polling error:', err.message));
bot.onText(/^\/id(?:@\w+)?$/, (msg) => safeSend(msg.chat.id, `Chat ID: ${msg.chat.id}`));

bot.onText(/^\/status(?:@\w+)?$/, (msg) => {
  if (!isOwner(msg)) return;
  const active = isQuietActive();
  safeSend(
    msg.chat.id,
    `Room: ${ROOM}\nEnabled: ${cfg.enabled}\nQuiet: ${cfg.quiet_start} - ${cfg.quiet_end} (${active ? 'ACTIVE' : 'inactive'})\nLimit: ${cfg.threshold_db} dB for ${cfg.breach_duration_s}s\nCompiled breaches: ${breaches.length}`
  );
});

bot.onText(/^\/quiet(?:@\w+)?(?:\s+(.*))?$/, (msg, m) => {
  if (!isOwner(msg)) return;
  const [start, end, extra] = (m[1] || '').trim().split(/\s+/);
  if (extra || !TIME_RE.test(start || '') || !TIME_RE.test(end || '')) {
    return safeSend(msg.chat.id, 'Usage: /quiet HH:MM HH:MM (00:00-23:59)');
  }
  cfg = { ...cfg, quiet_start: start, quiet_end: end };
  publishCfg();
  syncQuietState(false);
  safeSend(msg.chat.id, `Quiet hours set: ${start} - ${end}`);
});

bot.onText(/^\/limit(?:@\w+)?(?:\s+(.*))?$/, (msg, m) => {
  if (!isOwner(msg)) return;
  const [dbRaw, secRaw, extra] = (m[1] || '').trim().split(/\s+/);
  const db = Number(dbRaw);
  const sec = Number(secRaw);
  if (extra || !dbRaw || !/^\d+$/.test(secRaw || '') || !Number.isFinite(db) || db < 30 || db > 120 || sec < 1 || sec > 300) {
    return safeSend(msg.chat.id, 'Usage: /limit <30-120 dB> <1-300 sec>');
  }
  cfg = { ...cfg, threshold_db: db, breach_duration_s: sec };
  publishCfg();
  safeSend(msg.chat.id, `Limit set: ${db} dB for ${sec}s`);
});

const shutdown = async (sig) => {
  console.log(`Received ${sig}, shutting down telegram-bridge...`);
  if (flushTimer) clearTimeout(flushTimer);
  try { await bot.stopPolling(); } catch {}
  client.end(true, () => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

console.log(`Telegram bridge started (quiet-hours summary mode, TZ=${TIMEZONE})`);
