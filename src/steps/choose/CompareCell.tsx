import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { focusByTab } from "../../lib/keys";
import type { DecideKeys } from "../../lib/keyStyle";
import { requestPreviews, usePreview } from "../../lib/previews";
import { useAppState } from "../../state/appStore";
import type { DecisionKind } from "../../types/review";
import { useT } from "../../i18n";
import { Verdict } from "./Bar";
import { NameEdit, type NameEditHandle } from "./NameEdit";
import { Categories, GroupQuestion, PhotoInfo } from "./PhotoInfo";
import { PhotoStage } from "./PhotoStage";
import { usePhotoAttrs } from "./usePhotoAttrs";
import type { PhotoViewerHandle } from "./viewer/PhotoViewer";

/** What the compare keys do to one photo. */
export interface CompareCellHandle {
  decide: (kind: DecisionKind) => void;
  toggleRaw: () => void;
  rename: () => void;
  viewer: () => PhotoViewerHandle | null;
}

/** One of the compared photos, with a slim row under it. */
export function CompareCell({
  index,
  number,
  keys,
  syncGroup,
  peaking,
  clipping,
  onActivate,
  onPick,
  handle,
}: {
  index: number;
  number: number;
  /** Given to the photo the keys act on. */
  keys?: DecideKeys;
  syncGroup?: string;
  peaking: boolean;
  clipping: boolean;
  onActivate: () => void;
  /** Open the list of every category for this photo. */
  onPick: () => void;
  handle: Ref<CompareCellHandle>;
}) {
  const { photos, decisions, decideAt, groupSuggested, copyState, earlier } = useAppState();
  const t = useT().choose;
  const photo = photos[index];
  const decision = decisions[index];
  const { attrs, change } = usePhotoAttrs(index);
  const preview = usePreview(photo.hash);
  const viewer = useRef<PhotoViewerHandle>(null);
  const name = useRef<NameEditHandle>(null);
  const copy = photo.hash ? copyState[photo.hash] : undefined;
  const before = photo.hash ? earlier[photo.hash] : undefined;
  const final = !!copy || (!!before && before !== "rejected");

  useEffect(() => {
    if (photo.hash && photo.jpgPath) void requestPreviews([{ hash: photo.hash, path: photo.jpgPath }]);
  }, [photo.hash, photo.jpgPath]);

  const decide = (kind: DecisionKind) => decideAt(index, kind, attrs);
  useImperativeHandle(handle, () => ({
    decide,
    toggleRaw: () => {
      if (photo.arwPath && photo.jpgPath && !final) change({ includeArw: !attrs.includeArw });
    },
    rename: () => name.current?.edit(),
    viewer: () => viewer.current,
  }));

  return (
    <section
      className={`compared ${keys ? "is-active" : ""} ${decision ? `is-${decision.kind}` : ""}`}
      aria-label={t.compare.photo(number, photo.baseName)}
      onPointerDown={onActivate}
      onFocus={() => focusByTab() && onActivate()}
    >
      <div className="compared__stage">
        <PhotoStage ref={viewer} photo={photo} peaking={peaking} clipping={clipping} syncGroup={syncGroup} />
      </div>
      <div className="compared__row">
        <span className="compared__number">{number}</span>
        <NameEdit
          ref={name}
          original={photo.baseName}
          name={attrs.newName}
          locked={final}
          onSave={(newName) => change({ newName })}
        />
        {attrs.includeArw && !!photo.jpgPath && <span className="compared__raw">+ RAW</span>}
        <Categories index={index} onPick={onPick} />
        {groupSuggested[index] ? (
          <GroupQuestion index={index} />
        ) : (
          <PhotoInfo index={index} preview={preview} />
        )}
        <span className="compared__verdict">
          {final ? (
            <span>{copy === "copying" ? t.final.copying : t.final.copied}</span>
          ) : (
            <Verdict size="s" decision={decision} keys={keys} onReject={() => decide("reject")} onKeep={() => decide("accept")} />
          )}
        </span>
      </div>
    </section>
  );
}
