// M30-12 (docs/63 mục 6.7, 6.9; PL-17, PL-45 — CHUA-DOI-CHIEU): hai khối nhỏ của Lịch.
// - CalendarFeedCard: trang cá nhân → "Lịch của tôi" (tạo đường dẫn, mã hiện MỘT lần, hướng dẫn Google/Outlook, thu hồi).
// - CalendarAdminTab: Quản trị → "Công việc và lịch" (cấu hình lich, cuocHop, khoiLuongViec; đường dẫn lịch đang hiệu lực, không hiện mã).
// Mã bí mật chỉ nằm trong bộ nhớ của hộp thoại, không lưu vào trình duyệt. Máy chủ vẫn là nơi quyết định quyền.
import { useState } from 'react';
import { api } from '../api';
import { formatDateTime } from '../admin/model';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormActions, Notice, SelectInput, TextInput, type Column } from '../components/ui';
import {
  FEED_GUIDES, FEED_MODE_LABELS, FEED_OFF_TEXT, FEED_SHARE_WARNING, feedFullUrl, lichConfigProblem,
  type AdminFeedRow, type FeedCreated, type FeedStatus, type LichConfigView,
} from '../work/calendar';

export function CalendarFeedCard() {
  const status = useLoad(() => api.get<FeedStatus>('/lich/duong-dan'), []);
  const [open, setOpen] = useState(false);
  return (
    <Card title="Lịch của tôi">
      <Status state={status}>
        {(data) => (
          <>
            {!data.batDongBo ? (
              <Notice tone="tin" passive>{FEED_OFF_TEXT}</Notice>
            ) : (
              <>
                <p>Đưa lịch họp và hạn việc của anh/chị sang Google Calendar hoặc Outlook để xem trên điện thoại và máy tính khác. Lịch ngoài chỉ để xem, không sửa ngược về phần mềm.</p>
                <Notice tone="cho" passive>{data.nhac}</Notice>
                {data.duongDan ? (
                  <dl className="ui-thong-tin">
                    <dt>Trạng thái</dt>
                    <dd>Đang có một đường dẫn lịch · {FEED_MODE_LABELS[data.duongDan.cheDo]}</dd>
                    <dt>Tạo lúc</dt>
                    <dd>{formatDateTime(data.duongDan.taoLuc)}</dd>
                    <dt>Lần đọc gần nhất</dt>
                    <dd>{data.duongDan.docGanNhat ? formatDateTime(data.duongDan.docGanNhat) : 'Chưa có'}</dd>
                    <dt>Số lần đọc</dt>
                    <dd>{data.duongDan.soLanDoc}</dd>
                  </dl>
                ) : (
                  <p className="ui-chu-phu">Anh/chị chưa có đường dẫn lịch.</p>
                )}
                <FormActions>
                  <Button onClick={() => setOpen(true)}>{data.duongDan ? 'Tạo lại đường dẫn' : 'Tạo đường dẫn lịch'}</Button>
                  {data.duongDan && (
                    <ActionButton variant="phu" confirm="Thu hồi đường dẫn lịch? Lịch đã thêm vào Google/Outlook sẽ không cập nhật nữa." action={() => api.post('/lich/duong-dan/thu-hoi', {})} onDone={status.reload}>
                      Thu hồi
                    </ActionButton>
                  )}
                </FormActions>
              </>
            )}
          </>
        )}
      </Status>
      {open && <CreateFeedDialog onClose={() => { setOpen(false); status.reload(); }} />}
    </Card>
  );
}

function CreateFeedDialog({ onClose }: { onClose: () => void }) {
  const [hop, setHop] = useState(true);
  const [hanViec, setHanViec] = useState(true);
  const [nghi, setNghi] = useState(true);
  const [cheDo, setCheDo] = useState<'DAY_DU' | 'CHI_BAN'>('DAY_DU');
  const [created, setCreated] = useState<FeedCreated | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = created ? feedFullUrl(created.duongDan, window.location.origin) : '';
  const create = async () => {
    setError(null);
    if (!hop && !hanViec && !nghi) {
      setError('Hãy chọn ít nhất một loại mục đưa ra lịch ngoài.');
      return;
    }
    setBusy(true);
    try {
      setCreated(await api.post<FeedCreated>('/lich/duong-dan', { hop, hanViec, nghi, cheDo }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <Dialog
      open
      title={created ? 'Đường dẫn lịch của anh/chị' : 'Tạo đường dẫn lịch'}
      onClose={onClose}
      footer={created ? <Button onClick={onClose}>Đã lưu, đóng</Button> : (
        <>
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={busy} onClick={create}>{busy ? 'Đang tạo…' : 'Tạo đường dẫn'}</Button>
        </>
      )}
    >
      <Notice tone="cho" passive>{FEED_SHARE_WARNING}</Notice>
      {created ? (
        <>
          <Notice tone="tin" passive>Đường dẫn này chỉ hiện một lần. Mất thì tạo lại (đường dẫn cũ bị thu hồi).</Notice>
          <code className="lich-ma" data-testid="duong-dan-lich">{url}</code>
          <FormActions>
            <Button variant="phu" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép'}</Button>
          </FormActions>
          <h4>Cách thêm vào lịch ngoài</h4>
          <ul>
            {FEED_GUIDES.map((guide) => (
              <li key={guide.ten}><strong>{guide.ten}:</strong> {guide.buoc}</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="ui-thanh" role="group" aria-label="Loại mục đưa ra lịch ngoài">
            <CheckInput checked={hop} onChange={(event) => setHop(event.target.checked)}>Cuộc họp</CheckInput>
            <CheckInput checked={hanViec} onChange={(event) => setHanViec(event.target.checked)}>Hạn việc</CheckInput>
            <CheckInput checked={nghi} onChange={(event) => setNghi(event.target.checked)}>Ngày nghỉ</CheckInput>
          </div>
          <SelectInput label="Mức chi tiết" value={cheDo} onChange={(event) => setCheDo(event.target.value === 'CHI_BAN' ? 'CHI_BAN' : 'DAY_DU')}>
            <option value="DAY_DU">{FEED_MODE_LABELS.DAY_DU}</option>
            <option value="CHI_BAN">{FEED_MODE_LABELS.CHI_BAN}</option>
          </SelectInput>
          <p className="ui-chu-phu">Mô tả việc, nội dung biên bản, số tiền và loại nghỉ không bao giờ được đưa ra lịch ngoài.</p>
        </>
      )}
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
    </Dialog>
  );
}

// ------------------------------------------------------------------ Quản trị

interface MeetingConfig {
  loai: { ma: string; ten: string }[];
  mocNhacPhut: number[];
  mocNhacNgayCoNguoiNgoai: number;
  luuVaoKho: boolean;
  cuaSoVaoHopPhut: number;
  ngayNhacChuaGhi: number;
}

interface WorkloadConfig {
  nguongTaiPhanVan: number | null;
  nguongSoViecMo: number | null;
  phutMacDinh: number | null;
  soTuanXem: number;
  soNgayNghiNhacChuyenGiao: number;
  phutLamMoiNgay: number;
}

export function CalendarAdminTab() {
  return (
    <>
      <LichConfigCard />
      <FeedListCard />
      <MeetingConfigCard />
      <WorkloadConfigCard />
    </>
  );
}

function LichConfigCard() {
  const state = useLoad(() => api.get<LichConfigView>('/lich/cau-hinh'), []);
  return (
    <Card title="Lịch và đồng bộ ra lịch ngoài">
      <Status state={state}>{(config) => <LichConfigForm initial={config} reload={state.reload} />}</Status>
    </Card>
  );
}

function LichConfigForm({ initial, reload }: { initial: LichConfigView; reload: () => void }) {
  const [config, setConfig] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const patch = (next: Partial<LichConfigView>) => {
    setSaved(false);
    setConfig({ ...config, ...next });
  };
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <Notice tone="cho" passive>{initial.nhac}</Notice>
      <CheckInput checked={config.dongBoRaNgoai} onChange={(event) => patch({ dongBoRaNgoai: event.target.checked })}>Cho phép mỗi người tạo đường dẫn lịch ra Google/Outlook</CheckInput>
      <CheckInput checked={config.thanhVienXemLichDonVi} onChange={(event) => patch({ thanhVienXemLichDonVi: event.target.checked })}>Mọi thành viên đơn vị xem được lịch đơn vị (chỉ ghi "Vắng")</CheckInput>
      <div className="ui-luoi-o">
        <TextInput label="Đưa vào lịch ngoài: số ngày trước hôm nay" type="number" min={0} max={366} value={String(config.ngayTruoc)} onChange={(event) => patch({ ngayTruoc: Number(event.target.value) })} />
        <TextInput label="Đưa vào lịch ngoài: số ngày sau hôm nay" type="number" min={1} max={731} value={String(config.ngaySau)} onChange={(event) => patch({ ngaySau: Number(event.target.value) })} />
      </div>
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
      {saved && <Notice tone="dat">Đã lưu cấu hình lịch.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => {
            setError(null);
            const problem = lichConfigProblem(config);
            if (problem) throw new Error(problem);
            await api.put('/lich/cau-hinh', { dongBoRaNgoai: config.dongBoRaNgoai, ngayTruoc: config.ngayTruoc, ngaySau: config.ngaySau, thanhVienXemLichDonVi: config.thanhVienXemLichDonVi });
          }}
          onDone={() => {
            setSaved(true);
            reload();
          }}
        >
          Lưu cấu hình lịch
        </ActionButton>
      </FormActions>
    </form>
  );
}

function FeedListCard() {
  const state = useLoad(() => api.get<AdminFeedRow[]>('/lich/duong-dan/tat-ca'), []);
  const columns: Column<AdminFeedRow>[] = [
    { key: 'ten', header: 'Người dùng', wide: true, render: (row) => row.hoTen || '—' },
    { key: 'tao', header: 'Tạo lúc', render: (row) => formatDateTime(row.taoLuc) },
    { key: 'doc', header: 'Lần đọc gần nhất', render: (row) => (row.docGanNhat ? formatDateTime(row.docGanNhat) : 'Chưa có') },
    { key: 'so', header: 'Số lần đọc', numeric: true, render: (row) => row.soLanDoc },
    { key: 'che', header: 'Mức chi tiết', render: (row) => FEED_MODE_LABELS[row.cheDo] },
    {
      key: 'thu',
      header: 'Thu hồi',
      render: (row) => (
        <ActionButton small variant="phu" confirm={`Thu hồi đường dẫn lịch của ${row.hoTen || 'người này'}? Việc này được ghi nhật ký.`} action={() => api.post(`/lich/duong-dan/${row.id}/thu-hoi`, {})} onDone={state.reload}>
          Thu hồi
        </ActionButton>
      ),
    },
  ];
  return (
    <Card title="Đường dẫn lịch đang hiệu lực">
      <p className="ui-chu-phu">Không hiện mã bí mật. Nhân viên nghỉ việc thì đường dẫn tự thu hồi.</p>
      <Status state={state}>
        {(rows) => <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} caption="Đường dẫn lịch đang hiệu lực" empty={{ title: 'Chưa có đường dẫn lịch nào.' }} />}
      </Status>
    </Card>
  );
}

function MeetingConfigCard() {
  const state = useLoad(() => api.get<MeetingConfig>('/cuoc-hop/cau-hinh'), []);
  return (
    <Card title="Cuộc họp">
      <Status state={state}>{(config) => <MeetingConfigForm initial={config} reload={state.reload} />}</Status>
    </Card>
  );
}

function parseMinutes(text: string): number[] | null {
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  const numbers = parts.map(Number);
  if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > 1440) || numbers.length > 20) return null;
  return [...new Set(numbers)].sort((a, b) => b - a);
}

function MeetingConfigForm({ initial, reload }: { initial: MeetingConfig; reload: () => void }) {
  const [minutes, setMinutes] = useState(initial.mocNhacPhut.join(', '));
  const [outsiderDays, setOutsiderDays] = useState(String(initial.mocNhacNgayCoNguoiNgoai));
  const [window_, setWindow] = useState(String(initial.cuaSoVaoHopPhut));
  const [unrecorded, setUnrecorded] = useState(String(initial.ngayNhacChuaGhi));
  const [store, setStore] = useState(initial.luuVaoKho);
  const [saved, setSaved] = useState(false);
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <div className="ui-luoi-o">
        <TextInput label="Nhắc trước giờ họp (phút, cách nhau dấu phẩy)" value={minutes} onChange={(event) => { setSaved(false); setMinutes(event.target.value); }} hint="Ví dụ 15, 60" />
        <TextInput label="Nhắc trước (ngày) khi có người ngoài dự" type="number" min={0} max={30} value={outsiderDays} onChange={(event) => { setSaved(false); setOutsiderDays(event.target.value); }} hint="0 = không nhắc theo ngày" />
        <TextInput label="Nút Vào họp hiện trước giờ (phút)" type="number" min={0} max={240} value={window_} onChange={(event) => { setSaved(false); setWindow(event.target.value); }} />
        <TextInput label='Nhắc ghi "Đã họp" sau (ngày làm việc)' type="number" min={0} max={30} value={unrecorded} onChange={(event) => { setSaved(false); setUnrecorded(event.target.value); }} />
      </div>
      <CheckInput checked={store} onChange={(event) => { setSaved(false); setStore(event.target.checked); }}>Lưu bản in biên bản vào kho hồ sơ khi phát hành</CheckInput>
      <p className="ui-chu-phu">Loại cuộc họp hiện có: {initial.loai.map((item) => item.ten).join(', ')}.</p>
      {saved && <Notice tone="dat">Đã lưu cấu hình cuộc họp.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => {
            const list = parseMinutes(minutes);
            if (!list) throw new Error('Mốc nhắc phải là các số phút nguyên từ 1 đến 1440, tối đa 20 mốc.');
            const ints: [string, string, number][] = [['Số ngày nhắc người ngoài', outsiderDays, 30], ['Cửa sổ Vào họp', window_, 240], ['Số ngày nhắc ghi đã họp', unrecorded, 30]];
            for (const [label, value, max] of ints) {
              const n = Number(value);
              if (value === '' || !Number.isInteger(n) || n < 0 || n > max) throw new Error(`${label} phải là số nguyên từ 0 đến ${max}.`);
            }
            await api.put('/cuoc-hop/cau-hinh', {
              loai: initial.loai,
              mocNhacPhut: list,
              mocNhacNgayCoNguoiNgoai: Number(outsiderDays),
              luuVaoKho: store,
              cuaSoVaoHopPhut: Number(window_),
              ngayNhacChuaGhi: Number(unrecorded),
            });
          }}
          onDone={() => {
            setSaved(true);
            reload();
          }}
        >
          Lưu cấu hình cuộc họp
        </ActionButton>
      </FormActions>
    </form>
  );
}

function WorkloadConfigCard() {
  const state = useLoad(() => api.get<WorkloadConfig>('/cau-hinh/khoi-luong-viec'), []);
  return (
    <Card title="Khối lượng việc">
      <Status state={state}>{(config) => <WorkloadConfigForm initial={config} reload={state.reload} />}</Status>
    </Card>
  );
}

function WorkloadConfigForm({ initial, reload }: { initial: WorkloadConfig; reload: () => void }) {
  const text = (value: number | null) => (value === null ? '' : String(value));
  const [form, setForm] = useState({
    nguongTaiPhanVan: text(initial.nguongTaiPhanVan),
    nguongSoViecMo: text(initial.nguongSoViecMo),
    phutMacDinh: text(initial.phutMacDinh),
    soTuanXem: String(initial.soTuanXem),
    soNgayNghiNhacChuyenGiao: String(initial.soNgayNghiNhacChuyenGiao),
    phutLamMoiNgay: String(initial.phutLamMoiNgay),
  });
  const [saved, setSaved] = useState(false);
  const set = (key: keyof typeof form, value: string) => {
    setSaved(false);
    setForm({ ...form, [key]: value });
  };
  const optional = (label: string, value: string, max: number): number | null => {
    if (value.trim() === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${label} phải là số nguyên từ 1 đến ${max}, hoặc để trống.`);
    return n;
  };
  const required = (label: string, value: string, min: number, max: number): number => {
    const n = Number(value);
    if (value.trim() === '' || !Number.isInteger(n) || n < min || n > max) throw new Error(`${label} phải là số nguyên từ ${min} đến ${max}.`);
    return n;
  };
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <Notice tone="tin" passive>Chỉ để điều phối việc, không dùng đánh giá nhân sự. Để trống ngưỡng thì không cảnh báo theo ngưỡng đó.</Notice>
      <div className="ui-luoi-o">
        <TextInput label="Ngưỡng quá tải theo giờ (phần vạn giờ làm; 10000 = 100%)" type="number" value={form.nguongTaiPhanVan} onChange={(event) => set('nguongTaiPhanVan', event.target.value)} />
        <TextInput label="Ngưỡng quá tải theo số việc mở" type="number" value={form.nguongSoViecMo} onChange={(event) => set('nguongSoViecMo', event.target.value)} />
        <TextInput label="Số phút tính cho việc chưa có giờ ước tính" type="number" value={form.phutMacDinh} onChange={(event) => set('phutMacDinh', event.target.value)} hint="Trống = chỉ đếm việc" />
        <TextInput label="Số tuần xem mặc định" type="number" min={1} max={12} value={form.soTuanXem} onChange={(event) => set('soTuanXem', event.target.value)} />
        <TextInput label="Nghỉ liên tiếp từ (ngày làm việc) thì nhắc chuyển giao" type="number" min={1} max={60} value={form.soNgayNghiNhacChuyenGiao} onChange={(event) => set('soNgayNghiNhacChuyenGiao', event.target.value)} />
        <TextInput label="Giờ làm một ngày (phút)" type="number" min={60} max={1440} value={form.phutLamMoiNgay} onChange={(event) => set('phutLamMoiNgay', event.target.value)} />
      </div>
      {saved && <Notice tone="dat">Đã lưu cấu hình khối lượng việc.</Notice>}
      <FormActions>
        <ActionButton
          action={() =>
            api.put('/cau-hinh/khoi-luong-viec', {
              nguongTaiPhanVan: optional('Ngưỡng quá tải theo giờ', form.nguongTaiPhanVan, 100_000),
              nguongSoViecMo: optional('Ngưỡng theo số việc mở', form.nguongSoViecMo, 10_000),
              phutMacDinh: optional('Số phút mặc định', form.phutMacDinh, 100_000),
              soTuanXem: required('Số tuần xem', form.soTuanXem, 1, 12),
              soNgayNghiNhacChuyenGiao: required('Số ngày nghỉ nhắc chuyển giao', form.soNgayNghiNhacChuyenGiao, 1, 60),
              phutLamMoiNgay: required('Giờ làm một ngày', form.phutLamMoiNgay, 60, 1440),
            })
          }
          onDone={() => {
            setSaved(true);
            reload();
          }}
        >
          Lưu cấu hình khối lượng việc
        </ActionButton>
      </FormActions>
    </form>
  );
}
