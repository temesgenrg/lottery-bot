import 'dotenv/config';
import http from 'node:http';
import { Telegraf } from 'telegraf';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { createDatabase } from './db/index.js';
import { createBotHandlers } from './bot/index.js';
import { ensureSchema } from './db/migrate.js';

const token = process.env.BOT_TOKEN;

if (!token) {
  throw new Error('BOT_TOKEN is required');
}

const port = process.env.PORT || 3000;
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Bot is running!\n');
});
server.listen(port, () => {
  console.log(`Health check server listening on port ${port}`);
});

const bot = new Telegraf(token);
const db = createDatabase() as unknown as LibSQLDatabase;

bot.use(async (ctx, next) => {
  console.log(`Received update type: ${ctx.updateType} from ${ctx.from?.id}`);
  return next();
});

bot.catch((err, ctx) => {
  console.error(`Telegraf error for ${ctx.updateType}:`, err);
  ctx.reply('An error occurred. Please try again.').catch(() => {});
});

await ensureSchema(db);
createBotHandlers(bot, db);

bot.launch({ dropPendingUpdates: true }).then(() => {
  console.log('Bot is live and polling updates from Telegram!');
}).catch((error) => {
  console.error('Failed to start bot', error);
  process.exit(1);
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
