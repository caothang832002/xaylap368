// M24-6: ảnh camera cần mã đăng nhập nên không dùng thẻ img trỏ thẳng; tải bằng mã rồi tạo địa chỉ blob.
// Ảnh chỉ hiện trong trang này, không lưu vào máy ngoài bộ nhớ tạm của trình duyệt.
import { useEffect, useState } from 'react';
import { getToken } from '../api';

/** `variant`: 'ban-xem' lấy bản in dấu của ảnh hiện trường (M22-6b), mặc định lấy tệp gốc. */
export function AuthImage({ attachmentId, alt, className, variant }: { attachmentId: string; alt: string; className?: string; variant?: 'ban-xem' }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setUrl(null);
    setFailed(false);
    const token = getToken();
    fetch(`/api/tep/${attachmentId}${variant ? `/${variant}` : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (response) => {
        if (!response.ok) throw new Error('Không tải được ảnh.');
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        if (typeof URL.createObjectURL !== 'function') throw new Error('Trình duyệt không hiển thị được ảnh.');
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(created);
    };
  }, [attachmentId, variant]);
  if (failed) return <span className="ui-chu-phu ui-chu-nho">Không tải được ảnh.</span>;
  if (!url) return <span className="cam-khung-anh" role="img" aria-label={`Đang tải ảnh: ${alt}`} />;
  return <img src={url} alt={alt} className={className ?? 'cam-anh'} />;
}
