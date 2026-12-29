// What a plan looks like laid out over days, apart from how it's drawn.
import { addDays } from './days.js';
import { byTime, isLate, platformsOf, undated } from './plan.js';

/** Every date in these items as { item, platform, date, time, posted, failed }: an item on three platforms can be there three times. */
export const datedPosts = (items) => items.flatMap((item) => platformsOf(item).filter((p) => item.sorted[p].date)
  .map((platform) => { const { date, time, posted, failed } = item.sorted[platform]; return { item, platform, date, time, posted, failed }; }));

/** The items that still need a date on at least one platform. */
export const waitingItems = (items) => items.filter((item) => undated(item).length);

/** What's overdue or failed, longest ago first. */
export const latePosts = (posts, today) => posts.filter((post) => isLate(post, today)).sort(byTime);

/** Every day from before today to after it, further if there are posts there. room: how many days follow the last post. */
export function daysAround(posts, today, { before, after, room }) {
  const dates = posts.map((post) => post.date);
  const first = [addDays(today, -before), ...dates].sort()[0];
  const last = [addDays(today, after), ...dates.map((d) => addDays(d, room))].sort().pop();
  const days = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The items for one platform on one day, earliest first, for each of the two that has any: `${platform} ${day}` -> [item, ...]. */
export function byPlatformAndDay(posts) {
  const cells = new Map();
  for (const { item, platform, date } of [...posts].sort(byTime)) {
    const key = `${platform} ${date}`;
    cells.set(key, [...(cells.get(key) || []), item]);
  }
  return cells;
}
