// Màn hình 6.3: nhập BOQ từ Excel — tải tệp, máy chủ tự nhận dạng phần mềm và cột, người dùng sửa cách ghép
// cột, xem trước, báo lỗi theo dòng và dòng lệch thành tiền; xác nhận rồi mới nhận.
// GD-3 (docs/60 mục 3): các bước nằm trong thẻ; ô nhập, bảng, thông báo, nút của bộ thành phần chung.
import { useState } from 'react';
import { api, ApiError } from '../api';
import { Badge, errorText, Field, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, FormActions, Notice, PageHeader, Table } from '../components/ui';
import { formatMoney, formatQuantity, label } from '../format';
import { href } from '../router';

const FIELDS: [string, string, boolean][] = [
  ['code', 'Mã hiệu', false],
  ['description', 'Nội dung công việc', true],
  ['unit', 'Đơn vị', false],
  ['quantity', 'Khối lượng', true],
  ['unitPrice', 'Đơn giá', false],
  ['amount', 'Thành tiền (để đối chiếu)', false],
];

export interface Preview {
  tep: string;
  phanMem: { ma: string; ten: string; trangThaiMau: string };
  trangTinh: string;
  cacTrangTinh: string[];
  dongTieuDe: number;
  banGhep: Record<string, number>;
  tieuDeCot: (string | null)[];
  dong: {
    sourceRow: number;
    section: string | null;
    code: string | null;
    description: string;
    unit: string | null;
    quantity: string;
    unitPrice: string;
    amount: string;
    fileAmount: string | null;
    mismatch: boolean;
  }[];
  loi: { sourceRow: number; message: string }[];
  dongLech: number[];
  tongTinhLai: string;
  tongDongTep: string | null;
  tongCongTep: string | null;
  tongLech: boolean;
}

interface ContractLite {
  id: string;
  number: string;
  parts: { id: string; code: string; name: string }[];
  versions: { id: string; seq: number; kind: string; number: string | null; status: string }[];
}

function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function BoqImportPage({ id }: { id: string }) {
  const contract = useLoad(() => api.get<ContractLite>(`/hop-dong/${id}`), [id]);
  return (
    <section>
      <Status state={contract}>{(c) => <BoqImport contract={c} />}</Status>
    </section>
  );
}

export function BoqImport({ contract }: { contract: ContractLite }) {
  const drafts = contract.versions.filter((v) => v.status === 'NHAP');
  const [file, setFile] = useState<File | null>(null);
  const [versionId, setVersionId] = useState(drafts[0]?.id ?? '');
  const [partId, setPartId] = useState(contract.parts[0]?.id ?? '');
  const [sheet, setSheet] = useState('');
  const [headerRow, setHeaderRow] = useState('');
  const [mapping, setMapping] = useState<Record<string, number> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [acceptMismatch, setAcceptMismatch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function form(extra: Record<string, string> = {}) {
    const f = new FormData();
    if (file) f.append('tep', file);
    if (sheet) f.append('trangTinh', sheet);
    if (headerRow) f.append('dongTieuDe', headerRow);
    if (mapping) f.append('banGhep', JSON.stringify(mapping));
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  }

  async function runPreview() {
    if (!file) return setError('Chưa chọn tệp Excel.');
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const p = await api.upload<Preview>(`/hop-dong/${contract.id}/boq/doc-thu`, form());
      setPreview(p);
      // Bản xem trước mới: phải kiểm tra và xác nhận lại các dòng lệch.
      setAcceptMismatch(false);
      setMapping(p.banGhep);
      setSheet(p.trangTinh);
      setHeaderRow(String(p.dongTieuDe));
    } catch (e) {
      setPreview(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.upload<{ daNhan: number; tong: string; dongChuaGhepDongCha?: number }>(
        `/hop-dong/${contract.id}/boq/nhap`,
        form({ phienBanId: versionId, phanId: partId, chapNhanLech: acceptMismatch ? 'true' : 'false' }),
      );
      setResult(
        `Đã nhận ${res.daNhan} dòng, tổng ${formatMoney(res.tong)} đồng.` +
          (res.dongChuaGhepDongCha ? ` Còn ${res.dongChuaGhepDongCha} dòng chưa ghép được với dòng hợp đồng cha.` : ''),
      );
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.body && typeof e.body === 'object' && 'dong' in e.body) setPreview(e.body as Preview);
    } finally {
      setBusy(false);
    }
  }

  const mismatch = preview ? preview.dongLech.length > 0 || preview.tongLech : false;
  const canImport = preview && preview.loi.length === 0 && preview.dong.length > 0 && versionId && partId && (!mismatch || acceptMismatch);

  return (
    <>
      <Breadcrumb items={[{ label: `Hợp đồng ${contract.number}`, href: href(`hop-dong/${contract.id}/boq`) }, { label: 'Nhập BOQ từ Excel' }]} />
      <PageHeader title="Nhập BOQ từ Excel">
        <p className="ui-chu-phu">
          Nhận tệp .xlsx xuất từ các phần mềm dự toán (G8, Eta, Delta, F1, BNSC, GXD, Acitt, ADTPro, ESCON…). Không cần chọn phần mềm: máy chủ tự nhận dạng dòng tiêu
          đề và cột; bạn kiểm tra và sửa cách ghép cột trước khi nhận.
        </p>
      </PageHeader>

      {drafts.length === 0 && <Notice passive tone="cho">Hợp đồng không có phiên bản nháp. Hãy lập phụ lục để nhập BOQ mới (không sửa đè phiên bản đã hiệu lực).</Notice>}

      <Card title="Chọn tệp">
      <div className="ui-luoi-o">
        <Field label="Tệp Excel (.xlsx)">
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
              setMapping(null);
              setSheet('');
              setHeaderRow('');
            }}
          />
        </Field>
        <Field label="Nhập vào phiên bản (nháp)">
          <select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            {drafts.map((v) => (
              <option key={v.id} value={v.id}>
                {label(v.kind)} {v.number ?? v.seq}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Phần hợp đồng">
          <select value={partId} onChange={(e) => setPartId(e.target.value)}>
            {contract.parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Button onClick={runPreview} disabled={busy || !file}>
          {busy ? 'Đang đọc…' : preview ? 'Đọc thử lại với cách ghép mới' : 'Đọc thử'}
        </Button>
      </div>
      </Card>

      {error && <Notice tone="loi">{error}</Notice>}
      {result && <Notice tone="dat">{result}</Notice>}

      {preview && (
        <>
          <Card title="Nhận dạng">
          <p>
            Phần mềm: <strong>{preview.phanMem.ten}</strong>
            {preview.phanMem.trangThaiMau === 'CHUA_CO_TEP_MAU' && <span className="ui-chu-phu"> (dấu hiệu nhận dạng chưa đối chiếu tệp mẫu thật)</span>} · Trang tính:{' '}
            <select value={sheet} onChange={(e) => setSheet(e.target.value)} aria-label="Trang tính">
              {preview.cacTrangTinh.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>{' '}
            · Dòng tiêu đề:{' '}
            <input className="ui-o-ngan" inputMode="numeric" aria-label="Dòng tiêu đề" value={headerRow} onChange={(e) => setHeaderRow(e.target.value.replace(/\D/g, ''))} />
          </p>
          </Card>

          <Card title="Ghép cột">
          <div className="ui-luoi-o">
            {FIELDS.map(([key, text, required]) => (
              <Field key={key} label={`${text}${required ? ' *' : ''}`}>
                <select
                  aria-label={`Cột ${text}`}
                  value={mapping?.[key] ?? ''}
                  onChange={(e) => {
                    const next = { ...(mapping ?? {}) };
                    if (e.target.value === '') delete next[key];
                    else next[key] = Number(e.target.value);
                    setMapping(next);
                  }}
                >
                  <option value="">(không dùng)</option>
                  {preview.tieuDeCot.map((h, i) => (
                    <option key={i} value={i}>
                      Cột {columnName(i)}: {h ?? ''}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          </Card>

          <Card title="Đối chiếu" tone={mismatch ? 'cho' : undefined}>
          <ul className="ui-ds-gon">
            <li>
              Tổng tính lại: <strong>{formatMoney(preview.tongTinhLai)}</strong> đồng
            </li>
            {preview.tongDongTep !== null && <li>Tổng cột thành tiền trong tệp: {formatMoney(preview.tongDongTep)} đồng</li>}
            {preview.tongCongTep !== null && <li>Dòng "Tổng cộng" trong tệp: {formatMoney(preview.tongCongTep)} đồng</li>}
            <li>{preview.tongLech ? <Badge code="CANH_BAO" /> : <Badge code="DAT" />} {preview.tongLech ? 'Tổng lệch so với tệp gốc.' : 'Tổng khớp tệp gốc.'}</li>
            {preview.dongLech.length > 0 && <li>Dòng lệch thành tiền (số dòng Excel): {preview.dongLech.join(', ')}</li>}
          </ul>
          </Card>

          {preview.loi.length > 0 && (
            <Card title="Dòng lỗi (chưa nhận được)" tone="loi">
              <ul className="ui-canh-bao" aria-label="Dòng lỗi">
                {preview.loi.map((l) => (
                  <li key={l.sourceRow}>{l.message}</li>
                ))}
              </ul>
            </Card>
          )}

          <h2>Xem trước ({preview.dong.length} dòng)</h2>
          <Table>
              <thead>
                <tr>
                  <th>Dòng</th>
                  <th>Mã hiệu</th>
                  <th>Nội dung</th>
                  <th>Đơn vị</th>
                  <th className="num">Khối lượng</th>
                  <th className="num">Đơn giá</th>
                  <th className="num">Thành tiền tính lại</th>
                  <th className="num">Thành tiền trong tệp</th>
                </tr>
              </thead>
              <tbody>
                {preview.dong.map((l) => (
                  <tr key={l.sourceRow} className={l.mismatch ? 'ui-dong-loi' : undefined}>
                    <td>{l.sourceRow}</td>
                    <td>{l.code ?? ''}</td>
                    <td className="ui-cot-rong">{l.description}</td>
                    <td>{l.unit ?? ''}</td>
                    <td className="num">{formatQuantity(l.quantity)}</td>
                    <td className="num">{formatMoney(l.unitPrice)}</td>
                    <td className="num">{formatMoney(l.amount)}</td>
                    <td className="num">{formatMoney(l.fileAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>

          {mismatch && (
            <CheckInput checked={acceptMismatch} onChange={(e) => setAcceptMismatch(e.target.checked)}>
              Tôi đã kiểm tra các dòng lệch và vẫn nhận (thành tiền lấy theo phần mềm tính lại)
            </CheckInput>
          )}
          <FormActions>
            <Button onClick={runImport} disabled={busy || !canImport}>
              Nhận {preview.dong.length} dòng vào phiên bản nháp
            </Button>
          </FormActions>
        </>
      )}
    </>
  );
}
