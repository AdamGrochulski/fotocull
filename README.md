<div align="center">
  <img src="assets/logo.png" alt="fotocull" width="120" />
  <h1>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/brand/fotocull-logotyp-ciemne-tlo.svg" />
      <img src="assets/brand/fotocull-logotyp-jasne-tlo.svg" alt="fotocull" width="300" />
    </picture>
  </h1>
  <p>Desktop app for going through photos from a camera card and keeping the good ones.</p>
  <p><a href="../../releases/latest">Download the latest release</a></p>
</div>

fotocull scans an SD card (or any folder), shows the photos one by one or in a
grid, and copies the ones you accept to a destination folder. Nothing on the
card is ever modified or deleted.

I built it for a Sony A6000, which saves every shot as a `.JPG` plus a RAW
`.ARW`, and for the occasional `.MP4` clip. You review the JPG; the ARW can be
copied along with it. Any folder of JPG/ARW/MP4 files works.

The app speaks English and Polish. It follows the system language; you can
switch it in the settings (`Ctrl+,`, or `Cmd+,` on a Mac).

<!-- TODO screenshot: assets/hero.png (no recognisable people) -->

## Install

Grab the file for your system from the [latest release](../../releases/latest):

- Windows: the file ending in `_x64-setup.exe`
- macOS (Intel and Apple silicon): the file ending in `_universal.dmg`
- Linux: the `.AppImage`, or the `.deb` on Debian/Ubuntu

The installers aren't code-signed yet, so the first launch needs one extra
click. On Windows, SmartScreen may warn: choose *More info* and *Run anyway*.
On macOS, open the app once, then go to *System Settings → Privacy & Security*
and click *Open Anyway*.

From version 1.2.0 the app updates itself: when a new version is out, the start
screen offers to install it.

## Using it

1. Pick the card (source) and a destination folder. The last few folders you
   scanned are offered on the start screen.
2. Scan. Photos already copied to that destination, or rejected there before,
   are skipped.
3. Go through the photos: accept, reject, or rename. Press `G` to switch to a
   grid of the whole shoot, where frames shot within two seconds of each other
   (adjustable in the settings) are stacked together.
4. Copy. The copy runs in the background, so you can go on reviewing while it
   works. Undecided photos wait for the next session.

Every decision can be undone with `U` (or `Ctrl+Z`), including a whole grid
selection at once. Undoing a reject also clears it from the destination's
records, so the photo shows up again on the next scan.

To pick the best frame of a burst, open several frames side by side with
`C`. With *Sync zoom* on, zooming into one frame zooms into all of them. A
name and the ARW choice can be set for a whole burst in the grid (`N`, `R`),
and in the single view they carry over to the next frame of the same burst.

Photos rejected in an earlier session can be brought back: in the grid, the
*rejected earlier* filter lists them. Photos copied without their ARW are under
*no RAW*, where `R` queues the ARW for the next copy.

`H` shows a histogram and `J` marks blown highlights in red and crushed shadows
in blue. Focus peaking (`P`) and the clipping overlay stay on as you move
between photos, until you turn them off; the app always starts with the plain
photo.

The scan screen also shows a short report on the shoot, read from EXIF: how
many photos were slower than 1/60 s, whether the camera kept hitting its Auto
ISO limit, which lenses were used stopped down. If something stands out, it
suggests what to change in the camera next time.

Video clips from the same card get their own tab with the same accept, reject
and rename flow.

## Events

For a conference or a club meeting, the photos can also be sorted into
categories: one per talk, plus partners, group photos and breaks. Open the
event window with `E`.

- Paste the agenda as text (`10:00-10:45 Jan Kowalski - Title`, one talk per
  line) and every talk becomes a category. Photos land in a talk by the time
  they were taken; if a camera's clock was off, fix it once on any of its
  photos with `T` and the rest follow.
- `Shift+1`-`9` puts a photo in a category or takes it out (plain `1`-`9` in
  the grid), `K` lists all of them. A photo can be in several. What you set by
  hand wins over the time.
- Faces are counted on the previews in the background. A photo with more faces
  than the threshold in the settings (8 by default) is offered as a group
  photo: `Y` takes it, `Shift+Y` turns it down, `B` shows the faces found. The
  largest count also gives a rough head count for the report; it only works
  for shots taken from the stage side, since from the back of the room you see
  the backs of heads.
- `D` opens a quick correction for the JPG: exposure, white balance, contrast
  and straightening, for a whole category or for one photo. You see it live,
  and `\` switches between before and after. The original files stay as they
  are; the correction is applied only when exporting. ARW files are never
  processed.
- *Export* writes every archived photo with a category to
  `export/<category>/`: `web/` (2048 px, sRGB, no GPS) to send around and
  `full/` in full size, named `Kowalski_001.jpg` and so on in the order they
  were taken. It works from the destination's archive, so the card isn't
  needed, and running it again only redoes what changed. Retouched versions
  saved in `retouched/` under the archive name take the original's place.
- `O` opens the selected photos in your editor (its ARW if there is one); set
  the program in the settings.
- The *Summary* tab gives the numbers for a write-up, as text or CSV.

## Keyboard

| Key | Action |
|-----|--------|
| `→` `A` `Space` | Accept |
| `←` `X` `Delete` | Reject |
| `U` `Backspace` `Ctrl+Z` | Undo the last decision |
| `[` `]` | Previous / next photo without deciding |
| `0` | Clear the decision |
| `R` | Also copy the ARW |
| `N` | Rename |
| `G` | Grid / single view |
| `C` | Compare |
| `P` | Focus peaking (highlights sharp edges) |
| `J` | Clipped highlights and shadows |
| `H` | Histogram |
| `F` / `1` | Fit / 100% |
| `+` / `-` | Zoom |
| `L` | Keep the zoom when moving to the next photo |
| `E` | Event: categories, agenda, clocks, export |
| `Shift+1`-`9` | Put in / take out of a category |
| `K` | All categories |
| `Y` / `Shift+Y` | Take / turn down the group suggestion |
| `D` | Correction |
| `\` | Before / after the correction |
| `O` | Open in the editor |
| `?` | All shortcuts |
| `Ctrl+,` | Settings |

In the settings, the arrow keys can be switched to only move between photos;
`A` and `X` then decide.

In the grid: arrows move, `Shift` and `Ctrl` select, `A` / `X` decide for the
whole selection, `0` clears (or restores a photo rejected earlier), `R` and `N`
set the ARW and a name for the selection, `Enter` opens a photo.

In compare: `1`-`4` or `Tab` choose a frame, then `A`, `X`, `R` and `N` act on
it, `Enter` is done and `Esc` goes back.

Holding a key down doesn't run through photos; each decision needs its own
key press.

## Where the files go

```
DESTINATION/
├── jpg/        photos with their original name
├── raw/        their ARW files
├── video/      clips
├── unique/     renamed photos and clips (jpg/, raw/, video/)
├── export/     category folders (web/, full/), made by Export
└── retouched/  your edited versions, if any
```

If a name is already taken, both files of a pair get the same `_1`, `_2`, ...
suffix. Characters a file name can't contain are replaced with `-`, so
"Meeting 14/10" is saved as `Meeting 14-10`.

## Duplicates and sessions

Photos are recognised by content (SHA-256), not by name. The destination keeps
a hidden `.fotocull/` folder with a record of everything copied there, so a
photo doesn't show up again on the next scan, even after it was renamed.
Rejected photos are remembered per destination and stay hidden too. If you
quit in the middle, the review continues where you stopped.

## One destination, several computers

The destination can be a folder synced by Google Drive, OneDrive or Dropbox,
used from several computers. Each computer writes only its own files in
`.fotocull/` and reads everyone's, so what was copied or rejected on one
computer is skipped on the others as soon as the folder has synced. Categories,
labels, clock fixes and corrections are shared the same way; when two people
change the same thing, the later change wins.

One limit: if two people copy the same photo before their folders have synced,
it is copied twice (under two names). Nothing is lost or overwritten.

## How it works

Tauri 2 with a Rust backend and a React + TypeScript frontend.

- The card is only read. Each file is hashed once, together with its EXIF, and
  the result is cached until the file changes, so scanning the same card again
  takes a moment.
- A JPG and an ARW form a pair only inside one folder, because cameras reuse
  file numbers across folders.
- Every photo gets a 2560 px preview and a thumbnail, generated once and kept
  in the app's cache folder. The photos next to the current one are kept
  decoded, so moving between them is instant. The original JPG is loaded only
  when you zoom in further than the preview allows.
- Copies are written under a temporary name, compared with the source by
  hash and only then renamed. If the ARW of a pair fails, its JPG is removed
  again. The manifest is written to a temporary file, flushed and renamed.

## Building

You need Node 20+ and a Rust toolchain. On Linux also the WebKitGTK dev
libraries (`libwebkit2gtk-4.1-dev`, `librsvg2-dev`, `patchelf`).

```bash
npm install
npm run tauri dev      # run in development
npm run tauri build    # build installers into src-tauri/target/release/bundle/
```

Build the Windows installer on Windows (WebView2 + MSVC). Pushing a `v*` tag
runs the release workflow, which builds for Windows, macOS and Linux and
creates a draft release on GitHub.

## License

MIT

The face detection model, YuNet from OpenCV Zoo, is MIT licensed too; see
`src-tauri/models/`.
