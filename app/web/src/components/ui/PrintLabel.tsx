// GY-0022, GY-0023: tem in dùng chung cho tem vị trí, máy, lô vật tư.
// - scanUrl: mã in ra là đường dẫn đầy đủ để camera điện thoại thường (và Zalo) mở được trang, không chỉ hiện dòng chữ.
// - PrintLabel: bản in nằm ngoài khung ứng dụng, chỉ hiện khi in, nên in ra đúng một trang có mã QR to; màn hình không đổi.
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { QrCode } from './QrCode';

export function scanUrl(duongDan: string, origin: string = typeof window === 'undefined' ? '' : window.location.origin): string {
  return `${origin}/#/${duongDan.replace(/^\/+/, '')}`;
}

export function PrintLabel({ duongDan, title, children }: { duongDan: string; title: string; children?: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="ui-tem-in" aria-hidden="true">
      <QrCode value={scanUrl(duongDan)} label={`Bản in ${title}`} size={320} />
      <h1>{title}</h1>
      {children}
    </div>,
    document.body,
  );
}
