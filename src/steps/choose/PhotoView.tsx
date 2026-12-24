import { useEffect, useMemo, useRef, useState } from "react";
import { CategoryPicker } from "../../components/Labels";
import { Icon } from "../../components/Icon";
import { useT } from "../../i18n";
import type { Histogram } from "../../lib/analysis";
import { openInEditor } from "../../lib/editor";
import { DECIDE_KEYS } from "../../lib/keyStyle";
import { resetAutoPatch } from "../../lib/labels";
import { framesAround, pickable, withNext } from "../../lib/pick";
import { usePreview } from "../../lib/previews";
import { useKeymap } from "../../shell/keymap";
import { TopTools, useSolo } from "../../shell/slots";
import { UndoTool } from "../../shell/UndoTool";
import { COMPARE_MAX, useAppState } from "../../state/appStore";
import { useFaces } from "../../state/faces";
import { useSettings } from "../../state/settings";
import { useBursts } from "../../state/useBursts";
import type { Photo } from "../../types/photo";
import type { DecisionKind } from "../../types/review";
import { Button } from "../../ui/Button";
import { Key } from "../../ui/Key";
import { Bar, BarNav } from "./Bar";
import { Frames } from "./BurstColumn";
import { ClockFix } from "./ClockFix";
import { Correction, useAdjustView, type AdjustTarget } from "./Correction";
import { HistogramPanel } from "./HistogramPanel";
import { NameEdit, type NameEditHandle } from "./NameEdit";
import { CopyNote, EarlierPhoto, OpenPhoto } from "./PhotoActions";
import { Categories, GroupQuestion, PhotoInfo } from "./PhotoInfo";
import { inArchive, statusOf } from "./grid/model";
import { photoKeys } from "./photoKeys";
import { PhotoStage } from "./PhotoStage";
import { SoloExit } from "./SoloExit";
import { useNeighbourPrefetch } from "./useNeighbourPrefetch";
import { usePhotoAttrs } from "./usePhotoAttrs";
import { useStable } from "./useStable";
import type { PhotoViewerHandle } from "./viewer/PhotoViewer";
import "./PhotoView.css";

/** Overlays stay on from photo to photo and after the grid, but not after a
 * restart: the app always starts with the plain photo. */
const kept = { peaking: false, clipping: false };

/** How long the edge shows a decision taken with only the photo in sight. */
const SIGN_MS = 350;

/** One photo, everything about it and its decision. */
export function PhotoView({ photo }: { photo: Photo }) {
  const app = useAppState();
  const { photos, reviewIndex: index, decisions, earlier, compareSet, photoNumber } = app;
  const t = useT();
  const tc = t.choose;
  const { settings, updateView } = useSettings();
  const keys = DECIDE_KEYS[settings.keyStyle];
  const { groups, burstOf } = useBursts();
  const { attrs, change, carried, dropCarried } = usePhotoAttrs(index, burstOf);
  const preview = usePreview(photo.hash);
  const faces = useFaces(photo.hash);
  useNeighbourPrefetch(photos, index);

  const decision = decisions[index];
  // Copied (or being copied) this session, or from an earlier one: final.
  const copy = photo.hash ? app.copyState[photo.hash] : undefined;
  const before = photo.hash && !copy ? earlier[photo.hash] : undefined;
  const final = !!copy || !!before;
  const picking = app.reviewMode === "select";
  const hasRaw = !!photo.arwPath && !!photo.jpgPath;

  const [solo, setSolo] = useSolo();
  const [tools, setTools] = useState(() => ({ ...kept }));
  const [showFaces, setShowFaces] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [wanted, setWanted] = useState<AdjustTarget>();
  const [plain, setPlain] = useState(false);
  const [histogram, setHistogram] = useState<Histogram | null>(null);
  const [dialog, setDialog] = useState<"categories" | "clock" | null>(null);
  const adjust = useAdjustView(index, wanted, plain);
  // "This photo only" is for one photo; a category stays chosen.
  useEffect(() => setWanted((w) => (w === "photo" ? undefined : w)), [index]);

  const viewer = useRef<PhotoViewerHandle>(null);
  const name = useRef<NameEditHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const signTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(signTimer.current), []);

  const group = groups[burstOf[index]];
  const burst = useMemo(
    () => (group ?? []).filter((i) => i === index || !earlier[photos[i]?.hash ?? ""]),
    // The current photo counts only when it is an earlier one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [group, photos, earlier, before && index],
  );
  const inBurst = burst.length > 1;
  const comparable = (i: number) => !!photos[i].jpgPath && !earlier[photos[i].hash ?? ""];
  const nearby = useMemo(
    () => (picking ? pickable([...burst, ...compareSet], index, photos.length, comparable) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picking, burst, compareSet, index, photos, earlier],
  );

  function decided(kind: DecisionKind) {
    const el = stage.current;
    if (!solo || !el) return;
    // Straight on the element: the next photo must not wait for it.
    el.dataset.sign = kind;
    window.clearTimeout(signTimer.current);
    signTimer.current = window.setTimeout(() => delete el.dataset.sign, SIGN_MS);
  }
  function decide(kind: DecisionKind) {
    if (!final || (before === "rejected" && kind === "accept")) decided(kind);
    app.decideCurrent(kind, attrs);
  }
  function keepOnly() {
    if (final) return;
    decided("accept");
    app.keepOnlyCurrent(burst, attrs);
  }
  function toggleTool(tool: "peaking" | "clipping") {
    kept[tool] = !kept[tool];
    setTools({ ...kept });
  }
  /** What opens beside the photo or in the bar brings them back. */
  function open(isOpen: boolean, set: (on: boolean) => void) {
    setSolo(false);
    if (!solo || !isOpen) set(!isOpen);
  }
  const goTo = useStable((i: number) => {
    if (i !== index) app.goToReview(i);
  });
  const onFrame = useStable((i: number) => (picking ? app.toggleComparePick(i) : goTo(i)));
  const overrides = photo.hash ? app.labels[photo.hash] : undefined;

  useKeymap(
    photoKeys(
      {
        keys,
        picking,
        solo,
        hasJpg: !!photo.jpgPath,
        inBurst: inBurst && !final,
        on: {
          histogram: settings.view.histogram,
          clipping: tools.clipping,
          zoomLock: settings.view.zoomLock,
          correction: correcting,
          faces: showFaces,
        },
        canResetLabels: Object.keys(resetAutoPatch(overrides, app.event.categories)).length > 0,
        groupSuggested: !!app.groupSuggested[index],
        hasFaces: !!faces?.length,
        hasCategories: !!app.photoLabels[index]?.length,
        copied: inArchive(statusOf(copy, before)),
        keep: () => decide("accept"),
        reject: () => decide("reject"),
        keepOnly,
        clear: () => app.decideMany([index], null),
        previous: app.reviewPrev,
        next: app.reviewNext,
        undo: () => void app.undo("photos"),
        grid: app.showGrid,
        raw: () => {
          if (before === "noRaw") app.toggleAddRaw([index]);
          else if (hasRaw && !final) change({ includeArw: !attrs.includeArw });
        },
        rename: () => {
          setSolo(false);
          name.current?.edit();
        },
        pick: () => {
          setSolo(false);
          const frames = framesAround(burst.filter((i) => photos[i].jpgPath), index, COMPARE_MAX);
          app.startCompareSelect(frames.length > 1 ? frames : withNext(index, photos.length, comparable));
        },
        togglePick: () => photo.jpgPath && app.toggleComparePick(index),
        openCompare: app.openCompare,
        cancelPick: app.cancelCompare,
        setSolo,
        peaking: () => toggleTool("peaking"),
        clipping: () => toggleTool("clipping"),
        histogram: () => open(settings.view.histogram, (on) => updateView({ histogram: on })),
        correction: () => open(correcting, setCorrecting),
        before: () => setPlain((v) => !v),
        actual: () => viewer.current?.actual(),
        fit: () => viewer.current?.fit(),
        zoomIn: () => viewer.current?.zoomIn(),
        zoomOut: () => viewer.current?.zoomOut(),
        zoomLock: () => updateView({ zoomLock: !settings.view.zoomLock }),
        category: (key) => app.toggleLabelKey([index], key),
        categories: () => setDialog("categories"),
        resetLabels: () => app.resetLabels([index]),
        group: (yes) => (yes ? app.acceptGroup : app.dismissGroup)([index]),
        faces: () => setShowFaces((v) => !v),
        clock: () => setDialog("clock"),
        editor: () => void openInEditor([photo.hash], t.review.editor),
      },
      t,
    ),
    t.shell.keymaps.choose,
  );

  const showHistogram = settings.view.histogram && !!photo.jpgPath && !solo;
  const showCorrection = correcting && !!photo.jpgPath && !picking;
  const column = !solo && (showHistogram || showCorrection || inBurst || picking);
  const listed = picking ? nearby : burst;
  const kinds = listed.map((i) => ({ accept: "k", reject: "x", none: "-" })[decisions[i]?.kind ?? "none"]).join("");
  const correction =
    adjust.applied &&
    (adjust.own
      ? t.event.adjust.chipOwn
      : t.event.adjust.chip(app.categoryList.find((c) => c.id === adjust.viewCat)?.name ?? ""));

  return (
    <div className={`photo ${showCorrection ? "is-correcting" : ""}`}>
      <TopTools>
        <UndoTool steps={app.undoDepth.photos} onUndo={() => app.undo("photos")} />
        <Button size="s" icon="grid" onClick={app.showGrid} disabled={picking} title={tc.tools.gridTitle}>
          {t.actions.grid}
        </Button>
        <Button size="s" icon="focus" pressed={tools.peaking} onClick={() => toggleTool("peaking")} disabled={!photo.jpgPath} title={t.actions.focusTitle}>
          {t.actions.focus}
        </Button>
      </TopTools>

      <div className="photo__stage" ref={stage}>
        <PhotoStage
          ref={viewer}
          photo={photo}
          peaking={tools.peaking}
          clipping={tools.clipping}
          lockView={settings.view.zoomLock}
          lockable
          faces={showFaces ? faces : undefined}
          adjust={adjust.shown}
          onHistogram={showHistogram ? setHistogram : undefined}
          note={plain && adjust.applied && <span>{t.event.adjust.before}</span>}
        />
        {solo && <SoloExit onExit={() => setSolo(false)} />}
      </div>

      {column && (
        <aside className="photo__side">
          {showHistogram && <HistogramPanel histogram={histogram} />}
          {showCorrection && (
            <Correction
              index={index}
              wanted={wanted}
              onTarget={setWanted}
              before={plain}
              onBefore={() => setPlain((v) => !v)}
              onClose={() => setCorrecting(false)}
            />
          )}
          {(inBurst || picking) && (
            <Frames
              title={picking ? tc.pick.nearby(COMPARE_MAX) : tc.burst.title(burst.length)}
              photos={photos}
              frames={listed}
              current={index}
              kinds={kinds}
              picked={picking ? compareSet : undefined}
              onFrame={onFrame}
            />
          )}
        </aside>
      )}

      <Bar
        info={
          picking ? (
            <div className="photo__hint">
              <Key k="Space" /> {tc.pick.hint}
            </div>
          ) : (
            <>
              <div className="bar__name">
                <NameEdit
                  key={photo.hash}
                  ref={name}
                  original={photo.baseName}
                  name={attrs.newName}
                  locked={final && before !== "rejected"}
                  onSave={(newName) => change({ newName })}
                />
                <Categories index={index} onPick={() => setDialog("categories")} />
                {carried && !decision && (
                  <button type="button" className="bar__carried" onClick={dropCarried} title={tc.name.carriedTitle}>
                    {tc.name.carried} <Icon name="close" />
                  </button>
                )}
              </div>
              {app.groupSuggested[index] ? (
                <GroupQuestion index={index} />
              ) : (
                <PhotoInfo
                  index={index}
                  preview={preview}
                  correction={correction}
                  onCorrection={() => setCorrecting(true)}
                  onClock={() => setDialog("clock")}
                />
              )}
            </>
          )
        }
        nav={
          <BarNav
            number={photoNumber(index)}
            total={app.reviewTotal}
            keys={keys}
            onPrevious={app.canMove(-1) ? app.reviewPrev : undefined}
            onNext={app.canMove(1) ? app.reviewNext : undefined}
          />
        }
      >
        {picking ? (
          <>
            <Button keys="Escape" onClick={app.cancelCompare}>
              {t.common.cancel}
            </Button>
            <Button variant="main" keys="C" onClick={app.openCompare} disabled={compareSet.length < 2} title={compareSet.length < 2 ? tc.pick.more : undefined}>
              {tc.pick.compare(compareSet.length)}
            </Button>
          </>
        ) : copy ? (
          <CopyNote copy={copy} />
        ) : before ? (
          <EarlierPhoto
            earlier={before}
            queued={decision?.kind === "accept"}
            keepKey={keys.keep[0]}
            onRestore={() => app.restorePhotos([index], null)}
            onKeep={() => decide("accept")}
            onAddRaw={() => app.toggleAddRaw([index])}
          />
        ) : (
          <OpenPhoto
            decision={decision}
            keys={keys}
            raw={hasRaw ? attrs.includeArw : null}
            onRaw={(includeArw) => change({ includeArw })}
            onKeepOnly={inBurst ? keepOnly : undefined}
            onReject={() => decide("reject")}
            onKeep={() => decide("accept")}
          />
        )}
      </Bar>

      {dialog === "categories" && <CategoryPicker indices={[index]} onClose={() => setDialog(null)} />}
      {dialog === "clock" && <ClockFix photo={photo} onClose={() => setDialog(null)} />}
    </div>
  );
}
