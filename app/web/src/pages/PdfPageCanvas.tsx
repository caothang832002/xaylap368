// GY-0033 (docs/73 SX-8): vẽ một trang PDF của bản vẽ làm nền cho lớp tô chỗ khác. Chỉ đọc tệp qua đường xem có kiểm quyền, không sửa tệp.
// Thư viện pdfjs-dist 4.10.38 (Apache-2.0, docs/33), bản "legacy", tải lười khi mở trang; không chạy mã trong PDF (isEvalSupported=false).
/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react';
import { fetchFileBlob } from '../api';

type PdfModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let loading: Promise<PdfModule> | null = null;

function loadPdf(): Promise<PdfModule> {
  loading ??= (async () => {
    const [pdf, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')]);
    pdf.GlobalWorkerOptions.workerPort = new worker.default();
    return pdf;
  })().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Bề rộng hình vẽ (điểm ảnh): đủ nét khi phóng, không quá lớn cho điện thoại. */
const TARGET_WIDTH = 1600;

export function PdfPageCanvas({ path, page, label }: { path: string; page: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'dang' | 'xong' | 'loi' | 'khong-co'>('dang');
  useEffect(() => {
    let cancelled = false;
    let close: (() => void) | null = null;
    setState('dang');
    void (async () => {
      try {
        const { blob } = await fetchFileBlob(path);
        const data = new Uint8Array(await blob.arrayBuffer());
        const pdf = await loadPdf();
        if (cancelled) return;
        const task = pdf.getDocument({ data, isEvalSupported: false, verbosity: 0 });
        close = () => void task.destroy();
        const doc = await task.promise;
        if (cancelled) return;
        if (page > doc.numPages) {
          setState('khong-co');
          return;
        }
        const sheet = await doc.getPage(page);
        const base = sheet.getViewport({ scale: 1 });
        const viewport = sheet.getViewport({ scale: TARGET_WIDTH / Math.max(base.width, 1) });
        const target = canvas.current;
        const context = target?.getContext('2d');
        if (cancelled || !target || !context) return;
        target.width = Math.round(viewport.width);
        target.height = Math.round(viewport.height);
        await sheet.render({ canvasContext: context, viewport }).promise;
        if (!cancelled) setState('xong');
      } catch {
        if (!cancelled) setState('loi');
      }
    })();
    return () => {
      cancelled = true;
      close?.();
    };
  }, [path, page]);
  return (
    <>
      <canvas ref={canvas} className="ui-ban-ve-nen" role="img" aria-label={label} hidden={state !== 'xong'} />
      {state === 'dang' && <p className="ui-ban-ve-nen-chu">Đang mở hình bản vẽ…</p>}
      {state === 'loi' && <p className="ui-ban-ve-nen-chu">Không mở được hình bản vẽ. Các ô tô màu vẫn đúng vị trí trên trang.</p>}
      {state === 'khong-co' && <p className="ui-ban-ve-nen-chu">Phiên bản này không có trang {page}.</p>}
    </>
  );
}
