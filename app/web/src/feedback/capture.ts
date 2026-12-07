// M33-1 (docs/68 mục 6): chụp một khung hình và quay video màn hình bằng getDisplayMedia (lấy từ MIG src/lib/supportStorage.ts).
// Trình duyệt luôn hỏi người dùng chọn cửa sổ, thẻ hoặc cả màn hình; phần mềm không tự chụp gì khi chưa được cho phép.

export async function captureDisplayFrame(): Promise<File> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    // Chờ khung hình đầu vẽ xong (nếu chụp ngay có thể ra ảnh đen).
    await new Promise((resolve) => window.setTimeout(resolve, 250));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không tạo được ảnh chụp màn hình.');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), 'image/png'));
    if (!blob) throw new Error('Không tạo được ảnh chụp màn hình.');
    return new File([blob], `chup-man-hinh-${Date.now()}.png`, { type: 'image/png' });
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export interface Recording {
  stop: () => Promise<File>;
  cancel: () => void;
}

export async function startDisplayRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  const mime = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.start(1000);
  const finish = (asFile: boolean) =>
    new Promise<File>((resolve, reject) => {
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (!asFile) {
          resolve(new File([], 'huy.webm', { type: 'video/webm' }));
          return;
        }
        resolve(new File([new Blob(chunks, { type: 'video/webm' })], `quay-man-hinh-${Date.now()}.webm`, { type: 'video/webm' }));
      };
      recorder.onerror = () => reject(new Error('Không quay được màn hình.'));
      if (recorder.state !== 'inactive') recorder.stop();
      else stream.getTracks().forEach((track) => track.stop());
    });
  return { stop: () => finish(true), cancel: () => void finish(false) };
}
