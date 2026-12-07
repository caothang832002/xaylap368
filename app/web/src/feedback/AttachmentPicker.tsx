// M33-1 (docs/68 mục 6): ô đính kèm của góp ý — chọn tệp, kéo thả, dán ảnh, chụp và quay màn hình (máy tính). Lấy từ MIG AttachmentBox.
import { Camera, Paperclip, Square, Video, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { captureDisplayFrame, startDisplayRecording, type Recording } from './capture';
import { canOfferDisplayCapture, currentCaptureEnvironment, FILE_INPUT_ACCEPT, fileProblem, mapCaptureError, MAX_FILES, MAX_FILE_MB, MOBILE_CAPTURE_HINT, sizeText } from './model';

export function AttachmentPicker({
  files,
  onChange,
  onError,
  onHide,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onError: (message: string | null) => void;
  /**
   * Ẩn hộp thoại (bằng CSS, không gỡ khỏi trang) trong lúc chụp, quay để ảnh thấy đúng trang đang bị lỗi, không bị hộp góp ý che.
   * Lúc quay, thanh "Dừng quay" nổi ở góc màn hình (gắn thẳng vào body nên không bị ẩn theo hộp thoại).
   */
  onHide?: (hidden: boolean) => void;
}) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const offerCapture = canOfferDisplayCapture(currentCaptureEnvironment());

  const add = (incoming: File[]) => {
    const problems = incoming.map(fileProblem).filter((p): p is string => p !== null);
    const ok = incoming.filter((f) => fileProblem(f) === null);
    const next = [...files, ...ok];
    if (next.length > MAX_FILES) problems.push(`Mỗi lần gửi tối đa ${MAX_FILES} tệp.`);
    onError(problems.length ? problems.join(' ') : null);
    onChange(next.slice(0, MAX_FILES));
  };

  const shot = async () => {
    onHide?.(true);
    try {
      add([await captureDisplayFrame()]);
    } catch (err) {
      const message = mapCaptureError(err);
      if (message) onError(message);
    } finally {
      onHide?.(false);
    }
  };

  const record = async () => {
    if (recording) {
      try {
        const file = await recording.stop();
        if (file.size > 0) add([file]);
      } catch (err) {
        const message = mapCaptureError(err);
        if (message) onError(message);
      } finally {
        setRecording(null);
        onHide?.(false);
      }
      return;
    }
    onHide?.(true);
    try {
      setRecording(await startDisplayRecording());
    } catch (err) {
      onHide?.(false);
      const message = mapCaptureError(err);
      if (message) onError(message);
    }
  };

  return (
    <div
      className="gop-y-dinh-kem"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        add(Array.from(e.dataTransfer.files));
      }}
      onPaste={(e) => {
        const pasted = Array.from(e.clipboardData.files);
        if (pasted.length) add(pasted);
      }}
    >
      <div className="gop-y-dinh-kem-nut">
        <label className="ui-nut ui-nut-phu ui-nut-nho">
          <Paperclip aria-hidden="true" width={16} height={16} />
          Chọn ảnh, tệp
          <input
            type="file"
            className="ui-an"
            multiple
            accept={FILE_INPUT_ACCEPT}
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </label>
        {offerCapture && (
          <>
            <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" onClick={() => void shot()} disabled={recording !== null}>
              <Camera aria-hidden="true" width={16} height={16} />
              Chụp màn hình
            </button>
            <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" onClick={() => void record()}>
              {recording ? <Square aria-hidden="true" width={16} height={16} /> : <Video aria-hidden="true" width={16} height={16} />}
              {recording ? 'Dừng quay' : 'Quay màn hình'}
            </button>
          </>
        )}
      </div>
      {!offerCapture && <p className="gop-y-goi-y">{MOBILE_CAPTURE_HINT}</p>}
      <p className="gop-y-goi-y">Kéo thả hoặc dán ảnh (Ctrl+V) vào đây. Tối đa {MAX_FILES} tệp, mỗi tệp {MAX_FILE_MB} MB.</p>
      {recording && typeof document !== 'undefined' && createPortal(<RecordingBar onStop={() => void record()} />, document.body)}
      {files.length > 0 && (
        <ul className="gop-y-tep">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="gop-y-tep-ten">{f.name}</span>
              <span className="gop-y-tep-co">{sizeText(f.size)}</span>
              <button type="button" className="ui-nut ui-nut-chu ui-nut-nho" aria-label={`Gỡ ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
                <X aria-hidden="true" width={14} height={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Thanh nổi khi đang quay màn hình (hộp thoại đã ẩn): bấm để dừng quay và quay lại hộp góp ý. */
export function RecordingBar({ onStop }: { onStop: () => void }) {
  return (
    <div className="gop-y-dang-quay ui-khong-in" role="status">
      <span className="gop-y-cham-do" aria-hidden="true" />
      Đang quay màn hình
      <button type="button" className="ui-nut ui-nut-nho" onClick={onStop}>
        Dừng quay
      </button>
    </div>
  );
}
