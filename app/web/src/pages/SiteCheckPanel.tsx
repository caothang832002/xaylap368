// docs/70: chấm vào / ra trên điện thoại. Vị trí lấy từ máy; ngoài bán kính do máy chủ gắn cờ, không chặn.
// CC-QR-1 (docs/76): chấm sau khi quét mã QR ở cổng (gửi kèm maCong) và ảnh khuôn mặt khi người chấm đã đồng ý (PL-86).
import { useState } from 'react';
import { api, fetchFileBlob } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, Notice, StatusBadge, TextArea, type Column } from '../components/ui';
import { currentPosition } from '../evidence/photo';
import { formatDate } from '../format';
import { fieldQueue, isNetworkError, newSyncKey, type FieldQueue } from '../offline/field-queue';
import { FaceConsentCard, prepareFacePhoto, useFaceStatus, type FaceStatus } from '../timesheet/face-photo';

export interface SiteCheckRow {
  id: string;
  nguoiDungId?: string;
  nguoiDung: string | null;
  loai: 'VAO' | 'RA';
  luc: string;
  khoangCachM: number | null;
  banKinhM: number | null;
  ngoaiPhamVi: boolean;
  chuaDoiChieu: boolean;
  canhBao: string | null;
  daGhiNhan: boolean;
  lyDoGhiNhan: string | null;
  quaCong?: string | null;
  coAnhMat?: boolean;
  anhMatDaXoa?: boolean;
}

export interface PositionReader {
  (): Promise<{ viDo: string; kinhDo: string; doChinhXacViTri: string | null } | null>;
}

type Loai = 'VAO' | 'RA';

/** Giờ:phút theo giờ Việt Nam (luc là chuỗi ISO giờ UTC). */
function vietnamTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
}

/**
 * Nút Chấm vào / Chấm ra dùng chung cho trang dự án và trang quét mã cổng.
 * Người đã đồng ý chụp ảnh: nút mở camera trước (ưu tiên camera trước), chụp xong mới lấy vị trí, gửi lượt chấm rồi gửi ảnh.
 */
export function PunchButtons({
  projectId,
  me,
  gateCode,
  face,
  onPunched,
  readPosition = currentPosition,
  queue = fieldQueue,
}: {
  projectId: string;
  me: (Me & { id?: string }) | null;
  gateCode?: string;
  face: FaceStatus | null;
  onPunched: () => void;
  readPosition?: PositionReader;
  queue?: FieldQueue;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const withPhoto = Boolean(face?.bat && face.daDongY);

  const punch = async (loai: Loai, photo: File | null) => {
    const position = await readPosition();
    if (!position) throw new Error('Không lấy được vị trí. Hãy bật định vị cho trình duyệt rồi thử lại. Không chấm khi không có tọa độ.');
    const ownerId = me?.id;
    const syncKey = newSyncKey();
    const luc = new Date().toISOString();
    const body = {
      loai,
      viDo: Number(position.viDo),
      kinhDo: Number(position.kinhDo),
      doChinhXacM: position.doChinhXacViTri ? Number(position.doChinhXacViTri) : null,
      luc,
      khoaDongBo: syncKey,
      ...(gateCode ? { maCong: gateCode } : {}),
    };
    const queueIt = () => {
      if (!ownerId) throw new Error('Mất mạng và chưa biết người đăng nhập nên chưa lưu lượt chấm trong máy được.');
      queue.enqueue({
        khoaDongBo: syncKey,
        loai: 'CHAM_CONG',
        nguoiLapId: ownerId,
        duAnId: projectId,
        duongDan: `/du-an/${projectId}/cham-cong-vi-tri`,
        tieuDe: `${loai === 'VAO' ? 'Chấm vào' : 'Chấm ra'} ${vietnamTime(luc)}${gateCode ? ' (quét mã cổng)' : ''}`,
        noiDung: body,
      });
      setNotice(`Đã lưu lượt chấm trong máy. Thanh đồng bộ sẽ gửi khi có mạng.${photo ? ' Ảnh khuôn mặt không lưu trong máy nên lượt này không kèm ảnh.' : ''}`);
    };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueIt();
      return;
    }
    let saved: { id: string };
    try {
      saved = await api.post<{ id: string }>(`/du-an/${projectId}/cham-cong-vi-tri`, body);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      queueIt();
      return;
    }
    let message = `${loai === 'VAO' ? 'Đã chấm vào' : 'Đã chấm ra'} lúc ${vietnamTime(luc)}${gateCode ? ' qua mã cổng' : ''}.`;
    if (photo) {
      try {
        const form = new FormData();
        form.append('tep', await prepareFacePhoto(photo), 'anh-mat.jpg');
        await api.upload(`/cham-cong-vi-tri/${saved.id}/anh-mat`, form);
        message += ' Đã gửi ảnh khuôn mặt.';
      } catch (err) {
        message += ` Lượt chấm đã ghi nhưng ảnh chưa gửi được: ${errorText(err)}`;
      }
    }
    setNotice(message);
    onPunched();
  };

  const run = async (loai: Loai, photo: File | null) => {
    setBusy(true);
    setError(null);
    try {
      await punch(loai, photo);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {notice && <Notice>{notice}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      <div className="ui-thanh">
        {(['VAO', 'RA'] as const).map((loai) =>
          withPhoto ? (
            <label key={loai} className={`ui-nut ${loai === 'VAO' ? 'ui-nut-chinh' : 'ui-nut-phu'}`} aria-disabled={busy}>
              {loai === 'VAO' ? 'Chụp ảnh và chấm vào' : 'Chụp ảnh và chấm ra'}
              <input
                type="file"
                accept="image/*"
                capture="user"
                hidden
                disabled={busy}
                aria-label={loai === 'VAO' ? 'Chụp ảnh khuôn mặt để chấm vào' : 'Chụp ảnh khuôn mặt để chấm ra'}
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  event.target.value = '';
                  if (file) void run(loai, file);
                }}
              />
            </label>
          ) : (
            <Button key={loai} variant={loai === 'VAO' ? 'chinh' : 'phu'} disabled={busy} onClick={() => void run(loai, null)}>
              {loai === 'VAO' ? 'Chấm vào' : 'Chấm ra'}
            </Button>
          ),
        )}
      </div>
      {withPhoto && <p className="ui-chu-phu">Không muốn chụp ảnh thì rút đồng ý ở mục Ảnh khuôn mặt bên dưới, vẫn chấm công bình thường.</p>}
    </div>
  );
}

export function SiteCheckPanel({ projectId, me, readPosition = currentPosition, queue = fieldQueue }: { projectId: string; me: (Me & { id?: string }) | null; readPosition?: PositionReader; queue?: FieldQueue }) {
  const canPunch = me ? canDo(me, 'CHAM_CONG_LAP', projectId) : false;
  const canOverride = me ? canDo(me, 'CHAM_CONG_DUYET', projectId) : false;
  const list = useLoad(() => api.get<SiteCheckRow[]>(`/du-an/${projectId}/cham-cong-vi-tri`), [projectId]);
  const face = useFaceStatus(canPunch);
  const [onlyOutside, setOnlyOutside] = useState(false);
  const rows = (list.data ?? []).filter((row) => !onlyOutside || row.ngoaiPhamVi);
  const columns: Column<SiteCheckRow>[] = [
    { key: 'luc', header: 'Lúc', render: (row) => formatDate(row.luc) },
    { key: 'nguoi', header: 'Người', render: (row) => row.nguoiDung ?? '—' },
    { key: 'loai', header: 'Loại', render: (row) => (row.loai === 'VAO' ? 'Vào' : 'Ra') },
    { key: 'cach-cham', header: 'Cách chấm', render: (row) => (row.quaCong ? `Quét mã ${row.quaCong}` : 'Bấm trên trang') },
    { key: 'cach', header: 'Cách công trường', render: (row) => (row.khoangCachM === null ? 'Chưa đối chiếu' : `${row.khoangCachM.toLocaleString('vi-VN')} m`) },
    {
      key: 'co',
      header: 'Vị trí',
      render: (row) => (row.ngoaiPhamVi ? <StatusBadge tone="cho">Ngoài bán kính</StatusBadge> : row.chuaDoiChieu ? <StatusBadge tone="nhap">Chưa đối chiếu</StatusBadge> : <StatusBadge tone="dat">Trong bán kính</StatusBadge>),
    },
    {
      key: 'anh',
      header: 'Ảnh',
      render: (row) =>
        row.coAnhMat && (canOverride || row.nguoiDungId === me?.id) ? <FacePhotoButton id={row.id} /> : row.anhMatDaXoa ? 'Đã xóa theo hạn' : '—',
    },
    {
      key: 'ghi',
      header: 'Ghi nhận',
      render: (row) =>
        row.daGhiNhan ? (
          row.lyDoGhiNhan ?? 'Đã ghi nhận'
        ) : row.ngoaiPhamVi && canOverride ? (
          <OverrideButton id={row.id} onDone={list.reload} />
        ) : (
          '—'
        ),
    },
  ];
  return (
    <>
      <Card title="Chấm vào / ra theo vị trí">
        <Notice passive>
          Bấm chấm trên điện thoại khi đang ở công trường, hoặc quét mã QR dán ở cổng. Nếu vị trí ngoài bán kính, phần mềm vẫn ghi và gắn cờ để chỉ huy xem — không chặn. Mất định vị thì không gửi lượt chấm. Mất mạng thì lượt chấm nằm trong máy và tự gửi khi có mạng — xem thanh đồng bộ.
        </Notice>
        {canPunch && <PunchButtons projectId={projectId} me={me} face={face.data ?? null} onPunched={list.reload} readPosition={readPosition} queue={queue} />}
        <label className="ui-chu-phu">
          <input type="checkbox" checked={onlyOutside} onChange={(event) => setOnlyOutside(event.target.checked)} /> Chỉ lượt ngoài bán kính
        </label>
        <Status state={list}>
          {() => (
            <DataTable
              caption="Lượt chấm vào ra"
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowTone={(row) => (row.ngoaiPhamVi && !row.daGhiNhan ? 'cho' : undefined)}
              empty={{ title: 'Chưa có lượt chấm theo vị trí.', hint: 'Bấm Chấm vào khi tới công trường.' }}
            />
          )}
        </Status>
      </Card>
      {canPunch && face.data?.bat && <FaceConsentCard status={face.data} onChanged={face.reload} />}
    </>
  );
}

/** Mở ảnh khuôn mặt của lượt chấm (máy chủ ghi nhật ký mỗi lần mở). */
function FacePhotoButton({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (url) {
    return (
      <span>
        <img src={url} alt="Ảnh khuôn mặt kèm lượt chấm" style={{ maxWidth: 140, maxHeight: 140, display: 'block', borderRadius: 6 }} />
        <Button small variant="chu" onClick={() => { URL.revokeObjectURL(url); setUrl(null); }}>Ẩn ảnh</Button>
      </span>
    );
  }
  return (
    <span>
      <Button
        small
        variant="phu"
        onClick={async () => {
          setError(null);
          try {
            const { blob } = await fetchFileBlob(`/cham-cong-vi-tri/${id}/anh-mat`);
            setUrl(URL.createObjectURL(blob));
          } catch (err) {
            setError(errorText(err));
          }
        }}
      >
        Xem ảnh
      </Button>
      {error && <span className="ui-chu-phu"> {error}</span>}
    </span>
  );
}

function OverrideButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <div>
      <TextArea label={`Lý do ghi nhận lượt ${id.slice(0, 8)}`} value={reason} onChange={(event) => setReason(event.target.value)} />
      <ActionButton small variant="phu" action={() => api.post(`/cham-cong-vi-tri/${id}/ghi-nhan`, { lyDo: reason })} onDone={onDone}>
        Ghi nhận ngoại lệ
      </ActionButton>
    </div>
  );
}
