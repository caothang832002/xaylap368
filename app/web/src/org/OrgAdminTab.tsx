// M32-4 (docs/67 mục 6.5): Quản trị → Tổ chức — cây đơn vị (thêm loại Khu vực, Đội thi công, biểu tượng khác nhau), chọn đơn vị → dự án của
// đơn vị và gắn dự án; khối "Dự án chưa gắn khu vực"; thẻ "Vai trò theo khu vực" (gán, gỡ vai trò theo khu vực/đội, xem trước số dự án).
// Máy chủ kiểm mọi ràng buộc (M32-3: cây, loại đơn vị khi gán vai trò, tài khoản ngoài, lý do khi đổi khu vực). Dùng bộ thành phần docs/60.
import { Briefcase, Building2, GitBranch, HardHat, Map as MapIcon, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Loaded, type Me } from '../components/common';
import { Button, Card, Collapsible, DataTable, DateInput, EmptyState, FormActions, Notice, SelectInput, TextInput, type Column } from '../components/ui';
import { EXTERNAL_ROLE_CODES, type UserRow } from '../admin/model';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import {
  needsParent, parentOptions, previewText, regionRoleOptions, regionRolesOf, regionsOf, teamsOf, UNIT_TYPE_LABELS, UNIT_TYPES, unitTreeRows, type OrgUnit, type OrgUnitType, type RegionRoleRow,
} from './model';

interface ProjectLite {
  id: string;
  ma: string;
  ten: string;
  khuVucId: string | null;
  doiId: string | null;
}

const ICONS: Record<OrgUnitType, ReactNode> = {
  PHAP_NHAN: <Building2 aria-hidden size={16} />,
  CHI_NHANH: <GitBranch aria-hidden size={16} />,
  PHONG: <Briefcase aria-hidden size={16} />,
  BAN_CHI_HUY: <HardHat aria-hidden size={16} />,
  KHU_VUC: <MapIcon aria-hidden size={16} />,
  DOI_THI_CONG: <Users aria-hidden size={16} />,
};

const roleLabel = (code: string) => ROLE_LABELS[code] ?? code;
const isRegionUnit = (u: OrgUnit | undefined) => u?.type === 'KHU_VUC' || u?.type === 'DOI_THI_CONG';

export function OrgAdminTab({ me }: { me: Me | null }) {
  const units = useLoad(() => api.get<OrgUnit[]>('/don-vi'), []);
  const unassigned = useLoad(() => api.get<ProjectLite[]>('/du-an-chua-gan-khu-vuc'), []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const reloadAll = () => {
    units.reload();
    unassigned.reload();
  };
  return (
    <Status state={units}>
      {(list) => {
        const selected = list.find((u) => u.id === selectedId);
        return (
          <>
            <UnitCreateForm units={list} onDone={units.reload} />
            <Card title="Cây tổ chức">
              {list.length === 0 ? (
                <EmptyState title="Chưa có đơn vị nào." hint="Thêm pháp nhân trước, rồi đến khu vực và đội thi công." />
              ) : (
                <ul className="ui-ds-gon" aria-label="Cây đơn vị">
                  {unitTreeRows(list).map(({ unit, depth }) => (
                    <li key={unit.id} style={{ paddingInlineStart: `${depth * 1.25}rem` }}>
                      <Button variant={unit.id === selectedId ? 'phu' : 'chu'} small onClick={() => setSelectedId(unit.id)} aria-pressed={unit.id === selectedId} aria-label={`${UNIT_TYPE_LABELS[unit.type]} ${unit.name}`}>
                        {ICONS[unit.type]} {unit.code} – {unit.name}
                      </Button>{' '}
                      <span className="ui-chu-phu">{UNIT_TYPE_LABELS[unit.type]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {selected && !isRegionUnit(selected) && (
              <Notice tone="tin" passive>
                {selected.name} là {UNIT_TYPE_LABELS[selected.type].toLowerCase()}. Chỉ khu vực và đội thi công mới gắn dự án, gán vai trò theo đơn vị.
              </Notice>
            )}
            {selected && isRegionUnit(selected) && (
              <>
                <UnitProjects key={`p-${selected.id}`} unit={selected} units={list} unassigned={unassigned.data ?? []} onDone={reloadAll} />
                {me && canDo(me, 'NGUOI_DUNG_QUAN_LY', null) && <RegionRoles key={`r-${selected.id}`} unit={selected} />}
              </>
            )}
            <UnassignedProjects state={unassigned} units={list} onDone={reloadAll} />
          </>
        );
      }}
    </Status>
  );
}

const UNIT_EMPTY = { ma: '', ten: '', loai: 'KHU_VUC' as OrgUnitType, donViChaId: '', hieuLucTu: new Date().toISOString().slice(0, 10) };

function UnitCreateForm({ units, onDone }: { units: readonly OrgUnit[]; onDone: () => void }) {
  const [f, setF] = useState(UNIT_EMPTY);
  const parents = parentOptions(units, f.loai);
  return (
    <Collapsible title="Thêm đơn vị">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <TextInput label="Mã đơn vị" required value={f.ma} onChange={(e) => setF({ ...f, ma: e.target.value })} />
        <TextInput label="Tên đơn vị" required value={f.ten} onChange={(e) => setF({ ...f, ten: e.target.value })} />
        <SelectInput label="Loại" value={f.loai} onChange={(e) => setF({ ...f, loai: e.target.value as OrgUnitType, donViChaId: '' })}>
          {UNIT_TYPES.map((t) => (
            <option key={t} value={t}>
              {UNIT_TYPE_LABELS[t]}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          label="Đơn vị cha"
          required={needsParent(f.loai)}
          hint={f.loai === 'DOI_THI_CONG' ? 'Đội thi công phải thuộc một khu vực.' : f.loai === 'KHU_VUC' ? 'Khu vực thuộc pháp nhân hoặc chi nhánh.' : undefined}
          value={f.donViChaId}
          onChange={(e) => setF({ ...f, donViChaId: e.target.value })}
        >
          <option value="">{needsParent(f.loai) ? 'Chọn' : 'Không có (đơn vị gốc)'}</option>
          {parents.map((u) => (
            <option key={u.id} value={u.id}>
              {u.code} – {u.name}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Hiệu lực từ" required value={f.hieuLucTu} onChange={(e) => setF({ ...f, hieuLucTu: e.target.value })} />
        <FormActions>
          <ActionButton
            action={() => api.post('/don-vi', { ma: f.ma.trim(), ten: f.ten.trim(), loai: f.loai, donViChaId: f.donViChaId || null, hieuLucTu: f.hieuLucTu })}
            onDone={() => {
              setF(UNIT_EMPTY);
              onDone();
            }}
          >
            Lưu đơn vị mới
          </ActionButton>
        </FormActions>
      </form>
    </Collapsible>
  );
}

function UnitProjects({ unit, units, unassigned, onDone }: { unit: OrgUnit; units: readonly OrgUnit[]; unassigned: readonly ProjectLite[]; onDone: () => void }) {
  const data = useLoad(() => api.get<{ soDuAn: number; duAn: ProjectLite[] }>(`/don-vi/${unit.id}/du-an`), [unit.id]);
  const [projectId, setProjectId] = useState('');
  const body = unit.type === 'DOI_THI_CONG' ? { khuVucId: unit.parentId, doiId: unit.id } : { khuVucId: unit.id, doiId: null };
  const teamName = (id: string | null) => (id ? units.find((u) => u.id === id)?.name ?? '' : '—');
  const columns: Column<ProjectLite>[] = [
    { key: 'ma', header: 'Mã', render: (p) => <a href={href(`du-an/${p.id}`)}>{p.ma}</a> },
    { key: 'ten', header: 'Tên dự án', wide: true, render: (p) => p.ten },
    { key: 'doi', header: 'Đội', render: (p) => teamName(p.doiId) },
  ];
  return (
    <Card title={`Dự án của ${unit.name}`}>
      <Status state={data}>
        {(d) => (
          <>
            <DataTable caption={`Dự án của ${unit.name}`} columns={columns} rows={d.duAn} rowKey={(p) => p.id} empty={{ title: 'Chưa có dự án nào gắn vào đơn vị này.' }} />
            {d.soDuAn > d.duAn.length && <p className="ui-chu-phu">Còn {d.soDuAn - d.duAn.length} dự án ngoài phạm vi bạn xem.</p>}
          </>
        )}
      </Status>
      {unassigned.length > 0 && (
        <div className="ui-luoi-o">
          <SelectInput label="Gắn dự án chưa có khu vực" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Chọn dự án</option>
            {unassigned.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ma} – {p.ten}
              </option>
            ))}
          </SelectInput>
          <ActionButton
            action={async () => {
              if (!projectId) throw new Error('Chọn dự án cần gắn.');
              return api.put(`/du-an/${projectId}/khu-vuc`, body);
            }}
            onDone={() => {
              setProjectId('');
              data.reload();
              onDone();
            }}
          >
            Gắn vào {unit.name}
          </ActionButton>
        </div>
      )}
    </Card>
  );
}

function UnassignedProjects({ state, units, onDone }: { state: Loaded<ProjectLite[]>; units: readonly OrgUnit[]; onDone: () => void }) {
  return (
    <Card title="Dự án chưa gắn khu vực">
      <p className="ui-chu-phu">Người được gán vai trò theo khu vực không thấy các dự án này cho tới khi dự án được gắn vào khu vực.</p>
      <Status state={state}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Mọi dự án đã gắn khu vực." />
          ) : (
            <ul className="ui-ds-gon" aria-label="Dự án chưa gắn khu vực">
              {rows.map((p) => (
                <UnassignedRow key={p.id} project={p} units={units} onDone={onDone} />
              ))}
            </ul>
          )
        }
      </Status>
    </Card>
  );
}

function UnassignedRow({ project, units, onDone }: { project: ProjectLite; units: readonly OrgUnit[]; onDone: () => void }) {
  const [region, setRegion] = useState('');
  const [team, setTeam] = useState('');
  return (
    <li className="ui-luoi-o">
      <span>
        <a href={href(`du-an/${project.id}`)}>{project.ma}</a> – {project.ten}
      </span>
      <SelectInput label={`Khu vực cho ${project.ma}`} value={region} onChange={(e) => { setRegion(e.target.value); setTeam(''); }}>
        <option value="">Chọn khu vực</option>
        {regionsOf(units).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </SelectInput>
      <SelectInput label={`Đội cho ${project.ma}`} value={team} onChange={(e) => setTeam(e.target.value)}>
        <option value="">Chưa chọn đội</option>
        {teamsOf(units, region).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </SelectInput>
      <ActionButton
        small
        action={async () => {
          if (!region) throw new Error('Chọn khu vực trước khi gắn.');
          return api.put(`/du-an/${project.id}/khu-vuc`, { khuVucId: region, doiId: team || null });
        }}
        onDone={onDone}
      >
        Gắn
      </ActionButton>
    </li>
  );
}

function RegionRoles({ unit }: { unit: OrgUnit }) {
  const users = useLoad(() => api.get<UserRow[]>('/nguoi-dung'), []);
  const count = useLoad(() => api.get<{ soDuAn: number }>(`/don-vi/${unit.id}/du-an`), [unit.id]);
  const [form, setForm] = useState({ userId: '', vaiTro: '' });
  const roleCodes = regionRoleOptions(Object.keys(ROLE_LABELS), EXTERNAL_ROLE_CODES);
  const columns: Column<RegionRoleRow>[] = [
    { key: 'nguoi', header: 'Người', wide: true, render: (r) => `${r.fullName} (${r.username})` },
    { key: 'vaiTro', header: 'Vai trò', render: (r) => roleLabel(r.role) },
    {
      key: 'go',
      header: 'Gỡ',
      render: (r) => (
        <ActionButton variant="chu" small confirm={`Gỡ vai trò ${roleLabel(r.role)} theo ${unit.name} của ${r.username}?`} action={() => api.delete(`/nguoi-dung/${r.userId}/vai-tro/${r.assignmentId}`)} onDone={users.reload}>
          Gỡ
        </ActionButton>
      ),
    },
  ];
  return (
    <Card title="Vai trò theo khu vực">
      <Status state={users}>
        {(list) => {
          const internal = list.filter((u) => !u.external && u.active && !u.personalDataErasedAt);
          return (
            <>
              <DataTable caption={`Vai trò gán theo ${unit.name}`} columns={columns} rows={regionRolesOf(list, unit.id)} rowKey={(r) => r.assignmentId} empty={{ title: `Chưa ai được gán vai trò theo ${unit.name}.` }} />
              <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
                <SelectInput label="Người" value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                  <option value="">Chọn người</option>
                  {internal.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.username})
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Vai trò" value={form.vaiTro} onChange={(e) => setForm({ ...form, vaiTro: e.target.value })}>
                  <option value="">Chọn vai trò</option>
                  {roleCodes.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </SelectInput>
                {form.userId && form.vaiTro && count.data && (
                  <Notice tone="tin" passive>
                    {previewText(count.data.soDuAn, unit.name)}
                  </Notice>
                )}
                <FormActions>
                  <ActionButton
                    action={async () => {
                      if (!form.userId || !form.vaiTro) throw new Error('Chọn người và vai trò.');
                      return api.post(`/nguoi-dung/${form.userId}/vai-tro`, { vaiTro: form.vaiTro, duAnId: null, donViId: unit.id });
                    }}
                    onDone={() => {
                      setForm({ userId: '', vaiTro: '' });
                      users.reload();
                    }}
                  >
                    Gán vai trò theo {unit.name}
                  </ActionButton>
                </FormActions>
              </form>
            </>
          );
        }}
      </Status>
    </Card>
  );
}
