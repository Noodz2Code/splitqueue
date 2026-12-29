# splitqueue

A local planner for your videos and images. Sort each one to Instagram, TikTok and Facebook, drag it onto a date, and tick it off when it's posted. It can publish to Facebook and Instagram, and send videos to your TikTok inbox as drafts, right away or at a time you choose. It never changes your files.

## Run

    npm start

Then open http://localhost:4747. To use another port: `PORT=4848 npm start`.

Needs Node 20 or newer. `ffmpeg` makes the thumbnails and `zenity` opens the folder picker. Without `zenity`, paste the folder path under **Folders**. iPhone HEIC photos need `python3` with GdkPixbuf, Pillow and the HEIF image loader (`heif-gdk-pixbuf`), and reminders need `notify-send`. Facebook logins open in a private window of your default browser. Linux Mint has all of these.

## Use

The first time, splitqueue shows these steps as you go. They go away after your first planned post, or when you hide them.

1. **Select a workspace** on the start page, or make a new one. Then **Add folder**. The Library shows every video and image in it, including subfolders.
2. **Sort.** Switch on any number of platforms under each item, or select several items and sort them together.
3. **Group a carousel (optional).** Select two or more items in slide order and click **Make carousel**. It's then sorted, dated and marked posted as one item. Click it to reorder slides, take one out, rename it or ungroup it. Ungrouping gives each file the carousel's dates, caption and posted marks.
4. **Set dates and times.** In the Calendar, drag an item from **To plan** onto a day, or click **Set date** on its card. Dragging plans it for every platform it's waiting on, at the last time you picked, or 18:00 the first time. Click the time on its card to change it. Drag a card to another day to move it, or back to **To plan** to clear its date.
5. **Catch up on overdue posts.** Anything past its date and not marked posted turns orange and is listed at the top left of the Calendar. Tick **Posted**, or drag it to a new day.
6. **Publish, schedule or tick Posted.** Click an item and use **Publish to Facebook** or **Publish to Instagram** (see [SETUP.md](SETUP.md)). There you can let it go out at its date and time, or publish it now. **Send to TikTok** puts a video in your TikTok inbox as a draft, which you post from the TikTok app. For anything you post yourself, tick **Posted** on its card, which shows from the day it's due.

## The calendar

It shows one week, Monday to Sunday, with each day's posts in order of time. The yellow line in today's column is the time right now.

- **While you drag,** the posts of the day under the card move apart, so you see where it will be and at what time.
- **Scheduled** on a card means it goes out by itself. A check at the top of a day means all its posts are posted.
- **Another week:** use the arrows, or click the dates beside them to pick a day. **Today** comes back.
- **Dragging to another week:** hold the card over an arrow, or against the side of the calendar, until the week changes.
- **One card for several platforms:** an item that goes out everywhere at the same moment is one card, with an icon for each platform. Moving it moves all of them. To give one platform its own date or time, click the item and change it there. It then gets a card of its own.
- **One platform at a time:** the three icons above the calendar choose which platforms you see. Moving a card then only moves the platforms shown.
- **Picking a time:** type it any way you like, such as 18:30, 1830 or 6.30pm, or click one of the usual times. Dots mark days that already have posts.

## Publish at a set time

Click **Publish** on a post and check its date and time. While that time is still to come, the main button says **Schedule for…**, and **Publish now** is beside it. A clock on the card shows that it's scheduled. A time without a clock is only a plan, and nothing happens then.

- **splitqueue has to be running at that time, and the computer awake.** The page can be closed. You can stop splitqueue and start it again in between: the schedule is saved with your plan.
- **If it wasn't running then, the post fails.** It never goes out late by itself. You get a notification when splitqueue starts again, and the post is listed with the overdue ones. Publish it now, or give it a new time and schedule it again.
- **To change it,** drag the card to another day, or change the date or time when you open it. It stays scheduled. Moving it to a time that has passed, clearing its date, switching the platform off or ticking **Posted** cancels it, and so does **Cancel schedule**. Making a carousel of scheduled items, or ungrouping a scheduled carousel, cancels it too.
- **The caption and files count as they are at that time,** so you can still change them.
- **Everything is checked twice:** when you schedule and when it goes out. If something is wrong then, such as a login that has ended, you get a notification and the post says why.
- **If splitqueue stops while it's sending something,** it can't tell whether that went out. It asks you to check, and doesn't send it again by itself.
- **TikTok** gets the draft at that time. You still post it from the TikTok app.

## Finish items one after another

Click any item to open it. There you can write its caption, choose platforms, set dates and publish. **Next** and **Previous**, or the arrow keys, go through everything the page was showing, in the same order. To work through new files, switch on **Not sorted** first.

Set the date and time for one platform and a link offers the same for the others. **Publish** stands out once a post is due.

There's one caption for every platform, and it saves by itself while you type. You can write it at any time, also before you choose a platform.

## Select several items

Click **Select** at the top left of the Library or Calendar. A click anywhere on an item now selects it, and another click deselects it. Shift-click selects everything in between. **Done** or Esc goes back to normal. You can also start with the circle that shows when you point at an item.

- **In the Library,** the bar at the top sorts everything you selected to a platform or makes a carousel. The numbers are the slide order.
- **In the Calendar,** drag any selected card to move them all, or use the bar to move them to a day, clear their dates or mark them posted. One Undo reverses all of it.

## Workspaces

splitqueue opens on **Select workspace**. **Next up** below it lists what's overdue and what's coming, from every workspace. The first post still to come is shown larger, with how long it still takes. Click one to open it. Each workspace has any number of folders, and its own dates, carousels, captions and posted marks. To rename or delete one, use the **⋯** button on it. The button beside the splitqueue name switches to another workspace, and can add, rename and delete them too. Click the splitqueue name to go back to the start page.

- **All workspaces** is one calendar of everything, once you have two or more. Each card says which workspace it's from. Dragging, ticking Posted and publishing work there too. To sort new files or add folders, open the workspace itself.
- **Sharing a folder:** two workspaces can use the same folder. What you plan or mark posted in one doesn't show in the other.
- **Facebook, Instagram and TikTok:** each workspace has its own logins and its own app keys, and a new one starts without either. See [SETUP.md](SETUP.md#more-than-one-workspace).
- **Overdue posts** in other workspaces are counted in the menu and on the start page, and the daily reminder covers all of them.
- **Two at once:** open a workspace in a new tab to see it beside another.
- **Deleting a workspace** deletes its plan, logins and app keys, never your files. The plan is backed up first, see Backups below. The keys aren't, but you can copy them from the app's dashboard again.

## Show only some items

Two rows of buttons at the top of the Library choose what you see: by platform, and by file type, such as MP4, JPG or PNG. The Calendar has the file types too.

- **Several in one row** show items that fit any of them. MP4 and JPG shows both.
- **Both rows together** show items that fit both. Not sorted and MP4 shows the MP4 files you still have to sort.
- **A carousel** shows up if any of its slides is of a chosen type.

## Ways to show items

Choose at the top right of the page, and drag **Size** to make the pictures larger or smaller. The Library and the Calendar each remember their own choices.

- **Folders** (Library only): small pictures under a heading for each folder.
- **List:** one line per item, with the full name in the Library. Best for getting through many files.
- **Pictures:** mostly image, in its real shape. Point at one to see its name.

The three icons on an item are Instagram, TikTok and Facebook. One filled with the platform's colour is switched on, and says the day it's planned for or that it's posted. A tick means it has no date yet.

## Carousel warnings

A carousel shows a warning when it may not fit a platform it's sorted to. It never stops you from planning it. Limits for posting in the platform's own app or website, checked December 2026:

| Platform | Slides | Notes |
|---|---|---|
| Instagram | 20 | The same when publishing from splitqueue |
| TikTok | 35 | Photos only |
| Facebook | 80 | Also warns above 10, because sources disagree and posting tools often stop there |

To change a limit, edit `LIMITS` in `core/platforms.js` and restart splitqueue.

## Good to know

- **Dark and light:** it starts dark. The sun or moon at the top right switches, and this browser remembers it.
- **Movement:** pictures grow from their place when you open them. If your computer is set to reduce motion, things only fade.
- **Dates alone don't publish.** A post only goes out by itself after you schedule it. Every post needs your click.
- **Logins** are saved in `data/accounts.json` and `data/tiktok.json`, readable only by you. Don't share the `data` folder.
- **App keys** are in the `env` folder, in one file for each workspace, such as `env/my-shop.0123456789abcdef.env`. splitqueue makes, renames and deletes these files along with the workspace. You can also edit one by hand: refresh the page and the new keys count. Don't share this folder either. Git ignores both.
- **Created date:** the earlier of the file's creation and last-modified times, because copying a file resets its creation time.
- **Your plan**, with every workspace, is saved in `data/splitqueue.json`. Removing a folder keeps its plan, so adding the folder again brings it back.
- **Renaming or moving a file** keeps its plan, as long as the file ends up in one of that workspace's folders and its content is unchanged. A file that's been edited *and* renamed looks new.
- **Missing files:** if a planned file can't be found, **Folders** shows how many are missing and lists them.
- **Switching a platform off** remembers the date and posted mark. Switch it on again to get them back. The caption stays with the item.
- **Daily reminder:** at 9:00, or the time you pick on the Calendar, a desktop notification lists what's due today and overdue. The page can be closed, but splitqueue has to be running. If it wasn't at that time, the reminder comes when it next starts that day.
- **iPhone photos (HEIC)** are previewed and published as JPEG copies, kept in `data/converted`. You can delete that folder at any time.
- **Backups:** before the first change in any hour, the plan is copied to `data/backups`, and also just before a workspace is deleted. The newest 50 copies are kept, each with all your workspaces. To go back, stop splitqueue, copy one over `data/splitqueue.json` and start it again.
- **One copy at a time:** a second splitqueue using the same `data` folder won't start, because the two would overwrite each other's changes.

## How the code is organised

| Folder | What's in it |
|---|---|
| `core/` | The rules: sorting, dates, carousels, what's overdue, what's on which day, what can be published. The page uses these files too, so each rule is written once. |
| `services/` | The steps behind each action, such as following renamed files or publishing a post. |
| `adapters/` | Everything outside the app: saved data, app keys, media files, ffmpeg and the desktop. `meta/` is Facebook and Instagram, `tiktok/` is TikTok, and `logins.js` is what logging in to them has in common. |
| `http/` | The web server. It reads a request, calls a service and sends the answer. |
| `public/` | The page. `app.js` starts it, and `ui/` has one file per screen. `style.css` is made from `styles/`, so don't edit it by hand. |
| `styles/` | The look, written with Tailwind. |

`server.js` connects these and starts them. The code calls a workspace a project. Three things keep it tidy:

- **`core/` imports nothing from the other folders** and doesn't read files, use the network or check the clock. It's given the plan and the time, which makes the rules easy to test.
- **Every platform is sent to in the same way.** Its adapter has `status()` and `send()`, and `server.js` lists which adapter goes with which platform. `services/publishing.js` is the only place that calls `send()`. `services/scheduling.js` looks every few seconds for scheduled posts and asks it to send them.
- **Programs that only exist on Linux** (`zenity`, `notify-send`, `xdg-open` and `xdg-settings`) are used only in `adapters/desktop.js`. Support for Windows or a Mac would start there.

## Change the look

Running splitqueue doesn't need this. The colours are at the top of `styles/app.css`, once for dark and once for light, and the rest of that file is the look of each part.

1. Download Tailwind's standalone program, version 4.3, for your computer from [its releases](https://github.com/tailwindlabs/tailwindcss/releases). Save it as `tools/tailwindcss` and make it executable.
2. Change `styles/app.css`.
3. Run `npm run css` to make `public/style.css` again.

The font is [Archivo](https://github.com/Omnibus-Type/Archivo), under the [SIL Open Font License](styles/archivo-license.txt).

## Test

    npm test

The tests run the whole app in temporary folders, with stand-ins for Meta, TikTok, the folder picker and notifications. They don't touch your plan or accounts, and nothing is published. They need `ffmpeg`, plus what HEIC photos need.

## License

Licensed under the [Apache License 2.0](LICENSE).
