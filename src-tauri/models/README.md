# Face detection model

`face_detection_yunet_2026may.onnx` is YuNet from OpenCV Zoo, unchanged:
https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet

sha256 `ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`

The model is MIT licensed (`LICENSE-yunet`, the license file next to it in
OpenCV Zoo). It was trained with libfacedetection.train, BSD-3-Clause
(`LICENSE-libfacedetection-train`). fotocull compiles it into the app and runs
it with tract to count faces on previews (`src/faces.rs`).
