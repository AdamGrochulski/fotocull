<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/fotocull-logotyp-ciemne-tlo.svg" />
    <img src="assets/brand/fotocull-logotyp-jasne-tlo.svg" alt="fotocull" width="340" />
  </picture>
  <p>Fast photo culling from your SD card: keep, reject, copy.</p>
  <p>
    <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/AdamGrochulski/fotocull?label=version&color=9d8cff" alt="Latest version" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/AdamGrochulski/fotocull?color=555" alt="MIT license" /></a>
    <br />
    <img src="https://img.shields.io/badge/Tauri_2-24C8DB?logo=tauri&logoColor=white" alt="Tauri 2" />
    <img src="https://img.shields.io/badge/Rust-B7410E?logo=rust&logoColor=white" alt="Rust" />
    <img src="https://img.shields.io/badge/React_19-087EA4?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" alt="Vite" />
  </p>
  <p><a href="../../releases/latest"><b>Download</b></a> for Windows, macOS and Linux</p>
</div>

<p align="center"><img src="assets/readme/hero.webp" alt="Going through photos with the arrow keys" width="100%" /></p>

Connect a camera card and fotocull finds it by itself. Go through the photos
with the keyboard, and the ones you keep are copied to your folder, each file
checked. Nothing on the card is ever changed or deleted. Built for a Sony
A6000, which saves a `.JPG` and an `.ARW` of every shot; any folder of JPG,
ARW or MP4 files works. English and Polish.

`↑` keeps a photo, `↓` rejects it, `←` and `→` move without deciding. In
a burst, `Enter` keeps only the frame you are looking at.

### See the whole shoot

<img src="assets/readme/grid.webp" alt="Grid of a shoot split by place, with bursts stacked" width="100%" />

`G` switches to a grid, split into blocks by time or by the event's agenda.
Bursts are stacked, and everything you do applies to the whole selection.

### Pick the sharpest frame

<img src="assets/readme/compare.webp" alt="Three frames of a burst side by side, zoomed in" width="100%" />

`C` puts up to four frames side by side with their zoom in sync.

### Check focus and exposure

<img src="assets/readme/inspect.webp" alt="Sharp edges marked in green and a histogram" width="100%" />

Sharp edges marked in green (`P`), a histogram (`H`) and clipped highlights
and shadows (`J`), on the original pixels when you zoom past the preview.

### Sort an event and send it

<img src="assets/readme/export.webp" alt="Copied photos split by category, ready to export" width="100%" />

Pick the kind of event (a conference, a meetup, a party, a trip) and it comes
with its categories. Paste the agenda as it is on the event's page, even over
two days, and photos fall into talks by the time they were taken.
`Shift+1`-`9` adds a category by hand, and faces are counted to suggest group
photos. *Export* writes `web/` and `full/` folders per category, numbered in
order, ready to send.

### Fix a whole category at once

<img src="assets/readme/adjust.webp" alt="Exposure, warmth and contrast applied live, then before and after" width="100%" />

`D` sets exposure, white balance, contrast and straightening for a category
or one photo. It is applied only when exporting; the originals stay as they
are.

## Install

Get the file for your system from the [latest release](../../releases/latest):
`_x64-setup.exe` on Windows, `_universal.dmg` on macOS, `.AppImage` or `.deb`
on Linux. The installers aren't signed yet: on Windows choose *More info* and
*Run anyway*, on macOS allow it in *System Settings → Privacy & Security*. The
app updates itself after that.

<details>
<summary><b>Keyboard</b></summary>

| Key | Action |
|-----|--------|
| `↑` `A` `Space` | Keep |
| `↓` `X` `Delete` | Reject |
| `←` `→` | Previous / next without deciding |
| `Enter` | Keep only this frame of the burst |
| `U` `Ctrl+Z` | Undo |
| `0` | Clear the decision |
| `R` | Also copy the RAW |
| `N` | Rename |
| `G` / `C` | Grid / compare |
| `P` `J` `H` | Focus, clipping, histogram |
| `F` / `1` | Fit / 100% |
| `Tab` | Only the photo |
| `E` | Event: categories, agenda, camera clocks |
| `Shift+1`-`9` | Put in / take out of a category |
| `Y` / `Shift+Y` | Take / turn down a group suggestion |
| `D` / `\` | Correction / before and after |
| `O` | Open in your editor |
| `?` | All shortcuts |

In the grid the arrows move between photos. If you prefer `→` to keep and
`←` to reject, switch it in the settings.

</details>

<details>
<summary><b>Where the files go</b></summary>

```
DESTINATION/
├── jpg/        photos with their original name
├── raw/        their ARW files
├── video/      clips
├── unique/     renamed photos and clips
├── export/     category folders (web/, full/)
└── retouched/  your edited versions, if any
```

The destination can't be on the source card, and the source can't be one of
the folders above.

Photos are recognised by content (SHA-256), so one copied or rejected before
doesn't come back on the next scan, even after a rename. Copies go through a
temporary file and are checked by hash before they get their name.

The destination can be a Google Drive, OneDrive or Dropbox folder shared by
several computers: each one writes only its own records in `.fotocull/` and
reads everyone's.

</details>

<details>
<summary><b>Building</b></summary>

Node 20+ and Rust; on Linux also `libwebkit2gtk-4.1-dev`, `librsvg2-dev` and
`patchelf`.

```bash
npm install
npm run tauri dev
npm run tauri build
```

Build the Windows installer on Windows. A `v*` tag runs the release workflow
for all three systems.

</details>

## License

MIT. The face detection model (YuNet, OpenCV Zoo) is MIT too, see
`src-tauri/models/`. Photos in the screenshots: Jebulon, CC0, see
[assets/readme/CREDITS.md](assets/readme/CREDITS.md).
