import { GridView } from "../../components/GridView";
import { useAppState } from "../../state/appStore";
import { ClipView } from "./ClipView";
import { CompareView } from "./CompareView";
import { PhotoView } from "./PhotoView";

/** Step 2: keep or reject, photo by photo, side by side or in the grid. */
export function ChooseStep() {
  const { mediaTab, videos, videoIndex, photos, reviewIndex, reviewMode } = useAppState();
  if (mediaTab === "videos") {
    const clip = videos[videoIndex];
    return clip ? <ClipView clip={clip} /> : null;
  }
  if (reviewMode === "compare") return <CompareView />;
  if (reviewMode === "grid" && photos.length > 0) return <GridView />;
  const photo = photos[reviewIndex];
  return photo ? <PhotoView photo={photo} /> : null;
}
