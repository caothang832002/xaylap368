// PL-48: nhập mã định danh quốc gia. Không kết nối hệ thống nhà nước.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, Notice, PageHeader, SelectInput, TextInput } from '../components/ui';

interface Project { id: string; code: string; name: string; stateIdCode?: string | null }
interface Wbs { id: string; code: string; name: string; stateIdCode?: string | null; children?: Wbs[] }
interface Partner { id: string; code: string; name: string; stateIdCode?: string | null }
interface Unit { id: string; code: string; name: string; stateIdCode?: string | null }

function flatten(nodes: Wbs[], out: Wbs[] = []): Wbs[] {
  for (const n of nodes) {
    out.push(n);
    if (n.children?.length) flatten(n.children, out);
  }
  return out;
}

export function NationalIdPage() {
  const projects = useLoad(() => api.get<Project[]>('/du-an'), []);
  const partners = useLoad(() => api.get<Partner[]>('/doi-tac').catch(() => [] as Partner[]), []);
  const units = useLoad(() => api.get<Unit[]>('/don-vi').catch(() => [] as Unit[]), []);
  const [projectId, setProjectId] = useState('');
  const wbs = useLoad(() => (projectId ? api.get<Wbs[]>(`/du-an/${projectId}/hang-muc`) : Promise.resolve([] as Wbs[])), [projectId]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const value = (key: string, current: string | null | undefined) => (key in codes ? codes[key] : (current ?? ''));
  const set = (key: string, next: string) => setCodes((old) => ({ ...old, [key]: next }));
  return (
    <section>
      <PageHeader
        title="Mã định danh quốc gia"
        actions={<Button variant="phu" onClick={() => downloadFile('/he-thong-quoc-gia/xuat', 'ma-dinh-danh-quoc-gia.json')}>Xuất tệp chỗ cắm</Button>}
      />
      <Notice passive tone="cho">Nghị định 212/2026 (PL-48): phần mềm chỉ lưu mã định danh của dự án, công trình và tổ chức. Đặc tả kết nối chưa ban hành nên không gửi số liệu đi đâu. Tệp xuất là chỗ cắm.</Notice>
      <Card title="Dự án">
        <Status state={projects}>
          {(rows) => rows.map((p) => (
            <div key={p.id} className="ui-thanh">
              <TextInput label={`${p.code} — ${p.name}`} value={value(p.id, p.stateIdCode)} onChange={(e) => set(p.id, e.target.value)} />
              <ActionButton action={() => api.patch(`/du-an/${p.id}`, { maDinhDanhQuocGia: value(p.id, p.stateIdCode) || null })} onDone={projects.reload}>Lưu</ActionButton>
            </div>
          ))}
        </Status>
      </Card>
      <Card title="Công trình, hạng mục">
        <SelectInput label="Dự án" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Chọn dự án</option>
          {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
        </SelectInput>
        <Status state={wbs}>
          {(tree) => flatten(tree).map((n) => (
            <div key={n.id} className="ui-thanh">
              <TextInput label={`${n.code} — ${n.name}`} value={value(n.id, n.stateIdCode)} onChange={(e) => set(n.id, e.target.value)} />
              <ActionButton action={() => api.patch(`/hang-muc/${n.id}`, { maDinhDanhQuocGia: value(n.id, n.stateIdCode) || null })} onDone={wbs.reload}>Lưu</ActionButton>
            </div>
          ))}
        </Status>
      </Card>
      <Card title="Đối tác">
        <Status state={partners}>
          {(rows) => rows.map((p) => (
            <div key={p.id} className="ui-thanh">
              <TextInput label={`${p.code} — ${p.name}`} value={value(`dt-${p.id}`, p.stateIdCode)} onChange={(e) => set(`dt-${p.id}`, e.target.value)} />
              <ActionButton action={() => api.patch(`/doi-tac/${p.id}`, { maDinhDanhQuocGia: value(`dt-${p.id}`, p.stateIdCode) || null })} onDone={partners.reload}>Lưu</ActionButton>
            </div>
          ))}
        </Status>
      </Card>
      <Card title="Đơn vị trong công ty">
        <Status state={units}>
          {(rows) => rows.map((u) => (
            <div key={u.id} className="ui-thanh">
              <TextInput label={`${u.code} — ${u.name}`} value={value(`dv-${u.id}`, u.stateIdCode)} onChange={(e) => set(`dv-${u.id}`, e.target.value)} />
              <ActionButton action={() => api.patch(`/don-vi/${u.id}`, { maDinhDanhQuocGia: value(`dv-${u.id}`, u.stateIdCode) || null })} onDone={units.reload}>Lưu</ActionButton>
            </div>
          ))}
        </Status>
      </Card>
    </section>
  );
}
