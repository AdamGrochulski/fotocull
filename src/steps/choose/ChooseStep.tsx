import { useMemo } from "react";
import { useAppState } from "../../state/appStore";
import { ClipView } from "./ClipView";
import { CompareView } from "./CompareView";
import { Grid } from "./grid/Grid";
import { PhotoView } from "./PhotoView";
import { SessionLine } from "./SessionLine";
import { useStable } from "./useStable";

/** Step 2: keep or reject, photo by photo, side by side or in the grid. */
export function ChooseStep() {
  const { mediaTab, videos, videoIndex, photos, reviewIndex, reviewMode } = useAppState();
  if (mediaTab === "videos") {
    const clip = videos[videoIndex];
    return clip ? <ClipView clip={clip} /> : null;
  }
  if (reviewMode === "compare") return <CompareView />;
  const photo = photos[reviewIndex];
  if (!photo) return null;
  return (
    <>
      {reviewMode === "grid" ? <Grid /> : <PhotoView photo={photo} />}
      <PhotoLine />
    </>
  );
}

/** The session line over the photos of this session. */
function PhotoLine() {
  const { photos, earlier, decisions, reviewIndex, goToReview } = useAppState();
  const session = useMemo(
    () => photos.flatMap((p, i) => (p.hash && earlier[p.hash] ? [] : [i])),
    [photos, earlier],
  );
  const goTo = useStable((i: number) => {
    if (i !== reviewIndex) goToReview(i);
  });
  return <SessionLine items={session} decisions={decisions} current={reviewIndex} onGo={goTo} />;
}
