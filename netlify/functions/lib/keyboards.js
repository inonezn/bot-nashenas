export function mainMenuKeyboard(userId, adminIds) {
  const rows = [
    [{ text: '💬 شروع گفتگوی ناشناس', callback_data: 'start_chat' }],
    [{ text: '✉️ ارسال پیام به صورت ناشناس', callback_data: 'send_anon' }],
  ];
  if (adminIds.has(Number(userId))) {
    rows.push([{ text: '📊 آمار کاربران', callback_data: 'stats_list' }]);
  }
  return { inline_keyboard: rows };
}

export function openChatMethodKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🆔 شروع گفتگو با آیدی', callback_data: 'start_by_id' }],
      [{ text: '↪️ شروع گفتگو با پیام فوروارد شده', callback_data: 'start_by_forward' }],
      [{ text: '🎲 شروع گفتگوی تصادفی', callback_data: 'random_chat' }],
      [{ text: '🔙 بازگشت به منو', callback_data: 'back_to_menu' }],
    ],
  };
}

export function anonMethodKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🆔 ارسال با آیدی', callback_data: 'start_anon_by_id' }],
      [{ text: '↪️ ارسال با پیام فوروارد شده', callback_data: 'start_anon_by_forward' }],
      [{ text: '🔙 بازگشت به منو', callback_data: 'back_to_menu' }],
    ],
  };
}

// دکمه‌ی «بازگشت» ژنریک - برای مرحله‌هایی که منتظر ورودی کاربر هستن
// (آیدی عددی، پیام فوروارد شده، یا متن پیام ناشناس)
export function backKeyboard(backTarget) {
  return { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: backTarget }]] };
}

export function endChatKeyboard() {
  return { inline_keyboard: [[{ text: '⛔️ پایان گفتگو', callback_data: 'end_chat' }]] };
}

export function replyKeyboard(originalSenderId) {
  return { inline_keyboard: [[{ text: '↩️ پاسخ', callback_data: `reply_${originalSenderId}` }]] };
}

export function userDetailKeyboard(targetId, blocked) {
  const blockBtn = blocked
    ? { text: '✅ رفع بلاک', callback_data: `unblock_${targetId}` }
    : { text: '🚫 بلاک کردن', callback_data: `block_${targetId}` };
  return {
    inline_keyboard: [[blockBtn], [{ text: '⬅️ بازگشت به لیست', callback_data: 'stats_list' }]],
  };
}

// دکمه‌ای که زیر درخواستِ گفتگوی تصادفیِ کاربر برای ادمین فرستاده می‌شه
export function randomRequestAdminKeyboard(requesterId) {
  return {
    inline_keyboard: [[{ text: '📋 لیست کاربران آزاد', callback_data: `random_list_${requesterId}` }]],
  };
}

// لیست کاربران آزاد که ادمین می‌تونه یکیشون رو به درخواست‌کننده وصل کنه
// (ادمین‌ها هم توی این لیست هستن تا خودِ ادمین بتونه به کاربر وصل بشه)
export function freeUsersKeyboard(requesterId, users, adminIds = new Set()) {
  const rows = users.map((u) => [
    {
      text: `${adminIds.has(Number(u.user_id)) ? '👑 ' : ''}${u.first_name || 'کاربر'}${u.username ? ' @' + u.username : ''} (${u.user_id})`,
      callback_data: `random_pick_${requesterId}_${u.user_id}`,
    },
  ]);
  return { inline_keyboard: rows };
}

// دکمه‌ی لغو درخواستِ گفتگوی تصادفی برای خودِ کاربر
export function cancelRandomRequestKeyboard() {
  return { inline_keyboard: [[{ text: '❌ لغو درخواست', callback_data: 'cancel_random_request' }]] };
}
