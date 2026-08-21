import {
  registerUser,
  isBlocked,
  setBlocked,
  incrementMessageCount,
  getAllUsers,
  getUserStats,
  setSession,
  getPartner,
  clearSession,
  getRandomAvailableUser,
  getFreeUsers,
  setRandomRequest,
  getRandomRequest,
  clearRandomRequest,
  setPendingReply,
  getPendingReply,
  clearPendingReply,
  setConversationState,
  getConversationState,
  clearConversationState,
  formatDuration,
  validateTarget,
  resolveUserInput,
} from './db.js';
import { sendMessage, answerCallbackQuery } from './telegram.js';
import {
  mainMenuKeyboard,
  openChatMethodKeyboard,
  anonMethodKeyboard,
  endChatKeyboard,
  replyKeyboard,
  userDetailKeyboard,
  backKeyboard,
  randomRequestAdminKeyboard,
  freeUsersKeyboard,
  cancelRandomRequestKeyboard,
} from './keyboards.js';

const ADMIN_IDS = new Set(
  (process.env.ADMIN_IDS || '7579531157,8337947677')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
);

const STEPS = {
  WAITING_FOR_ID: 'WAITING_FOR_ID',
  WAITING_FOR_FORWARD: 'WAITING_FOR_FORWARD',
  WAITING_FOR_ANON_ID: 'WAITING_FOR_ANON_ID',
  WAITING_FOR_ANON_FORWARD: 'WAITING_FOR_ANON_FORWARD',
  WAITING_FOR_ANON_TEXT: 'WAITING_FOR_ANON_TEXT',
};

function extractForwardedId(message) {
  if (message.forward_from) return message.forward_from.id;
  const origin = message.forward_origin;
  if (origin && origin.type === 'user' && origin.sender_user) {
    return origin.sender_user.id;
  }
  return null;
}

function isForwarded(message) {
  return !!(message.forward_from || message.forward_origin);
}

export async function handleUpdate(update) {
  try {
    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    } else if (update.message) {
      await handleMessage(update.message);
    }
  } catch (err) {
    console.error('handleUpdate error:', err);
  }
}

// ---------------------------------------------------------------------------
// روتر پیام‌های متنی
// ---------------------------------------------------------------------------

async function handleMessage(message) {
  const userId = message.from.id;
  const firstName = message.from.first_name || '';
  const text = (message.text || '').trim();

  if (text === '/start') {
    await clearConversationState(userId);
    return startCommand(userId, firstName, message.from.username);
  }

  if (text === '/cancel') {
    await clearConversationState(userId);
    await sendMessage(userId, 'لغو شد.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
    return;
  }

  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }

  const state = await getConversationState(userId);
  const step = state ? state.step : null;

  switch (step) {
    case STEPS.WAITING_FOR_ID:
      return receiveTargetId(userId, text);
    case STEPS.WAITING_FOR_FORWARD:
      return isForwarded(message)
        ? receiveForward(message, userId)
        : notForwardedWarning(userId, 'back_to_chat_method');
    case STEPS.WAITING_FOR_ANON_ID:
      return receiveAnonTargetId(userId, text);
    case STEPS.WAITING_FOR_ANON_FORWARD:
      return isForwarded(message)
        ? receiveAnonForward(message, userId)
        : notForwardedWarning(userId, 'back_to_anon_method');
    case STEPS.WAITING_FOR_ANON_TEXT:
      return receiveAnonText(userId, text, state.data || {});
    default:
      return relayMessage(userId, text);
  }
}

async function startCommand(userId, firstName, username) {
  await registerUser(userId, firstName, username);

  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }

  const partnerId = await getPartner(userId);
  if (partnerId) {
    await sendMessage(userId, 'شما در حال حاضر داخل یک گفتگوی ناشناس هستید.', {
      reply_markup: endChatKeyboard(),
    });
    return;
  }

  const idLine = username
    ? `آیدی شما: \`@${username}\``
    : '⚠️ شما یوزرنیم (Username) عمومی ندارید. برای اینکه بقیه بتونن باهاتون گفتگوی ناشناس شروع کنن، از تنظیمات تلگرام (Settings → Username) یک یوزرنیم براتون تنظیم کنید.';

  await sendMessage(
    userId,
    `سلام 👋\n${idLine}\n\nمی‌تونی یک گفتگوی زنده‌ی ناشناس شروع کنی، یا فقط یک پیام تکی به‌صورت ناشناس بفرستی.`,
    { parse_mode: 'Markdown', reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) }
  );
}

async function notForwardedWarning(userId, backTarget) {
  await sendMessage(
    userId,
    'این پیام فوروارد شده نیست. لطفاً یه پیام از طرف مقابل فوروارد کن، یا از دکمه‌ی بازگشت استفاده کن.',
    { reply_markup: backKeyboard(backTarget) }
  );
}

async function openSession(userId, targetId, introText, notifyText) {
  await setSession(userId, targetId);
  await setSession(targetId, userId);
  await clearConversationState(targetId);

  await sendMessage(userId, introText, { reply_markup: endChatKeyboard() });
  try {
    await sendMessage(targetId, notifyText, { reply_markup: endChatKeyboard() });
  } catch (err) {
    console.warn(`ارسال پیام به ${targetId} ناموفق بود:`, err.message);
    await sendMessage(
      userId,
      '⚠️ گفتگو ثبت شد ولی نتونستم به طرف مقابل خبر بدم (احتمالاً ربات رو بلاک کرده).'
    );
  }
}

async function receiveTargetId(userId, text) {
  const targetId = await resolveUserInput(text);
  if (!targetId) {
    await sendMessage(
      userId,
      'کاربری با این یوزرنیم پیدا نشد. مطمئن شو یوزرنیم رو درست (با یا بدون @) نوشتی و طرف مقابل قبلاً ربات رو با /start باز کرده باشه.',
      { reply_markup: backKeyboard('back_to_chat_method') }
    );
    return;
  }
  const err = await validateTarget(userId, targetId);
  if (err) {
    await sendMessage(userId, err, { reply_markup: backKeyboard('back_to_chat_method') });
    if (!err.includes('خودت')) await clearConversationState(userId);
    return;
  }
  await clearConversationState(userId);
  await openSession(
    userId,
    targetId,
    '✅ گفتگوی ناشناس شروع شد. هر چی بفرستی بدون افشای هویتت براش می‌ره — می‌تونی همین الان بدون نیاز به ریپلای‌کردن و بدون منتظر موندن برای پیام طرف مقابل، آزادانه پیام بدی.',
    '📩 یک نفر گفتگوی ناشناس باهات شروع کرد. هر پیامی بفرستی مستقیم براش می‌ره — نیازی به ریپلای‌کردن نیست و لازم نیست منتظر بمونی.'
  );
}

async function receiveForward(message, userId) {
  const forwardedId = extractForwardedId(message);
  if (!forwardedId) {
    await sendMessage(
      userId,
      '❌ نتونستم آیدی این فرد رو از پیام فوروارد شده تشخیص بدم (احتمالاً تنظیمات حریم خصوصیش اجازه نمی‌ده). لطفاً یه پیام دیگه امتحان کن یا از روش «شروع گفتگو با آیدی» استفاده کن.',
      { reply_markup: backKeyboard('back_to_chat_method') }
    );
    return;
  }
  const err = await validateTarget(userId, forwardedId);
  await clearConversationState(userId);
  if (err) {
    await sendMessage(userId, err, { reply_markup: backKeyboard('back_to_chat_method') });
    return;
  }
  await openSession(
    userId,
    forwardedId,
    '✅ گفتگوی ناشناس شروع شد. هر چی بفرستی بدون افشای هویتت براش می‌ره — می‌تونی همین الان بدون نیاز به ریپلای‌کردن و بدون منتظر موندن برای پیام طرف مقابل، آزادانه پیام بدی.',
    '📩 یک نفر گفتگوی ناشناس باهات شروع کرد. هر پیامی بفرستی مستقیم براش می‌ره — نیازی به ریپلای‌کردن نیست و لازم نیست منتظر بمونی.'
  );
}

async function relayMessage(userId, text) {
  const partnerId = await getPartner(userId);
  if (partnerId) {
    try {
      await sendMessage(partnerId, text);
      await incrementMessageCount(userId);
    } catch (err) {
      console.warn(`ارسال پیام به ${partnerId} ناموفق بود:`, err.message);
      await sendMessage(userId, '⚠️ ارسال پیام ناموفق بود؛ طرف مقابل شاید ربات رو بلاک کرده.');
    }
    return;
  }

  const pendingTarget = await getPendingReply(userId);
  if (pendingTarget) {
    await clearPendingReply(userId);
    try {
      await sendMessage(pendingTarget, `📩 پاسخ جدید:\n\n${text}`, {
        reply_markup: replyKeyboard(userId),
      });
      await incrementMessageCount(userId);
      await sendMessage(userId, '✅ پاسخت ارسال شد.');
    } catch (err) {
      console.warn(`ارسال پاسخ به ${pendingTarget} ناموفق بود:`, err.message);
      await sendMessage(userId, '⚠️ ارسال پاسخ ناموفق بود؛ طرف مقابل شاید ربات رو بلاک کرده.');
    }
    return;
  }

  await sendMessage(userId, 'برای شروع گفتگو یا ارسال پیام ناشناس از دکمه‌های زیر استفاده کن:', {
    reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
  });
}

// ---------------------------------------------------------------------------
// ارسال پیام تکی ناشناس
// ---------------------------------------------------------------------------

async function receiveAnonTargetId(userId, text) {
  const targetId = await resolveUserInput(text);
  if (!targetId) {
    await sendMessage(
      userId,
      'کاربری با این یوزرنیم پیدا نشد. مطمئن شو یوزرنیم رو درست (با یا بدون @) نوشتی و طرف مقابل قبلاً ربات رو با /start باز کرده باشه.',
      { reply_markup: backKeyboard('back_to_anon_method') }
    );
    return;
  }
  const err = await validateTarget(userId, targetId);
  if (err) {
    await sendMessage(userId, err, { reply_markup: backKeyboard('back_to_anon_method') });
    if (!err.includes('خودت')) await clearConversationState(userId);
    return;
  }
  await setConversationState(userId, STEPS.WAITING_FOR_ANON_TEXT, { anon_target: targetId });
  await sendMessage(userId, '✍️ متن پیامی که می‌خوای به‌صورت ناشناس ارسال بشه رو بفرست.', {
    reply_markup: backKeyboard('back_to_anon_method'),
  });
}

async function receiveAnonForward(message, userId) {
  const forwardedId = extractForwardedId(message);
  if (!forwardedId) {
    await sendMessage(
      userId,
      '❌ نتونستم آیدی این فرد رو از پیام فوروارد شده تشخیص بدم (احتمالاً تنظیمات حریم خصوصیش اجازه نمی‌ده). لطفاً یه پیام دیگه امتحان کن یا از روش «ارسال با آیدی» استفاده کن.',
      { reply_markup: backKeyboard('back_to_anon_method') }
    );
    return;
  }
  const err = await validateTarget(userId, forwardedId);
  if (err) {
    await sendMessage(userId, err, { reply_markup: backKeyboard('back_to_anon_method') });
    await clearConversationState(userId);
    return;
  }
  await setConversationState(userId, STEPS.WAITING_FOR_ANON_TEXT, { anon_target: forwardedId });
  await sendMessage(userId, '✍️ متن پیامی که می‌خوای به‌صورت ناشناس ارسال بشه رو بفرست.', {
    reply_markup: backKeyboard('back_to_anon_method'),
  });
}

async function receiveAnonText(userId, text, data) {
  const targetId = data.anon_target;
  await clearConversationState(userId);

  if (!targetId) {
    await sendMessage(userId, 'مشکلی پیش اومد، دوباره از اول امتحان کن.', {
      reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
    });
    return;
  }

  try {
    await sendMessage(targetId, `📩 یک پیام ناشناس جدید:\n\n${text}`, {
      reply_markup: replyKeyboard(userId),
    });
    await incrementMessageCount(userId);
    await sendMessage(userId, '✅ پیام به‌صورت ناشناس ارسال شد.', {
      reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
    });
  } catch (err) {
    console.warn(`ارسال پیام ناشناس به ${targetId} ناموفق بود:`, err.message);
    await sendMessage(userId, '⚠️ ارسال ناموفق بود؛ طرف مقابل شاید ربات رو بلاک کرده.', {
      reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
    });
  }
}

// ---------------------------------------------------------------------------
// کالبک‌ها (دکمه‌های شیشه‌ای)
// ---------------------------------------------------------------------------

async function handleCallbackQuery(query) {
  await answerCallbackQuery(query.id);
  const userId = query.from.id;
  const data = query.data || '';

  if (data === 'start_chat') return startChatButton(userId);
  if (data === 'send_anon') return sendAnonButton(userId);
  if (data === 'start_by_id') return startById(userId);
  if (data === 'start_by_forward') return startByForward(userId);
  if (data === 'start_anon_by_id') return startAnonById(userId);
  if (data === 'start_anon_by_forward') return startAnonByForward(userId);
  if (data === 'random_chat') return randomChatHandler(userId);
  if (data === 'end_chat') return endChatButton(userId);
  if (data.startsWith('reply_')) return replyButtonHandler(userId, data);
  if (data === 'stats_list') return statsList(userId);
  if (data.startsWith('stats_user_')) return statsUserDetail(userId, data);
  if (data.startsWith('block_') || data.startsWith('unblock_')) return toggleBlock(userId, data);
  if (data === 'back_to_menu') return backToMenu(userId);
  if (data === 'back_to_chat_method') return backToChatMethod(userId);
  if (data === 'back_to_anon_method') return backToAnonMethod(userId);
  if (data === 'cancel_reply') return cancelReply(userId);
  if (data === 'cancel_random_request') return cancelRandomRequest(userId);
  if (data.startsWith('random_list_')) return adminShowFreeUsers(userId, data);
  if (data.startsWith('random_pick_')) return adminAssignRandomPartner(userId, data);
}

async function startChatButton(userId) {
  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }
  await sendMessage(
    userId,
    'چطور می‌خوای گفتگوی ناشناس رو شروع کنی؟\n\n🆔 با آیدی: یوزرنیم (@username) طرف رو بفرست.\n↪️ با پیام فوروارد شده: یکی از پیام‌های اون فرد رو فوروارد کن؛ ربات خودش آیدیش رو تشخیص می‌ده.\n🎲 تصادفی: ربات یه کاربر آزاد رو به‌صورت تصادفی بهت وصل می‌کنه.\n\nبگو تا برات ارسال کنم 👇',
    { reply_markup: openChatMethodKeyboard() }
  );
}

async function startById(userId) {
  await setConversationState(userId, STEPS.WAITING_FOR_ID);
  await sendMessage(userId, 'یوزرنیم (نام کاربری) طرف مقابل رو بفرست، مثلاً @username.', {
    reply_markup: backKeyboard('back_to_chat_method'),
  });
}

async function startByForward(userId) {
  await setConversationState(userId, STEPS.WAITING_FOR_FORWARD);
  await sendMessage(userId, 'یکی از پیام‌های طرف مقابل رو از داخل چتتون فوروارد کن به اینجا.', {
    reply_markup: backKeyboard('back_to_chat_method'),
  });
}

async function randomChatHandler(userId) {
  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }
  if (await getPartner(userId)) {
    await sendMessage(userId, 'شما در حال حاضر داخل یک گفتگوی ناشناس هستید.', {
      reply_markup: endChatKeyboard(),
    });
    return;
  }

  // ادمین‌ها همون روش خودکار قبلی رو دارن؛ برای بقیه، درخواست می‌ره پیش ادمین‌ها
  if (ADMIN_IDS.has(Number(userId))) {
    return autoRandomChat(userId);
  }
  return requestRandomChatFromAdmins(userId);
}

async function autoRandomChat(userId) {
  const targetId = await getRandomAvailableUser(userId);
  if (!targetId) {
    await sendMessage(userId, '😕 الان کاربر آزادی برای گفتگوی تصادفی پیدا نشد. کمی بعد دوباره امتحان کن.', {
      reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
    });
    return;
  }
  await clearConversationState(userId);
  await setSession(userId, targetId);
  await setSession(targetId, userId);
  await sendMessage(
    userId,
    '🎲 به‌صورت تصادفی به یک کاربر وصل شدی! هر چی بفرستی بدون افشای هویتت براش می‌ره — می‌تونی همین الان بدون نیاز به ریپلای‌کردن و بدون منتظر موندن، آزادانه پیام بدی.',
    { reply_markup: endChatKeyboard() }
  );
  try {
    await sendMessage(
      targetId,
      '🎲 یک نفر به‌صورت تصادفی به گفتگوی ناشناس باهات وصل شد. هر پیامی بفرستی مستقیم براش می‌ره — نیازی به ریپلای‌کردن نیست و لازم نیست منتظر بمونی.',
      { reply_markup: endChatKeyboard() }
    );
  } catch (err) {
    console.warn(`ارسال پیام به ${targetId} ناموفق بود:`, err.message);
  }
}

async function requestRandomChatFromAdmins(userId) {
  const existing = await getRandomRequest(userId);
  if (existing) {
    await sendMessage(userId, '⏳ درخواستت قبلاً برای ادمین ارسال شده؛ منتظر بمون تا وصلت کنه.', {
      reply_markup: cancelRandomRequestKeyboard(),
    });
    return;
  }

  await clearConversationState(userId);
  await setRandomRequest(userId);

  await sendMessage(
    userId,
    '✅ درخواستت برای گفتگوی تصادفی برای ادمین ارسال شد. به‌محض اینکه یه نفر رو بهت وصل کنه خبرت می‌کنیم.',
    { reply_markup: cancelRandomRequestKeyboard() }
  );

  const user = await getUserStats(userId);
  const usernameLine = user && user.username ? `@${escapeMarkdown(user.username)}` : '—';
  const nameLine = user ? escapeMarkdown(user.first_name) || '—' : '—';

  for (const adminId of ADMIN_IDS) {
    try {
      await sendMessage(
        adminId,
        `🎲 یه کاربر روی «شروع گفتگوی تصادفی» زده:\n👤 ${nameLine}\n🔗 یوزرنیم: ${usernameLine}\n🆔 آیدی: \`${userId}\`\n\nبه کی وصلش کنم؟`,
        { parse_mode: 'Markdown', reply_markup: randomRequestAdminKeyboard(userId) }
      );
    } catch (err) {
      console.warn(`اطلاع‌رسانی درخواست تصادفی به ادمین ${adminId} ناموفق بود:`, err.message);
    }
  }
}

async function cancelRandomRequest(userId) {
  const existing = await getRandomRequest(userId);
  if (!existing) {
    await sendMessage(userId, 'درخواست فعالی نداری.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
    return;
  }
  await clearRandomRequest(userId);
  await sendMessage(userId, 'درخواستت لغو شد.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
}

async function adminShowFreeUsers(adminId, data) {
  if (!ADMIN_IDS.has(Number(adminId))) {
    await sendMessage(adminId, 'این بخش فقط برای ادمین در دسترسه.');
    return;
  }
  const requesterId = Number(data.replace('random_list_', ''));
  const request = await getRandomRequest(requesterId);
  if (!request) {
    await sendMessage(adminId, 'این درخواست دیگه معتبر نیست (لغو شده یا قبلاً رسیدگی شده).');
    return;
  }
  const freeUsers = await getFreeUsers([requesterId, ...ADMIN_IDS]);
  if (!freeUsers.length) {
    await sendMessage(adminId, 'الان هیچ کاربر آزادی برای وصل‌کردن نیست.');
    return;
  }
  await sendMessage(adminId, `👥 یکی رو انتخاب کن تا به کاربر \`${requesterId}\` وصلش کنم:`, {
    parse_mode: 'Markdown',
    reply_markup: freeUsersKeyboard(requesterId, freeUsers),
  });
}

async function adminAssignRandomPartner(adminId, data) {
  if (!ADMIN_IDS.has(Number(adminId))) {
    await sendMessage(adminId, 'این بخش فقط برای ادمین در دسترسه.');
    return;
  }
  const rest = data.replace('random_pick_', '');
  const [requesterIdStr, candidateIdStr] = rest.split('_');
  const requesterId = Number(requesterIdStr);
  const candidateId = Number(candidateIdStr);

  const request = await getRandomRequest(requesterId);
  if (!request) {
    await sendMessage(adminId, 'این درخواست دیگه معتبر نیست (لغو شده یا قبلاً رسیدگی شده).');
    return;
  }
  if (await getPartner(requesterId)) {
    await clearRandomRequest(requesterId);
    await sendMessage(adminId, 'این کاربر همین الان توی یه گفتگوی دیگه‌ست.');
    return;
  }
  if ((await isBlocked(candidateId)) || (await getPartner(candidateId))) {
    await sendMessage(adminId, 'این کاربر دیگه آزاد نیست؛ یکی دیگه رو انتخاب کن.');
    return;
  }

  await clearRandomRequest(requesterId);
  await clearConversationState(requesterId);
  await clearConversationState(candidateId);
  await setSession(requesterId, candidateId);
  await setSession(candidateId, requesterId);

  await sendMessage(
    requesterId,
    '🎲 به یک کاربر وصل شدی! هر چی بفرستی بدون افشای هویتت براش می‌ره — نیازی به ریپلای‌کردن یا منتظر موندن نیست.',
    { reply_markup: endChatKeyboard() }
  );
  try {
    await sendMessage(
      candidateId,
      '🎲 یک نفر به گفتگوی ناشناس باهات وصل شد. هر پیامی بفرستی مستقیم براش می‌ره — نیازی به ریپلای‌کردن یا منتظر موندن نیست.',
      { reply_markup: endChatKeyboard() }
    );
  } catch (err) {
    console.warn(`ارسال پیام به ${candidateId} ناموفق بود:`, err.message);
  }

  await sendMessage(adminId, `✅ کاربر \`${requesterId}\` به کاربر \`${candidateId}\` وصل شد.`, {
    parse_mode: 'Markdown',
  });
}

async function endChatButton(userId) {
  const partnerId = await getPartner(userId);
  if (!partnerId) {
    await sendMessage(userId, 'گفتگوی فعالی نداری.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
    return;
  }
  await clearSession(userId);
  await clearSession(partnerId);
  await clearConversationState(userId);
  await clearConversationState(partnerId);
  await sendMessage(userId, 'گفتگو پایان یافت.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
  try {
    await sendMessage(partnerId, '⛔️ طرف مقابل گفتگو رو تموم کرد.', {
      reply_markup: mainMenuKeyboard(partnerId, ADMIN_IDS),
    });
  } catch (err) {
    console.warn(`اطلاع‌رسانی پایان گفتگو به ${partnerId} ناموفق بود:`, err.message);
  }
}

async function sendAnonButton(userId) {
  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }
  await sendMessage(
    userId,
    'می‌خوای پیام ناشناست رو برای کی بفرستی؟\n\n🆔 با آیدی: یوزرنیم (@username) طرف رو بفرست.\n↪️ با پیام فوروارد شده: یکی از پیام‌های اون فرد رو فوروارد کن.\n\nگیرنده فقط یک دکمه «↩️ پاسخ» زیر پیامت می‌بینه؛ هویتت نشون داده نمی‌شه.',
    { reply_markup: anonMethodKeyboard() }
  );
}

async function startAnonById(userId) {
  await setConversationState(userId, STEPS.WAITING_FOR_ANON_ID);
  await sendMessage(userId, 'یوزرنیم طرفی که می‌خوای پیام ناشناس بفرستی رو بفرست، مثلاً @username.', {
    reply_markup: backKeyboard('back_to_anon_method'),
  });
}

async function startAnonByForward(userId) {
  await setConversationState(userId, STEPS.WAITING_FOR_ANON_FORWARD);
  await sendMessage(userId, 'یکی از پیام‌های طرف مقابل رو فوروارد کن به اینجا.', {
    reply_markup: backKeyboard('back_to_anon_method'),
  });
}

async function replyButtonHandler(userId, data) {
  if (await isBlocked(userId)) {
    await sendMessage(userId, '⛔️ دسترسی شما به این ربات مسدود شده است.');
    return;
  }
  const originalSenderId = Number(data.replace('reply_', ''));
  await setPendingReply(userId, originalSenderId);
  await sendMessage(userId, '✍️ متن پاسخت رو بفرست. تا وقتی نفرستی، طرف چیزی نمی‌بینه.', {
    reply_markup: backKeyboard('cancel_reply'),
  });
}

async function cancelReply(userId) {
  await clearPendingReply(userId);
  await sendMessage(userId, 'لغو شد.', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
}

async function backToMenu(userId) {
  await clearConversationState(userId);
  await sendMessage(userId, 'منوی اصلی:', { reply_markup: mainMenuKeyboard(userId, ADMIN_IDS) });
}

async function backToChatMethod(userId) {
  await clearConversationState(userId);
  await sendMessage(
    userId,
    'چطور می‌خوای گفتگوی ناشناس رو شروع کنی؟\n\n🆔 با آیدی: یوزرنیم (@username) طرف رو بفرست.\n↪️ با پیام فوروارد شده: یکی از پیام‌های اون فرد رو فوروارد کن؛ ربات خودش آیدیش رو تشخیص می‌ده.\n🎲 تصادفی: ربات یه کاربر آزاد رو به‌صورت تصادفی بهت وصل می‌کنه.\n\nبگو تا برات ارسال کنم 👇',
    { reply_markup: openChatMethodKeyboard() }
  );
}

async function backToAnonMethod(userId) {
  await clearConversationState(userId);
  await sendMessage(
    userId,
    'می‌خوای پیام ناشناست رو برای کی بفرستی؟\n\n🆔 با آیدی: یوزرنیم (@username) طرف رو بفرست.\n↪️ با پیام فوروارد شده: یکی از پیام‌های اون فرد رو فوروارد کن.\n\nگیرنده فقط یک دکمه «↩️ پاسخ» زیر پیامت می‌بینه؛ هویتت نشون داده نمی‌شه.',
    { reply_markup: anonMethodKeyboard() }
  );
}

// ---------------------------------------------------------------------------
// پنل آمار و بلاک (فقط ادمین)
// ---------------------------------------------------------------------------

// کاراکترهای خاص Markdown رو escape می‌کنه تا اسم/یوزرنیم کاربر (که خودش
// کنترلش دست ماست نیست) پیام رو خراب نکنه و تلگرام کل پیام رو رد نکنه
function escapeMarkdown(text) {
  return String(text ?? '').replace(/([_*`[])/g, '\\$1');
}

function formatUserDetail(targetId, user) {
  const duration = formatDuration(Math.floor(Date.now() / 1000) - user.joined_at);
  const status = user.blocked ? '🚫 بلاک شده' : '✅ فعال';
  const accountType = ADMIN_IDS.has(Number(targetId)) ? '👑 ادمین' : '🙍 عادی';
  const usernameLine = user.username ? `@${escapeMarkdown(user.username)}` : '—';
  return (
    `👤 کاربر: ${escapeMarkdown(user.first_name) || '—'}\n` +
    `🔗 یوزرنیم: ${usernameLine}\n` +
    `🆔 آیدی: \`${targetId}\`\n` +
    `🏷 نوع حساب: ${accountType}\n` +
    `⏱ مدت عضویت در ربات: ${duration}\n` +
    `✉️ تعداد پیام‌های ارسالی: ${user.message_count}\n` +
    `📌 وضعیت: ${status}`
  );
}

async function statsList(userId) {
  if (!ADMIN_IDS.has(Number(userId))) {
    await sendMessage(userId, 'این بخش فقط برای ادمین در دسترسه.');
    return;
  }
  const users = await getAllUsers();
  if (!users.length) {
    await sendMessage(userId, 'هنوز هیچ کاربری ربات رو استارت نکرده.', {
      reply_markup: mainMenuKeyboard(userId, ADMIN_IDS),
    });
    return;
  }
  const rows = users.map((u) => [
    {
      text: `${u.blocked ? '🚫 ' : ''}${u.first_name || 'کاربر'} (${u.user_id})`,
      callback_data: `stats_user_${u.user_id}`,
    },
  ]);
  rows.push([{ text: '⬅️ بازگشت', callback_data: 'back_to_menu' }]);
  await sendMessage(userId, `👥 تعداد کل کاربران: ${users.length}\nروی هرکدوم بزن تا جزئیاتش رو ببینی:`, {
    reply_markup: { inline_keyboard: rows },
  });
}

async function statsUserDetail(userId, data) {
  if (!ADMIN_IDS.has(Number(userId))) {
    await sendMessage(userId, 'این بخش فقط برای ادمین در دسترسه.');
    return;
  }
  const targetId = Number(data.replace('stats_user_', ''));
  const user = await getUserStats(targetId);
  if (!user) {
    await sendMessage(userId, 'این کاربر پیدا نشد.');
    return;
  }
  await sendMessage(userId, formatUserDetail(targetId, user), {
    parse_mode: 'Markdown',
    reply_markup: userDetailKeyboard(targetId, !!user.blocked),
  });
}

async function toggleBlock(userId, data) {
  if (!ADMIN_IDS.has(Number(userId))) {
    await sendMessage(userId, 'این بخش فقط برای ادمین در دسترسه.');
    return;
  }
  const underscoreIdx = data.indexOf('_');
  const action = data.slice(0, underscoreIdx);
  const targetId = Number(data.slice(underscoreIdx + 1));
  await setBlocked(targetId, action === 'block');

  const user = await getUserStats(targetId);
  const extra = user.blocked ? 'کاربر بلاک شد.' : 'بلاک کاربر برداشته شد.';

  await sendMessage(userId, `${formatUserDetail(targetId, user)}\n\n${extra}`, {
    parse_mode: 'Markdown',
    reply_markup: userDetailKeyboard(targetId, !!user.blocked),
  });

  if (user.blocked) {
    const partnerId = await getPartner(targetId);
    if (partnerId) {
      await clearSession(targetId);
      await clearSession(partnerId);
    }
  }
}
