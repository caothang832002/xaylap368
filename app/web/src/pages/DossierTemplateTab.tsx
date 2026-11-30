// M27-2 (docs/58 mục F.6 số 3): Quản trị → Hồ sơ mẫu. Sửa cây mẫu (thêm, đổi tên, lên/xuống, tự gom, vai trò ngoài).
// Sửa mẫu không đổi cây của dự án đã có. Quyền HO_SO_MAU_SUA do máy chủ kiểm.
import { useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, Dialog, Notice, SelectInput, TextInput } from '../components/ui';
import {
  addTemplate, COLLECT_LABELS, EXTERNAL_ROLE_OPTIONS, moveTemplate, nextTemplateCode, orderedTemplate, patchTemplate, siblingPlace, templateProblem, toggleExternalRole,
  type TemplateNode,
} from '../dossier/project-dossier';

interface TemplateBody {
  nut: TemplateNode[];
  macDinh?: TemplateNode[];
}

function copyNodes(nodes: readonly TemplateNode[]): TemplateNode[] {
  return nodes.map((node) => ({ ...node, vaiTroNgoai: [...node.vaiTroNgoai] }));
}

function AddNodeDialog({ nodes, onClose, onAdd }: { nodes: TemplateNode[]; onClose: () => void; onAdd: (nodes: TemplateNode[]) => void }) {
  const [form, setForm] = useState({ ma: nextTemplateCode(nodes), ten: '', maCha: '', tuGom: '' });
  const [roles, setRoles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      title="Thêm thư mục mẫu"
      onClose={onClose}
      footer={(
        <>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button
            onClick={() => {
              const result = addTemplate(nodes, {
                ma: form.ma,
                ten: form.ten,
                maCha: form.maCha || null,
                tuGom: form.tuGom || null,
                vaiTroNgoai: roles,
              });
              if (result.error) {
                setError(result.error);
                return;
              }
              onAdd(result.nodes);
              onClose();
            }}
          >
            Thêm vào cây
          </Button>
        </>
      )}
    >
      <div className="ui-luoi-o">
        <TextInput label="Mã" required value={form.ma} onChange={(event) => setForm({ ...form, ma: event.target.value })} hint="Chữ, số, gạch. Không đổi được sau khi lưu nếu dự án đã sinh thư mục theo mã này." />
        <TextInput label="Tên thư mục mẫu" required value={form.ten} onChange={(event) => setForm({ ...form, ten: event.target.value })} />
        <SelectInput label="Thư mục cha" value={form.maCha} onChange={(event) => setForm({ ...form, maCha: event.target.value })}>
          <option value="">Không có — thư mục gốc</option>
          {orderedTemplate(nodes).map((node) => <option key={node.ma} value={node.ma}>{`${'· '.repeat(node.cap)}${node.ma} ${node.ten}`}</option>)}
        </SelectInput>
        <SelectInput label="Tự gom" value={form.tuGom} onChange={(event) => setForm({ ...form, tuGom: event.target.value })}>
          <option value="">Không tự gom</option>
          {Object.entries(COLLECT_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </SelectInput>
        <div>
          {EXTERNAL_ROLE_OPTIONS.map(([code, text]) => (
            <CheckInput key={code} checked={roles.includes(code)} onChange={() => setRoles((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]))}>
              {text}
            </CheckInput>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function DossierTemplateTab() {
  const loaded = useLoad(() => api.get<TemplateBody>('/cau-hinh/ho-so-du-an/cay-mau'), []);
  const [draft, setDraft] = useState<TemplateNode[] | null>(null);
  const [adding, setAdding] = useState(false);
  const nodes = draft ?? loaded.data?.nut ?? null;
  const rows = nodes ? orderedTemplate(nodes) : [];

  return (
    <Status state={loaded}>
      {(data) => (
        <>
          <Notice passive tone="cho">
            Sửa mẫu không đổi cây hồ sơ của dự án đã tạo. Trên từng dự án, người quản lý hồ sơ bấm “Bổ sung từ mẫu” để thêm thư mục còn thiếu.
          </Notice>
          <div className="ui-thanh">
            <Button onClick={() => setAdding(true)}>Thêm thư mục</Button>
            <Button variant="phu" onClick={() => setDraft(copyNodes(data.macDinh ?? data.nut))}>Đặt lại mẫu mặc định</Button>
            <ActionButton
              action={async () => {
                const problem = templateProblem(nodes ?? []);
                if (problem) throw new Error(problem);
                return api.put('/cau-hinh/ho-so-du-an/cay-mau', { nut: nodes ?? [] });
              }}
              onDone={() => {
                setDraft(null);
                loaded.reload();
              }}
            >
              Lưu cây mẫu
            </ActionButton>
          </div>
          <ul className="ui-ds-the">
            {rows.map((row) => {
              const place = siblingPlace(nodes ?? [], row.ma);
              return (
                <li key={row.ma}>
                  <Card title={`${row.ma} — ${row.ten}`}>
                    <div className="ui-mau-ho-so" style={{ '--cap': row.cap } as CSSProperties}>
                      {row.quyenXem && <p className="ui-chu-phu">Chỉ người có quyền {row.quyenXem} mới xem. Giữ nguyên khi lưu.</p>}
                      <TextInput label={`Tên ${row.ma}`} value={row.ten} onChange={(event) => setDraft(patchTemplate(nodes ?? [], row.ma, { ten: event.target.value }))} />
                      <SelectInput label={`Tự gom ${row.ma}`} value={row.tuGom ?? ''} onChange={(event) => setDraft(patchTemplate(nodes ?? [], row.ma, { tuGom: event.target.value || null }))}>
                        <option value="">Không tự gom</option>
                        {Object.entries(COLLECT_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
                      </SelectInput>
                      <div>
                        {EXTERNAL_ROLE_OPTIONS.map(([code, text]) => (
                          <CheckInput key={code} checked={row.vaiTroNgoai.includes(code)} onChange={() => setDraft(toggleExternalRole(nodes ?? [], row.ma, code))}>
                            {`${text} (${row.ma})`}
                          </CheckInput>
                        ))}
                      </div>
                      <div className="ui-thanh">
                        <Button variant="phu" small disabled={place.index <= 0} aria-label={`Đưa ${row.ma} lên`} onClick={() => setDraft(moveTemplate(nodes ?? [], row.ma, 'len'))}>Lên</Button>
                        <Button variant="phu" small disabled={place.index < 0 || place.index >= place.count - 1} aria-label={`Đưa ${row.ma} xuống`} onClick={() => setDraft(moveTemplate(nodes ?? [], row.ma, 'xuong'))}>Xuống</Button>
                      </div>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
          {rows.length === 0 && <Notice passive>Cây mẫu đang trống. Bấm Đặt lại mẫu mặc định hoặc Thêm thư mục.</Notice>}
          {adding && nodes && <AddNodeDialog nodes={nodes} onClose={() => setAdding(false)} onAdd={setDraft} />}
        </>
      )}
    </Status>
  );
}
