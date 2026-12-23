import { useCallback, useRef, useState } from "react";
import { CategoryPicker } from "../../components/Labels";
import { useT } from "../../i18n";
import { compareColumns } from "../../lib/compareLayout";
import { openInEditor } from "../../lib/editor";
import { digitOf, hintOnly, releaseFocus, SHIFT_DIGITS, type Binding } from "../../lib/keys";
import { DECIDE_KEYS } from "../../lib/keyStyle";
import { useKeymap } from "../../shell/keymap";
import { TopTools } from "../../shell/slots";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import { usePhotoRatios } from "../../state/usePhotoRatios";
import { Button } from "../../ui/Button";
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

  const pickFrame = (at: number) => {
    releaseFocus(); // Space must not press a button of the frame just left
    setActive(at);
  };
  const toggle = (tool: "peaking" | "clipping") =>
    setTools((all) => all.map((o, i) => (i === active ? { ...o, [tool]: !o[tool] } : o)));

  const keymap: Binding[] = [
    { keys: keys.keep, run: () => cell()?.decide("accept"), hint: { label: tc.keep } },
    { keys: keys.reject, run: () => cell()?.decide("reject"), hint: { label: tc.reject } },
    { keys: keys.next, run: () => pickFrame((active + 1) % n), repeat: true, hint: { label: k.nextFrame } },
    { keys: keys.previous, run: () => pickFrame((active + n - 1) % n), repeat: true, hint: { label: k.previousFrame } },
    {
      keys: ["1", "2", "3", "4"].slice(0, n),
      run: (e) => pickFrame((digitOf(e) ?? 1) - 1),
      hint: { label: k.frame, keys: ["1", "2", "3", "4"].slice(0, n) },
    },
    { keys: ["Enter"], run: app.finishCompare, hint: { label: t.common.done } },
    { keys: ["Escape"], run: app.cancelCompare, hint: { label: tc.compare.back } },
    { keys: ["U", "Backspace", "Mod+Z"], run: () => void app.undo("photos"), hint: { label: t.common.undo } },
    { keys: ["0"], run: () => app.decideMany([index], null), hint: { label: k.clear } },
    { keys: ["R"], run: () => cell()?.toggleRaw(), hint: { label: k.raw }, menu: {} },
    { keys: ["N"], run: () => cell()?.rename(), hint: { label: k.rename }, menu: {} },
    { keys: ["P"], run: () => toggle("peaking"), hint: { label: k.focus } },
    { keys: ["J"], run: () => toggle("clipping"), hint: { label: k.clipping }, menu: { checked: tools[active].clipping } },
    { keys: ["S"], run: () => updateView({ compareSync: !sync }), hint: { label: k.syncZoom }, menu: { checked: sync } },
    { keys: ["F"], run: () => cell()?.viewer()?.fit(), hint: { label: k.fit } },
    { keys: ["+", "="], run: () => cell()?.viewer()?.zoomIn(), repeat: true, hint: { label: k.zoom, keys: ["+", "-"] } },
    { keys: ["-", "_"], run: () => cell()?.viewer()?.zoomOut(), repeat: true },
    { keys: [], run: () => cell()?.viewer()?.actual(), hint: { label: k.actual }, menu: {} },
    { keys: ["K"], run: () => setPicker(true), hint: { label: k.categories }, menu: {} },
    {
      keys: SHIFT_DIGITS,
      run: (e) => app.toggleLabelKey([index], digitOf(e) ?? 0),
      hint: { label: t.event.keys.categories, keys: ["Shift+1-9"] },
    },
    { keys: ["Shift+0"], run: () => app.resetLabels([index]), hint: { label: t.event.keys.resetAuto } },
    {
      keys: ["Y"],
      run: (e) => (groupSuggested[index] ? (e.shiftKey ? app.dismissGroup : app.acceptGroup)([index]) : false),
      hint: { label: t.event.faces.keyAccept },
    },
    hintOnly(t.event.faces.keyDismiss, ["Shift+Y"]),
    {
      keys: ["O"],
      run: () => void openInEditor([photos[index]?.hash], t.review.editor),
      hint: { label: t.review.editor.key },
      menu: { icon: "external" },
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
        <Button size="s" icon="reset" onClick={() => app.undo("photos")} disabled={app.undoDepth.photos === 0} title={tc.tools.undoTitle}>
          {t.common.undo}
        </Button>
        <Button size="s" icon="compare" pressed={sync} onClick={() => updateView({ compareSync: !sync })} title={tc.compare.syncTitle}>
          {tc.compare.sync}
        </Button>
        <Button size="s" icon="focus" pressed={tools[active].peaking} onClick={() => toggle("peaking")} title={tc.tools.focusTitle}>
          {k.focus}
        </Button>
        <Button size="s" icon="left" onClick={app.cancelCompare} title={tc.compare.backTitle}>
          {tc.compare.back}
        </Button>
        <Button size="s" icon="check" variant="main" onClick={app.finishCompare} title={tc.compare.doneTitle}>
          {t.common.done}
        </Button>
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
