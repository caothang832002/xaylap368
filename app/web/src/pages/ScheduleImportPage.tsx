// M12-4 (docs/48 mục 6.3, 4.1): NHẬP TIẾN ĐỘ TỪ TỆP — tải tệp (XML của Microsoft Project, .xer của Primavera, hoặc Excel theo mẫu) → ghép cột (Excel) →
// Tệp .mpp là định dạng nhị phân: máy chủ từ chối và yêu cầu lưu thành XML.
// xem trước (thêm, sửa, không còn trong tệp, lỗi chặn, cảnh báo, phần bị bỏ qua) → ghi. Giống luồng nhập BOQ đã có.
// - Luôn xem trước rồi mới ghi; còn lỗi chặn thì không ghi được (máy chủ cũng từ chối và không ghi dòng nào).
// - Việc không còn trong tệp mặc định được GIỮ và đánh dấu; chỉ xóa khi người dùng chủ động đánh dấu.
// - Gợi ý hạng mục và dòng BOQ chỉ để tham khảo, không tự gắn. Không dùng AI ở bước này.
import { useState } from 'react';
import { api, ApiError, downloadFile } from '../api';
import { ActionButton, errorText, Field, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, FormActions, Kpi, KpiRow, Notice, PageHeader, StatusBadge, Table, type Column } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import {
  ACTION_LABELS, ACTION_TONE, columnName, FILE_KIND_LABELS, IMPORT_FIELDS, importResultText, KIND_LABELS, predecessorText,
  type ImportField, type ImportPreview, type ImportRecord, type ImportResult, type ScheduleDetail,
} from '../schedule/model';

const PREVIEW_ROWS = 300;

function History({ scheduleId, version }: { scheduleId: string; version: number }) {
  const imports = useLoad(() => api.get<ImportRecord[]>(`/tien-do/${scheduleId}/lan-nhap`), [scheduleId, version]);
  const columns: Column<ImportRecord>[] = [
    { key: 'luc', header: 'Nhập lúc', render: (r) => formatDate(r.nhapLuc) },
    { key: 'tep', header: 'Tệp', wide: true, render: (r) => r.tep },
    { key: 'loai', header: 'Loại', render: (r) => FILE_KIND_LABELS[r.loai] },
    { key: 'them', header: 'Thêm', numeric: true, render: (r) => r.soThem },
    { key: 'sua', header: 'Sửa', numeric: true, render: (r) => r.soSua },
    { key: 'xoa', header: 'Xóa', numeric: true, render: (r) => r.soXoa },
    { key: 'giu', header: 'Giữ và đánh dấu', numeric: true, render: (r) => r.soGiuVaDanhDau },
    { key: 'nguoi', header: 'Người nhập', render: (r) => r.nguoiNhap ?? '—' },
    {
      key: 'tai',
      header: 'Tệp gốc',
      render: (r) =>
        r.tepId ? (
          <ActionButton variant="chu" small action={() => downloadFile(`/tep/${r.tepId}`, r.tep)}>
            Tải
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <Card title="Các lần nhập trước">
      <Status state={imports}>{(rows) => <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption="Các lần nhập tệp" empty={{ title: 'Chưa nhập tệp lần nào' }} />}</Status>
    </Card>
  );
}

export function ScheduleImport({ schedule }: { schedule: ScheduleDetail }) {
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState('');
  const [headerRow, setHeaderRow] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<ImportField, number>> | null>(null);
  const [removeMissing, setRemoveMissing] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const back = href(`du-an/${schedule.duAnId}/tien-do/${schedule.id}`);
  const locked = schedule.trangThai === 'LUU_TRU';

  function form() {
    const f = new FormData();
    if (file) f.append('tep', file);
    if (sheet) f.append('trangTinh', sheet);
    if (headerRow) f.append('dongTieuDe', headerRow);
    if (mapping) f.append('banGhep', JSON.stringify(mapping));
    f.append('xoaViecVang', removeMissing ? 'true' : 'false');
    return f;
  }

  function show(p: ImportPreview) {
    setPreview(p);
    if (p.loai === 'EXCEL') {
      setMapping(p.banGhep ?? null);
      setSheet(p.trangTinh ?? '');
      setHeaderRow(p.dongTieuDe ? String(p.dongTieuDe) : '');
    }
  }

  async function runPreview() {
    if (!file) return setError('Chưa chọn tệp tiến độ.');
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      show(await api.upload<ImportPreview>(`/tien-do/${schedule.id}/nhap-tep/doc-thu`, form()));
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
      setResult(await api.upload<ImportResult>(`/tien-do/${schedule.id}/nhap-tep/ghi`, form()));
      setPreview(null);
      setFile(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
      // Máy chủ trả kèm bản xem trước mới nhất khi tệp còn lỗi chặn.
      if (e instanceof ApiError && e.body && typeof e.body === 'object' && 'congViec' in e.body) show(e.body as ImportPreview);
    } finally {
      setBusy(false);
    }
  }

  const canImport = preview !== null && preview.loi.length === 0 && preview.soViecTrongTep > 0;

  return (
    <>
      <Breadcrumb items={[{ label: `Tiến độ: ${schedule.ten}`, href: back }, { label: 'Nhập tệp' }]} />
      <PageHeader title="Nhập tiến độ từ tệp">
        <p className="ui-chu-phu">
          Nhận tệp XML do Microsoft Project lưu (Lưu thành → định dạng XML), tệp .xer của Primavera, hoặc tệp Excel theo mẫu của phần mềm. Tệp .mpp là định dạng nhị phân, phần mềm không đọc — hãy lưu thành XML rồi nhập. Phần mềm đọc thử và cho xem trước; chưa bấm ghi thì chưa có gì thay đổi. Nhập lại
          vào bản đã có: công việc được khớp lại nên % thực tế, dòng khối lượng và baseline cũ vẫn nối đúng.
        </p>
      </PageHeader>

      {locked && <Notice passive tone="cho">Bản tiến độ đã lưu trữ nên không nhập tệp được.</Notice>}

      <Card
        title="Bước 1 — Chọn tệp"
        actions={
          <ActionButton variant="chu" small action={() => downloadFile('/tep-mau-tien-do', 'mau-nhap-tien-do.xlsx')}>
            Tải tệp mẫu Excel
          </ActionButton>
        }
      >
        <div className="ui-luoi-o">
          <Field label="Tệp tiến độ (.xml, .xer hoặc .xlsx)" hint="Tối đa 20 MB, 5.000 công việc. Tệp .mpp và .xls chưa đọc được.">
            <input
              type="file"
              accept=".xml,.xer,.mpp,.xlsx,text/xml,application/xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={locked}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
                setResult(null);
                setMapping(null);
                setSheet('');
                setHeaderRow('');
                setRemoveMissing(false);
              }}
            />
          </Field>
          <Button onClick={runPreview} disabled={busy || !file || locked}>
            {busy ? 'Đang đọc…' : preview ? 'Đọc thử lại' : 'Đọc thử'}
          </Button>
        </div>
      </Card>

      {error && <Notice tone="loi">{error}</Notice>}
      {result && (
        <Notice tone="dat">
          {importResultText(result)} <a href={back}>Mở bản tiến độ</a>
        </Notice>
      )}
      {result && result.canhBao.length + result.boQua.length > 0 && (
        <ul className="ui-canh-bao" aria-label="Lưu ý sau khi ghi">
          {[...result.canhBao, ...result.boQua].map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      {preview && (
        <>
          {preview.loai === 'EXCEL' && preview.tieuDeCot && (
            <Card title="Bước 2 — Ghép cột">
              <p>
                Trang tính:{' '}
                <select value={sheet} onChange={(e) => setSheet(e.target.value)} aria-label="Trang tính">
                  {(preview.cacTrangTinh ?? []).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>{' '}
                · Dòng tiêu đề:{' '}
                <input className="ui-o-ngan" inputMode="numeric" aria-label="Dòng tiêu đề" value={headerRow} onChange={(e) => setHeaderRow(e.target.value.replace(/\D/g, ''))} />
              </p>
              <div className="ui-luoi-o">
                {IMPORT_FIELDS.map(([key, text, required]) => (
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
                      {preview.tieuDeCot!.map((h, i) => (
                        <option key={i} value={i}>
                          Cột {columnName(i)}: {h ?? ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              <p className="ui-chu-phu ui-chu-nho">Đổi cách ghép cột, trang tính hoặc dòng tiêu đề xong thì bấm "Đọc thử lại".</p>
            </Card>
          )}

          <h2>{preview.loai === 'EXCEL' ? 'Bước 3' : 'Bước 2'} — Xem trước: {preview.tep} ({FILE_KIND_LABELS[preview.loai]})</h2>
          <KpiRow>
            <Kpi label="Công việc trong tệp" value={preview.soViecTrongTep} tone="tin" />
            <Kpi label="Thêm mới" value={preview.soThem} tone="dat" />
            <Kpi label="Sửa" value={preview.soSua} tone="cho" note={`${preview.soKhongDoi} việc không đổi`} />
            <Kpi label="Không còn trong tệp" value={preview.viecVang.length} tone={preview.viecVang.length ? 'cho' : 'nhap'} note={preview.viecVang.length ? (removeMissing ? 'sẽ xóa' : 'sẽ giữ và đánh dấu') : undefined} />
          </KpiRow>

          {preview.loi.length > 0 && (
            <Card title={`Lỗi chặn (${preview.loi.length}) — sửa tệp rồi đọc thử lại, chưa có gì được ghi`} tone="loi">
              <ul className="ui-canh-bao" aria-label="Lỗi chặn">
                {preview.loi.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </Card>
          )}
          {preview.canhBao.length > 0 && (
            <Card title={`Cảnh báo (${preview.canhBao.length}) — vẫn ghi được`} tone="cho">
              <ul className="ui-canh-bao" aria-label="Cảnh báo">
                {preview.canhBao.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Card>
          )}
          {preview.boQua.length > 0 && (
            <Card title="Phần của tệp bị bỏ qua">
              <ul className="ui-ds-gon" aria-label="Phần bị bỏ qua">
                {preview.boQua.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Card>
          )}
          {preview.baseline0.coTrongTep && (
            <Notice passive tone="tin">
              Tệp có baseline ({preview.baseline0.soDong} công việc). {preview.baseline0.seGhi ? 'Khi ghi, baseline này được lưu thành baseline NHÁP — vẫn phải có người có quyền (không phải người nhập) duyệt.' : 'Bản tiến độ đã có baseline nên baseline trong tệp bị bỏ qua, không ghi đè.'}
            </Notice>
          )}
          {preview.viecVang.length > 0 && (
            <Card title={`Công việc đang có nhưng không còn trong tệp (${preview.viecVang.length})`} tone="cho">
              <ul className="ui-ds-gon" aria-label="Công việc không còn trong tệp">
                {preview.viecVang.slice(0, 30).map((t) => (
                  <li key={t.id}>
                    {t.ma ? `${t.ma} ` : ''}
                    {t.ten}
                  </li>
                ))}
                {preview.viecVang.length > 30 && <li>… và {preview.viecVang.length - 30} công việc khác</li>}
              </ul>
              <CheckInput checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)}>
                Xóa các công việc này khi ghi (mặc định: giữ lại và đánh dấu "không còn trong tệp")
              </CheckInput>
            </Card>
          )}

          <Table aria-label="Công việc trong tệp">
            <thead>
              <tr>
                <th scope="col">Dòng</th>
                <th scope="col">Mã</th>
                <th scope="col">Công việc</th>
                <th scope="col">Loại</th>
                <th scope="col">Bắt đầu</th>
                <th scope="col">Kết thúc</th>
                <th scope="col">Việc trước</th>
                <th scope="col">Sẽ làm</th>
                <th scope="col">Gợi ý gắn (chỉ tham khảo)</th>
              </tr>
            </thead>
            <tbody>
              {preview.congViec.slice(0, PREVIEW_ROWS).map((t) => (
                <tr key={t.dong}>
                  <td>{t.dong}</td>
                  <td className="ui-khong-xuong-dong">{t.ma ?? ''}</td>
                  <td className="ui-cot-rong">{t.ten}</td>
                  <td className="ui-khong-xuong-dong">{KIND_LABELS[t.loai]}</td>
                  <td>{formatDate(t.batDau)}</td>
                  <td>{t.loai === 'MOC' ? '—' : formatDate(t.ketThuc)}</td>
                  <td className="ui-khong-xuong-dong">{predecessorText(t.viecTruoc)}</td>
                  <td>
                    <StatusBadge tone={ACTION_TONE[t.hanhDong]}>{ACTION_LABELS[t.hanhDong]}</StatusBadge>
                  </td>
                  <td>
                    {[t.goiY.hangMuc ? `Hạng mục ${t.goiY.hangMuc.ma} — ${t.goiY.hangMuc.ten}` : '', t.goiY.dongBoq ? `Dòng BOQ ${t.goiY.dongBoq.ma ?? ''} ${t.goiY.dongBoq.noiDung}` : ''].filter(Boolean).join('; ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          {preview.congViec.length > PREVIEW_ROWS && (
            <p className="ui-chu-phu">
              Đang hiện {PREVIEW_ROWS} dòng đầu trong {preview.congViec.length} công việc của tệp; khi ghi, toàn bộ tệp được ghi.
            </p>
          )}

          <FormActions>
            <ButtonLink variant="phu" href={back}>
              Thôi, không ghi
            </ButtonLink>
            <Button onClick={runImport} disabled={busy || !canImport || locked}>
              {busy ? 'Đang ghi…' : `Ghi ${preview.soViecTrongTep} công việc vào bản tiến độ`}
            </Button>
          </FormActions>
        </>
      )}

      <History scheduleId={schedule.id} version={version} />
    </>
  );
}

export function ScheduleImportPage({ id }: { id: string }) {
  const schedule = useLoad(() => api.get<ScheduleDetail>(`/tien-do/${id}`), [id]);
  return (
    <section>
      <Status state={schedule}>{(s) => <ScheduleImport schedule={s} />}</Status>
    </section>
  );
}
