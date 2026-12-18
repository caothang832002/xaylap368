// M26-3 (docs/58 mục C.2, C.5 số 2): khối "Khởi tạo dự án" trên trang chi tiết.
// Trạng thái do máy chủ tính từ dữ liệu thật. Người có quyền sửa dự án mới đánh dấu "không áp dụng", và phải ghi lý do.
// Lỗi tải thì ẩn khối, để trang chi tiết vẫn mở khi máy chủ chưa có đường dẫn này.
import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ActionButton, errorText, useLoad } from '../components/common';
import { Button, ButtonLink, Card, Collapsible, Dialog, SelectInput, StatusBadge, TextArea } from '../components/ui';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';

interface CatalogItem { ma: string; ten: string }
interface SetupStep {
  ma: string;
  ten: string;
  batBuoc: boolean;
  duongDan: string;
  trangThai: 'DAT' | 'CHUA' | 'KHONG_AP_DUNG';
  chiTiet: string;
  lyDo: string | null;
  nguoi: { id: string; hoTen: string } | null;
  luc: string | null;
  /** GY-0004b. Bản máy chủ cũ không có hai trường này: vẫn hiện nút. */
  lamDuoc?: boolean;
  vaiTroPhuTrach?: string[];
}
interface SetupView {
  xong: boolean;
  soDat: number;
  soBuoc: number;
  buoc: SetupStep[];
  an: { ma: string; ten: string; lyDo: string }[];
  danhMuc: { nhom: CatalogItem[]; linhVuc: CatalogItem[]; giaiDoan: CatalogItem[] };
  thongTin: { nhom: string | null; linhVuc: string | null; giaiDoan: string | null; tinh?: string | null };
  /** GD-14b: danh mục tỉnh, thành phố (cấu hình `danhMucTinh`). Bản máy chủ cũ không có. */
  danhMucTinh?: (CatalogItem & { dangDung: boolean })[];
  nguoiTheoDoi: { id: string; nguoiDungId: string; hoTen: string; tenDangNhap: string }[];
  nguoiNoiBo: { id: string; hoTen: string; tenDangNhap: string }[] | null;
  duocSua: boolean;
}

const STATUS_TEXT = { DAT: 'Đạt', CHUA: 'Chưa', KHONG_AP_DUNG: 'Không áp dụng' } as const;
const STATUS_TONE = { DAT: 'dat', CHUA: 'cho', KHONG_AP_DUNG: 'nhap' } as const;

function progressPercent(done: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.floor((done * 100) / total)}%`;
}

function labelOf(items: CatalogItem[], code: string | null): string {
  if (!code) return 'Chưa chọn';
  return items.find((item) => item.ma === code)?.ten ?? 'Chưa chọn';
}

function responsibleText(roles: string[] | undefined): string {
  return roles?.length ? roles.map((role) => ROLE_LABELS[role] ?? role).join(', ') : 'chưa có vai trò nào được giao';
}

export function ProjectSetupCard({ projectId }: { projectId: string }) {
  const state = useLoad(() => api.get<SetupView>(`/du-an/${projectId}/khoi-tao`).catch(() => null), [projectId]);
  if (!state.data) return null;
  return <SetupBlock projectId={projectId} data={state.data} onChange={state.reload} />;
}

function SetupBlock({ projectId, data, onChange }: { projectId: string; data: SetupView; onChange: () => void }) {
  const steps = (
    <>
      <p>
        {data.soDat}/{data.soBuoc} bước
        <span className="ui-tien-trinh" style={{ '--ty-le': progressPercent(data.soDat, data.soBuoc) } as CSSProperties}><span /></span>
      </p>
      <StepList projectId={projectId} data={data} onChange={onChange} />
      {data.an.length > 0 && <p className="ui-chu-phu">Có bước đang ẩn vì phân hệ chưa có.</p>}
    </>
  );
  return (
    <>
      {data.xong ? <Collapsible title="Đã khởi tạo xong">{steps}</Collapsible> : <Card title="Khởi tạo dự án">{steps}</Card>}
      <ExtraInfo projectId={projectId} data={data} onChange={onChange} />
    </>
  );
}

function StepList({ projectId, data, onChange }: { projectId: string; data: SetupView; onChange: () => void }) {
  const [waiving, setWaiving] = useState<SetupStep | null>(null);
  return (
    <>
      <ul className="ui-ds-gon">
        {data.buoc.map((step) => (
          <li key={step.ma}>
            <StatusBadge tone={STATUS_TONE[step.trangThai]}>{STATUS_TEXT[step.trangThai]}</StatusBadge>{' '}
            <strong>{step.ten}</strong>
            {!step.batBuoc && <span className="ui-chu-phu"> (không bắt buộc)</span>}
            <p className="ui-chu-phu">{step.chiTiet}</p>
            {step.lamDuoc === false ? (
              <p className="ui-chu-phu">Vai trò phụ trách: {responsibleText(step.vaiTroPhuTrach)}.</p>
            ) : (
              <ButtonLink href={href(step.duongDan)} variant="phu" small>Làm bước này</ButtonLink>
            )}
            {data.duocSua && step.trangThai === 'CHUA' && (
              <Button variant="chu" small onClick={() => setWaiving(step)}>Không áp dụng</Button>
            )}
            {step.trangThai === 'KHONG_AP_DUNG' && (
              <p className="ui-chu-phu">
                Lý do: {step.lyDo}. {step.nguoi?.hoTen ?? '—'}, {formatDate(step.luc)}.
                {data.duocSua && (
                  <>
                    {' '}
                    <ActionButton variant="chu" small action={() => api.delete(`/du-an/${projectId}/khoi-tao/khong-ap-dung/${step.ma}`)} onDone={onChange}>
                      Bỏ đánh dấu
                    </ActionButton>
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
      <WaiverDialog projectId={projectId} step={waiving} onClose={() => setWaiving(null)} onDone={() => { setWaiving(null); onChange(); }} />
    </>
  );
}

function WaiverDialog({ projectId, step, onClose, onDone }: { projectId: string; step: SetupStep | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setReason('');
    setError(null);
  }, [step?.ma]);
  return (
    <Dialog
      open={!!step}
      title="Không áp dụng"
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button
            disabled={busy}
            onClick={async () => {
              const lyDo = reason.trim();
              if (!lyDo || !step) {
                setError('Cần ghi lý do không áp dụng.');
                return;
              }
              setBusy(true);
              setError(null);
              try {
                await api.post(`/du-an/${projectId}/khoi-tao/khong-ap-dung`, { ma: step.ma, lyDo });
                onDone();
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Đánh dấu không áp dụng
          </Button>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
        </>
      }
    >
      <p>Bước: {step?.ten}. Đánh dấu này không xóa dữ liệu. Cần ghi lý do.</p>
      <TextArea label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} required />
    </Dialog>
  );
}

function ExtraInfo({ projectId, data, onChange }: { projectId: string; data: SetupView; onChange: () => void }) {
  const [nhom, setNhom] = useState(data.thongTin.nhom ?? '');
  const [linhVuc, setLinhVuc] = useState(data.thongTin.linhVuc ?? '');
  const [giaiDoan, setGiaiDoan] = useState(data.thongTin.giaiDoan ?? '');
  const [tinh, setTinh] = useState(data.thongTin.tinh ?? '');
  const [followers, setFollowers] = useState(data.nguoiTheoDoi.map((row) => row.nguoiDungId));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNhom(data.thongTin.nhom ?? '');
    setLinhVuc(data.thongTin.linhVuc ?? '');
    setGiaiDoan(data.thongTin.giaiDoan ?? '');
    setTinh(data.thongTin.tinh ?? '');
    setFollowers(data.nguoiTheoDoi.map((row) => row.nguoiDungId));
  }, [data]);
  const provinces = data.danhMucTinh;
  const options = (items: CatalogItem[], value: string) => (
    <>
      <option value="">Chưa chọn</option>
      {items.map((item) => <option key={item.ma} value={item.ma}>{item.ten}</option>)}
      {value && !items.some((item) => item.ma === value) && <option value={value}>Chưa chọn</option>}
    </>
  );
  return (
    <Card title="Thông tin thêm của dự án">
      {data.duocSua ? (
        <>
          <SelectInput label="Nhóm" value={nhom} onChange={(e) => setNhom(e.target.value)}>{options(data.danhMuc.nhom, nhom)}</SelectInput>
          <SelectInput label="Lĩnh vực" value={linhVuc} onChange={(e) => setLinhVuc(e.target.value)}>{options(data.danhMuc.linhVuc, linhVuc)}</SelectInput>
          <SelectInput label="Giai đoạn" value={giaiDoan} onChange={(e) => setGiaiDoan(e.target.value)}>{options(data.danhMuc.giaiDoan, giaiDoan)}</SelectInput>
          {provinces && (
            <SelectInput
              label="Tỉnh, thành phố"
              hint="Dùng cho thẻ Dự án theo tỉnh và bản đồ ở Tổng quan. Để trống thì tỉnh đọc từ ô Địa điểm."
              value={tinh}
              onChange={(e) => setTinh(e.target.value)}
            >
              {options(provinces.filter((item) => item.dangDung || item.ma === tinh), tinh)}
            </SelectInput>
          )}
          {data.nguoiNoiBo && (
            <SelectInput
              label="Người theo dõi"
              hint="Người theo dõi nhận nhắc tóm tắt, không được thêm quyền xem dự án."
              multiple
              value={followers}
              onChange={(e) => setFollowers([...e.target.selectedOptions].map((option) => option.value))}
            >
              {data.nguoiNoiBo.map((user) => <option key={user.id} value={user.id}>{user.hoTen} ({user.tenDangNhap})</option>)}
            </SelectInput>
          )}
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button
            onClick={async () => {
              setError(null);
              try {
                await api.patch(`/du-an/${projectId}`, {
                  nhom: nhom || null,
                  linhVuc: linhVuc || null,
                  giaiDoan: giaiDoan || null,
                  ...(provinces ? { tinh: tinh || null } : {}),
                });
                await api.put(`/du-an/${projectId}/nguoi-theo-doi`, { nguoiDungIds: followers });
                onChange();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            Lưu thông tin thêm
          </Button>
        </>
      ) : (
        <dl className="ui-thong-tin">
          <dt>Nhóm</dt><dd>{labelOf(data.danhMuc.nhom, data.thongTin.nhom)}</dd>
          <dt>Lĩnh vực</dt><dd>{labelOf(data.danhMuc.linhVuc, data.thongTin.linhVuc)}</dd>
          <dt>Giai đoạn</dt><dd>{labelOf(data.danhMuc.giaiDoan, data.thongTin.giaiDoan)}</dd>
          {provinces && (<><dt>Tỉnh, thành phố</dt><dd>{labelOf(provinces, data.thongTin.tinh ?? null)}</dd></>)}
          <dt>Người theo dõi</dt>
          <dd>{data.nguoiTheoDoi.length ? data.nguoiTheoDoi.map((row) => row.hoTen).join(', ') : 'Chưa chọn'}</dd>
        </dl>
      )}
      {!data.duocSua && <p className="ui-chu-phu">Người theo dõi nhận nhắc tóm tắt, không được thêm quyền xem dự án.</p>}
    </Card>
  );
}
