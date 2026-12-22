// SX-7c (docs/73 mục SX-7): Quản trị → Biểu mẫu nội bộ — thiết kế biểu mẫu, sổ theo dõi nội bộ của 368 không cần lập trình.
// - Danh sách biểu mẫu (mã, tên, loại, phiên bản, số trường, cần duyệt, đang dùng); lập mới; sửa; ngừng dùng / dùng lại (không xóa).
// - Soạn: tên, mô tả, loại (chỉ khi lập), cờ "Cần duyệt" (SX-7b, đổi không lập phiên bản mới), vai trò được nhập, bộ trường
//   (thêm, xóa, lên, xuống; loại, bắt buộc, đơn vị cho số, lựa chọn cho loại chọn, danh mục gốc cho loại danh mục, gợi ý).
// - Đổi bộ trường hoặc vai trò thì máy chủ lập phiên bản mới; màn hình báo trước. Xem các phiên bản đã có.
// - Quyền BIEU_MAU_NOI_BO_CAU_HINH (ban giám đốc, quản trị); máy chủ kiểm lại. Biểu mẫu pháp định (docs/10) không dựng bằng trình này.
import { useState } from 'react';
import { api } from '../api';
import {
  CATALOG_LABELS, CATALOGS, changesDefinition, createPayload, draftFromForm, draftProblems, emptyDraft, emptyField, FIELD_KIND_LABELS, FIELD_KINDS,
  fieldCodeFromLabel, FORM_KIND_LABELS, FORM_KINDS, moveField, roleOptions, toggleActivePayload, updatePayload,
  type Catalog, type FieldDraft, type FieldKind, type FormDraft, type FormKind, type InternalFormView,
} from '../admin/internal-forms-model';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DataTable, FormActions, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';

type Editing = { mode: 'new' } | { mode: 'edit'; form: InternalFormView } | null;

export function InternalFormsAdminTab() {
  const state = useLoad(() => api.get<InternalFormView[]>('/bieu-mau-noi-bo'), []);
  const [editing, setEditing] = useState<Editing>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (editing) {
    return (
      <FormEditor
        key={editing.mode === 'edit' ? editing.form.id : 'new'}
        form={editing.mode === 'edit' ? editing.form : null}
        onCancel={() => setEditing(null)}
        onSaved={(text) => {
          setEditing(null);
          setMessage(text);
          state.reload();
        }}
      />
    );
  }

  return (
    <Status state={state}>
      {(forms) => {
        const columns: Column<InternalFormView>[] = [
          { key: 'ma', header: 'Mã', render: (f) => f.ma },
          { key: 'ten', header: 'Tên', wide: true, render: (f) => f.ten },
          { key: 'loai', header: 'Loại', render: (f) => FORM_KIND_LABELS[f.loai] ?? f.loai },
          { key: 'phienBan', header: 'Phiên bản', numeric: true, render: (f) => f.phienBan },
          { key: 'soTruong', header: 'Số trường', numeric: true, render: (f) => f.truong.length },
          { key: 'canDuyet', header: 'Cần duyệt', render: (f) => (f.canDuyet ? 'Có' : 'Không') },
          { key: 'dangDung', header: 'Trạng thái', render: (f) => <StatusBadge tone={f.dangDung ? 'dat' : 'nhap'}>{f.dangDung ? 'Đang dùng' : 'Ngừng dùng'}</StatusBadge> },
          {
            key: 'thaoTac',
            header: 'Thao tác',
            render: (f) => (
              <>
                <Button variant="phu" small onClick={() => { setMessage(null); setEditing({ mode: 'edit', form: f }); }} aria-label={`Sửa ${f.ma}`}>
                  Sửa
                </Button>{' '}
                <ActionButton
                  variant="chu"
                  small
                  confirm={f.dangDung ? `Ngừng dùng biểu mẫu ${f.ma}? Bản ghi đã lập vẫn giữ, không lập thêm được.` : undefined}
                  action={() => api.put(`/bieu-mau-noi-bo/${f.id}`, toggleActivePayload(f))}
                  onDone={() => {
                    setMessage(f.dangDung ? `Đã ngừng dùng biểu mẫu ${f.ma}.` : `Đã dùng lại biểu mẫu ${f.ma}.`);
                    state.reload();
                  }}
                >
                  {f.dangDung ? 'Ngừng dùng' : 'Dùng lại'}
                </ActionButton>
              </>
            ),
          },
        ];
        return (
          <Card
            title="Biểu mẫu, sổ theo dõi nội bộ"
            actions={
              <Button onClick={() => { setMessage(null); setEditing({ mode: 'new' }); }}>
                Lập biểu mẫu
              </Button>
            }
          >
            <Notice tone="tin" passive>
              Chỉ dùng cho biểu mẫu, sổ theo dõi nội bộ của 368 (sổ đổ bê tông, phiếu kiểm tra nội bộ…). Biểu mẫu pháp định và chứng từ tiền có phân hệ
              riêng, không lập ở đây. Đổi bộ trường hoặc vai trò được nhập sẽ lập phiên bản mới; bản ghi cũ giữ phiên bản lúc lập.
            </Notice>
            {message && <p role="status">{message}</p>}
            <DataTable
              caption="Danh sách biểu mẫu nội bộ"
              columns={columns}
              rows={forms}
              rowKey={(f) => f.id}
              empty={{ title: 'Chưa có biểu mẫu nội bộ nào.', hint: 'Bấm "Lập biểu mẫu" để tạo sổ theo dõi đầu tiên.' }}
            />
          </Card>
        );
      }}
    </Status>
  );
}

function FormEditor({ form, onCancel, onSaved }: { form: InternalFormView | null; onCancel: () => void; onSaved: (message: string) => void }) {
  const isNew = form === null;
  const [d, setD] = useState<FormDraft>(() => (form ? draftFromForm(form) : emptyDraft()));
  const [problems, setProblems] = useState<string[]>([]);
  const set = (patch: Partial<FormDraft>) => setD((x) => ({ ...x, ...patch }));
  const setField = (index: number, patch: Partial<FieldDraft>) => setD((x) => ({ ...x, truong: x.truong.map((t, i) => (i === index ? { ...t, ...patch } : t)) }));
  const roles = roleOptions();
  // Vai trò đã lưu mà không còn trong danh sách chọn (ví dụ vai trò ngoài) vẫn hiện để người soạn bỏ đi được.
  const extraRoles = d.vaiTroNhap.filter((r) => !roles.some((o) => o.code === r)).map((code) => ({ code, label: ROLE_LABELS[code] ?? code }));
  const newVersion = form !== null && changesDefinition(form, d);

  return (
    <Card title={isNew ? 'Lập biểu mẫu nội bộ' : `Sửa biểu mẫu ${form.ma} (phiên bản ${form.phienBan})`}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={isNew ? 'Lập biểu mẫu nội bộ' : 'Sửa biểu mẫu nội bộ'}>
        <FormSection title="Thông tin chung">
          {isNew ? (
            <TextInput label="Mã biểu mẫu" required maxLength={20} value={d.ma} hint="Chữ in hoa không dấu, số, gạch ngang (ví dụ SO-BE-TONG). Dùng làm tiền tố số bản ghi, không đổi được sau khi lập." onChange={(e) => set({ ma: e.target.value.toUpperCase() })} />
          ) : (
            <TextInput label="Mã biểu mẫu" value={d.ma} readOnly hint="Mã không đổi sau khi lập." />
          )}
          <TextInput label="Tên biểu mẫu" required maxLength={200} value={d.ten} onChange={(e) => set({ ten: e.target.value })} />
          <SelectInput label="Loại biểu mẫu" value={d.loai} disabled={!isNew} hint={isNew ? undefined : 'Loại không đổi sau khi lập.'} onChange={(e) => set({ loai: e.target.value as FormKind })}>
            {FORM_KINDS.map((k) => (
              <option key={k} value={k}>
                {FORM_KIND_LABELS[k]}
              </option>
            ))}
          </SelectInput>
          <TextArea label="Mô tả" rows={2} maxLength={2000} value={d.moTa} voice={false} onChange={(e) => set({ moTa: e.target.value })} />
          <CheckInput checked={d.canDuyet} onChange={(e) => set({ canDuyet: e.target.checked })}>
            Cần duyệt (bản ghi đi luồng duyệt chung, bảng hạn mức loại "Biểu mẫu nội bộ")
          </CheckInput>
          {!isNew && (
            <CheckInput checked={d.dangDung} onChange={(e) => set({ dangDung: e.target.checked })}>
              Đang dùng
            </CheckInput>
          )}
        </FormSection>

        {/* GY-0035: các trường đứng trước danh sách vai trò dài, để người soạn thấy ngay chỗ thêm trường. */}
        <FormSection title={`Các trường (${d.truong.length})`}>
          {d.truong.map((t, i) => (
            <FieldEditor
              key={t.key}
              index={i}
              total={d.truong.length}
              field={t}
              onChange={(patch) => setField(i, patch)}
              onMove={(dir) => set({ truong: moveField(d.truong, i, dir) })}
              onRemove={() => set({ truong: d.truong.filter((_, j) => j !== i) })}
            />
          ))}
          <div>
            <Button variant="phu" onClick={() => set({ truong: [...d.truong, emptyField()] })}>
              Thêm trường
            </Button>
          </div>
        </FormSection>

        <FormSection title="Vai trò được nhập">
          {[...roles, ...extraRoles].map((r) => (
            <CheckInput
              key={r.code}
              checked={d.vaiTroNhap.includes(r.code)}
              onChange={(e) => set({ vaiTroNhap: e.target.checked ? [...d.vaiTroNhap, r.code] : d.vaiTroNhap.filter((x) => x !== r.code) })}
            >
              {r.label}
            </CheckInput>
          ))}
        </FormSection>

        {form && (
          <Collapsible title={`Các phiên bản (${form.cacPhienBan.length})`}>
            <ul aria-label="Các phiên bản của biểu mẫu">
              {form.cacPhienBan.map((v) => (
                <li key={v.phienBan}>
                  Phiên bản {v.phienBan} — lập ngày {formatDate(v.ngayLap)}, {v.soTruong} trường{v.phienBan === form.phienBan ? ' (đang dùng)' : ''}
                </li>
              ))}
            </ul>
          </Collapsible>
        )}

        {newVersion && (
          <Notice tone="cho" passive>
            Bộ trường hoặc vai trò được nhập đã đổi: lưu sẽ lập phiên bản {Math.max(0, ...form!.cacPhienBan.map((v) => v.phienBan)) + 1}. Bản ghi đã lập giữ phiên bản cũ.
          </Notice>
        )}
        {problems.length > 0 && (
          <Notice tone="loi" title="Chưa lưu được">
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Notice>
        )}

        <FormActions>
          <ActionButton
            action={async () => {
              const errs = draftProblems(d, isNew);
              setProblems(errs);
              if (errs.length > 0) throw new Error('Còn ô chưa đúng, xem danh sách bên trên.');
              return isNew ? api.post('/bieu-mau-noi-bo', createPayload(d)) : api.put(`/bieu-mau-noi-bo/${form.id}`, updatePayload(d));
            }}
            onDone={() => onSaved(isNew ? `Đã lập biểu mẫu ${d.ma.trim()}.` : newVersion ? `Đã lưu biểu mẫu ${d.ma}, lập phiên bản mới.` : `Đã lưu biểu mẫu ${d.ma}.`)}
          >
            {isNew ? 'Lập biểu mẫu' : 'Lưu'}
          </ActionButton>
          <Button variant="phu" onClick={onCancel}>
            Hủy bỏ
          </Button>
        </FormActions>
      </form>
    </Card>
  );
}

function FieldEditor({ index, total, field: t, onChange, onMove, onRemove }: {
  index: number;
  total: number;
  field: FieldDraft;
  onChange: (patch: Partial<FieldDraft>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  return (
    <fieldset className="ui-nhom-o" aria-label={`Trường thứ ${n}`}>
      <legend>Trường thứ {n}{t.nhan.trim() ? `: ${t.nhan.trim()}` : ''}</legend>
      <div className="ui-luoi-o">
        <TextInput
          label={`Tên trường ${n}`}
          required
          maxLength={200}
          value={t.nhan}
          onChange={(e) => onChange({ nhan: e.target.value })}
          // Gợi ý mã từ tên khi người soạn chưa tự gõ mã.
          onBlur={() => {
            if (t.ma.trim() === '' && t.nhan.trim() !== '') onChange({ ma: fieldCodeFromLabel(t.nhan) });
          }}
        />
        <TextInput label={`Mã trường ${n}`} required maxLength={40} value={t.ma} hint="Chữ thường không dấu, số, gạch dưới." onChange={(e) => onChange({ ma: e.target.value })} />
        <SelectInput label={`Loại trường ${n}`} value={t.loai} onChange={(e) => onChange({ loai: e.target.value as FieldKind })}>
          {FIELD_KINDS.map((k) => (
            <option key={k} value={k}>
              {FIELD_KIND_LABELS[k]}
            </option>
          ))}
        </SelectInput>
        {t.loai === 'SO' && <TextInput label={`Đơn vị trường ${n}`} maxLength={50} value={t.donVi} hint="Ví dụ m3, tấn. Số lưu 4 chữ số lẻ." onChange={(e) => onChange({ donVi: e.target.value })} />}
        {t.loai === 'CHON' && (
          <TextArea label={`Lựa chọn trường ${n}`} rows={3} voice={false} value={t.luaChon} hint="Mỗi dòng một lựa chọn." onChange={(e) => onChange({ luaChon: e.target.value })} />
        )}
        {t.loai === 'DANH_MUC' && (
          <SelectInput label={`Danh mục gốc trường ${n}`} value={t.danhMuc} onChange={(e) => onChange({ danhMuc: e.target.value as Catalog | '' })}>
            <option value="">— Chọn danh mục —</option>
            {CATALOGS.map((c) => (
              <option key={c} value={c}>
                {CATALOG_LABELS[c]}
              </option>
            ))}
          </SelectInput>
        )}
        <TextInput label={`Gợi ý nhập trường ${n}`} maxLength={500} value={t.goiY} onChange={(e) => onChange({ goiY: e.target.value })} />
        <CheckInput checked={t.batBuoc} onChange={(e) => onChange({ batBuoc: e.target.checked })}>
          Bắt buộc nhập
        </CheckInput>
      </div>
      <div className="ui-hanh-dong">
        <Button variant="chu" small disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Đưa trường thứ ${n} lên`}>
          Lên
        </Button>{' '}
        <Button variant="chu" small disabled={index === total - 1} onClick={() => onMove(1)} aria-label={`Đưa trường thứ ${n} xuống`}>
          Xuống
        </Button>{' '}
        <Button variant="nguy-hiem" small disabled={total <= 1} onClick={onRemove} aria-label={`Xóa trường thứ ${n}`}>
          Xóa trường
        </Button>
      </div>
    </fieldset>
  );
}
