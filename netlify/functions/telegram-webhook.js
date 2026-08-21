// نقطه‌ی ورودی وبهوک تلگرام روی Netlify Functions
import { handleUpdate } from './lib/handlers.js';

export default async (req) => {
  if (req.method !== 'POST') {
    return new Response('OK - ربات فعاله ✅', { status: 200 });
  }

  let update;
  try {
    update = await req.json();
  } catch (err) {
    return new Response('Bad Request', { status: 400 });
  }

  // پردازش رو منتظر می‌مونیم تا اگه ارسال پیام fail شد لاگش رو ببینیم؛
  // تلگرام حداکثر چند ثانیه صبر می‌کنه که مشکلی نیست چون هندلرها سریعن.
  await handleUpdate(update);

  return new Response('OK', { status: 200 });
};

// آدرس نهایی وبهوک بعد از دیپلوی می‌شه:
// https://<site-name>.netlify.app/telegram-webhook
export const config = {
  path: '/telegram-webhook',
};
