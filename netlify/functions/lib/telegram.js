// کلاینت سبک برای Telegram Bot API - به‌جای python-telegram-bot
const API_BASE = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

async function callApi(method, payload) {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) {
    const err = new Error(data.description || `Telegram API error in ${method}`);
    err.telegram = data;
    throw err;
  }
  return data.result;
}

export function sendMessage(chatId, text, extra = {}) {
  return callApi('sendMessage', { chat_id: chatId, text, ...extra });
}

export function answerCallbackQuery(callbackQueryId, text) {
  return callApi('answerCallbackQuery', { callback_query_id: callbackQueryId, text }).catch(
    (err) => console.warn('answerCallbackQuery failed:', err.message)
  );
}
