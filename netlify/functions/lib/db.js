// لایه‌ی دیتابیس - به‌جای SQLite از Netlify Blobs استفاده می‌کنه
// Netlify Blobs یک دیتابیس کلید-مقداری خودِ Netlify‌ه و نیازی به سرویس خارجی نداره.
import { getStore } from '@netlify/blobs';

const usersStore = () => getStore({ name: 'users', consistency: 'strong' });
const usernamesStore = () => getStore({ name: 'usernames', consistency: 'strong' });
const sessionsStore = () => getStore({ name: 'sessions', consistency: 'strong' });
const pendingStore = () => getStore({ name: 'pending-replies', consistency: 'strong' });
const stateStore = () => getStore({ name: 'conversation-state', consistency: 'strong' });
const randomRequestStore = () => getStore({ name: 'random-requests', consistency: 'strong' });

function normalizeUsername(username) {
  if (!username) return null;
  return username.replace(/^@/, '').toLowerCase();
}

export async function registerUser(userId, firstName, username) {
  const store = usersStore();
  const key = String(userId);
  const now = Math.floor(Date.now() / 1000);
  const normalizedUsername = normalizeUsername(username);
  const existing = await store.get(key, { type: 'json' });

  if (existing) {
    const prevUsername = existing.username || null;
    existing.first_name = firstName || existing.first_name;
    existing.username = normalizedUsername;
    existing.last_seen = now;
    await store.setJSON(key, existing);
    if (prevUsername !== normalizedUsername) {
      if (prevUsername) await usernamesStore().delete(prevUsername);
      if (normalizedUsername) await usernamesStore().setJSON(normalizedUsername, { user_id: userId });
    }
    return existing;
  }

  const user = {
    user_id: userId,
    first_name: firstName || '',
    username: normalizedUsername,
    joined_at: now,
    message_count: 0,
    last_seen: now,
    blocked: false,
  };
  await store.setJSON(key, user);
  if (normalizedUsername) {
    await usernamesStore().setJSON(normalizedUsername, { user_id: userId });
  }
  return user;
}

// یوزرنیم (@username) رو به آیدی عددی داخلی کاربر تبدیل می‌کنه
export async function getUserIdByUsername(username) {
  const normalized = normalizeUsername(username);
  if (!normalized) return null;
  const row = await usernamesStore().get(normalized, { type: 'json' });
  return row ? row.user_id : null;
}

// ورودی کاربر رو (چه یوزرنیم با/بدون @، چه آیدی عددی) به آیدی عددی تبدیل می‌کنه
export async function resolveUserInput(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return getUserIdByUsername(trimmed);
}

export async function getUser(userId) {
  return usersStore().get(String(userId), { type: 'json' });
}

export async function userExists(userId) {
  return (await getUser(userId)) !== null;
}

export async function isBlocked(userId) {
  const user = await getUser(userId);
  return !!(user && user.blocked);
}

export async function setBlocked(userId, blocked) {
  const store = usersStore();
  const key = String(userId);
  const user = await store.get(key, { type: 'json' });
  if (!user) return;
  user.blocked = blocked;
  await store.setJSON(key, user);
}

export async function incrementMessageCount(userId) {
  const store = usersStore();
  const key = String(userId);
  const user = await store.get(key, { type: 'json' });
  if (!user) return;
  user.message_count = (user.message_count || 0) + 1;
  user.last_seen = Math.floor(Date.now() / 1000);
  await store.setJSON(key, user);
}

export async function getAllUsers() {
  const store = usersStore();
  const { blobs } = await store.list();
  const users = [];
  for (const blob of blobs) {
    const user = await store.get(blob.key, { type: 'json' });
    if (user) users.push(user);
  }
  users.sort((a, b) => b.joined_at - a.joined_at);
  return users;
}

export async function getUserStats(userId) {
  return getUser(userId);
}

export async function setSession(userId, partnerId) {
  await sessionsStore().setJSON(String(userId), { partner_id: partnerId });
}

export async function getPartner(userId) {
  const row = await sessionsStore().get(String(userId), { type: 'json' });
  return row ? row.partner_id : null;
}

export async function clearSession(userId) {
  await sessionsStore().delete(String(userId));
}

async function getOccupiedUserIds() {
  const { blobs } = await sessionsStore().list();
  return new Set(blobs.map((b) => b.key));
}

export async function getRandomAvailableUser(excludeId) {
  const allUsers = await getAllUsers();
  const occupied = await getOccupiedUserIds();
  const candidates = allUsers.filter(
    (u) => u.user_id !== excludeId && !u.blocked && !occupied.has(String(u.user_id))
  );
  if (candidates.length === 0) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  return pick.user_id;
}

// لیست همه‌ی کاربرانِ آزاد (نه بلاک، نه داخل یه گفتگوی فعال) به‌جز آیدی‌های excludeIds
export async function getFreeUsers(excludeIds = []) {
  const allUsers = await getAllUsers();
  const occupied = await getOccupiedUserIds();
  const excludeSet = new Set(excludeIds);
  return allUsers.filter(
    (u) => !excludeSet.has(u.user_id) && !u.blocked && !occupied.has(String(u.user_id))
  );
}

// درخواست گفتگوی تصادفیِ یک کاربر عادی که منتظر تخصیص دستی توسط ادمینه
export async function setRandomRequest(requesterId) {
  await randomRequestStore().setJSON(String(requesterId), {
    requester_id: requesterId,
    requested_at: Math.floor(Date.now() / 1000),
  });
}

export async function getRandomRequest(requesterId) {
  return randomRequestStore().get(String(requesterId), { type: 'json' });
}

export async function clearRandomRequest(requesterId) {
  await randomRequestStore().delete(String(requesterId));
}

export async function setPendingReply(userId, targetId) {
  await pendingStore().setJSON(String(userId), { target_id: targetId });
}

export async function getPendingReply(userId) {
  const row = await pendingStore().get(String(userId), { type: 'json' });
  return row ? row.target_id : null;
}

export async function clearPendingReply(userId) {
  await pendingStore().delete(String(userId));
}

// چون هر اجرای Netlify Function استیت‌لسه (بر خلاف ConversationHandler پایتون که
// در حافظه‌ی پروسه می‌موند)، وضعیت گفتگوی چندمرحله‌ای رو هم باید در Blobs نگه داریم.
export async function setConversationState(userId, step, data = {}) {
  await stateStore().setJSON(String(userId), { step, data });
}

export async function getConversationState(userId) {
  return stateStore().get(String(userId), { type: 'json' });
}

export async function clearConversationState(userId) {
  await stateStore().delete(String(userId));
}

export function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400);
  let rem = seconds % 86400;
  const hours = Math.floor(rem / 3600);
  rem %= 3600;
  const minutes = Math.floor(rem / 60);
  const parts = [];
  if (days) parts.push(`${days} روز`);
  if (hours) parts.push(`${hours} ساعت`);
  if (!days && minutes) parts.push(`${minutes} دقیقه`);
  return parts.length ? parts.join(' و ') : 'چند لحظه';
}

export async function validateTarget(userId, targetId) {
  if (targetId === userId) return 'نمی‌تونی با خودت گفتگو شروع کنی 🙂';
  if (!(await userExists(targetId))) {
    return '❌ این کاربر هنوز ربات رو استارت نکرده، به همین دلیل امکان ارسال پیام بهش وجود نداره. باید اول خودش /start رو بزنه.';
  }
  if (await isBlocked(targetId)) {
    return '❌ امکان شروع گفتگو با این کاربر وجود نداره.';
  }
  return null;
}
