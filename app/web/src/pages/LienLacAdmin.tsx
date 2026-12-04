// M29-10 (docs/62 mục 6 số 6): Quản trị → Liên lạc. Khóa máy chủ gọi không nhập ở đây — chỉ biến môi trường.
import { useState } from 'react';
import { api } from '../api';
import { EXTERNAL_ROLE_CODES } from '../admin/model';
import { errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, FormActions, FormSection, Kpi, KpiRow, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { formatByteSize } from '../chat/model';
import { PROVIDER_LABELS, RETENTION_EMPTY, UNCONFIGURED_ADMIN, retentionLabel } from '../chat/call-model';
import { ROLE_LABELS } from '../layout/menu';

interface Retention {
  motMot: number | null;
  nhom: number | null;
  duAn: number | null;
  donVi: number | null;
  doiTuong: number | null;
}

interface LienLacSettings {
  batNhanTin: boolean;
  batGoi: boolean;
  thoiHanThuHoiGio: number;
  thoiHanLuu: Retention;
  nenAnh: { canhDai: number; chatLuong: number };
  anNoiDungDay: boolean;
  nhaCungCapGoi: string;
  diaChiMayChu: string | null;
  choPhepGhi: boolean;
  vanBanDongY: { so: string; ngay: string; nguoiKy: string } | null;
  nhomTuGom: { batNhomDuAn: boolean; batNhomPhong: boolean; vaiTroGom: string[] };
  thongBaoXuLy: string;
}

interface Stats {
  soCuocTroChuyen: number;
  soTin: number;
  dungLuongTep: number;
  soCuocGoi: number;
}

interface FormState {
  batNhanTin: boolean;
  batGoi: boolean;
  thoiHanThuHoiGio: string;
  thoiHanLuu: Record<keyof Retention, string>;
  canhDai: string;
  chatLuong: string;
  anNoiDungDay: boolean;
  nhaCungCapGoi: string;
  diaChiMayChu: string;
  choPhepGhi: boolean;
  so: string;
  ngay: string;
  nguoiKy: string;
  batNhomDuAn: boolean;
  batNhomPhong: boolean;
  vaiTroGom: string[];
  thongBaoXuLy: string;
}

const RETENTION_FIELDS: { key: keyof Retention; label: string }[] = [
  { key: 'motMot', label: 'Lưu tin 1–1 (ngày)' },
  { key: 'nhom', label: 'Lưu tin nhóm (ngày)' },
  { key: 'duAn', label: 'Lưu tin dự án (ngày)' },
  { key: 'donVi', label: 'Lưu tin đơn vị (ngày)' },
  { key: 'doiTuong', label: 'Lưu tin đối tượng (ngày)' },
];

const INTERNAL_ROLES = Object.entries(ROLE_LABELS).filter(([code]) => !EXTERNAL_ROLE_CODES.includes(code));

function dayText(value: number | null | undefined): string {
  return value == null ? '' : String(value);
}

function toForm(config: LienLacSettings): FormState {
  return {
    batNhanTin: config.batNhanTin,
    batGoi: config.batGoi,
    thoiHanThuHoiGio: String(config.thoiHanThuHoiGio),
    thoiHanLuu: {
      motMot: dayText(config.thoiHanLuu.motMot),
      nhom: dayText(config.thoiHanLuu.nhom),
      duAn: dayText(config.thoiHanLuu.duAn),
      donVi: dayText(config.thoiHanLuu.donVi),
      doiTuong: dayText(config.thoiHanLuu.doiTuong),
    },
    canhDai: String(config.nenAnh.canhDai),
    chatLuong: String(config.nenAnh.chatLuong),
    anNoiDungDay: config.anNoiDungDay,
    nhaCungCapGoi: config.nhaCungCapGoi,
    diaChiMayChu: config.diaChiMayChu ?? '',
    choPhepGhi: config.choPhepGhi,
    so: config.vanBanDongY?.so ?? '',
    ngay: config.vanBanDongY?.ngay ?? '',
    nguoiKy: config.vanBanDongY?.nguoiKy ?? '',
    batNhomDuAn: config.nhomTuGom.batNhomDuAn,
    batNhomPhong: config.nhomTuGom.batNhomPhong,
    vaiTroGom: [...config.nhomTuGom.vaiTroGom],
    thongBaoXuLy: config.thongBaoXuLy,
  };
}

function parseDays(raw: string): number | null | 'sai' {
  const text = raw.trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) return 'sai';
  const value = Number(text);
  if (value < 1 || value > 36_500) return 'sai';
  return value;
}

function parseIntIn(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (value < min || value > max) return null;
  return value;
}

export function LienLacAdmin() {
  const config = useLoad(() => api.get<LienLacSettings>('/lien-lac/cau-hinh'), []);
  const stats = useLoad(() => api.get<Stats>('/lien-lac/so-lieu'), []);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [connection, setConnection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = form ?? (config.data ? toForm(config.data) : null);

  const patch = (next: Partial<FormState>) => {
    setSaved(null);
    setForm((current) => ({ ...(current ?? (config.data ? toForm(config.data) : draft!)), ...next }));
  };

  const save = async () => {
    if (!draft) return;
    const recall = parseIntIn(draft.thoiHanThuHoiGio, 1, 720);
    const edge = parseIntIn(draft.canhDai, 100, 8000);
    const quality = parseIntIn(draft.chatLuong, 1, 100);
    const retention: Record<string, number | null> = {};
    for (const field of RETENTION_FIELDS) {
      const parsed = parseDays(draft.thoiHanLuu[field.key]);
      if (parsed === 'sai') {
        setError('Thời hạn lưu phải để trống hoặc là số ngày từ 1 đến 36500.');
        return;
      }
      retention[field.key] = parsed;
    }
    if (recall == null || edge == null || quality == null) {
      setError('Thời hạn thu hồi, cạnh ảnh và chất lượng ảnh chưa đúng.');
      return;
    }
    if (draft.nhaCungCapGoi === 'LIVEKIT_CLOUD' && (!draft.so.trim() || !draft.ngay.trim() || !draft.nguoiKy.trim())) {
      setError('Chọn máy chủ gọi bên ngoài cần văn bản đồng ý của công ty (số, ngày, người ký).');
      return;
    }
    if (!draft.thongBaoXuLy.trim()) {
      setError('Thông báo xử lý dữ liệu không được để trống.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const savedConfig = await api.put<LienLacSettings>('/lien-lac/cau-hinh', {
        batNhanTin: draft.batNhanTin,
        batGoi: draft.batGoi,
        thoiHanThuHoiGio: recall,
        thoiHanLuu: retention,
        nenAnh: { canhDai: edge, chatLuong: quality },
        anNoiDungDay: draft.anNoiDungDay,
        nhaCungCapGoi: draft.nhaCungCapGoi,
        diaChiMayChu: draft.diaChiMayChu.trim() ? draft.diaChiMayChu.trim() : null,
        choPhepGhi: draft.choPhepGhi,
        ...(draft.nhaCungCapGoi === 'LIVEKIT_CLOUD' ? { vanBanDongY: { so: draft.so.trim(), ngay: draft.ngay.trim(), nguoiKy: draft.nguoiKy.trim() } } : {}),
        nhomTuGom: { batNhomDuAn: draft.batNhomDuAn, batNhomPhong: draft.batNhomPhong, vaiTroGom: draft.vaiTroGom },
        thongBaoXuLy: draft.thongBaoXuLy.trim(),
      });
      setForm(toForm(savedConfig));
      setSaved('Đã lưu cấu hình liên lạc.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setChecking(true);
    setConnection(null);
    try {
      const body = await api.post<{ thongDiep?: string }>('/lien-lac/cau-hinh/kiem-tra-ket-noi');
      setConnection(body.thongDiep ?? '');
    } catch (e) {
      setConnection(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  const toggleRole = (code: string) => {
    if (!draft) return;
    const next = draft.vaiTroGom.includes(code) ? draft.vaiTroGom.filter((item) => item !== code) : [...draft.vaiTroGom, code];
    patch({ vaiTroGom: next });
  };

  return (
    <Status state={config}>
      {() => draft ? (
        <>
          <KpiRow>
            <Kpi label="Số cuộc trò chuyện" value={stats.data ? String(stats.data.soCuocTroChuyen) : '—'} />
            <Kpi label="Số tin" value={stats.data ? String(stats.data.soTin) : '—'} />
            <Kpi label="Dung lượng tệp" value={stats.data ? formatByteSize(stats.data.dungLuongTep) : '—'} />
            <Kpi label="Số cuộc gọi" value={stats.data ? String(stats.data.soCuocGoi) : '—'} />
          </KpiRow>
          {!draft.batGoi || draft.nhaCungCapGoi === 'TAT' ? <Notice tone="cho" passive>{UNCONFIGURED_ADMIN}</Notice> : null}
          {error ? <Notice tone="loi">{error}</Notice> : null}
          {saved ? <Notice tone="dat">{saved}</Notice> : null}
          <Card title="Liên lạc">
            <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
              <FormSection title="Bật tắt">
                <CheckInput checked={draft.batNhanTin} onChange={(event) => patch({ batNhanTin: event.target.checked })}>Bật nhắn tin</CheckInput>
                <CheckInput checked={draft.batGoi} onChange={(event) => patch({ batGoi: event.target.checked })}>Bật gọi</CheckInput>
                <CheckInput checked={draft.anNoiDungDay} onChange={(event) => patch({ anNoiDungDay: event.target.checked })}>Ẩn nội dung đẩy</CheckInput>
                <CheckInput checked={draft.choPhepGhi} onChange={(event) => patch({ choPhepGhi: event.target.checked })}>Cho phép ghi âm, ghi hình</CheckInput>
              </FormSection>
              <FormSection title="Thời hạn">
                <TextInput label="Thời hạn thu hồi (giờ)" inputMode="numeric" value={draft.thoiHanThuHoiGio} onChange={(event) => patch({ thoiHanThuHoiGio: event.target.value })} />
                {RETENTION_FIELDS.map((field) => (
                  <TextInput
                    key={field.key}
                    label={field.label}
                    inputMode="numeric"
                    value={draft.thoiHanLuu[field.key]}
                    hint={draft.thoiHanLuu[field.key].trim() === '' ? retentionLabel(null) : undefined}
                    onChange={(event) => patch({ thoiHanLuu: { ...draft.thoiHanLuu, [field.key]: event.target.value } })}
                  />
                ))}
                <p className="ui-chu-phu">Để trống nghĩa là giữ. Nhãn khi trống: {RETENTION_EMPTY}.</p>
              </FormSection>
              <FormSection title="Ảnh và nhóm tự gom">
                <TextInput label="Cạnh dài ảnh (px)" inputMode="numeric" value={draft.canhDai} onChange={(event) => patch({ canhDai: event.target.value })} />
                <TextInput label="Chất lượng ảnh (%)" inputMode="numeric" value={draft.chatLuong} onChange={(event) => patch({ chatLuong: event.target.value })} />
                <CheckInput checked={draft.batNhomDuAn} onChange={(event) => patch({ batNhomDuAn: event.target.checked })}>Tự gom nhóm dự án</CheckInput>
                <CheckInput checked={draft.batNhomPhong} onChange={(event) => patch({ batNhomPhong: event.target.checked })}>Tự gom nhóm phòng</CheckInput>
                {INTERNAL_ROLES.map(([code, label]) => (
                  <CheckInput key={code} checked={draft.vaiTroGom.includes(code)} onChange={() => toggleRole(code)}>{label}</CheckInput>
                ))}
              </FormSection>
              <FormSection title="Máy chủ gọi">
                <SelectInput label="Nhà cung cấp gọi" value={draft.nhaCungCapGoi} onChange={(event) => patch({ nhaCungCapGoi: event.target.value })}>
                  {Object.entries(PROVIDER_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </SelectInput>
                <TextInput label="Địa chỉ máy chủ" value={draft.diaChiMayChu} onChange={(event) => patch({ diaChiMayChu: event.target.value })} />
                {draft.nhaCungCapGoi === 'LIVEKIT_CLOUD' ? (
                  <>
                    <TextInput label="Số văn bản đồng ý" value={draft.so} onChange={(event) => patch({ so: event.target.value })} />
                    <TextInput label="Ngày văn bản đồng ý" type="date" value={draft.ngay} onChange={(event) => patch({ ngay: event.target.value })} />
                    <TextInput label="Người ký văn bản đồng ý" value={draft.nguoiKy} onChange={(event) => patch({ nguoiKy: event.target.value })} />
                  </>
                ) : null}
                <div className="ui-thanh">
                  <Button type="button" variant="phu" onClick={() => void check()} disabled={checking}>Kiểm tra kết nối</Button>
                  {connection != null ? <p role="status">{connection}</p> : null}
                </div>
              </FormSection>
              <FormSection title="Thông báo xử lý dữ liệu">
                <TextArea label="Nội dung thông báo" rows={5} value={draft.thongBaoXuLy} onChange={(event) => patch({ thongBaoXuLy: event.target.value })} />
              </FormSection>
              <FormActions>
                <Button type="button" onClick={() => void save()} disabled={busy}>Lưu cấu hình</Button>
              </FormActions>
            </form>
          </Card>
        </>
      ) : null}
    </Status>
  );
}
