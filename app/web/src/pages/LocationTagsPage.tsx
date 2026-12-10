// docs/73 SX-4: tem QR vị trí. Quét mở ảnh, bản vẽ, hồ sơ và lỗi đang mở của đúng vị trí.
// Máy quét công cụ không dùng được cho mã tem (nó viết hoa và chỉ nhận mã ngắn), nên quét camera nằm ở trang này.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Card, DataTable, EmptyState, Notice, PageHeader, QrCode, SelectInput, TextArea, TextInput } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { href } from '../router';
import { QrLookupBox } from './QrLabelPage';
import { LocationScanView, tokenFromScan, type LocationScan } from './location-scan';

interface TagHeader {
  id: string;
  ten: string;
  tenLoai: string;
  lyTrinh: string | null;
  tenHangMuc: string | null;
  dangDung: boolean;
  duongDan: string;
}

interface GanItem {
  loai: string;
  tenLoai: string;
  doiTuongId: string;
  ten: string;
  hienKhiQuet: boolean;
}

interface TagDetail extends LocationScan {
  id: string;
  maQr: string;
  duongDan: string;
  lyTrinhTu: string | null;
  lyTrinhDen: string | null;
  hangMucId: string | null;
  gan?: GanItem[];
}

const LINK_OPTIONS = [
  ['ANH', 'Ảnh hiện trường'],
  ['ANH_360', 'Ảnh 360'],
  ['BAN_VE', 'Bản vẽ'],
  ['HO_SO', 'Hồ sơ'],
  ['LOI', 'Lỗi'],
] as const;

function CameraScan() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const stop = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setOn(false);
  };

  const start = async () => {
    setError(null);
    const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setError('Trình duyệt này chưa quét được bằng camera. Hãy dán mã tem.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setOn(true);
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      const detector = new Detector({ formats: ['qr_code'] });
      let stopped = false;
      const tick = async () => {
        if (stopped || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const token = codes.map((code) => tokenFromScan(code.rawValue)).find((value) => value);
          if (token) {
            stopped = true;
            stop();
            window.location.hash = href(`nhan-qr/${encodeURIComponent(token)}`);
            return;
          }
        } catch {
          // Khung hình chưa sẵn.
        }
        if (!stopped) window.setTimeout(() => { void tick(); }, 300);
      };
      void tick();
    } catch {
      stop();
      setError('Không mở được camera. Hãy dán mã tem.');
    }
  };

  return (
    <Card title="Quét bằng camera">
      {!on && <Button variant="phu" onClick={() => { void start(); }}>Bật camera</Button>}
      {on && <Button variant="phu" onClick={stop}>Dừng</Button>}
      {error && <p role="alert">{error}</p>}
      <video ref={videoRef} muted playsInline style={{ display: on ? 'block' : 'none', maxWidth: '100%' }} />
    </Card>
  );
}

export function LocationTagsPage({ projectId }: { projectId: string }) {
  const canDraw = usePermission('BAN_VE_SUA', projectId);
  const canOpen = usePermission('TON_TAI_MO', projectId);
  const canManage = canDraw || canOpen;
  const list = useLoad(() => api.get<TagHeader[]>(`/du-an/${projectId}/tem-vi-tri`), [projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useLoad(() => (selected ? api.get<TagDetail>(`/tem-vi-tri/${selected}`) : Promise.resolve(null)), [selected]);
  const [loai, setLoai] = useState('TRU');
  const [ten, setTen] = useState('');
  const [lyTrinhTu, setLyTrinhTu] = useState('');
  const [lyTrinhDen, setLyTrinhDen] = useState('');
  const [hangMucId, setHangMucId] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [linkKind, setLinkKind] = useState('BAN_VE');
  const [targetId, setTargetId] = useState('');
  const options = flattenWbs(wbs.data ?? []);

  return (
    <section>
      <PageHeader title="Tem vị trí" />
      <Notice passive>
        Tem chỉ chứa mã ngẫu nhiên. Quét mở ảnh, bản vẽ, hồ sơ và lỗi đang mở của đúng vị trí này. Quyền xem từng mục giống như khi mở trong phần mềm.
      </Notice>
      <QrLookupBox />
      <CameraScan />
      {canManage && (
        <Card title="Lập tem">
          <SelectInput label="Loại vị trí" value={loai} onChange={(e) => setLoai(e.target.value)}>
            <option value="TRU">Trụ</option>
            <option value="NHIP">Nhịp</option>
            <option value="LY_TRINH">Lý trình</option>
          </SelectInput>
          <TextInput label="Tên vị trí" value={ten} onChange={(e) => setTen(e.target.value)} required />
          <TextInput label="Lý trình từ" value={lyTrinhTu} onChange={(e) => setLyTrinhTu(e.target.value)} hint="Dạng Km1+250. Bắt buộc với tem lý trình." />
          <TextInput label="Lý trình đến" value={lyTrinhDen} onChange={(e) => setLyTrinhDen(e.target.value)} hint="Dạng Km1+250. Để trống nếu chỉ một mốc." />
          <SelectInput label="Hạng mục" value={hangMucId} onChange={(e) => setHangMucId(e.target.value)}>
            <option value="">Không gắn hạng mục</option>
            {options.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
          </SelectInput>
          <TextArea label="Ghi chú" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} rows={2} />
          <ActionButton
            action={() => api.post(`/du-an/${projectId}/tem-vi-tri`, {
              loai,
              ten,
              hangMucId: hangMucId || null,
              lyTrinhTu: lyTrinhTu.trim() || null,
              lyTrinhDen: lyTrinhDen.trim() || null,
              ghiChu: ghiChu.trim() || null,
            })}
            onDone={(result) => {
              const id = (result as { id?: string } | null)?.id;
              if (id) setSelected(id);
              setTen('');
              list.reload();
            }}
          >
            Lập tem
          </ActionButton>
        </Card>
      )}
      <Card title="Danh sách tem">
        <Status state={list}>
          {(rows) => (
            <DataTable
              caption="Tem vị trí"
              rows={rows}
              rowKey={(row) => row.id}
              empty={{ title: 'Chưa có tem vị trí', hint: 'Lập tem cho trụ, nhịp hoặc lý trình cần dán ngoài hiện trường.' }}
              columns={[
                { key: 'ten', header: 'Vị trí', wide: true, render: (row) => <Button variant="chu" onClick={() => setSelected(row.id)}>{row.ten}</Button> },
                { key: 'loai', header: 'Loại', render: (row) => row.tenLoai },
                { key: 'lyTrinh', header: 'Lý trình', render: (row) => row.lyTrinh ?? '—' },
                { key: 'hangMuc', header: 'Hạng mục', render: (row) => row.tenHangMuc ?? '—' },
                { key: 'dung', header: 'Dùng', render: (row) => (row.dangDung ? 'Đang dùng' : 'Ngừng') },
              ]}
            />
          )}
        </Status>
      </Card>
      {selected && (
      <Status state={detail}>
        {(row) => row && (
          <>
            <div className="ui-nhan-in">
              <QrCode value={row.duongDan} label={`Tem ${row.ten}`} size={160} />
              <p>{row.tenLoai}{row.lyTrinh ? ` · ${row.lyTrinh}` : ''}</p>
              <Button variant="phu" onClick={() => window.print()}>In tem</Button>
            </div>
            <LocationScanView row={row} />
            {canManage && (
              <Card title="Tem đã in">
                <ActionButton variant="phu" confirm="Đổi mã sẽ làm tem đã in không quét được nữa." action={() => api.post(`/tem-vi-tri/${row.id}/cap-lai`, {})} onDone={() => { detail.reload(); list.reload(); }}>
                  Đổi mã (thu hồi tem cũ)
                </ActionButton>
                <ActionButton variant="phu" action={() => api.put(`/tem-vi-tri/${row.id}`, { dangDung: !row.dangDung })} onDone={() => { detail.reload(); list.reload(); }}>
                  {row.dangDung === false ? 'Dùng lại' : 'Ngừng dùng'}
                </ActionButton>
              </Card>
            )}
            {canManage && (
              <Card title="Gắn mục">
                <SelectInput label="Loại mục" value={linkKind} onChange={(e) => setLinkKind(e.target.value)}>
                  {LINK_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </SelectInput>
                <TextInput label="Mã đối tượng" value={targetId} onChange={(e) => setTargetId(e.target.value)} hint="Mã bản vẽ, hồ sơ, lỗi, ảnh hiện trường hoặc ảnh 360." />
                <ActionButton
                  action={() => api.post(`/tem-vi-tri/${row.id}/gan`, { loai: linkKind, doiTuongId: targetId.trim() })}
                  onDone={() => { setTargetId(''); detail.reload(); }}
                >
                  Gắn
                </ActionButton>
                {(row.gan ?? []).length === 0 ? <EmptyState title="Chưa gắn mục nào" /> : (
                  <ul>
                    {(row.gan ?? []).map((item) => (
                      <li key={`${item.loai}-${item.doiTuongId}`}>
                        {item.tenLoai}: {item.ten}{item.hienKhiQuet ? '' : ' (không hiện khi quét)'}{' '}
                        <ActionButton variant="phu" small action={() => api.post(`/tem-vi-tri/${row.id}/go`, { loai: item.loai, doiTuongId: item.doiTuongId })} onDone={() => detail.reload()}>
                          Gỡ
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </>
        )}
      </Status>
      )}
    </section>
  );
}
