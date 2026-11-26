// Màn hình 6.1: danh sách dự án → chi tiết dự án (gói thầu, hợp đồng, nhân sự chủ chốt).
import { api } from '../api';
import { Badge, Status, useLoad, Warnings, type CheckView } from '../components/common';
import { formatDate, formatMoney, label } from '../format';
import { href } from '../router';
import { ContractCreateForm, goTo, PersonnelCreateForm, ProjectCreateForm } from './CreateForms';

interface Project {
  id: string;
  code: string;
  name: string;
  location: string | null;
  fundingSource: string | null;
  workGrade: string | null;
  investor?: { name: string } | null;
}

export function ProjectsPage() {
  const state = useLoad(() => api.get<Project[]>('/du-an'), []);
  return (
    <section>
      <h1>Dự án</h1>
      <ProjectCreateForm onCreated={(p) => goTo(`du-an/${p.id}`)} />
      <Status state={state}>
        {(projects) =>
          projects.length === 0 ? (
            <p className="muted">Bạn chưa được giao dự án nào.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Tên dự án</th>
                    <th>Chủ đầu tư</th>
                    <th>Nguồn vốn</th>
                    <th>Cấp công trình</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <a href={href(`du-an/${p.id}`)}>{p.code}</a>
                      </td>
                      <td>{p.name}</td>
                      <td>{p.investor?.name ?? '—'}</td>
                      <td>{label(p.fundingSource)}</td>
                      <td>{p.workGrade ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Status>
    </section>
  );
}

interface ProjectDetail extends Project {
  investmentDecisionDate: string | null;
  pmu: { name: string } | null;
  supervisor: { name: string } | null;
  bidPackages: { id: string; code: string; name: string; hsmtIssuedDate: string | null; bidClosingDate: string | null }[];
}

interface ContractRow {
  id: string;
  number: string;
  direction: string;
  signedDate: string;
  value: string;
  regimeStatus: string;
  partyA: { name: string };
  partyB: { name: string };
}

interface Person {
  id: string;
  personName: string;
  role: string;
  certGrade: string | null;
  certExpiry: string | null;
  requiredGrade: string | null;
  assessment: string;
  canhBao: CheckView[];
}

export function ProjectDetailPage({ id }: { id: string }) {
  const project = useLoad(() => api.get<ProjectDetail>(`/du-an/${id}`), [id]);
  const contracts = useLoad(() => api.get<ContractRow[]>(`/du-an/${id}/hop-dong`), [id]);
  const people = useLoad(() => api.get<Person[]>(`/du-an/${id}/nhan-su`), [id]);
  const report = useLoad(() => api.get<{ tongGiaTri368: string }>(`/du-an/${id}/bao-cao/gia-tri`), [id]);

  return (
    <section>
      <Status state={project}>
        {(p) => (
          <>
            <p className="crumbs">
              <a href={href('du-an')}>Dự án</a> / {p.code}
            </p>
            <h1>{p.name}</h1>
            <dl className="facts">
              <dt>Địa điểm</dt>
              <dd>{p.location ?? '—'}</dd>
              <dt>Nguồn vốn</dt>
              <dd>{label(p.fundingSource)}</dd>
              <dt>Cấp công trình</dt>
              <dd>{p.workGrade ?? '—'}</dd>
              <dt>Chủ đầu tư</dt>
              <dd>{p.investor?.name ?? '—'}</dd>
              <dt>Ban quản lý</dt>
              <dd>{p.pmu?.name ?? '—'}</dd>
              <dt>Tư vấn giám sát</dt>
              <dd>{p.supervisor?.name ?? '—'}</dd>
              <dt>Ngày quyết định đầu tư</dt>
              <dd>{formatDate(p.investmentDecisionDate)}</dd>
              <dt>Giá trị của 368</dt>
              <dd>{report.data ? `${formatMoney(report.data.tongGiaTri368)} đồng` : '…'}</dd>
            </dl>

            <p>
              <a className="button" href={href(`du-an/${id}/nhat-ky`)}>
                Nhật ký thi công
              </a>{' '}
              <a className="button" href={href(`du-an/${id}/nghiem-thu`)}>
                Nghiệm thu
              </a>
            </p>

            <h2>Gói thầu</h2>
            {p.bidPackages.length === 0 ? (
              <p className="muted">Chưa có gói thầu.</p>
            ) : (
              <ul>
                {p.bidPackages.map((b) => (
                  <li key={b.id}>
                    <strong>{b.code}</strong> — {b.name} (phát hành HSMT {formatDate(b.hsmtIssuedDate)}, đóng thầu {formatDate(b.bidClosingDate)})
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Status>

      <h2>Hợp đồng</h2>
      <ContractCreateForm projectId={id} bidPackages={project.data?.bidPackages ?? []} contracts={contracts.data ?? []} onCreated={(c) => goTo(`hop-dong/${c.id}`)} />
      <Status state={contracts}>
        {(rows) => (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Số hợp đồng</th>
                  <th>Chiều</th>
                  <th>Bên giao</th>
                  <th>Bên nhận</th>
                  <th>Ngày ký</th>
                  <th className="num">Giá trị (đồng)</th>
                  <th>Quy định áp dụng</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <a href={href(`hop-dong/${c.id}`)}>{c.number}</a>
                    </td>
                    <td>{label(c.direction)}</td>
                    <td>{c.partyA.name}</td>
                    <td>{c.partyB.name}</td>
                    <td>{formatDate(c.signedDate)}</td>
                    <td className="num">{formatMoney(c.value)}</td>
                    <td>
                      <Badge code={c.regimeStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Status>

      <h2>Nhân sự chủ chốt</h2>
      <PersonnelCreateForm projectId={id} onCreated={people.reload} />
      <Status state={people}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="muted">Chưa có nhân sự chủ chốt.</p>
          ) : (
            <ul className="cards">
              {rows.map((m) => (
                <li key={m.id} className="card">
                  <strong>{m.personName}</strong> — {label(m.role)} · chứng chỉ hạng {m.certGrade ?? '—'} (hạn {formatDate(m.certExpiry)}) · yêu cầu hạng {m.requiredGrade ?? '—'} ·{' '}
                  <Badge code={m.assessment} />
                  <Warnings checks={m.canhBao} />
                </li>
              ))}
            </ul>
          )
        }
      </Status>
    </section>
  );
}
