// M32-8b (docs/67 mục 3.5, 6.10): thẻ "Bố cục báo cáo" của trang Quản trị (quyền BAO_CAO_MAU_SUA hoặc quản trị người dùng — máy chủ kiểm).
// Chọn báo cáo, sửa tiêu đề, dòng phụ, thứ tự, ẩn cột, nhãn, nhóm tiêu đề tối đa 3 tầng, nhóm dòng, khối ký; lưu qua PUT `/bao-cao/cau-hinh`
// trường `boCuc` (máy chủ loại mã cột lạ); xem trước bằng số liệu giả lập. Bố cục chỉ đổi cách trình bày: không đổi số liệu, không mở cột
// bị che theo quyền (người không có quyền xem cột tiền vẫn không thấy cột đó dù bố cục có). Nhãn, nhóm, khối ký riêng của 368 là cấu hình.
// Giao diện theo docs/60, bộ thành phần components/ui.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, FormActions, FormSection, Notice, SelectInput, StatusBadge, Table, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import {
  COMPANY_TEMPLATE_GROUP, fillLayoutText, formToLayout, layoutSavePayload, layoutToForm, MAX_HEADER_TIERS, MAX_SIGNERS, moveItem, previewColumnsAndTiers, sampleCell,
  type LayoutForm, type RegisteredReport, type ReportConfigView,
} from '../reports/layout';
import { MultiTierTable, SignatureBlock, type MultiTierGroup } from '../reports/LayoutReportTable';
import { formatReportCell } from '../reports/model';

const PREVIEW_PARAMS = { nam: '2026', denNgay: formatDate('2026-12-31') };

/** Báo cáo theo mẫu công ty lên đầu, sau đó theo tên. */
function sortedReports(list: readonly RegisteredReport[]): RegisteredReport[] {
  return [...list].sort((a, b) => {
    const ga = a.nhom === COMPANY_TEMPLATE_GROUP ? 0 : 1;
    const gb = b.nhom === COMPANY_TEMPLATE_GROUP ? 0 : 1;
    return ga - gb || a.ten.localeCompare(b.ten, 'vi');
  });
}

export function ReportLayoutTab() {
  const config = useLoad(() => api.get<ReportConfigView>('/bao-cao/cau-hinh'), []);
  const [selected, setSelected] = useState('');
  return (
    <Status state={config}>
      {(c) => {
        const reports = sortedReports(c.baoCaoDangKy ?? []);
        const report = reports.find((r) => r.ma === selected) ?? reports[0] ?? null;
        return (
          <>
            <Card title="Bố cục báo cáo">
              <p className="ui-chu-phu">
                Bố cục quyết định cách trình bày khi xem báo cáo theo mẫu công ty và khi bấm "Xuất Excel theo mẫu": tiêu đề, thứ tự, ẩn cột, nhãn, nhóm tiêu đề, nhóm dòng, khối ký.
                Bố cục không đổi số liệu và không mở cột bị che theo quyền của người xem.
              </p>
              {!c.duocSua && (
                <Notice passive tone="cho">
                  Bạn chỉ xem được bố cục. Cần quyền cấu hình báo cáo toàn công ty để lưu.
                </Notice>
              )}
              {reports.length === 0 ? (
                <Notice passive tone="tin">Chưa có báo cáo nào được đăng ký.</Notice>
              ) : (
                <div className="ui-luoi-o">
                  <SelectInput label="Báo cáo" value={report?.ma ?? ''} onChange={(e) => setSelected(e.target.value)}>
                    {reports.map((r) => (
                      <option key={r.ma} value={r.ma}>
                        {r.nhom === COMPANY_TEMPLATE_GROUP ? 'Mẫu công ty — ' : ''}
                        {r.ten} ({r.ma})
                        {c.boCuc[r.ma] ? ' · đã có bố cục' : ''}
                      </option>
                    ))}
                  </SelectInput>
                </div>
              )}
            </Card>
            {report && (
              <LayoutEditor
                key={`${report.ma}-${JSON.stringify(c.boCuc[report.ma] ?? null)}`}
                report={report}
                config={c}
                onSaved={config.reload}
              />
            )}
          </>
        );
      }}
    </Status>
  );
}

function LayoutEditor({ report, config, onSaved }: { report: RegisteredReport; config: ReportConfigView; onSaved: () => void }) {
  const saved = config.boCuc[report.ma] ?? null;
  const [form, setForm] = useState<LayoutForm>(() => layoutToForm(report.cot, saved));
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const set = (patch: Partial<LayoutForm>) => {
    setNotice(null);
    setForm({ ...form, ...patch });
  };
  const visibleColumns = form.cot.filter((column) => !column.an);
  const columnName = (ma: string) => {
    const column = form.cot.find((c) => c.ma === ma);
    return column ? column.nhan.trim() || column.ten : ma;
  };

  const updateColumn = (index: number, patch: Partial<LayoutForm['cot'][number]>) => set({ cot: form.cot.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const updateGroup = (tier: number, index: number, patch: Partial<LayoutForm['tang'][number][number]>) =>
    set({ tang: form.tang.map((list, t) => (t === tier ? list.map((g, i) => (i === index ? { ...g, ...patch } : g)) : list)) });
  const toggleGroupColumn = (tier: number, index: number, ma: string, on: boolean) => {
    const group = form.tang[tier]![index]!;
    const next = on ? [...group.gomCot, ma] : group.gomCot.filter((item) => item !== ma);
    updateGroup(tier, index, { gomCot: form.cot.map((c) => c.ma).filter((code) => next.includes(code)) });
  };

  return (
    <>
      <Card
        title={`Soạn bố cục — ${report.ten}`}
        actions={saved ? <StatusBadge tone="dat">Đã có bố cục</StatusBadge> : <StatusBadge tone="nhap">Đang dùng bố cục mặc định</StatusBadge>}
      >
        <FormSection title="Tiêu đề">
          <TextInput label="Tiêu đề báo cáo" value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} hint="Để trống thì dùng tên báo cáo. Có thể ghi {nam} và {denNgay} để thay bằng tham số khi chạy." />
          <TextArea label="Dòng phụ (mỗi dòng một dòng, tối đa 5)" value={form.dongPhu} onChange={(e) => set({ dongPhu: e.target.value })} rows={3} />
        </FormSection>

        <fieldset className="ui-nhom-o">
          <legend>Cột: thứ tự, nhãn, ẩn</legend>
          <Table aria-label="Cột của báo cáo">
            <thead>
              <tr>
                <th scope="col">Thứ tự</th>
                <th scope="col">Cột gốc</th>
                <th scope="col">Nhãn hiển thị</th>
                <th scope="col">Ẩn</th>
              </tr>
            </thead>
            <tbody>
              {form.cot.map((column, index) => (
                <tr key={column.ma}>
                  <td>
                    <span className="ui-thanh">
                      <Button variant="chu" small icon={<ArrowUp />} aria-label={`Đưa cột ${column.ten} lên`} disabled={index === 0} onClick={() => set({ cot: moveItem(form.cot, index, -1) })} />
                      <Button variant="chu" small icon={<ArrowDown />} aria-label={`Đưa cột ${column.ten} xuống`} disabled={index === form.cot.length - 1} onClick={() => set({ cot: moveItem(form.cot, index, 1) })} />
                    </span>
                  </td>
                  <td className="ui-cot-rong">
                    {column.ten} <span className="ui-chu-phu ui-chu-nho">({column.ma})</span>
                    {column.quyenXem && (
                      <>
                        {' '}
                        <StatusBadge tone="cho">Che theo quyền {column.quyenXem}</StatusBadge>
                      </>
                    )}
                  </td>
                  <td>
                    <input
                      aria-label={`Nhãn hiển thị cột ${column.ten}`}
                      value={column.nhan}
                      placeholder={column.ten}
                      onChange={(e) => updateColumn(index, { nhan: e.target.value })}
                    />
                  </td>
                  <td>
                    <CheckInput checked={column.an} onChange={(e) => updateColumn(index, { an: e.target.checked })} aria-label={`Ẩn cột ${column.ten}`}>
                      Ẩn
                    </CheckInput>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </fieldset>

        <fieldset className="ui-nhom-o">
          <legend>Nhóm tiêu đề (tối đa {MAX_HEADER_TIERS} tầng, tầng trên cùng trước)</legend>
          {form.tang.length === 0 && <p className="ui-chu-phu">Chưa có nhóm tiêu đề: bảng chỉ có một dòng tên cột.</p>}
          {form.tang.map((tier, t) => (
            <section key={t} className="ui-dong-lap" aria-label={`Tầng ${t + 1}`}>
              <h4>Tầng {t + 1}</h4>
              {tier.map((group, g) => (
                <div key={g} className="ui-nhom-o">
                  <div className="ui-luoi-o">
                    <TextInput label={`Nhãn nhóm ${g + 1} (tầng ${t + 1})`} value={group.nhan} onChange={(e) => updateGroup(t, g, { nhan: e.target.value })} />
                  </div>
                  <div className="ui-thanh" role="group" aria-label={`Cột của nhóm ${g + 1} tầng ${t + 1}`}>
                    {visibleColumns.map((column) => (
                      <CheckInput key={column.ma} checked={group.gomCot.includes(column.ma)} onChange={(e) => toggleGroupColumn(t, g, column.ma, e.target.checked)}>
                        {columnName(column.ma)}
                      </CheckInput>
                    ))}
                  </div>
                  <Button variant="chu" small icon={<Trash2 />} onClick={() => set({ tang: form.tang.map((list, i) => (i === t ? list.filter((_, j) => j !== g) : list)) })}>
                    Xóa nhóm {g + 1} tầng {t + 1}
                  </Button>
                </div>
              ))}
              <FormActions>
                <Button variant="phu" small icon={<Plus />} onClick={() => set({ tang: form.tang.map((list, i) => (i === t ? [...list, { nhan: '', gomCot: [] }] : list)) })}>
                  Thêm nhóm ở tầng {t + 1}
                </Button>
                <Button variant="chu" small icon={<Trash2 />} onClick={() => set({ tang: form.tang.filter((_, i) => i !== t) })}>
                  Xóa tầng {t + 1}
                </Button>
              </FormActions>
            </section>
          ))}
          <FormActions>
            <Button variant="phu" icon={<Plus />} disabled={form.tang.length >= MAX_HEADER_TIERS} onClick={() => set({ tang: [...form.tang, [{ nhan: '', gomCot: [] }]] })}>
              Thêm tầng nhóm tiêu đề
            </Button>
          </FormActions>
        </fieldset>

        <fieldset className="ui-nhom-o">
          <legend>Nhóm dòng</legend>
          <p className="ui-chu-phu">Dòng của báo cáo có giá trị nhóm thuộc điều kiện thì vào nhóm này; dòng không thuộc nhóm nào vào nhóm "Khác". Mỗi nhóm có dòng cộng riêng khi xuất Excel.</p>
          {form.nhomDong.map((group, index) => (
            <div key={index} className="ui-dong-lap">
              <div className="ui-luoi-o">
                <TextInput label={`Mã nhóm dòng ${index + 1}`} value={group.ma} onChange={(e) => set({ nhomDong: form.nhomDong.map((x, i) => (i === index ? { ...x, ma: e.target.value } : x)) })} />
                <TextInput label={`Nhãn nhóm dòng ${index + 1}`} value={group.nhan} onChange={(e) => set({ nhomDong: form.nhomDong.map((x, i) => (i === index ? { ...x, nhan: e.target.value } : x)) })} />
                <TextInput
                  label={`Điều kiện nhóm dòng ${index + 1}`}
                  value={group.dieuKien}
                  hint="Các giá trị nhóm của dòng, cách nhau dấu phẩy. Để trống thì dùng chính mã nhóm."
                  onChange={(e) => set({ nhomDong: form.nhomDong.map((x, i) => (i === index ? { ...x, dieuKien: e.target.value } : x)) })}
                />
              </div>
              <Button variant="chu" small icon={<Trash2 />} onClick={() => set({ nhomDong: form.nhomDong.filter((_, i) => i !== index) })}>
                Xóa nhóm dòng {index + 1}
              </Button>
            </div>
          ))}
          <FormActions>
            <Button variant="phu" icon={<Plus />} onClick={() => set({ nhomDong: [...form.nhomDong, { ma: '', nhan: '', dieuKien: '' }] })}>
              Thêm nhóm dòng
            </Button>
          </FormActions>
        </fieldset>

        <fieldset className="ui-nhom-o">
          <legend>Khối ký (tối đa {MAX_SIGNERS} chức danh)</legend>
          {form.khoiKy.map((signer, index) => (
            <div key={index} className="ui-dong-lap">
              <div className="ui-luoi-o">
                <TextInput label={`Chức danh ký ${index + 1}`} value={signer.chucDanh} onChange={(e) => set({ khoiKy: form.khoiKy.map((x, i) => (i === index ? { ...x, chucDanh: e.target.value } : x)) })} />
                <TextInput label={`Ghi chú ký ${index + 1}`} value={signer.ghiChu} placeholder="(Ký, ghi rõ họ tên)" onChange={(e) => set({ khoiKy: form.khoiKy.map((x, i) => (i === index ? { ...x, ghiChu: e.target.value } : x)) })} />
              </div>
              <Button variant="chu" small icon={<Trash2 />} onClick={() => set({ khoiKy: form.khoiKy.filter((_, i) => i !== index) })}>
                Xóa chức danh ký {index + 1}
              </Button>
            </div>
          ))}
          <FormActions>
            <Button variant="phu" icon={<Plus />} disabled={form.khoiKy.length >= MAX_SIGNERS} onClick={() => set({ khoiKy: [...form.khoiKy, { chucDanh: '', ghiChu: '' }] })}>
              Thêm chức danh ký
            </Button>
          </FormActions>
        </fieldset>

        {errors.length > 0 && (
          <Notice tone="loi" title="Bố cục chưa hợp lệ">
            <ul>
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </Notice>
        )}
        {notice && <Notice tone="dat">{notice}</Notice>}
        {config.duocSua && (
          <FormActions>
            <ActionButton
              action={async () => {
                const { layout, errors: invalid } = formToLayout(form);
                setErrors(invalid);
                if (!layout) throw new Error('Bố cục chưa hợp lệ, xem các lỗi ở trên.');
                return api.put('/bao-cao/cau-hinh', layoutSavePayload(config.boCuc, report.ma, layout));
              }}
              onDone={() => {
                setNotice('Đã lưu bố cục. Lần xem và xuất Excel theo mẫu kế tiếp dùng bố cục này.');
                onSaved();
              }}
            >
              Lưu bố cục
            </ActionButton>
            {saved && (
              <ActionButton
                variant="phu"
                confirm="Bỏ bố cục đã lưu của báo cáo này và về bố cục mặc định (mọi cột, tiêu đề một tầng, không khối ký)?"
                action={() => api.put('/bao-cao/cau-hinh', layoutSavePayload(config.boCuc, report.ma, null))}
                onDone={onSaved}
              >
                Về bố cục mặc định
              </ActionButton>
            )}
            <Button
              variant="chu"
              onClick={() => {
                setErrors([]);
                setNotice(null);
                setForm(layoutToForm(report.cot, saved));
              }}
            >
              Bỏ thay đổi
            </Button>
          </FormActions>
        )}
      </Card>
      <LayoutPreview form={form} report={report} />
    </>
  );
}

/** Xem trước bằng số liệu giả lập: chỉ để xem bố cục, không phải số liệu thật; tổng do máy chủ tính khi xuất. */
function LayoutPreview({ form, report }: { form: LayoutForm; report: RegisteredReport }) {
  const { cot, tang } = useMemo(() => previewColumnsAndTiers(form), [form]);
  const groupDefs = form.nhomDong.length ? form.nhomDong.slice(0, 4).map((g) => ({ key: g.ma || g.nhan, nhan: g.nhan.trim() || '(chưa đặt nhãn)' })) : [{ key: '_', nhan: null as string | null }];
  const perGroup = form.nhomDong.length ? 2 : 3;
  let sampleIndex = 0;
  const groups: MultiTierGroup[] = groupDefs.map((group) => ({
    key: group.key,
    nhan: group.nhan,
    rows: Array.from({ length: perGroup }, () => {
      const index = sampleIndex++;
      return { key: `mau-${index}`, cells: cot.map((column) => formatReportCell(column, sampleCell(column.kieu, index))) };
    }),
  }));
  const footer = cot.some((column) => column.coTong) ? cot.map((column, index) => (index === 0 && !column.coTong ? 'Tổng cộng' : column.coTong ? '(máy chủ tính)' : '')) : null;
  const title = fillLayoutText(form.tieuDe.trim(), PREVIEW_PARAMS) || `${report.ten} (${report.ma})`;
  const subLines = form.dongPhu.split('\n').map((line) => fillLayoutText(line.trim(), PREVIEW_PARAMS)).filter(Boolean);
  return (
    <Card title="Xem trước (số liệu giả lập)">
      <Notice passive tone="tin">
        Số liệu dưới đây là giả lập, chỉ để xem bố cục. Khi xem thật, cột người xem không có quyền sẽ bị loại và nhóm tiêu đề co lại; tổng nhóm, tổng cộng do máy chủ tính.
      </Notice>
      <div className="ui-bc-tieu-de-mau">
        <h3>{title}</h3>
        {subLines.map((line, index) => (
          <p key={index} className="ui-chu-phu">
            {line}
          </p>
        ))}
      </div>
      {cot.length === 0 ? (
        <p className="ui-chu-phu">Không còn cột nào được hiện.</p>
      ) : (
        <MultiTierTable caption={`Xem trước bố cục ${report.ten}`} columns={cot} tiers={tang} groups={groups} footer={footer} />
      )}
      <SignatureBlock signers={form.khoiKy.filter((s) => s.chucDanh.trim())} />
    </Card>
  );
}
