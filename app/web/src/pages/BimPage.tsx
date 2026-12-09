// docs/71: danh sách mô hình IFC. Bộ xem 3D tải lười để không phình bó chính.
import { lazy, Suspense, useState } from 'react';
import { api, getToken } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, ButtonLink, Card, DataTable, Notice, PageHeader, SelectInput, TextInput, type Column } from '../components/ui';
import { href } from '../router';

const IfcViewport = lazy(() => import('../bim/IfcViewport').then((mod) => ({ default: mod.IfcViewport })));

interface ModelRow {
  id: string;
  ten: string;
  tep: string;
  kichThuoc: number;
  soPhanTu: number;
}

interface ElementRow {
  expressId: number;
  type: string;
  globalId: string | null;
  name: string | null;
}

interface ModelDetail {
  id: string;
  duAnId: string;
  ten: string;
  soPhanTu: number;
  cat: boolean;
  phanTu: ElementRow[];
  ghim: { id: string; expressId: number; loai: string; tieuDe: string; trangThai: string }[];
  ganTienDo: { id: string; expressId: number; congViecId: string; tenCongViec: string }[];
}

export function BimProjectPage({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<ModelRow[]>(`/du-an/${projectId}/mo-hinh`), [projectId]);
  const canUpload = usePermission('BAN_VE_SUA', projectId);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const columns: Column<ModelRow>[] = [
    { key: 'ten', header: 'Tên', render: (row) => <a href={href(`du-an/${projectId}/mo-hinh/${row.id}`)}>{row.ten}</a> },
    { key: 'tep', header: 'Tệp', render: (row) => row.tep },
    { key: 'so', header: 'Phần tử đọc được', render: (row) => row.soPhanTu.toLocaleString('vi-VN') },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Mô hình BIM' }]} />
      <PageHeader title="Mô hình BIM" />
      <Notice passive>Tải tệp IFC. Bộ xem 3D chỉ tải khi mở một mô hình, không nằm trong bó trang chính. Ghim tồn tại hoặc hỏi đáp lên phần tử, và gắn phần tử với công việc tiến độ.</Notice>
      {canUpload && (
        <Card title="Tải mô hình">
          <TextInput label="Tên mô hình" value={name} onChange={(event) => setName(event.target.value)} />
          <input aria-label="Tệp IFC" type="file" accept=".ifc,application/octet-stream" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          <ActionButton
            action={async () => {
              if (!file) throw new Error('Hãy chọn tệp IFC.');
              const form = new FormData();
              form.append('tep', file);
              if (name.trim()) form.append('ten', name.trim());
              await api.post(`/du-an/${projectId}/mo-hinh`, form);
              list.reload();
            }}
          >
            Tải lên
          </ActionButton>
        </Card>
      )}
      <Status state={list}>{() => <DataTable caption="Mô hình" columns={columns} rows={list.data ?? []} rowKey={(row) => row.id} empty={{ title: 'Chưa có mô hình.', hint: 'Tải một tệp IFC của dự án giả lập.' }} />}</Status>
    </section>
  );
}

export function BimModelPage({ projectId, modelId }: { projectId: string; modelId: string }) {
  const detail = useLoad(() => api.get<ModelDetail>(`/mo-hinh/${modelId}`), [modelId]);
  const [expressId, setExpressId] = useState<number | null>(null);
  const [issueId, setIssueId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [showViewer, setShowViewer] = useState(false);
  const issues = useLoad(() => api.get<{ id: string; so: string; tieuDe: string }[]>(`/du-an/${projectId}/ton-tai`).catch(() => []), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Mô hình BIM', href: href(`du-an/${projectId}/mo-hinh`) }, { label: 'Chi tiết' }]} />
      <Status state={detail}>
        {(model) => (
          <>
            <PageHeader title={model.ten} actions={<ButtonLink href={href(`du-an/${projectId}/mo-hinh`)}>Danh sách</ButtonLink>} />
            {model.cat && <Notice tone="cho">Chỉ mục chỉ giữ 5.000 phần tử đầu đọc được theo dòng. Bộ xem vẫn mở cả tệp.</Notice>}
            <Card title="Phần tử">
              <label>
                Chọn phần tử
                <select aria-label="Phần tử IFC" value={expressId ?? ''} onChange={(event) => setExpressId(event.target.value ? Number(event.target.value) : null)}>
                  <option value="">—</option>
                  {model.phanTu.map((item) => (
                    <option key={item.expressId} value={item.expressId}>
                      #{item.expressId} {item.type} {item.name ?? item.globalId ?? ''}
                    </option>
                  ))}
                </select>
              </label>
              {expressId !== null && <p>Đang chọn phần tử #{expressId}.</p>}
              <div className="ui-thanh">
                <SelectInput label="Tồn tại" value={issueId} onChange={(event) => setIssueId(event.target.value)}>
                  <option value="">—</option>
                  {(issues.data ?? []).map((issue) => (
                    <option key={issue.id} value={issue.id}>
                      {issue.so} {issue.tieuDe}
                    </option>
                  ))}
                </SelectInput>
                <ActionButton
                  action={async () => {
                    if (expressId === null) throw new Error('Hãy chọn một phần tử.');
                    if (!issueId) throw new Error('Hãy chọn một tồn tại.');
                    const element = model.phanTu.find((item) => item.expressId === expressId);
                    await api.post(`/mo-hinh/${modelId}/ghim`, { loai: 'TON_TAI', expressId, globalId: element?.globalId ?? null, tonTaiId: issueId });
                    detail.reload();
                  }}
                >
                  Ghim tồn tại
                </ActionButton>
              </div>
              <div className="ui-thanh">
                <TextInput label="Mã công việc tiến độ" value={taskId} onChange={(event) => setTaskId(event.target.value)} hint="Mã công việc trên bản tiến độ của cùng dự án." />
                <ActionButton
                  action={async () => {
                    if (expressId === null) throw new Error('Hãy chọn một phần tử.');
                    if (!taskId.trim()) throw new Error('Hãy nhập mã công việc tiến độ.');
                    const element = model.phanTu.find((item) => item.expressId === expressId);
                    await api.post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId, globalId: element?.globalId ?? null, congViecId: taskId.trim() });
                    detail.reload();
                  }}
                >
                  Gắn tiến độ
                </ActionButton>
              </div>
              {model.ghim.length > 0 && (
                <ul>
                  {model.ghim.map((pin) => (
                    <li key={pin.id}>
                      #{pin.expressId} — {pin.tieuDe} ({pin.loai}, {pin.trangThai})
                    </li>
                  ))}
                </ul>
              )}
              {model.ganTienDo.length > 0 && (
                <ul>
                  {model.ganTienDo.map((link) => (
                    <li key={link.id}>
                      #{link.expressId} — {link.tenCongViec}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Xem trong trình duyệt">
              {!showViewer && (
                <ActionButton action={async () => setShowViewer(true)}>Mở bộ xem 3D</ActionButton>
              )}
              {showViewer && (
                <Suspense fallback={<p>Đang tải bộ xem…</p>}>
                  <IfcViewport modelId={modelId} onPick={setExpressId} />
                </Suspense>
              )}
              {!getToken() && <Notice passive>Chưa có phiên đăng nhập trong bộ nhớ thì bộ xem không tải được tệp.</Notice>}
            </Card>
          </>
        )}
      </Status>
    </section>
  );
}
