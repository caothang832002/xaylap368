// VC-8 (docs/74): so sánh hai phiên bản mô hình IFC — biết bản thiết kế mới đổi gì: cấu kiện thêm, bớt, đổi (loại, tên, kích thước,
// vị trí, khối lượng, thuộc tính). Máy chủ tính, giao diện chỉ hiện. Không lưu kết quả.
import { useState } from 'react';
import { api, ApiError } from '../api';
import { Button, Card, DataTable, Notice, SelectInput, Skeleton, type Column } from '../components/ui';
import { versionText, type ModelVersionBrief } from './model';

export type ChangeKind = 'LOAI' | 'TEN' | 'KICH_THUOC' | 'VI_TRI' | 'KHOI_LUONG' | 'THUOC_TINH';
export interface ElementChange {
  loai: ChangeKind;
  muc: string | null;
  truoc: string | null;
  sau: string | null;
}
export interface DiffElement {
  globalId: string;
  expressIdTruoc: number | null;
  expressIdSau: number | null;
  loaiIfc: string;
  ten: string | null;
  thayDoi?: ElementChange[];
}
export interface ModelDiff {
  banTruoc: { id: string; ten: string; thuTu: number; nhan: string | null };
  banSau: { id: string; ten: string; thuTu: number; nhan: string | null };
  dungSaiMm: number;
  ghiChu: string;
  them: DiffElement[];
  bot: DiffElement[];
  doi: DiffElement[];
  tong: { them: number; bot: number; doi: number; khongDoi: number; truoc: number; sau: number };
  cat: boolean;
}

const CHANGE_LABELS: Record<ChangeKind, string> = {
  LOAI: 'Loại',
  TEN: 'Tên',
  KICH_THUOC: 'Kích thước',
  VI_TRI: 'Vị trí',
  KHOI_LUONG: 'Khối lượng',
  THUOC_TINH: 'Thuộc tính',
};

/** Một dòng thay đổi để đọc: "Khối lượng NetVolume: 10 m³ → 12 m³", "Vị trí: dời 500 mm". */
export function changeText(c: ElementChange): string {
  const head = `${CHANGE_LABELS[c.loai]}${c.muc && c.loai !== 'KICH_THUOC' && c.loai !== 'VI_TRI' ? ` ${c.muc}` : ''}`;
  if (c.loai === 'VI_TRI') return `${head}: ${c.sau ?? '—'}`;
  return `${head}: ${c.truoc ?? '(không có)'} → ${c.sau ?? '(không có)'}`;
}

const nameOf = (e: DiffElement) => e.ten ?? '(không tên)';
const baseColumns: Column<DiffElement>[] = [
  { key: 'loai', header: 'Loại IFC', render: (e) => e.loaiIfc },
  { key: 'ten', header: 'Tên cấu kiện', render: nameOf },
  { key: 'ma', header: 'Mã (GlobalId)', render: (e) => <code>{e.globalId}</code> },
];
const changedColumns: Column<DiffElement>[] = [
  ...baseColumns.slice(0, 2),
  {
    key: 'doi',
    header: 'Đổi gì',
    wide: true,
    render: (e) => (
      <ul className="ui-danh-sach-gon">
        {(e.thayDoi ?? []).map((c, i) => (
          <li key={i}>{changeText(c)}</li>
        ))}
      </ul>
    ),
  },
];

type Tab = 'doi' | 'them' | 'bot';

export function BimDiffSection({ model }: { model: { id: string; thuTu?: number; cacPhienBan?: ModelVersionBrief[] } }) {
  const others = (model.cacPhienBan ?? []).filter((v) => v.id !== model.id).sort((a, b) => b.thuTu - a.thuTu);
  const previous = others.find((v) => v.thuTu < (model.thuTu ?? 0)) ?? others[0];
  const [against, setAgainst] = useState(previous?.id ?? '');
  const [result, setResult] = useState<ModelDiff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('doi');
  if (!others.length) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.get<ModelDiff>(`/mo-hinh/${model.id}/so-sanh?voi=${encodeURIComponent(against)}`));
      setTab('doi');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không so sánh được hai phiên bản.');
    } finally {
      setBusy(false);
    }
  };

  const rows = result ? result[tab] : [];
  return (
    <Card title="So sánh phiên bản">
      <div className="ui-thanh">
        <SelectInput label="So với" value={against} onChange={(e) => setAgainst(e.target.value)}>
          {others.map((v) => (
            <option key={v.id} value={v.id}>
              {versionText(v)}
            </option>
          ))}
        </SelectInput>
        <Button variant="phu" disabled={busy || !against} onClick={() => void run()}>
          So sánh
        </Button>
      </div>
      {busy && <Skeleton quiet />}
      {error && <Notice tone="loi">{error}</Notice>}
      {result && (
        <>
          <p>
            {versionText({ thuTu: result.banTruoc.thuTu, kyHieu: result.banTruoc.nhan })} → {versionText({ thuTu: result.banSau.thuTu, kyHieu: result.banSau.nhan })}: thêm{' '}
            <strong>{result.tong.them}</strong>, bớt <strong>{result.tong.bot}</strong>, đổi <strong>{result.tong.doi}</strong>, giữ nguyên {result.tong.khongDoi} cấu kiện.
          </p>
          <p className="ui-chu-phu ui-chu-nho">
            {result.ghiChu} Lệch kích thước, vị trí dưới {result.dungSaiMm} mm coi như không đổi.
          </p>
          {result.cat && <Notice tone="cho">Mô hình nhiều cấu kiện: danh sách chỉ hiện 1.000 dòng đầu mỗi loại, số tổng vẫn đếm đủ.</Notice>}
          <div className="ui-thanh" role="group" aria-label="Xem theo loại thay đổi">
            <Button variant={tab === 'doi' ? 'chinh' : 'phu'} small onClick={() => setTab('doi')}>Đổi ({result.tong.doi})</Button>
            <Button variant={tab === 'them' ? 'chinh' : 'phu'} small onClick={() => setTab('them')}>Thêm ({result.tong.them})</Button>
            <Button variant={tab === 'bot' ? 'chinh' : 'phu'} small onClick={() => setTab('bot')}>Bớt ({result.tong.bot})</Button>
          </div>
          <DataTable
            caption={tab === 'doi' ? 'Cấu kiện đổi' : tab === 'them' ? 'Cấu kiện thêm' : 'Cấu kiện bớt'}
            columns={tab === 'doi' ? changedColumns : baseColumns}
            rows={rows}
            rowKey={(e) => e.globalId}
            empty={{ title: tab === 'doi' ? 'Không có cấu kiện nào đổi.' : tab === 'them' ? 'Không có cấu kiện thêm.' : 'Không có cấu kiện bớt.' }}
          />
        </>
      )}
    </Card>
  );
}
