// M31-6 (docs/64 mục 3.3, 4.3, 6.1; kiểm thử M31 số 15; PL-78, PL-06 — CANH_BAO, CHUA-DOI-CHIEU): thẻ Thí nghiệm của trang Chất lượng.
// - Danh sách mẫu: số mẫu, loại, ngày lấy, các tuổi với ngày dự kiến và màu (chờ, sắp đến, quá hạn, có kết quả), trạng thái.
// - Lập mẫu khi lấy mẫu (xem trước các dòng kết quả theo tuổi — máy chủ sinh thật, ngày lịch).
// - Chi tiết mẫu: nhập kết quả (giá trị, yêu cầu thiết kế do người nhập, số phiếu), gợi ý của máy (máy chủ tính), kết luận (người có
//   CHAT_LUONG_KET_LUAN, bắt buộc tệp phiếu kết quả đính vào mẫu), đính chính có lý do (dòng cũ gạch); dòng "công thức đánh giá theo tiêu
//   chuẩn: chưa đối chiếu" (PL-78). Kết luận không đạt → nút "Mở NCR" nguồn THI_NGHIEM (không tự mở); gắn hồ sơ vật liệu → gợi ý trả hàng.
// Thí nghiệm cần mạng (kết quả đến từ phòng thí nghiệm, không lập ngoài hiện trường khi mất sóng).
import { useMemo, useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column,
} from '../components/ui';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { formatDate } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { vnToday } from '../safety/model';
import {
  AGE_STATE_LABELS, AGE_STATE_TONES, ageState, ageText, CONCLUSION_CHOICES, CONCLUSION_LABELS, decimalInput, FORMULA_NOTE_FALLBACK, previewAges, REQUIREMENT_CHOICES, requirementText,
  resultEntryBody, SUGGESTION_LABELS, TEST_STATUS_LABELS, type QualityTestView, type TestResultRow,
} from '../quality/field-model';
import { flattenTree, quantityText, type TestType } from '../quality/model';
import { loadCatalog, NcrOpenDialog, type QualityCatalog } from './QualityInspections';

type Can = (permission: string) => boolean;
const TEST_KINDS = new Set(['THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG']);
interface Partner { id: string; code?: string; name?: string }
interface FileRow { id: string; fileName: string }

const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export function TestsTab({ projectId, can, meId, itemId }: { projectId: string; can: Can; meId: string | undefined; itemId: string | null }) {
  const types = useLoad(async () => (await optional(api.get<TestType[]>('/chat-luong/loai-thi-nghiem'))) ?? [], []);
  if (itemId) return <TestDetail projectId={projectId} id={itemId} can={can} meId={meId} types={types.data ?? []} />;
  return <TestList projectId={projectId} can={can} types={types.data ?? []} />;
}

function AgeChips({ t, today }: { t: QualityTestView; today: string }) {
  return (
    <span className="ui-thanh">
      {t.ketQua.filter((r) => !r.daBiDinhChinh).map((r) => {
        const s = ageState(r, today);
        return <StatusBadge key={r.id} tone={AGE_STATE_TONES[s]}>{ageText(r)} · {formatDate(r.ngayDuKien)} · {AGE_STATE_LABELS[s]}</StatusBadge>;
      })}
    </span>
  );
}

function TestList({ projectId, can, types }: { projectId: string; can: Can; types: TestType[] }) {
  const list = useLoad(() => api.get<QualityTestView[]>(`/du-an/${projectId}/chat-luong/thi-nghiem`), [projectId]);
  const narrow = useNarrow();
  const [creating, setCreating] = useState(false);
  const today = vnToday();
  const typeName = (id: string) => types.find((t) => t.id === id)?.ten ?? 'Loại thí nghiệm';
  const detailHref = (id: string) => href(`du-an/${projectId}/chat-luong/thi-nghiem/${id}`);
  return (
    <>
      {can('CHAT_LUONG_LAP') && !creating && <div className="ui-thanh"><Button onClick={() => setCreating(true)}>Lập mẫu thí nghiệm</Button></div>}
      {creating && <TestCreate projectId={projectId} types={types} onClose={() => setCreating(false)} onDone={(id) => { window.location.hash = detailHref(id); }} />}
      <Status state={list}>
        {(rows) => {
          const columns: Column<QualityTestView>[] = [
            { key: 'so', header: 'Số mẫu', render: (t) => <a href={detailHref(t.id)}>{t.so}</a> },
            { key: 'loai', header: 'Loại', render: (t) => typeName(t.loaiThiNghiemId) },
            { key: 'soHieu', header: 'Số hiệu mẫu', render: (t) => t.soHieuMau },
            { key: 'ngay', header: 'Ngày lấy', render: (t) => formatDate(t.ngayLayMau) },
            { key: 'tuoi', header: 'Các tuổi', wide: true, render: (t) => <AgeChips t={t} today={today} /> },
            { key: 'trangThai', header: 'Trạng thái', render: (t) => <StatusBadge status={t.trangThai}>{TEST_STATUS_LABELS[t.trangThai] ?? t.trangThai}</StatusBadge> },
          ];
          if (!rows.length) return <EmptyState title="Chưa có mẫu thí nghiệm" hint={can('CHAT_LUONG_LAP') ? 'Lập mẫu khi lấy mẫu; hệ thống sinh dòng kết quả theo các tuổi của loại thí nghiệm.' : undefined} />;
          return narrow ? (
            <div className="ui-ds-the">
              {rows.map((t) => (
                <article key={t.id} className={['ui-the', t.ketQua.some((r) => ageState(r, today) === 'qua-han') ? 'ui-the-loi' : ''].filter(Boolean).join(' ')} aria-label={`Mẫu ${t.so}`}>
                  <p><a href={detailHref(t.id)}><strong>{t.so}</strong></a> · {typeName(t.loaiThiNghiemId)}</p>
                  <p className="ui-chu-nho">Mẫu {t.soHieuMau} · lấy {formatDate(t.ngayLayMau)} · {t.viTriLayMau}</p>
                  <p><AgeChips t={t} today={today} /></p>
                </article>
              ))}
            </div>
          ) : (
            <DataTable caption="Mẫu thí nghiệm" columns={columns} rows={rows} rowKey={(t) => t.id} rowTone={(t) => (t.ketQua.some((r) => ageState(r, today) === 'qua-han') ? 'loi' : undefined)} />
          );
        }}
      </Status>
    </>
  );
}

// ------------------------------------------------------------ Lập mẫu

function TestCreate({ projectId, types, onClose, onDone }: { projectId: string; types: TestType[]; onClose: () => void; onDone: (id: string) => void }) {
  const extra = useLoad(async () => {
    const [catalog, labs] = await Promise.all([loadCatalog(projectId), optional(api.get<Partner[]>('/doi-tac?vaiTro=PHONG_THI_NGHIEM'))]);
    return { catalog, labs: labs ?? [] };
  }, [projectId]);
  const active = types.filter((t) => t.dangDung);
  const [f, setF] = useState({
    loaiThiNghiemId: active[0]?.id ?? '', mucKeHoachId: '', hangMucId: '', soHieuMau: '', ngayLayMau: vnToday(), viTriLayMau: '', lyTrinh: '', khoiLuong: '', donVi: '',
    phong: 'HIEN_TRUONG', nguoiLayMau: '', tvgsChungKien: false, tenTvgs: '', ghiChu: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const type = active.find((t) => t.id === f.loaiThiNghiemId);
  const preview = previewAges(f.ngayLayMau, type?.cacTuoi ?? []);
  const submit = async (cat: QualityCatalog) => {
    setBusy(true);
    setError(null);
    const item = cat.items.find((i) => i.id === f.mucKeHoachId);
    try {
      const r = await api.post<{ id: string }>(`/du-an/${projectId}/chat-luong/thi-nghiem`, {
        loaiThiNghiemId: f.loaiThiNghiemId, mucKeHoachId: f.mucKeHoachId || null, hangMucId: f.hangMucId || item?.hangMucId || null, soHieuMau: f.soHieuMau, ngayLayMau: f.ngayLayMau,
        viTriLayMau: f.viTriLayMau, lyTrinh: f.lyTrinh.trim() || null, khoiLuongDaiDien: decimalInput(f.khoiLuong), donViKhoiLuong: f.donVi.trim() || null,
        ...(f.phong === 'HIEN_TRUONG' ? { phongThiNghiemHienTruong: true, phongThiNghiemId: null } : f.phong ? { phongThiNghiemId: f.phong } : {}),
        nguoiLayMau: f.nguoiLayMau.trim() || null, tvgsChungKien: f.tvgsChungKien, tenTvgs: f.tvgsChungKien ? f.tenTvgs.trim() || null : null, ghiChu: f.ghiChu.trim() || null,
      });
      onDone(r.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Lập mẫu thí nghiệm" actions={<Button variant="phu" onClick={onClose}>Đóng</Button>}>
      <Status state={extra}>
        {({ catalog, labs }) => (
          <>
            {!active.length && <Notice tone="cho">Chưa có loại thí nghiệm đang dùng. Người có quyền lập ở Quản trị → Chất lượng.</Notice>}
            <div className="ui-luoi-o">
              <SelectInput label="Loại thí nghiệm" required value={f.loaiThiNghiemId} onChange={(e) => set({ loaiThiNghiemId: e.target.value })}>
                {active.map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>)}
              </SelectInput>
              <SelectInput label="Mục kế hoạch" value={f.mucKeHoachId} onChange={(e) => set({ mucKeHoachId: e.target.value })}>
                <option value="">— Không theo mục kế hoạch —</option>
                {catalog.items.filter((i) => TEST_KINDS.has(i.loai)).map((i) => <option key={i.id} value={i.id}>{i.noiDung}</option>)}
              </SelectInput>
              <SelectInput label="Hạng mục" value={f.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
                <option value="">— Theo mục kế hoạch / chưa gắn —</option>
                {flattenTree(catalog.nodes).map((l) => <option key={l.node.id} value={l.node.id}>{'· '.repeat(l.depth)}{l.node.ma} — {l.node.ten}</option>)}
              </SelectInput>
              <TextInput label="Số hiệu mẫu / tổ mẫu" required value={f.soHieuMau} onChange={(e) => set({ soHieuMau: e.target.value })} />
              <DateInput label="Ngày lấy mẫu" required value={f.ngayLayMau} onChange={(e) => set({ ngayLayMau: e.target.value })} />
              <TextInput label="Vị trí lấy mẫu" required value={f.viTriLayMau} onChange={(e) => set({ viTriLayMau: e.target.value })} />
              <TextInput label="Lý trình" value={f.lyTrinh} onChange={(e) => set({ lyTrinh: e.target.value })} />
              <TextInput label="Khối lượng đại diện" inputMode="decimal" value={f.khoiLuong} onChange={(e) => set({ khoiLuong: e.target.value })} />
              <TextInput label="Đơn vị khối lượng" value={f.donVi} onChange={(e) => set({ donVi: e.target.value })} />
              <SelectInput label="Phòng thí nghiệm" value={f.phong} onChange={(e) => set({ phong: e.target.value })}>
                <option value="HIEN_TRUONG">Phòng thí nghiệm hiện trường của 368</option>
                {labs.map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} — ` : ''}{p.name ?? 'Phòng thí nghiệm'}</option>)}
                <option value="">— Chưa chọn —</option>
              </SelectInput>
              <TextInput label="Người lấy mẫu" value={f.nguoiLayMau} onChange={(e) => set({ nguoiLayMau: e.target.value })} />
            </div>
            <CheckInput checked={f.tvgsChungKien} onChange={(e) => set({ tvgsChungKien: e.target.checked })}>Tư vấn giám sát chứng kiến</CheckInput>
            {f.tvgsChungKien && <TextInput label="Tên người chứng kiến" required value={f.tenTvgs} onChange={(e) => set({ tenTvgs: e.target.value })} />}
            <TextArea label="Ghi chú" value={f.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
            {type && (
              <p className="ui-chu-phu">
                Sẽ sinh {preview.length} dòng kết quả: {preview.map((p) => `${p.tuoiNgay === null ? 'một lần' : `${p.tuoiNgay} ngày`} (${formatDate(p.ngayDuKien)})`).join(', ')}. Ngày dự kiến = ngày lấy mẫu + tuổi, tính ngày lịch.
              </p>
            )}
            {error && <Notice tone="loi">{error}</Notice>}
            <Button disabled={busy || !f.loaiThiNghiemId} onClick={() => void submit(catalog)}>{busy ? 'Đang lập…' : 'Lập mẫu'}</Button>
          </>
        )}
      </Status>
    </Card>
  );
}

// ------------------------------------------------------------ Chi tiết mẫu

type ResultDialog = { kind: 'nhap' | 'ket-luan' | 'dinh-chinh'; row: TestResultRow } | { kind: 'huy' } | { kind: 'ncr' } | null;

function TestDetail({ projectId, id, can, meId, types }: { projectId: string; id: string; can: Can; meId: string | undefined; types: TestType[] }) {
  const state = useLoad(() => api.get<QualityTestView>(`/chat-luong/thi-nghiem/${id}`), [id]);
  const [dialog, setDialog] = useState<ResultDialog>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const today = vnToday();
  const changed = () => {
    setDialog(null);
    state.reload();
  };
  return (
    <Status state={state}>
      {(t) => {
        const type = types.find((x) => x.id === t.loaiThiNghiemId);
        const unit = type?.donViKetQua ? ` ${type.donViKetQua}` : '';
        const canEnter = can('CHAT_LUONG_LAP') && t.trangThai !== 'HUY';
        const columns: Column<TestResultRow>[] = [
          { key: 'tuoi', header: 'Tuổi', render: (r) => (r.daBiDinhChinh ? <s>{ageText(r)}</s> : ageText(r)) },
          { key: 'ngay', header: 'Ngày dự kiến', render: (r) => { const s = ageState(r, today); return <>{formatDate(r.ngayDuKien)} <StatusBadge tone={AGE_STATE_TONES[s]}>{AGE_STATE_LABELS[s]}</StatusBadge></>; } },
          { key: 'giaTri', header: 'Giá trị', numeric: true, render: (r) => { const v = r.giaTri ? `${quantityText(r.giaTri)}${unit}` : '—'; return r.daBiDinhChinh ? <s>{v}</s> : v; } },
          { key: 'yeuCau', header: 'Yêu cầu thiết kế', render: (r) => requirementText(r, quantityText) },
          { key: 'goiY', header: 'Gợi ý của máy', render: (r) => <StatusBadge tone={r.goiYCuaMay === 'DAT' ? 'dat' : r.goiYCuaMay === 'KHONG_DAT' ? 'loi' : 'nhap'}>{SUGGESTION_LABELS[r.goiYCuaMay] ?? r.goiYCuaMay}</StatusBadge> },
          {
            key: 'ketLuan', header: 'Kết luận',
            render: (r) => (
              <>
                {r.ketLuan ? <StatusBadge status={r.ketLuan}>{CONCLUSION_LABELS[r.ketLuan] ?? r.ketLuan}</StatusBadge> : '—'}
                {r.soPhieuKetQua && <div className="ui-chu-nho">Phiếu {r.soPhieuKetQua}</div>}
                {r.daBiDinhChinh && <div className="ui-chu-nho">Đã đính chính</div>}
                {r.thayChoId && r.lyDoDinhChinh && <div className="ui-chu-nho">Đính chính: {r.lyDoDinhChinh}</div>}
              </>
            ),
          },
          {
            key: 'thaoTac', header: 'Thao tác',
            render: (r) => (
              <span className="ui-thanh">
                {r.suaDuoc && canEnter && <Button small variant="phu" onClick={() => setDialog({ kind: 'nhap', row: r })}>Nhập kết quả</Button>}
                {r.suaDuoc && t.duocKetLuan && r.giaTri !== null && <Button small onClick={() => setDialog({ kind: 'ket-luan', row: r })}>Kết luận</Button>}
                {r.ketLuan && !r.daBiDinhChinh && t.duocKetLuan && t.trangThai !== 'HUY' && <Button small variant="phu" onClick={() => setDialog({ kind: 'dinh-chinh', row: r })}>Đính chính</Button>}
              </span>
            ),
          },
        ];
        return (
          <>
            <Breadcrumb items={[{ label: 'Thí nghiệm', href: href(`du-an/${projectId}/chat-luong/thi-nghiem`) }, { label: t.so }]} />
            <Card
              title={`Mẫu thí nghiệm ${t.so}`}
              actions={
                <>
                  <StatusBadge status={t.trangThai}>{TEST_STATUS_LABELS[t.trangThai] ?? t.trangThai}</StatusBadge>
                  {canEnter && t.trangThai === 'DA_LAY_MAU' && <ActionButton variant="phu" action={() => api.post(`/chat-luong/thi-nghiem/${t.id}/gui`)} onDone={changed}>Đã gửi mẫu</ActionButton>}
                  {canEnter && !t.ketQua.some((r) => r.ketLuan) && <Button variant="phu" onClick={() => setDialog({ kind: 'huy' })}>Hủy mẫu</Button>}
                  {t.goiYMoNcr && t.ncrDienSan && can('CHAT_LUONG_LAP') && meId && <Button onClick={() => setDialog({ kind: 'ncr' })}>Mở NCR</Button>}
                </>
              }
            >
              <p>{type ? `${type.ma} — ${type.ten}` : 'Loại thí nghiệm'} · Mẫu {t.soHieuMau} · Lấy ngày {formatDate(t.ngayLayMau)} tại {t.viTriLayMau}{t.lyTrinh ? ` (${t.lyTrinh})` : ''}</p>
              <p className="ui-chu-nho">
                Phòng thí nghiệm: {t.phongThiNghiemHienTruong ? 'hiện trường của 368' : t.phongThiNghiemId ? 'thuê ngoài' : 'chưa chọn'}
                {t.khoiLuongDaiDien ? ` · Khối lượng đại diện ${quantityText(t.khoiLuongDaiDien)}${t.donViKhoiLuong ? ` ${t.donViKhoiLuong}` : ''}` : ''}
                {t.nguoiLayMau ? ` · Người lấy mẫu ${t.nguoiLayMau}` : ''}
                {t.tvgsChungKien ? ` · Tư vấn giám sát chứng kiến: ${t.tenTvgs ?? ''}` : ''}
              </p>
              <Notice tone="tin" passive>{t.ghiChuCongThuc || FORMULA_NOTE_FALLBACK}</Notice>
              {t.lyDoHuy && <Notice tone="cho" title="Đã hủy:">{t.lyDoHuy}</Notice>}
              {t.goiYTraHang && <Notice tone="cho">Thí nghiệm vật liệu đầu vào không đạt: hồ sơ vật liệu đã nhận "không đạt"; cân nhắc lập phiếu trả lại nhà cung cấp ở Vật tư kho.</Notice>}
              {opened && <Notice tone="dat">Đã mở NCR {opened}.</Notice>}
              {t.ghiChu && <p className="ui-chu-phu">{t.ghiChu}</p>}
            </Card>
            <Card title="Kết quả theo tuổi">
              <DataTable caption="Kết quả thí nghiệm theo tuổi" columns={columns} rows={t.ketQua} rowKey={(r) => r.id} rowTone={(r) => (r.ketLuan === 'KHONG_DAT' && !r.daBiDinhChinh ? 'loi' : undefined)} />
            </Card>
            <EvidencePhotos title="Tệp phiếu kết quả của mẫu" doiTuong="QualityTest" doiTuongId={t.id} canAdd={can('CHAT_LUONG_LAP') || t.duocKetLuan} allowFiles emptyText="Chưa có tệp phiếu kết quả." />
            {(dialog?.kind === 'nhap' || dialog?.kind === 'dinh-chinh') && <EntryDialog row={dialog.row} correct={dialog.kind === 'dinh-chinh'} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'ket-luan' && <ConcludeDialog testId={t.id} row={dialog.row} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'huy' && <CancelDialog testId={t.id} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'ncr' && t.ncrDienSan && meId && (
              <NcrOpenDialog projectId={projectId} prefill={t.ncrDienSan} handlerId={meId} onClose={() => setDialog(null)} onDone={(so) => { setOpened(so); changed(); }} />
            )}
          </>
        );
      }}
    </Status>
  );
}

function EntryDialog({ row, correct, onClose, onDone }: { row: TestResultRow; correct: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    giaTri: row.giaTri ?? '', ngayCoKetQua: row.ngayCoKetQua ?? '', kieuSoSanh: row.kieuSoSanh ?? '', yeuCauToiThieu: row.yeuCauToiThieu ?? '', yeuCauToiDa: row.yeuCauToiDa ?? '',
    soPhieuKetQua: row.soPhieuKetQua ?? '', lyDo: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = resultEntryBody(f);
      if (correct) await api.post(`/chat-luong/thi-nghiem-ket-qua/${row.id}/dinh-chinh`, { ...body, lyDo: f.lyDo });
      else await api.put(`/chat-luong/thi-nghiem-ket-qua/${row.id}`, body);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const title = `${correct ? 'Đính chính' : 'Nhập'} kết quả — ${ageText(row)}`;
  return (
    <Dialog open title={title} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang lưu…' : 'Lưu'}</Button></>}>
      {correct && <p className="ui-chu-phu">Kết quả đã kết luận không sửa được: đính chính tạo dòng mới thay thế (chưa kết luận), dòng cũ giữ và gạch.</p>}
      <div className="ui-luoi-o">
        <TextInput label="Giá trị" inputMode="decimal" value={f.giaTri} onChange={(e) => set({ giaTri: e.target.value })} />
        <DateInput label="Ngày có kết quả" value={f.ngayCoKetQua} onChange={(e) => set({ ngayCoKetQua: e.target.value })} />
        <SelectInput label="Kiểu so sánh với yêu cầu thiết kế" value={f.kieuSoSanh} onChange={(e) => set({ kieuSoSanh: e.target.value })}>
          <option value="">— Không so —</option>
          {REQUIREMENT_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </SelectInput>
        {(f.kieuSoSanh === '>=' || f.kieuSoSanh === 'TRONG_KHOANG') && <TextInput label="Yêu cầu tối thiểu" inputMode="decimal" value={f.yeuCauToiThieu} onChange={(e) => set({ yeuCauToiThieu: e.target.value })} />}
        {(f.kieuSoSanh === '<=' || f.kieuSoSanh === 'TRONG_KHOANG') && <TextInput label="Yêu cầu tối đa" inputMode="decimal" value={f.yeuCauToiDa} onChange={(e) => set({ yeuCauToiDa: e.target.value })} />}
        <TextInput label="Số phiếu kết quả của phòng thí nghiệm" value={f.soPhieuKetQua} onChange={(e) => set({ soPhieuKetQua: e.target.value })} />
      </div>
      {correct && <TextArea label="Lý do đính chính" required value={f.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />}
      <p className="ui-chu-phu">Yêu cầu thiết kế do người nhập; máy chỉ so giá trị với yêu cầu này, không áp công thức đánh giá theo tiêu chuẩn (PL-78, chưa đối chiếu).</p>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function ConcludeDialog({ testId, row, onClose, onDone }: { testId: string; row: TestResultRow; onClose: () => void; onDone: () => void }) {
  const files = useLoad(() => api.get<FileRow[]>(`/tep?doiTuong=QualityTest&doiTuongId=${testId}`), [testId]);
  const [f, setF] = useState({ ketLuan: row.goiYCuaMay === 'KHONG_DAT' ? 'KHONG_DAT' : 'DAT', tepId: '', soPhieuKetQua: row.soPhieuKetQua ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const fileList = useMemo(() => files.data ?? [], [files.data]);
  const submit = async () => {
    if (!f.tepId) return setError('Kết luận phải chọn tệp phiếu kết quả của phòng thí nghiệm (đính tệp vào mẫu trước).');
    setBusy(true);
    setError(null);
    try {
      await api.post(`/chat-luong/thi-nghiem-ket-qua/${row.id}/ket-luan`, { ketLuan: f.ketLuan, tepId: f.tepId, soPhieuKetQua: f.soPhieuKetQua.trim() || null });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={`Kết luận kết quả — ${ageText(row)}`} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang ghi…' : 'Ghi kết luận'}</Button></>}>
      <p>Giá trị {row.giaTri ? quantityText(row.giaTri) : '—'} · yêu cầu {requirementText(row, quantityText)} · máy gợi ý <strong>{SUGGESTION_LABELS[row.goiYCuaMay] ?? row.goiYCuaMay}</strong>.</p>
      <div className="ui-luoi-o">
        <SelectInput label="Kết luận" value={f.ketLuan} onChange={(e) => set({ ketLuan: e.target.value })}>
          {CONCLUSION_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </SelectInput>
        <SelectInput label="Tệp phiếu kết quả" required value={f.tepId} onChange={(e) => set({ tepId: e.target.value })}>
          <option value="">— Chọn tệp đã đính vào mẫu —</option>
          {fileList.map((x) => <option key={x.id} value={x.id}>{x.fileName}</option>)}
        </SelectInput>
        <TextInput label="Số phiếu kết quả" value={f.soPhieuKetQua} onChange={(e) => set({ soPhieuKetQua: e.target.value })} />
      </div>
      <EvidencePhotos title="Đính tệp phiếu kết quả" doiTuong="QualityTest" doiTuongId={testId} canAdd allowFiles emptyText="Chưa có tệp." onChange={files.reload} />
      <p className="ui-chu-phu">Kết luận do người có thẩm quyền chọn; kết luận rồi không sửa được, sai thì đính chính. Không đạt thì gợi ý mở NCR (không tự mở).</p>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function CancelDialog({ testId, onClose, onDone }: { testId: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    try {
      await api.post(`/chat-luong/thi-nghiem/${testId}/huy`, { lyDo: reason });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Hủy mẫu thí nghiệm" onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button variant="nguy-hiem" onClick={() => void submit()}>Hủy mẫu</Button></>}>
      <TextArea label="Lý do hủy" required value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}
