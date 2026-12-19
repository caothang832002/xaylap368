// docs/73 SX-4: nội dung mở ra khi quét tem vị trí. Ảnh chỉ tải khi bấm Xem.
import { useEffect, useState } from 'react';
import { getToken } from '../api';
import { Button, Card, EmptyState } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';

export interface LocationPhoto {
  id: string;
  nguon: 'HIEN_TRUONG' | 'ANH_360' | string;
  ten: string;
  ngay: string;
  duongAnh: string;
}

export interface LocationScan {
  loai: 'VI_TRI';
  ten: string;
  tenLoai?: string;
  lyTrinh?: string | null;
  tenHangMuc?: string | null;
  ghiChu?: string | null;
  dangDung?: boolean;
  anh?: LocationPhoto[];
  banVe?: { id: string; soHieu: string; ten: string; duongDan: string }[];
  hoSo?: { id: string; ten: string; soHieu?: string | null; duongDan: string }[];
  nghiemThu?: { id: string; so: string; phienBan?: number; ngay: string; viTri?: string | null; tenTrangThai: string; tenKetLuan?: string | null; daThayThe?: boolean; duongDan: string }[];
  loiDangMo?: { id: string; so: string; tieuDe: string; viTri?: string; tenTrangThai: string; hanSua?: string; duongDan: string }[];
}

export function isLocationScan(row: { loai: string }): row is LocationScan {
  return row.loai === 'VI_TRI';
}

/** Lấy mã tem từ chuỗi QR (đường dẫn nhan-qr/… hoặc chính mã). Mã công cụ ngắn thì bỏ. */
export function tokenFromScan(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromPath = (path: string) => {
    const match = path.match(/(?:^|\/)nhan-qr\/([^/?#\s]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  };
  try {
    const url = new URL(text);
    const hash = url.hash.replace(/^#\/?/, '');
    return fromPath(hash || url.pathname.replace(/^\//, ''));
  } catch {
    const inline = fromPath(text);
    if (inline) return inline;
    return /^[A-Za-z0-9_-]{16,80}$/.test(text) ? text : null;
  }
}

function PhotoPeek({ ten, duongAnh }: { ten: string; duongAnh: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  return (
    <div>
      <span>{ten}</span>{' '}
      <Button
        variant="phu"
        small
        onClick={async () => {
          if (src) {
            setSrc(null);
            return;
          }
          setError(null);
          const path = duongAnh.startsWith('/') ? duongAnh : `/${duongAnh}`;
          const response = await fetch(`/api${path}`, { headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {} });
          if (!response.ok) {
            setError('Không tải được ảnh.');
            return;
          }
          setSrc(URL.createObjectURL(await response.blob()));
        }}
      >
        {src ? 'Ẩn' : 'Xem'}
      </Button>
      {error && <span role="alert"> {error}</span>}
      {src && <img src={src} alt={ten} />}
    </div>
  );
}

export function LocationScanView({ row }: { row: LocationScan }) {
  const place = [row.tenLoai, row.lyTrinh, row.tenHangMuc].filter(Boolean).join(' · ');
  const photos = row.anh ?? [];
  const drawings = row.banVe ?? [];
  const documents = row.hoSo ?? [];
  const acceptances = row.nghiemThu ?? [];
  const issues = row.loiDangMo ?? [];
  return (
    <>
      <Card title={row.ten}>
        {place && <p>{place}</p>}
        {row.ghiChu && <p>{row.ghiChu}</p>}
        {row.dangDung === false && <p>Tem đang ngừng dùng. Quét sẽ không mở.</p>}
      </Card>
      <Card title="Ảnh">
        {photos.length === 0 ? <EmptyState title="Chưa có ảnh" hint="Gắn ảnh hiện trường hoặc ảnh 360 của đúng vị trí này." /> : (
          <ul>{photos.map((photo) => <li key={photo.id}><PhotoPeek ten={photo.ten} duongAnh={photo.duongAnh} /> <span>{photo.ngay}</span></li>)}</ul>
        )}
      </Card>
      <Card title="Bản vẽ">
        {drawings.length === 0 ? <EmptyState title="Chưa có bản vẽ" /> : (
          <ul>{drawings.map((drawing) => <li key={drawing.id}><a href={href(drawing.duongDan)}>{drawing.soHieu} — {drawing.ten}</a></li>)}</ul>
        )}
      </Card>
      <Card title="Biên bản nghiệm thu">
        {acceptances.length === 0 ? <EmptyState title="Chưa có biên bản nghiệm thu" /> : (
          <ul>
            {acceptances.map((record) => (
              <li key={record.id}>
                <a href={href(record.duongDan)}>{record.so}{(record.phienBan ?? 1) > 1 ? ` (phiên bản ${record.phienBan})` : ''}</a>
                {' · '}{formatDate(record.ngay)}{' · '}{record.tenTrangThai}
                {record.tenKetLuan ? ` · ${record.tenKetLuan}` : ''}
                {record.viTri ? ` · ${record.viTri}` : ''}
                {record.daThayThe ? ' · đã có phiên bản mới thay thế' : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Hồ sơ">
        {documents.length === 0 ? <EmptyState title="Chưa có hồ sơ" /> : (
          <ul>{documents.map((document) => <li key={document.id}><a href={href(document.duongDan)}>{document.ten}{document.soHieu ? ` · ${document.soHieu}` : ''}</a></li>)}</ul>
        )}
      </Card>
      <Card title="Lỗi đang mở">
        {issues.length === 0 ? <EmptyState title="Không có lỗi đang mở" /> : (
          <ul>
            {issues.map((issue) => (
              <li key={issue.id}>
                <a href={href(issue.duongDan)}>{issue.so} — {issue.tieuDe}</a>
                {' · '}{issue.tenTrangThai}
                {issue.viTri ? ` · ${issue.viTri}` : ''}
                {issue.hanSua ? ` · hạn ${issue.hanSua}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
