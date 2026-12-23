import { ReviewScreen } from "../../components/ReviewScreen";
import { VideoReviewScreen } from "../../components/VideoReviewScreen";
import { useAppState } from "../../state/appStore";

/** Step 2: keep or reject, photo by photo or in the grid. */
export function ChooseStep() {
  const { mediaTab } = useAppState();
  return mediaTab === "videos" ? <VideoReviewScreen /> : <ReviewScreen />;
}
