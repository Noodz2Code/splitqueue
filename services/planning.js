// Changes the user makes to one project's plan: sorting, dates, posted marks, captions and carousels.
import { hash } from '../adapters/util.js';
import { handDown, replaced, swapGroups, undoHandDown } from '../core/carousels.js';
import { UserError } from '../core/errors.js';
import { cleanEntry, setCaption, setEntry } from '../core/plan.js';
import { KEYS } from '../core/platforms.js';

export function createPlanning({ store: { plan, save }, library, publishing }) {
  const ungrouped = new Map(); // group id -> what its files had before, so Undo can put everything back

  /** What an id from the page stands for, as { group } or { file }. */
  async function targetOf(id) {
    const group = plan.groups.find((g) => g.id === id);
    return group ? { group } : { file: (await library.findMedia(String(id))).path };
  }

  async function changeCaption({ id, caption }) {
    setCaption(plan, await targetOf(id), caption);
    save();
  }

  /** Applies [{ id, platform, value, restore }]. Everything is checked first, so a bad change can't leave a half-finished update. */
  async function changeItems(changes) {
    if (!Array.isArray(changes) || !changes.length) throw new UserError('Nothing to change.');
    const checked = [];
    for (const { id, platform, value, restore } of changes) {
      if (!KEYS.includes(platform)) throw new UserError('Unknown platform.');
      checked.push([await targetOf(id), platform, cleanEntry(value, Date.now()), restore === true]);
    }
    const busy = ([{ group, file }, platform]) => publishing.isBusy(group ? group.id : hash(file), platform);
    if (checked.some(busy)) throw new UserError('This is being published right now. Wait until that’s finished.');
    for (const change of checked) setEntry(plan, ...change);
    save();
  }

  /** Swaps the carousels in remove for the ones in add. keepPlan: the ones taken away are being ungrouped, so their files keep the plan. */
  async function changeGroups({ remove = [], add = [], handDown: keepPlan }) {
    if (!Array.isArray(remove) || !Array.isArray(add)) throw new UserError('Invalid carousel.');
    const wanted = [];
    for (const { id, name, slides, sorted, caption } of add) {
      if (!/^[0-9a-f]{16}$/.test(id) || (slides !== undefined && !Array.isArray(slides))) throw new UserError('Invalid carousel.');
      const files = slides && [];
      for (const slide of slides || []) files.push((await library.findMedia(String(slide))).path);
      wanted.push({ id, name, files, sorted, caption });
    }

    // No waiting from here on, so nothing else can change the plan halfway through.
    // The page can't see files that are missing right now, so carry them over instead of dropping them.
    for (const g of wanted) if (g.files) g.hidden = replaced(plan, remove, g.id)?.files.filter((f) => !library.isVisible(f));
    const { groups, dropped, taken } = swapGroups(plan, remove, wanted, Date.now());
    if (dropped.some((g) => publishing.isBusy(g.id))) throw new UserError('This carousel is being published. Wait until that’s finished.');
    plan.groups = groups;
    for (const { id } of wanted) {
      if (!ungrouped.has(id)) continue;
      undoHandDown(plan, groups.find((g) => g.id === id), ungrouped.get(id), library.currentPath);
      ungrouped.delete(id);
    }
    if (keepPlan === true) for (const g of dropped) ungrouped.set(g.id, handDown(plan, g, g.files.filter((f) => !taken.has(f))));
    save();
  }

  /** Drops the plan of something that's really gone. Only what the last scan reported missing can be dropped. */
  async function forget(key) {
    const { lost } = await library.scan();
    if (!lost.some((l) => l.key === key)) throw new UserError('That file is back, so its plan was kept.');
    if (plan.groups.some((g) => g.id === key)) plan.groups = plan.groups.filter((g) => g.id !== key);
    else for (const entries of [plan.items, plan.captions, plan.removed]) for (const file of Object.keys(entries)) if (hash(file) === key) delete entries[file];
    save();
  }

  return { changeItems, changeCaption, changeGroups, forget };
}
