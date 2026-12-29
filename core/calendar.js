// What a plan looks like laid out over a week, apart from how it's drawn.
import { addDays, dayDate } from './days.js';
import { byTime, isLate, platformsOf, undated } from './plan.js';

const every = () => true;

/** Every date in these items as { item, platform, date, time, posted, failed, scheduled }: an item on three platforms can be there three times. shown(platform): which ones count. */
export const datedPosts = (items, shown = every) => items.flatMap((item) => platformsOf(item).filter((p) => item.sorted[p].date && shown(p))
  .map((platform) => { const { date, time, posted, failed, scheduled } = item.sorted[platform]; return { item, platform, date, time, posted, failed, scheduled }; }));

/** The items that still need a date, as { item, platforms }, with the platforms they need it for. */
export const waitingCards = (items, shown = every) => items.map((item) => ({ item, platforms: undated(item).filter(shown) })).filter(({ platforms }) => platforms.length);

/** What's overdue or failed, longest ago first. */
export const latePosts = (posts, today) => posts.filter((post) => isLate(post, today)).sort(byTime);

/** One card for each item at each moment, earliest first. Platforms where it's at the same date and time, and just as far, share a card: { item, platforms, date, time, posted, failed, scheduled }. */
export function cardsOf(posts) {
  const cards = new Map();
  for (const { platform, ...post } of [...posts].sort(byTime)) {
    const key = [post.item.id, post.date, post.time, Boolean(post.posted), Boolean(post.failed), Boolean(post.scheduled)].join(' ');
    if (cards.has(key)) cards.get(key).platforms.push(platform);
    else cards.set(key, { ...post, platforms: [platform] });
  }
  return [...cards.values()];
}

/** The seven days of the week this day is in, from Monday. */
export function weekOf(day) {
  const monday = addDays(day, -((dayDate(day).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The first day of the month this many months from the one the day is in. */
export function monthFrom(day, months = 0) {
  const [year, month] = day.split('-').map(Number);
  const at = year * 12 + month - 1 + months;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`;
}

/** Six whole weeks that hold every day of the month this day is in, so a month is always as tall as any other. */
export const monthDays = (day) => { const [first] = weekOf(monthFrom(day)); return Array.from({ length: 42 }, (_, i) => addDays(first, i)); };
