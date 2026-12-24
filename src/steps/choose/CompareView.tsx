import { useCallback, useRef, useState } from "react";
import { CategoryPicker } from "../../components/Labels";
import { useT } from "../../i18n";
import { compareColumns } from "../../lib/compareLayout";
import { resetAutoPatch } from "../../lib/labels";
import { openInEditor } from "../../lib/editor";
import { digitOf, hintOnly, releaseFocus, SHIFT_DIGITS, type Binding } from "../../lib/keys";
import { DECIDE_KEYS } from "../../lib/keyStyle";
import { useKeymap } from "../../shell/keymap";
import { TopTools } from "../../shell/slots";
import { UndoTool } from "../../shell/UndoTool";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import { usePhotoRatios } from "../../state/usePhotoRatios";
import { Button } from "../../ui/Button";
import { inArchive, statusOf } from "./grid/model";
import { CompareCell, type CompareCellHandle } from "./CompareCell";
import "./CompareView.css";

/** Keep in step with CompareView.css. */
const GAP = 6;
const ROW = 40;

/**
 * Two to four photos side by side, as large as they fit. The keys act on the
 * marked one; decisions don't move the review on.
 */
export function CompareView() {
  const app = useAppState();
  const { photos, compareSet, groupSuggested } = app;
  const t = useT();
  const tc = t.choose;
  const ta = t.actions;
  const k = tc.keys;
  const { settings, updateView } = useSettings();
  const keys = DECIDE_KEYS[settings.keyStyle];
  const sync = settings.view.compareSync;
  const [indices] = useState(() => [...compareSet].sort((a, b) => a - b));
  const n = indices.length;
  const [active, setActive] = useState(0);
  const [picker, setPicker] = useState(false);
  /** Overlays of each photo. */
  const [tools, setTools] = useState(() => indices.map(() => ({ peaking: false, clipping: false })));
  const cells = useRef<(CompareCellHandle | null)[]>([]);
  const cell = () => cells.current[active];
  const index = indices[active];
  const photo = photos[index];
  const status = photo?.hash ? statusOf(app.copyState[photo.hash], app.earlier[photo.hash]) : undefined;
  /** From the grid Enter leads back there too: no button of its own. */
  const goesOn = app.compareFrom === "single";

  const pickFrame = (at: number) => {
    releaseFocus(); // Space must not press a button of the frame just left
    setActive(at);
  };
  const toggle = (tool: "peaking" | "clipping") =>
    setTools((all) => all.map((o, i) => (i === active ? { ...o, [tool]: !o[tool] } : o)));

  const keymap: Binding[] = [
    { keys: keys.keep, run: () => cell()?.decide("accept"), hint: { label: ta.keep } },
    { keys: keys.reject, run: () => cell()?.decide("reject"), hint: { label: ta.reject } },
    { keys: keys.next, run: () => pickFrame((active + 1) % n), repeat: true, hint: { label: k.nextFrame } },
    { keys: keys.previous, run: () => pickFrame((active + n - 1) % n), repeat: true, hint: { label: k.previousFrame } },
    {
      keys: ["1", "2", "3", "4"].slice(0, n),
      run: (e) => pickFrame((digitOf(e) ?? 1) - 1),
      hint: { label: k.frame, keys: ["1", "2", "3", "4"].slice(0, n) },
    },
    { keys: ["Enter"], run: app.finishCompare, hint: goesOn ? { label: tc.compare.next } : undefined },
    { keys: ["Escape"], run: app.cancelCompare, hint: { label: t.shell.close } },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void app.undo("photos"), hint: { label: ta.undo } },
    { keys: ["0"], run: () => app.decideMany([index], null), hint: { label: ta.clear } },

    { keys: ["P"], run: () => toggle("peaking"), hint: { label: ta.focus }, group: "view" },
    {
      keys: ["J"],
      run: () => toggle("clipping"),
      hint: { label: k.clipping },
      group: "view",
      menu: { checked: tools[active].clipping },
    },
    { keys: ["S"], run: () => updateView({ compareSync: !sync }), hint: { label: ta.syncZoom }, group: "view" },
    { keys: ["F"], run: () => cell()?.viewer()?.fit(), hint: { label: k.fit }, group: "view" },
    { keys: ["+", "="], run: () => cell()?.viewer()?.zoomIn(), repeat: true, hint: { label: k.zoom, keys: ["+", "-"] }, group: "view" },
    { keys: ["-", "_"], run: () => cell()?.viewer()?.zoomOut(), repeat: true },

    { keys: ["R"], run: () => cell()?.toggleRaw(), hint: { label: ta.raw }, group: "photo", menu: photo?.arwPath && !status ? {} : undefined },
    { keys: ["N"], run: () => cell()?.rename(), hint: { label: ta.name }, group: "photo" },
    // Its categories, once it has some, lead there from its row.
    {
      keys: ["K"],
      run: () => setPicker(true),
      hint: { label: ta.category },
      group: "photo",
      menu: app.photoLabels[index]?.length ? undefined : {},
    },
    {
      keys: SHIFT_DIGITS,
      run: (e) => app.toggleLabelKey([index], digitOf(e) ?? 0),
      hint: { label: t.event.keys.categories, keys: ["Shift+1-9"] },
      group: "photo",
    },
    {
      keys: ["Shift+0"],
      run: () => app.resetLabels([index]),
      hint: { label: t.event.keys.resetAuto },
      group: "photo",
      menu: Object.keys(resetAutoPatch(app.labels[photo?.hash ?? ""], app.event.categories)).length > 0 ? {} : undefined,
    },
    {
      keys: ["Y"],
      run: (e) => (groupSuggested[index] ? (e.shiftKey ? app.dismissGroup : app.acceptGroup)([index]) : false),
      hint: { label: t.event.faces.keyAccept },
      group: "photo",
    },
    hintOnly(t.event.faces.keyDismiss, ["Shift+Y"], "photo"),
    {
      keys: ["O"],
      run: () => void openInEditor([photo?.hash], t.review.editor),
      hint: { label: t.review.editor.key },
      group: "photo",
      menu: inArchive(status) ? {} : undefined,
    },
  ];
  useKeymap(keymap, t.shell.keymaps.compare);

  const ratios = usePhotoRatios(photos);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const measured = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  const cols = compareColumns(indices.map((i) => ratios[i]), box.w, box.h, { bar: ROW, gap: GAP });

  return (
    <div className="compare" ref={measured} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      <TopTools>
        <UndoTool steps={app.undoDepth.photos} onUndo={() => app.undo("photos")} />
        <Button size="s" icon="compare" pressed={sync} onClick={() => updateView({ compareSync: !sync })} title={tc.compare.syncTitle}>
          {ta.syncZoom}
        </Button>
        <Button size="s" icon="focus" pressed={tools[active].peaking} onClick={() => toggle("peaking")} title={ta.focusTitle}>
          {ta.focus}
        </Button>
        <span className="top__exit">
          {goesOn && (
            <Button size="s" icon="right" keys="Enter" onClick={app.finishCompare} title={tc.compare.nextTitle}>
              {tc.compare.next}
            </Button>
          )}
          <Button size="s" icon="close" keys="Escape" outline onClick={app.cancelCompare} title={tc.compare.closeTitle}>
            {t.shell.close}
          </Button>
        </span>
      </TopTools>
      {indices.map((i, at) => (
        <CompareCell
          key={i}
          index={i}
          number={at + 1}
          keys={at === active ? keys : undefined}
          syncGroup={sync ? "compare" : undefined}
          peaking={tools[at].peaking}
          clipping={tools[at].clipping}
          onActivate={() => setActive(at)}
          onPick={() => {
            setActive(at);
            setPicker(true);
          }}
          handle={(h) => {
            cells.current[at] = h;
          }}
        />
      ))}
      {picker && <CategoryPicker indices={[index]} onClose={() => setPicker(false)} />}
    </div>
  );
}
