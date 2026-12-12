# P-FR: Project Follow-up Room

A blank-canvas project tracking and follow-up tool built for manufacturing work: new product launches, 8D problem solving, kaizen events, equipment installs, and daily tier meetings.

No install, no server, no account. Open `index.html` in Chrome or Edge and start working. Everything is saved automatically, including photos and files. Choose a **data folder** and it all lives there as normal files.

## Getting started

**Recommended on Windows: P-FR.exe.** First double-click **Build P-FR.cmd** in the P-FR folder: it makes P-FR.exe on your PC with the C# compiler that comes with Windows (nothing is downloaded; the code is in `windows\`). Then double-click **P-FR.exe**. The app opens in its own window and does the file work a web page cannot do:

- files open in their own program on the real file (Word, Excel, PDF reader, CAD…), one click, no prompts
- **Folder**, or dragging a folder from Windows Explorer onto the canvas, copies it with Windows' own copying; a folder already inside the data folder is linked, not copied
- the data folder is chosen with the normal Windows folder dialog; no browser permission prompts
- **Export as ZIP** writes the ZIP where you choose
- closing the window saves first, and warns if files are still being copied

It needs nothing installed: .NET Framework 4.8 and Microsoft Edge WebView2 are part of Windows 10 and 11. If WebView2 is missing, P-FR opens in an Edge app window instead. For a desktop icon: right-click **P-FR.exe** → *Send to → Desktop (create shortcut)*. Problems at start are written to `%APPDATA%\P-FR\companion.log`.

**After every `git pull`**, run **Build P-FR.cmd** again so P-FR.exe includes the changes. P-FR.exe is not stored in the repository; it is always built on your PC.

Safety: P-FR.exe listens on 127.0.0.1 only (other computers cannot connect). Each request needs a secret that only the app page receives, paths are kept inside your data folder, and programs/scripts (`.exe`, `.bat`, …) are never started, only shown in Windows Explorer.

**With Python instead:** double-click **Start P-FR.cmd** (needs Python 3.10+). It runs `pfr.py`, which does the same file work in a Chrome/Edge app window. P-FR.exe and pfr.py share the same settings and data folder.

**Moving from the double-click version:** the app runs at a different address, so the browser's own copy starts empty. If you used a data folder, just choose the same folder and everything loads. If not, first use **⋯ → Export everything** in the old version, then **Import backup** in the new one.

**Without P-FR.exe or Python:** double-click `index.html` (Chrome/Edge). Everything works except opening files in their programs (needs the `tools` file opener, which uses PowerShell) and copying is slower.

On first launch, pick a template or a blank canvas.

## Language / Dil

The app runs in **English or Turkish**. Switch with the **EN | TR** button in the top bar (the choice is remembered). The first time, it follows the browser's language. Your own text (titles, notes) is never changed; new projects made from a template are filled in the chosen language.

Uygulama **İngilizce ve Türkçe** çalışır. Üst çubuktaki **EN | TR** düğmesiyle dili değiştirin; seçim hatırlanır.

To change a Turkish wording, edit `js/lang-tr.js`: each line is `"English text": "Türkçe karşılığı"`.

## What you can put on the canvas

| Card | Use it for |
|---|---|
| 🎯 **Objective** | Goal with % progress and health (On track / At risk / Off track) |
| ◆ **Milestone** | Gates and key dates (APQP phases, FAT/SAT) with a deliverables checklist |
| ✔ **Action** | Who / what / by when, with priority, start and due dates, and sub-steps |
| ⚠ **Issue / NCR** | Severity, part no., line/station, qty, containment, **5 Whys**, root cause, corrective action, 8D-style status stepper |
| ⛨ **Risk** | FMEA-style Severity × Occurrence × Detection = **RPN**, colour-coded |
| 📈 **KPI** | Record readings over time and compare against a target (higher or lower is better). Shows a trend sparkline |
| ☑ **Checklist** | Audits, startup checks, 5S, LOTO, gate criteria |
| ⏰ **Reminder** | Pops up in the app and as a desktop notification, with snooze. Can repeat daily, on weekdays, weekly, or monthly |
| 📦 **Part / Order** | Parts, tools, or machines on order: supplier, PO, qty, ETA |
| ☰ **Log** | Timestamped shift, gemba, or meeting log |
| ✎ **Note** | Sticky note with light markdown |
| ▭ **Zone** | Groups cards into an area; moving a zone moves its contents |
| 🖼 / 📎 **Image & File** | Drop photos, drawings, PDFs, or spreadsheets onto the canvas, or paste a screenshot with Ctrl+V |
| **Folder** | Drop or pick a folder (or several files at once) and it becomes **one tile that works like a small Windows Explorer**: folders, breadcrumbs, name / size / modified. With a data folder the files are copied into `Files/<project>/<folder>` (in the background, the tile appears at once) and the tile shows that real folder, so files edited in Word or added in Windows Explorer show up. Double-click or the pencil button opens a file in its program; right-click for Edit in Word/Excel, Show in Windows Explorer, Download, **Export as ZIP…** (you choose where), Rename, Delete, New folder. Drop more files on the tile to add them to the folder it shows. Resize it from the corner. A single dropped file still gets its own card. |

You can attach files to any card, and link cards by dragging the dot on a card's edge onto another card. Dropping that dot on empty space creates a new linked card.

## Views

- **Canvas**: infinite whiteboard with pan, zoom, minimap, multi-select, align, copy and paste, and undo/redo.
- **Actions**: one list of every open item across one or all projects. Filter by owner, status, or overdue; group by owner; change status inline; export the list to Excel.
- **Excel export**: **⋯ → Export this project to Excel…** (or all projects, or from a project's menu on the home screen) gives one .xlsx workbook with a summary sheet and one sheet per card type: actions, issues (with containment, 5 whys, root cause), risks (S/O/D/RPN), milestones, objectives, KPIs and their readings, parts, checklists, reminders, log entries, notes, files and links. Dates are real Excel dates, overdue dates are red, the header row is frozen and has filters.
- **Timeline**: Gantt view. Drag bars to reschedule, drag a bar's edge to change its duration. Links show as dependencies, and late ones turn red.
- **Dashboard**: overall health (automatic or set manually to Green/Amber/Red), overdue items, issues by severity, workload per person, KPI tiles, top risks.
- **Report**: a printable weekly status report. Print it, save it as PDF, or copy it as text into an email.

## Templates

New product launch (APQP gates), 8D problem solving, Kaizen / CI event, Equipment install & commissioning, Daily tier board (SQDCP), and Blank.

## Keyboard

`T` action · `M` milestone · `I` issue · `O` objective · `K` KPI · `X` risk · `C` checklist · `R` reminder · `P` part · `L` log · `N` note · `Z` zone
`Ctrl+K` search everything · `Ctrl+Z / Ctrl+Shift+Z` undo/redo · `Ctrl+D` duplicate · `Del` delete · `F` fit · `1–4` switch view · `?` help

## Your data

**Data folder (recommended).** Click **⋯ → Choose a data folder…** (or the notice on the home screen) and pick a folder on this PC, a USB drive or a network drive. From then on the app saves into it automatically:

```
<your folder>/
  P-FR data.json          a full copy of projects, cards and links (written now and then)
  P-FR shared/changes/    each computer's change log (one line per change, read by the others)
  P-FR shared/presence/   who is working right now, and in which project
  Files/<project>/...     every uploaded file as a normal file; folder tiles keep their subfolders
  P-FR history/<date>.json  a copy of the data file for each of the last 14 days
  P-FR deleted/<date>/...   what you delete in a folder tile (nothing is destroyed)
```

- Chrome/Edge may ask once per session to allow editing the folder; a bar at the top shows **Connect** when it needs that click. Pick "Allow on every visit" if offered. (P-FR.exe and Start P-FR.cmd never ask.)
- If the folder is unreachable (network drive offline), the app keeps working and writes your changes when the folder is back.
- Files of deleted cards stay in `Files/` (a colleague may still undo the delete).

### Working together on a network drive

Put the data folder on a shared network drive and let each colleague choose that same folder (P-FR.exe, Start P-FR.cmd or the browser). Everyone can work at the same time:

- Each computer writes only its own change log in `P-FR shared/changes`; the others read it every few seconds and apply it. Nobody overwrites anybody else's file.
- When two people change the same card at the same moment, each field keeps the newest value: one can change the title while the other changes the due date, and both changes stay. If both change the same field, the later one wins.
- The faces at the top show who is working now (blue: in the project you have open). Click them to see where they are, or to set your name. The side panel shows who changed a card last.
- A colleague's changes to the card you are typing in appear when you leave the field.
- Everyone should use the same P-FR version: update all computers together (`git pull`, then Build P-FR.cmd).
- Undo (Ctrl+Z) undoes your own changes. There are no user accounts: anyone who can open the folder can edit everything.

### Lots of files: link instead of copy

The browser copies files slowly: Chrome checks every file it writes (and Windows' virus scanner sees each one), which adds a moment per file, more on a network drive. For big folders let Windows do the copying:

1. In Windows Explorer, move or copy your project folders **into the data folder** (anywhere inside it, e.g. `Projects\Bracket X12`).
2. Drag them from there onto the canvas, or use the **Folder** button (it opens in the data folder).

A folder that is already inside the data folder is **linked**: the tile appears at once and nothing is copied. Folders from elsewhere are still copied, 8 files at a time, with the time left shown bottom-left.

### Opening files in Word, Excel and other programs

With **P-FR.exe** (or Start P-FR.cmd) files open in their programs directly; nothing below is needed.

When the app runs as a plain web page, it cannot start Word by itself, so P-FR comes with a small helper. Install it once per PC:

1. Open the `tools` folder inside the P-FR folder and double-click **Install file opener.cmd**.
2. When asked, choose your data folder. Then click **It is installed** in the app.
3. The first time you open a file, Chrome/Edge asks whether to open the `pfr:` link; tick "Always allow" if offered.

The helper registers a `pfr:` link type for your Windows user only (no administrator rights). It opens files and folders **inside your data folder only**, never starts programs or scripts (`.exe`, `.bat`, `.ps1`, … are shown in Explorer instead), and removes the browser's "downloaded from the internet" mark so Word does not open your own files read-only. **Uninstall file opener.cmd** removes it. Run the installer again if you move the data folder.

**Without a data folder** everything stays in this browser only. Use **⋯ → Export everything** for a JSON backup; **Import backup** adds the projects as copies and never overwrites.

## Code layout

Plain JavaScript with no dependencies and no build step.

```
index.html          app shell
css/app.css         styles (dark and light themes, responsive, print)
js/util.js          helpers, toasts
js/db.js            IndexedDB storage + file blobs (local copy)
js/companion.js     talks to P-FR.exe or pfr.py (real file access)
js/disk.js          data folder: saves data and files into a folder you choose, background copying
js/explorer.js      the Folder tile's file explorer, ZIP export, and the Word/Excel opener
windows/            P-FR.exe source (C# 5, .NET Framework 4): Server.cs file work, App.cs window
windows/lib/        Microsoft WebView2 SDK files (see windows/lib/NOTICE.txt)
Build P-FR.cmd      builds P-FR.exe with the compiler that is part of Windows
pfr.py              the Python companion: serves the app on 127.0.0.1 and does file work (Python standard library only)
tools/              (browser-only mode) Windows helper that opens data-folder files in their programs (pfr: links)
js/types.js         card types, fields, business rules (done / due / overdue / RPN / KPI)
js/store.js         state, persistence, undo/redo
js/templates.js     starter boards
js/cards.js         card rendering
js/canvas.js        canvas interaction
js/xlsx.js          Excel (.xlsx) export, no library needed
js/route.js         link routing: lines go around cards, never under them
js/inspector.js     side panel editor
js/views.js         Actions, Timeline, Dashboard, Report
js/app.js           navigation, menus, files, shortcuts, search, reminders, backup
sw.js               offline cache (when served over http)
```
