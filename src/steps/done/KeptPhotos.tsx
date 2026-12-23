import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { blockLabel } from "../../lib/blocks";
import { correctedMs } from "../../lib/labels";
import { requestPreviews } from "../../lib/previews";
import { useAppState } from "../../state/appStore";
import { useSettings } from "../../state/settings";
import { usePhotoRatios } from "../../state/usePhotoRatios";
import { useLang, useT } from "../../i18n";
import { Button } from "../../ui/Button";
import { PhotoRows, type PhotoRowsHandle, type PhotoSection, type RowMove } from "../../ui/PhotoRows";
import { groupKept, keptIndices } from "./kept";
import { KeptTile, type KeptItem } from "./KeptTile";
import type { Failed } from "./useCopyView";
import "./KeptPhotos.css";

const MOVES: Record<string, RowMove> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  PageUp: "pageUp",
  PageDown: "pageDown",
  Home: "first",
  End: "last",
};
const CLIP_RATIO = 16 / 9;
const keyOf = (item: KeptItem) => `${item.media}-${item.index}`;

/** Everything kept, in the grid's rows; a click goes to the photo in Choose. */
export function KeptPhotos({ failed }: { failed: ReadonlyMap<string, Failed> }) {
  const app = useAppState();
  const { photos, decisions, videos, videoDecisions, earlier, copyState } = app;
  const { showChoose, setMediaTab, goToVideo } = app;
  const t = useT().done;
  const sections = useSections();
  const items = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  const ratios = usePhotoRatios(photos);
  const ratio = useCallback(
    (item: KeptItem) => (item.media === "photos" ? ratios[item.index] : CLIP_RATIO),
    [ratios],
  );

  function open({ media, index }: KeptItem) {
    if (media === "photos") return showChoose(index);
    setMediaTab("videos");
    goToVideo(index);
    showChoose();
  }

  // One tile is in the Tab order; the arrows move on from it.
  const rows = useRef<PhotoRowsHandle>(null);
  const [current, setCurrent] = useState(0);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const wanted = useRef<number | null>(null);
  const tab = current >= seen.from && current < seen.to ? current : seen.from;
  function onKeyDown(e: KeyboardEvent, pos: number) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") {
      // Not the view's Enter, which copies.
      e.preventDefault();
      if (!e.repeat) open(items[pos]);
      return;
    }
    const dir = MOVES[e.key];
    if (!dir || !rows.current) return;
    e.preventDefault();
    const to = rows.current.move(pos, dir);
    wanted.current = to;
    setCurrent(to);
    rows.current.scrollTo(to);
  }
  // The tile may be drawn only after the scroll.
  const takeFocus = (el: HTMLElement | null, pos: number) => {
    if (!el || wanted.current !== pos) return;
    wanted.current = null;
    el.focus({ preventScroll: true });
  };

  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function onVisible(shown: KeptItem[]) {
    const from = items.indexOf(shown[0]);
    setSeen({ from: Math.max(0, from), to: from + shown.length });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const wantedPreviews = shown.flatMap(({ media, index }) => {
        const p = media === "photos" ? photos[index] : undefined;
        return p?.hash && p.jpgPath ? [{ hash: p.hash, path: p.jpgPath }] : [];
      });
      void requestPreviews(wantedPreviews);
    }, 60);
  }

  return (
    <div className="kept">
      <PhotoRows
        ref={rows}
        label={t.kept}
        sections={sections}
        itemKey={keyOf}
        ratio={ratio}
        onVisible={onVisible}
        empty={
          <div className="kept__empty">
            <h2>{t.empty.title}</h2>
            <p>{t.empty.text}</p>
            <Button outline onClick={() => showChoose()}>
              {t.empty.back}
            </Button>
          </div>
        }
        renderItem={(item, pos) => {
          const photo = item.media === "photos";
          const media = photo ? photos[item.index] : videos[item.index];
          const decision = (photo ? decisions : videoDecisions)[item.index];
          const hash = media.hash ?? "";
          return (
            <KeptTile
              media={media}
              name={decision?.newName}
              raw={photo && ((decision?.includeArw && "arwPath" in media && !!media.arwPath) || earlier[hash] === "noRaw")}
              error={copyState[hash] ? undefined : failed.get(hash)?.error}
              tabIndex={pos === tab ? 0 : -1}
              onOpen={() => open(item)}
              onKeyDown={(e) => onKeyDown(e, pos)}
              onFocus={() => setCurrent(pos)}
              focusRef={(el) => takeFocus(el, pos)}
            />
          );
        }}
      />
    </div>
  );
}

/** Kept photos under their lecture or time block, then the clips. */
function useSections(): PhotoSection<KeptItem>[] {
  const { photos, decisions, videos, videoDecisions, earlier, copyState, photoLabels, categoryList, event } =
    useAppState();
  const gapMin = useSettings().settings.view.gridBlocks;
  const t = useT().done;
  const lang = useLang();
  // A copy only locks what is kept: it changes nothing here.
  const kept = useMemo(
    () => keptIndices({ photos, decisions, videos, videoDecisions, earlier, copyState }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [photos, decisions, videos, videoDecisions],
  );
  const times = useMemo(() => photos.map((p) => correctedMs(p.meta, event.clocks)), [photos, event.clocks]);
  return useMemo(() => {
    const groups = groupKept(kept.photos, photoLabels, categoryList, times, gapMin);
    const out: PhotoSection<KeptItem>[] = groups.map((g) => ({
      key: g.key,
      head:
        g.category || g.block || groups.length > 1 ? (
          <Head
            title={g.category?.name ?? (g.block && blockLabel(g.block, lang)) ?? t.other}
            count={t.photos(g.photos.length)}
          />
        ) : undefined,
      items: g.photos.map((index) => ({ media: "photos", index })),
    }));
    if (kept.clips.length > 0) {
      out.push({
        key: "clips",
        head: <Head title={t.clips} count={t.videos(kept.clips.length)} />,
        items: kept.clips.map((index) => ({ media: "videos", index })),
      });
    }
    return out;
  }, [kept, photoLabels, categoryList, times, gapMin, t, lang]);
}

function Head({ title, count }: { title: string; count: string }) {
  return (
    <>
      <h3 className="kept__head" title={title}>
        {title}
      </h3>
      <span className="kept__count">{count}</span>
    </>
  );
}
