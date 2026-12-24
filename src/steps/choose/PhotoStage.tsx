import type { ReactNode, Ref } from "react";
import type { Adjust } from "../../lib/adjust";
import type { Histogram } from "../../lib/analysis";
import type { FaceBox } from "../../lib/faces";
import { assetUrl, previewMissing, usePreview, usePreviewError } from "../../lib/previews";
import type { Photo } from "../../types/photo";
import { PreviewFailed, RawOnly } from "./StageMessage";
import { PhotoViewer, type PhotoViewerHandle } from "./viewer/PhotoViewer";

/** The photo, or why there is none to see. */
export function PhotoStage({
  photo,
  ...view
}: {
  photo: Photo;
  ref?: Ref<PhotoViewerHandle>;
  peaking: boolean;
  clipping: boolean;
  lockView?: boolean;
  lockable?: boolean;
  syncGroup?: string;
  faces?: FaceBox[];
  adjust?: Adjust;
  onHistogram?: (h: Histogram | null) => void;
  note?: ReactNode;
}) {
  const preview = usePreview(photo.hash);
  const error = usePreviewError(photo.hash);
  if (!photo.jpgPath) return <RawOnly />;
  const failed = <PreviewFailed key={photo.hash} photo={photo} />;
  if (error) return failed;
  return (
    <PhotoViewer
      {...view}
      previewSrc={preview && assetUrl(preview.preview)}
      thumbSrc={preview && assetUrl(preview.thumb)}
      originalSrc={assetUrl(photo.jpgPath)}
      width={preview?.width}
      height={preview?.height}
      orientation={photo.meta?.orientation}
      label={photo.baseName}
      onPreviewFailed={() => previewMissing(photo.hash, photo.jpgPath)}
      failed={failed}
    />
  );
}
