// M32-6 (docs/67 mục 6.7, 6.8; mục 3.3, 3.3.1, 4.3; mục 11 trả lời của 368 ngày 04/12/2026): hai thẻ của trang Quản trị.
// - "Cấu hình mẫu" (quyền CAU_HINH_MAU_NAP toàn công ty): danh sách mẫu có sẵn, dòng nguồn, chọn phần, Xem trước (bảng khác biệt theo phần:
//   tạo mới / đã có, bỏ qua / đang có giá trị khác — ô chọn ghi đè), Nạp, kết quả có liên kết tới bảng hạn mức nháp, lịch sử nạp.
//   Nạp xong là bản nháp: bảng hạn mức cần trình và duyệt (người khác người nạp) mới có hiệu lực — máy chủ bảo đảm, giao diện chỉ nhắc.
// - "Mã công trình" (CAU_HINH_MAU_NAP): mẫu (biểu thức), mô tả, ví dụ, bắt buộc hay chỉ cảnh báo; ô thử mã; danh sách dự án chưa theo quy ước.
// Không viết cứng quy ước hay số tiền nào: mọi giá trị đến từ tệp mẫu và cấu hình trên máy chủ. Giao diện theo docs/60, bộ thành phần components/ui.
import { useState } from 'react';
import { api } from '../api';
import {
  ACTION_LABELS, ACTION_TONES, conventionPayload, conventionProblem, groupByPart, projectCodeWarning, RESULT_LABELS, RESULT_TONES, summaryText, togglePart, valueText,
  type HistoryRow, type LoadView, type PlanItem, type PreviewView, type ProjectCodeAdminView, type ProjectCodeConvention, type ResultItem, type TemplateView,
} from '../admin/config-template-model';
import { formatDateTime } from '../admin/model';
import { ActionButton, Status, useLoad } from '../components/common';
import { ButtonLink, Card, CheckInput, DataTable, FormActions, Notice, StatusBadge, TextInput, type Column } from '../components/ui';
import { href } from '../router';

// ---------------------------------------------------------------- Cấu hình mẫu

export function ConfigTemplateTab() {
  const [version, setVersion] = useState(0);
  const templates = useLoad(() => api.get<TemplateView[]>('/cau-hinh-mau'), [version]);
  return (
    <>
      <Status state={templates}>
        {(list) =>
          list.length === 0 ? (
            <Notice tone="cho" passive>
              Chưa có bộ cấu hình mẫu nào trên máy chủ.
            </Notice>
          ) : (
            <>
              {list.map((t) => (
                <TemplateCard key={t.ma} template={t} onLoaded={() => setVersion((v) => v + 1)} />
              ))}
            </>
          )
        }
      </Status>
      <LoadHistory version={version} />
    </>
  );
}

const planColumns: Column<PlanItem>[] = [
  { key: 'ten', header: 'Mục', wide: true, render: (i) => i.ten },
  { key: 'ma', header: 'Mã', render: (i) => i.ma },
  { key: 'viec', header: 'Việc', render: (i) => <StatusBadge tone={ACTION_TONES[i.viec]}>{ACTION_LABELS[i.viec]}</StatusBadge> },
  {
    key: 'chiTiet',
    header: 'Chi tiết',
    wide: true,
    render: (i) => (
      <>
        {i.lyDo && <div>{i.lyDo}</div>}
        {(i.viec === 'CAN_GHI_DE' || i.viec === 'GHI_DE') && (
          <div className="ui-chu-phu ui-chu-nho">
            Đang có: {valueText(i.cu)} → Mẫu: {valueText(i.moi)}
          </div>
        )}
        {i.phan === 'HAN_MUC' && i.viec === 'TAO' && <div className="ui-chu-phu ui-chu-nho">{valueText(i.moi)}</div>}
      </>
    ),
  },
];

function TemplateCard({ template, onLoaded }: { template: TemplateView; onLoaded: () => void }) {
  const [parts, setParts] = useState<string[]>(() => template.phan.map((p) => p.ma));
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [result, setResult] = useState<LoadView | null>(null);
  // Đổi lựa chọn thì bỏ bản xem trước cũ: chỉ nạp sau khi đã xem trước đúng lựa chọn đang chọn.
  const change = (fn: () => void) => {
    fn();
    setPreview(null);
    setResult(null);
  };
  const body = () => {
    if (parts.length === 0) throw new Error('Chọn ít nhất một phần để nạp.');
    return { phan: parts, ghiDe: overwrite };
  };
  const needsOverwrite = preview?.viec.some((i) => i.viec === 'CAN_GHI_DE' || i.viec === 'GHI_DE') ?? false;
  return (
    <Card title={template.ten} aria-label={`Mẫu ${template.ten}`}>
      <p className="ui-chu-phu">
        Nguồn: {template.nguon} · Phiên bản mẫu {String(template.phienBan)}
      </p>
      {template.ghiChu && <p className="ui-chu-phu">{template.ghiChu}</p>}
      <Notice tone="cho" passive>
        {template.loiNhac}
      </Notice>
      {template.napLanCuoi && <p className="ui-chu-phu">Đã nạp lần cuối lúc {formatDateTime(template.napLanCuoi)}.</p>}
      <fieldset className="ui-thanh" aria-label="Chọn phần để nạp">
        {template.phan.map((p) => (
          <CheckInput key={p.ma} checked={parts.includes(p.ma)} onChange={() => change(() => setParts(togglePart(parts, p.ma, template.phan)))}>
            {p.ten}
          </CheckInput>
        ))}
      </fieldset>
      {(needsOverwrite || overwrite) && (
        <CheckInput checked={overwrite} onChange={(e) => change(() => setOverwrite(e.target.checked))}>
          Ghi đè cấu hình đang có bằng giá trị của mẫu (giá trị cũ được ghi vào nhật ký)
        </CheckInput>
      )}
      <FormActions>
        <ActionButton variant="phu" action={() => api.post<PreviewView>(`/cau-hinh-mau/${encodeURIComponent(template.ma)}/xem-truoc`, body())} onDone={(r) => setPreview(r as PreviewView)}>
          Xem trước
        </ActionButton>
        {preview && (
          <ActionButton
            action={() => api.post<LoadView>(`/cau-hinh-mau/${encodeURIComponent(template.ma)}/nap`, body())}
            confirm={preview.canhBao ? `${preview.canhBao} Vẫn nạp?` : undefined}
            onDone={(r) => {
              setResult(r as LoadView);
              setPreview(null);
              onLoaded();
            }}
          >
            Nạp
          </ActionButton>
        )}
      </FormActions>
      {preview && <PreviewTable preview={preview} template={template} />}
      {result && <LoadResultView result={result} template={template} />}
    </Card>
  );
}

function PreviewTable({ preview, template }: { preview: PreviewView; template: TemplateView }) {
  const groups = groupByPart(preview.viec, template.phan);
  return (
    <section aria-label="Kết quả xem trước">
      {preview.canhBao && <Notice tone="cho">{preview.canhBao}</Notice>}
      <p>{summaryText(preview.viec)} Xem trước chưa ghi gì.</p>
      {groups.map((g) => (
        <div key={g.phan.ma}>
          <h3>{g.phan.ten}</h3>
          <DataTable caption={`Xem trước — ${g.phan.ten}`} columns={planColumns} rows={g.items} rowKey={(i, n) => `${i.ma}-${n}`} rowTone={(i) => (i.viec === 'LOI' ? 'loi' : i.viec === 'CAN_GHI_DE' ? 'cho' : undefined)} />
        </div>
      ))}
    </section>
  );
}

const resultColumns: Column<ResultItem>[] = [
  { key: 'ten', header: 'Mục', wide: true, render: (i) => i.ten },
  { key: 'ma', header: 'Mã', render: (i) => i.ma },
  { key: 'ketQua', header: 'Kết quả', render: (i) => <StatusBadge tone={RESULT_TONES[i.ketQua] ?? 'nhap'}>{RESULT_LABELS[i.ketQua] ?? i.ketQua}</StatusBadge> },
  { key: 'lyDo', header: 'Ghi chú', wide: true, render: (i) => i.lyDo ?? '' },
];

function LoadResultView({ result, template }: { result: LoadView; template: TemplateView }) {
  const groups = groupByPart(result.ketQua, template.phan);
  return (
    <section aria-label="Kết quả nạp">
      <Notice tone="dat">Đã nạp lúc {formatDateTime(result.napLuc)}. {result.loiNhac}</Notice>
      {result.bangHanMucNhap.length > 0 && (
        <p>
          Đã tạo {result.bangHanMucNhap.length} bảng hạn mức nháp.{' '}
          <ButtonLink variant="phu" small href={href('han-muc')}>
            Mở Bảng hạn mức duyệt để trình
          </ButtonLink>
        </p>
      )}
      {groups.map((g) => (
        <div key={g.phan.ma}>
          <h3>{g.phan.ten}</h3>
          <DataTable caption={`Kết quả nạp — ${g.phan.ten}`} columns={resultColumns} rows={g.items} rowKey={(i, n) => `${i.ma}-${n}`} rowTone={(i) => (i.ketQua === 'LOI' ? 'loi' : undefined)} />
        </div>
      ))}
    </section>
  );
}

function resultCounts(rows: readonly ResultItem[]): string {
  const n = (k: string) => rows.filter((r) => r.ketQua === k).length;
  return [`${n('DA_TAO')} tạo`, n('GHI_DE') ? `${n('GHI_DE')} ghi đè` : '', `${n('BO_QUA_DA_CO')} bỏ qua`, n('LOI') ? `${n('LOI')} lỗi` : ''].filter(Boolean).join(', ');
}

function LoadHistory({ version }: { version: number }) {
  const history = useLoad(() => api.get<HistoryRow[]>('/cau-hinh-mau-lich-su'), [version]);
  const columns: Column<HistoryRow>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => formatDateTime(r.napLuc) },
    { key: 'mau', header: 'Mẫu', render: (r) => `${r.mau} (phiên bản ${String(r.phienBanMau)})` },
    { key: 'nguoi', header: 'Người nạp', render: (r) => r.nguoiNap.hoTen ?? '—' },
    { key: 'phan', header: 'Phần', wide: true, render: (r) => r.phan.join(', ') },
    { key: 'ghiDe', header: 'Ghi đè', render: (r) => (r.ghiDe ? 'Có' : 'Không') },
    { key: 'kq', header: 'Kết quả', render: (r) => `${resultCounts(r.ketQua)}${r.bangHanMucNhap.length ? `; ${r.bangHanMucNhap.length} bảng hạn mức nháp` : ''}` },
  ];
  return (
    <Card title="Lịch sử nạp">
      <Status state={history}>
        {(rows) => <DataTable caption="Lịch sử nạp cấu hình mẫu" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa nạp mẫu lần nào.' }} />}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Mã công trình

export function ProjectCodeTab() {
  const [version, setVersion] = useState(0);
  const state = useLoad(() => api.get<ProjectCodeAdminView>('/cau-hinh/ma-cong-trinh'), [version]);
  return <Status state={state}>{(cfg) => <ProjectCodeEditor key={version} cfg={cfg} onSaved={() => setVersion((v) => v + 1)} />}</Status>;
}

function ProjectCodeEditor({ cfg, onSaved }: { cfg: ProjectCodeAdminView; onSaved: () => void }) {
  const [f, setF] = useState<ProjectCodeConvention>({ batBuoc: cfg.batBuoc, mauRegex: cfg.mauRegex ?? '', moTa: cfg.moTa, viDu: cfg.viDu });
  const [trial, setTrial] = useState('');
  const [saved, setSaved] = useState(false);
  const set = (change: Partial<ProjectCodeConvention>) => {
    setF({ ...f, ...change });
    setSaved(false);
  };
  const problem = conventionProblem(f);
  const draft = conventionPayload(f);
  const trialWarning = problem ? null : projectCodeWarning(draft, trial);
  return (
    <>
      <p className="ui-chu-phu">
        Quy ước mã dự án (mã công trình). Để trống mẫu = không kiểm. Chỉ cảnh báo: mã sai quy ước vẫn lưu được, kèm cảnh báo vàng; bắt buộc: máy chủ từ chối lưu. Mã cũ không bị sửa.
      </p>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <TextInput label="Mẫu mã (biểu thức chính quy)" value={f.mauRegex ?? ''} maxLength={200} error={problem} onChange={(e) => set({ mauRegex: e.target.value })} hint="So trọn cả mã. Ví dụ: G[A-Z0-9]{1,19} — bắt đầu bằng G, tổng 2–20 ký tự." />
        <TextInput label="Mô tả cho người dùng" value={f.moTa} maxLength={500} onChange={(e) => set({ moTa: e.target.value })} hint="Hiện trong câu cảnh báo khi mã không theo quy ước." />
        <TextInput label="Mã ví dụ" value={f.viDu} maxLength={50} onChange={(e) => set({ viDu: e.target.value })} />
      </form>
      <CheckInput checked={f.batBuoc} disabled={!draft.mauRegex} onChange={(e) => set({ batBuoc: e.target.checked })}>
        Bắt buộc (không cho lưu mã sai quy ước)
      </CheckInput>
      <FormActions>
        <ActionButton
          action={() => {
            if (problem) throw new Error(problem);
            return api.put('/cau-hinh/ma-cong-trinh', draft);
          }}
          onDone={() => {
            setSaved(true);
            onSaved();
          }}
        >
          Lưu quy ước
        </ActionButton>
      </FormActions>
      {saved && <Notice tone="dat">Đã lưu quy ước mã công trình.</Notice>}
      <Card title="Thử mã">
        <TextInput label="Mã cần thử" value={trial} onChange={(e) => setTrial(e.target.value)} hint="Thử theo mẫu đang nhập ở trên (chưa cần lưu)." />
        {trial.trim() && !problem && (trialWarning ? <Notice tone="cho">{trialWarning}</Notice> : <Notice tone="dat">{draft.mauRegex ? 'Mã theo đúng quy ước.' : 'Chưa có mẫu mã: mọi mã đều được nhận.'}</Notice>)}
      </Card>
      <Card title="Dự án chưa theo quy ước">
        <DataTable
          caption="Dự án chưa theo quy ước mã"
          columns={[
            { key: 'ma', header: 'Mã', render: (p) => <a href={href(`du-an/${p.id}`)}>{p.ma}</a> },
            { key: 'ten', header: 'Tên dự án', wide: true, render: (p) => p.ten },
          ]}
          rows={cfg.duAnChuaTheoQuyUoc}
          rowKey={(p) => p.id}
          empty={{ title: cfg.mauRegex ? 'Mọi dự án đều theo quy ước đã lưu.' : 'Chưa có quy ước nên không kiểm.' }}
        />
      </Card>
    </>
  );
}
