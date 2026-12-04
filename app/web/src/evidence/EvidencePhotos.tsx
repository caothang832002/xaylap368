// M22-6b (docs/55 mục 4.5, 6.4): thành phần ảnh hiện trường dùng chung cho nhật ký, nghiệm thu, phiếu kho, tồn tại,
// báo hỏng máy. Hiện bản in dấu, biểu tượng nguồn ảnh, cảnh báo độ tin cậy (chỉ cảnh báo, không chặn — PL-16),
// ghi chú dấu thời gian, nút "Thông tin ảnh"; nút Xóa chỉ khi chứng từ còn nháp, "Không dùng" có lý do khi đã khóa.
import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImagePlus, Lock, Upload } from 'lucide-react';
import { api, downloadFile } from '../api';
import { AuthImage } from '../camera/AuthImage';
import { errorText, Status, useLoad } from '../components/common';
import { Button } from '../components/ui';
import { formatDate } from '../format';
import { CAPTURE_SOURCE_LABEL, isImage, uploadEvidence, type CaptureSource, type EvidenceAttachment } from './photo';

/** Giờ Việt Nam dd/MM/yyyy HH:mm. */
export function vnDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const t = new Date(value).getTime();
  if (!Number.isFinite(t)) return value;
  const local = new Date(t + 7 * 3600 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}

/** Máy cảm ứng (điện thoại, máy tính bảng): ảnh chọn có sẵn là ảnh thư viện; máy tính: tải tệp lên. */
function pickedSource(file: File): CaptureSource {
  if (!(file.type || '').startsWith('image/')) return 'TAI_LEN';
  const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return coarse ? 'THU_VIEN' : 'TAI_LEN';
}

export function SourceTag({ source }: { source: string | null | undefined }) {
  const code = source ?? 'TAI_LEN';
  const Icon = code === 'UNG_DUNG' ? Camera : code === 'THU_VIEN' ? ImagePlus : Upload;
  return (
    <span className={`ui-nhan ${code === 'UNG_DUNG' ? 'ui-nhan-dat' : 'ui-nhan-cho'}`} title="Nguồn ảnh">
      <Icon size={12} aria-hidden /> {CAPTURE_SOURCE_LABEL[code] ?? code}
    </span>
  );
}

/** Thông tin ảnh: giờ chụp, giờ nhận, lệch giờ, tọa độ và khoảng cách tới công trường, người chụp, mã băm, khóa. */
export function PhotoInfo({ row }: { row: EvidenceAttachment }) {
  const coords = row.latitude && row.longitude ? `${row.latitude}, ${row.longitude}` : 'Không có vị trí';
  const accuracy = row.locationAccuracyM !== null && row.locationAccuracyM !== undefined ? ` (sai số khoảng ${row.locationAccuracyM} m)` : '';
  const distance = row.khoangCachCongTruongM !== null && row.khoangCachCongTruongM !== undefined
    ? `cách tâm công trường ${row.khoangCachCongTruongM.toLocaleString('vi-VN')} m`
    : 'dự án chưa có tọa độ công trường — không kiểm vị trí';
  return (
    <dl className="ui-ds-thong-tin" aria-label={`Thông tin ảnh ${row.fileName}`}>
      <dt>Nguồn ảnh</dt>
      <dd>{CAPTURE_SOURCE_LABEL[row.captureSource ?? 'TAI_LEN'] ?? row.captureSource}</dd>
      <dt>Giờ chụp (giờ điện thoại)</dt>
      <dd>{vnDateTime(row.capturedAt)}</dd>
      <dt>Giờ máy chủ nhận</dt>
      <dd>{vnDateTime(row.receivedAt ?? row.createdAt)}{row.queuedOffline ? ' · chụp khi mất mạng, gửi sau' : ''}</dd>
      <dt>Lệch giờ điện thoại</dt>
      <dd>{row.clockSkewSeconds === null || row.clockSkewSeconds === undefined ? 'Không đo' : `${row.clockSkewSeconds} giây`}</dd>
      <dt>Tọa độ</dt>
      <dd>{coords}{accuracy}{row.latitude && row.longitude ? ` · ${distance}` : ''}</dd>
      <dt>Người chụp</dt>
      <dd>{row.nguoiChup ?? '—'}</dd>
      <dt>Mã băm SHA-256</dt>
      <dd className="ui-chu-nho" style={{ wordBreak: 'break-all' }}>{row.sha256}</dd>
      <dt>Trạng thái</dt>
      <dd>
        {row.evidenceLocked ? 'Đã khóa chứng cứ (chứng từ đã xác nhận, ký hoặc ghi sổ)' : 'Chưa khóa'}
        {row.unusedAt ? ` · Không dùng: ${row.unusedReason ?? ''}` : ''}
      </dd>
    </dl>
  );
}

function PhotoItem({ row, canEdit, onChanged }: { row: EvidenceAttachment; canEdit: boolean; onChanged: () => void }) {
  const [showInfo, setShowInfo] = useState(false);
  const [unusing, setUnusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const image = isImage(row);
  const warnings = row.canhBao ?? [];

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="anh-chung-cu" aria-label={`Ảnh ${row.fileName}`}>
      {image && (
        <div className={row.unusedAt ? 'anh-khong-dung' : undefined}>
          <AuthImage attachmentId={row.id} variant="ban-xem" alt={`Bản in dấu của ${row.fileName}`} className="anh-chung-cu-anh" />
        </div>
      )}
      <div className="ui-thanh">
        <Button variant="chu" small onClick={() => void downloadFile(`/tep/${row.id}`, row.fileName)}>
          {row.fileName}
        </Button>
        {image && <SourceTag source={row.captureSource} />}
        {row.evidenceLocked && (
          <span className="ui-nhan ui-nhan-nhap" title="Đã khóa chứng cứ">
            <Lock size={12} aria-hidden /> Đã khóa
          </span>
        )}
        {row.unusedAt && <span className="ui-nhan ui-nhan-nhap">Không dùng</span>}
        <span className="ui-chu-phu ui-chu-nho">{row.capturedAt ? `chụp ${vnDateTime(row.capturedAt)}` : row.createdAt ? formatDate(row.createdAt) : ''}</span>
      </div>
      {row.unusedAt && <p className="ui-chu-phu ui-chu-nho">Lý do không dùng: {row.unusedReason}</p>}
      {warnings.length > 0 && (
        <ul className="ui-canh-bao-anh" aria-label={`Cảnh báo độ tin cậy của ${row.fileName}`}>
          {warnings.map((w) => (
            <li key={w.ma} className="ui-chu-nho" style={{ color: 'var(--cho)' }}>⚠ {w.noiDung}</li>
          ))}
        </ul>
      )}
      {row.ghiChuDauThoiGian && <p className="ui-chu-phu ui-chu-nho">{row.ghiChuDauThoiGian}</p>}
      <div className="ui-thanh">
        {image && (
          <Button variant="chu" small aria-expanded={showInfo} onClick={() => setShowInfo((v) => !v)}>
            {showInfo ? 'Ẩn thông tin ảnh' : 'Thông tin ảnh'}
          </Button>
        )}
        {canEdit && row.coTheXoa && (
          <Button
            variant="chu" small disabled={busy}
            onClick={() => {
              if (!window.confirm(`Xóa ảnh ${row.fileName}? Chỉ xóa được khi chứng từ còn nháp.`)) return;
              void run(() => api.delete(`/tep/${row.id}`));
            }}
          >
            Xóa
          </Button>
        )}
        {canEdit && !row.coTheXoa && !row.unusedAt && image && !unusing && (
          <Button variant="chu" small onClick={() => setUnusing(true)}>Không dùng</Button>
        )}
      </div>
      {unusing && (
        <div className="ui-thanh">
          <label>
            Lý do không dùng ảnh
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </label>
          <Button
            small variant="phu" disabled={busy}
            onClick={() => {
              if (reason.trim().length < 3) {
                setError('Cần ghi lý do (ít nhất 3 ký tự).');
                return;
              }
              void run(() => api.post(`/tep/${row.id}/khong-dung`, { lyDo: reason.trim() })).then(() => setUnusing(false));
            }}
          >
            Ghi không dùng
          </Button>
          <Button small variant="chu" onClick={() => { setUnusing(false); setError(null); }}>Thôi</Button>
        </div>
      )}
      {showInfo && <PhotoInfo row={row} />}
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
    </li>
  );
}

/** Nút "Chụp ảnh" (mở máy ảnh, nguồn UNG_DUNG) và "Chọn ảnh có sẵn" (thư viện hoặc tải lên). */
export function CaptureButtons({ onPicked, disabled, allowFiles = false, multiple = true }: {
  onPicked: (files: File[], source: CaptureSource | 'CHON') => void;
  disabled?: boolean;
  allowFiles?: boolean;
  multiple?: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const handle = (source: CaptureSource | 'CHON') => (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length) onPicked(files, source);
  };
  return (
    <div className="ui-thanh">
      <input ref={cameraRef} className="ui-an" type="file" aria-label="Chụp ảnh" accept="image/*" capture="environment" onChange={handle('UNG_DUNG')} />
      <input ref={pickRef} className="ui-an" type="file" aria-label="Chọn ảnh có sẵn" accept={allowFiles ? 'image/*,application/pdf' : 'image/*'} multiple={multiple} onChange={handle('CHON')} />
      <Button small icon={<Camera size={14} />} disabled={disabled} onClick={() => cameraRef.current?.click()}>Chụp ảnh</Button>
      <Button small variant="phu" icon={<ImagePlus size={14} />} disabled={disabled} onClick={() => pickRef.current?.click()}>
        {allowFiles ? 'Chọn ảnh, tệp có sẵn' : 'Chọn ảnh có sẵn'}
      </Button>
    </div>
  );
}

/** Đổi lựa chọn "CHON" thành nguồn ảnh theo từng tệp. */
export function resolveSource(file: File, source: CaptureSource | 'CHON'): CaptureSource {
  return source === 'CHON' ? pickedSource(file) : source;
}

/**
 * Ảnh hiện trường của một chứng từ: danh sách (bản in dấu, nguồn, cảnh báo, thông tin ảnh) và nút chụp/chọn gửi ngay.
 * Nhật ký dùng hàng đợi riêng khi mất mạng (DiaryEditPage) và dùng thành phần này ở trang chi tiết.
 */
export function EvidencePhotos({ title, doiTuong, doiTuongId, canAdd, canManage = canAdd, allowFiles = false, emptyText = 'Chưa có ảnh.', onChange }: {
  title: string;
  doiTuong: string;
  doiTuongId: string;
  canAdd: boolean;
  /** Được xóa (khi nháp) hoặc đánh dấu "không dùng" — mặc định như canAdd. */
  canManage?: boolean;
  allowFiles?: boolean;
  emptyText?: string;
  onChange?: () => void;
}) {
  const files = useLoad(() => api.get<EvidenceAttachment[]>(`/tep?doiTuong=${doiTuong}&doiTuongId=${doiTuongId}`), [doiTuong, doiTuongId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = () => {
    files.reload();
    onChange?.();
  };
  const send = async (picked: File[], source: CaptureSource | 'CHON') => {
    setBusy(true);
    setError(null);
    try {
      for (const file of picked) await uploadEvidence(file, resolveSource(file, source), { doiTuong, doiTuongId });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      changed();
    }
  };
  return (
    <div role="group" aria-label={title}>
      <strong>{title}</strong>
      <Status state={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="ui-chu-phu">{emptyText}</p>
          ) : (
            <ul className="ui-ds-gon anh-chung-cu-ds" aria-label={title}>
              {rows.map((row) => <PhotoItem key={row.id} row={row} canEdit={canManage} onChanged={changed} />)}
            </ul>
          )
        }
      </Status>
      {canAdd && <CaptureButtons disabled={busy} allowFiles={allowFiles} onPicked={(picked, source) => void send(picked, source)} />}
      {busy && <p className="ui-chu-phu ui-chu-nho" role="status">Đang tính mã băm và gửi ảnh…</p>}
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
    </div>
  );
}
