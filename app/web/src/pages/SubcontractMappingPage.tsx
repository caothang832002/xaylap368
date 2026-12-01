// M25-5 (docs/58 mục B.5, B.7): Trang Ghép nhận – giao trong mục Hợp đồng.
// - Bảng hai cột: dòng BOQ giao thầu ↔ dòng BOQ nhận thầu + hệ số quy đổi khối lượng (mặc định 1).
// - Nút "Gợi ý ghép" theo mã hiệu / tên gần đúng: chỉ hiện gợi ý ("Gợi ý — chưa xác nhận"), KHÔNG tự ghi khi người dùng chưa bấm "Xác nhận" (B.9 số 5).
// - Hiện riêng danh sách dòng chỉ có ở nhận thầu chưa ghép.
// - Khi API M25-3 chưa có trên máy chủ (404): tự chuyển sang chế độ xem trước đối chiếu BOQ hai hợp đồng và thử gợi ý mà không báo lỗi gãy trang.

import { Check, Link2, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { errorText, Status, useLoad, usePermission } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  DataTable,
  EmptyState,
  Kpi,
  KpiRow,
  Notice,
  PageHeader,
  SelectInput,
  Skeleton,
  StatusBadge,
  TextInput,
  type Column,
} from '../components/ui';
import { formatQuantity } from '../format';
import {
  parseConversionFactor,
  SUBCONTRACT_MAPPING_PERMISSION,
  suggestLineMappings,
  type BoqLineItem,
  type ProjectContractItem,
  type SubcontractMappingRecord,
  type SubcontractMappingSuggestion,
} from '../reports/model';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';

interface BoqResponse {
  dong: BoqLineItem[];
}

interface ProjectHeader {
  id: string;
  code: string;
  name: string;
}

type FilterMode = 'TAT_CA' | 'DA_GHEP' | 'CHUA_GHEP';

interface RowDraft {
  mainLineKey: string;
  heSoQuyDoi: string;
}

interface MappingDisplayRow {
  sub: BoqLineItem;
  saved: SubcontractMappingRecord | null;
  suggestion: SubcontractMappingSuggestion | null;
  draft: RowDraft;
}

/** Chuẩn hóa phản hồi danh sách ghép từ API (hỗ trợ cả dạng mảng lẫn `{ danhSach: [...] }`). */
function normalizeMappings(raw: unknown): SubcontractMappingRecord[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && 'danhSach' in raw && Array.isArray((raw as { danhSach: unknown }).danhSach)
      ? (raw as { danhSach: unknown[] }).danhSach
      : [];
  return list.map((item) => {
    const o = item as Record<string, unknown>;
    return {
      id: String(o.id ?? ''),
      subcontractId: String(o.subcontractId ?? o.hopDongGiaoThauId ?? ''),
      subcontractLineKey: String(o.subcontractLineKey ?? o.dongGiaoThauKey ?? ''),
      mainContractId: String(o.mainContractId ?? o.hopDongNhanThauId ?? ''),
      mainLineKey: String(o.mainLineKey ?? o.dongNhanThauKey ?? ''),
      heSoQuyDoi: String(o.heSoQuyDoi ?? o.conversionFactor ?? '1'),
      ghiChu: o.ghiChu ? String(o.ghiChu) : null,
    };
  });
}

function normalizeSuggestions(raw: unknown): SubcontractMappingSuggestion[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && 'goiY' in raw && Array.isArray((raw as { goiY: unknown }).goiY)
      ? (raw as { goiY: unknown[] }).goiY
      : [];
  return list.map((item) => {
    const o = item as Record<string, unknown>;
    return {
      subcontractLineKey: String(o.subcontractLineKey ?? o.dongGiaoThauKey ?? ''),
      mainLineKey: String(o.mainLineKey ?? o.dongNhanThauKey ?? ''),
      heSoQuyDoi: String(o.heSoQuyDoi ?? o.conversionFactor ?? '1'),
      lyDo: String(o.lyDo ?? 'Gợi ý theo mã/tên'),
      doTuongDong: Number(o.doTuongDong ?? 80),
    };
  });
}

function boqLabel(line: BoqLineItem): string {
  const code = line.code ? `${line.code} — ` : '';
  const unit = line.unit ? ` (${line.unit})` : '';
  return `${code}${line.description}${unit}`;
}

export function ContractMappingWorkspace({
  projectId,
  initialMainId = null,
  initialSubId = null,
}: {
  projectId: string;
  initialMainId?: string | null;
  initialSubId?: string | null;
}) {
  const narrow = useNarrow();
  const canEdit = usePermission(SUBCONTRACT_MAPPING_PERMISSION, projectId);

  const contracts = useLoad(() => api.get<ProjectContractItem[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const mainContracts = useMemo(
    () => (contracts.data ?? []).filter((c) => c.direction === 'NHAN_THAU'),
    [contracts.data],
  );
  const subContracts = useMemo(
    () => (contracts.data ?? []).filter((c) => c.direction === 'GIAO_THAU'),
    [contracts.data],
  );

  const [subId, setSubId] = useState<string>(initialSubId ?? '');
  const [mainId, setMainId] = useState<string>(initialMainId ?? '');

  useEffect(() => {
    if (!subContracts.length) return;
    setSubId((cur) => {
      if (cur && subContracts.some((c) => c.id === cur)) return cur;
      if (initialSubId && subContracts.some((c) => c.id === initialSubId)) return initialSubId;
      return subContracts[0].id;
    });
  }, [subContracts, initialSubId]);

  useEffect(() => {
    if (!mainContracts.length) return;
    const activeSub = subContracts.find((c) => c.id === subId);
    setMainId((cur) => {
      if (cur && mainContracts.some((c) => c.id === cur)) return cur;
      if (initialMainId && mainContracts.some((c) => c.id === initialMainId)) return initialMainId;
      if (activeSub?.parentContractId && mainContracts.some((c) => c.id === activeSub.parentContractId)) {
        return activeSub.parentContractId;
      }
      return mainContracts[0].id;
    });
  }, [mainContracts, subContracts, subId, initialMainId]);

  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subLines, setSubLines] = useState<BoqLineItem[]>([]);
  const [mainLines, setMainLines] = useState<BoqLineItem[]>([]);
  const [mappings, setMappings] = useState<SubcontractMappingRecord[]>([]);
  const [apiAvailable, setApiAvailable] = useState(true);
  const [suggestions, setSuggestions] = useState<Map<string, SubcontractMappingSuggestion>>(new Map());
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [filter, setFilter] = useState<FilterMode>('TAT_CA');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!subId || !mainId) return;
    let cancelled = false;
    setLoadingData(true);
    setLoadError(null);
    setActionError(null);
    Promise.all([
      api.get<BoqResponse>(`/hop-dong/${subId}/boq`),
      api.get<BoqResponse>(`/hop-dong/${mainId}/boq`),
      api
        .get<unknown>(`/du-an/${projectId}/ghep-giao-nhan?hopDongGiaoThauId=${encodeURIComponent(subId)}`)
        .then((res) => ({ ok: true as const, data: normalizeMappings(res) }))
        .catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 404) {
            return { ok: false as const, data: [] as SubcontractMappingRecord[] };
          }
          throw err;
        }),
    ])
      .then(([subBoq, mainBoq, mapRes]) => {
        if (cancelled) return;
        setSubLines(subBoq.dong ?? []);
        setMainLines(mainBoq.dong ?? []);
        setApiAvailable(mapRes.ok);
        setMappings(mapRes.data);
        setSuggestions(new Map());
        const nextDrafts: Record<string, RowDraft> = {};
        for (const m of mapRes.data) {
          nextDrafts[m.subcontractLineKey] = {
            mainLineKey: m.mainLineKey,
            heSoQuyDoi: m.heSoQuyDoi || '1',
          };
        }
        setDrafts(nextDrafts);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errorText(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, subId, mainId, reloadTick]);

  const savedBySubKey = useMemo(() => new Map(mappings.map((m) => [m.subcontractLineKey, m])), [mappings]);
  const mainByKey = useMemo(() => new Map(mainLines.map((l) => [l.lineKey, l])), [mainLines]);
  const mappedMainKeys = useMemo(() => new Set(mappings.map((m) => m.mainLineKey)), [mappings]);

  const displayRows: MappingDisplayRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subLines
      .map((sub) => {
        const saved = savedBySubKey.get(sub.lineKey) ?? null;
        const suggestion = saved ? null : (suggestions.get(sub.lineKey) ?? null);
        const draft = drafts[sub.lineKey] ?? {
          mainLineKey: saved?.mainLineKey ?? suggestion?.mainLineKey ?? '',
          heSoQuyDoi: saved?.heSoQuyDoi ?? suggestion?.heSoQuyDoi ?? '1',
        };
        return { sub, saved, suggestion, draft };
      })
      .filter((row) => {
        if (filter === 'DA_GHEP' && !row.saved) return false;
        if (filter === 'CHUA_GHEP' && row.saved) return false;
        if (!q) return true;
        const mainLine = row.draft.mainLineKey ? mainByKey.get(row.draft.mainLineKey) : null;
        const hay = `${row.sub.code ?? ''} ${row.sub.description} ${mainLine?.code ?? ''} ${mainLine?.description ?? ''}`.toLowerCase();
        return hay.includes(q);
      });
  }, [subLines, savedBySubKey, suggestions, drafts, filter, search, mainByKey]);

  const unmappedMainLines = useMemo(
    () => mainLines.filter((l) => !mappedMainKeys.has(l.lineKey)),
    [mainLines, mappedMainKeys],
  );

  function setRowDraft(subKey: string, patch: Partial<RowDraft>) {
    setDrafts((prev) => {
      const existing = prev[subKey] ?? {
        mainLineKey: savedBySubKey.get(subKey)?.mainLineKey ?? suggestions.get(subKey)?.mainLineKey ?? '',
        heSoQuyDoi: savedBySubKey.get(subKey)?.heSoQuyDoi ?? suggestions.get(subKey)?.heSoQuyDoi ?? '1',
      };
      return { ...prev, [subKey]: { ...existing, ...patch } };
    });
  }

  async function handleSuggest() {
    if (!subId || !mainId) return;
    setSuggesting(true);
    setActionError(null);
    setActionNotice(null);
    try {
      let list: SubcontractMappingSuggestion[] = [];
      if (apiAvailable) {
        try {
          const res = await api.post<unknown>(`/du-an/${projectId}/ghep-giao-nhan/goi-y`, {
            hopDongGiaoThauId: subId,
            hopDongNhanThauId: mainId,
          });
          list = normalizeSuggestions(res);
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) {
            list = suggestLineMappings(subLines, mainLines, new Set(savedBySubKey.keys()));
          } else {
            throw e;
          }
        }
      } else {
        list = suggestLineMappings(subLines, mainLines, new Set(savedBySubKey.keys()));
      }
      const nextMap = new Map<string, SubcontractMappingSuggestion>();
      const nextDrafts: Record<string, RowDraft> = { ...drafts };
      for (const s of list) {
        if (savedBySubKey.has(s.subcontractLineKey)) continue;
        nextMap.set(s.subcontractLineKey, s);
        nextDrafts[s.subcontractLineKey] = {
          mainLineKey: s.mainLineKey,
          heSoQuyDoi: s.heSoQuyDoi || '1',
        };
      }
      setSuggestions(nextMap);
      setDrafts(nextDrafts);
      setActionNotice(
        nextMap.size > 0
          ? `Đã tạo ${nextMap.size} gợi ý ghép theo mã/tên. Kiểm tra và bấm "Xác nhận" ở từng dòng để lưu (gợi ý chưa tự ghi vào máy chủ).`
          : 'Không tìm thấy thêm cặp dòng BOQ nào có mã hoặc tên gần giống để gợi ý.',
      );
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setSuggesting(false);
    }
  }

  async function handleConfirm(row: MappingDisplayRow) {
    setActionError(null);
    setActionNotice(null);
    if (!row.draft.mainLineKey) {
      setActionError(`Dòng "${row.sub.description}": cần chọn dòng BOQ nhận thầu trước khi xác nhận.`);
      return;
    }
    const parsed = parseConversionFactor(row.draft.heSoQuyDoi);
    if (parsed.error || !parsed.value) {
      setActionError(parsed.error ?? 'Hệ số quy đổi không hợp lệ.');
      return;
    }
    setBusyKey(row.sub.lineKey);
    try {
      await api.put(`/du-an/${projectId}/ghep-giao-nhan`, {
        hopDongGiaoThauId: subId,
        dongGiaoThauKey: row.sub.lineKey,
        hopDongNhanThauId: mainId,
        dongNhanThauKey: row.draft.mainLineKey,
        heSoQuyDoi: parsed.value,
      });
      setActionNotice(`Đã xác nhận ghép dòng "${row.sub.code ? `${row.sub.code} — ` : ''}${row.sub.description}".`);
      setReloadTick((n) => n + 1);
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(row: MappingDisplayRow) {
    if (!row.saved) return;
    setActionError(null);
    setActionNotice(null);
    setBusyKey(row.sub.lineKey);
    try {
      await api.delete(`/ghep-giao-nhan/${row.saved.id}`);
      setActionNotice(`Đã bỏ ghép dòng "${row.sub.code ? `${row.sub.code} — ` : ''}${row.sub.description}".`);
      setReloadTick((n) => n + 1);
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusyKey(null);
    }
  }

  function renderMappingControls(row: MappingDisplayRow) {
    const busy = busyKey === row.sub.lineKey;
    const isModified =
      !row.saved ||
      row.saved.mainLineKey !== row.draft.mainLineKey ||
      row.saved.heSoQuyDoi !== (row.draft.heSoQuyDoi.trim() || '1');

    return (
      <div className="ui-ghep-cot">
        <div className="ui-thanh">
          {row.saved ? (
            <StatusBadge tone="dat">Đã xác nhận</StatusBadge>
          ) : row.suggestion ? (
            <StatusBadge tone="cho">Gợi ý — chưa xác nhận</StatusBadge>
          ) : (
            <StatusBadge tone="nhap">Chưa ghép</StatusBadge>
          )}
          {row.suggestion && <span className="ui-chu-phu ui-chu-nho">{row.suggestion.lyDo}</span>}
        </div>
        <SelectInput
          label={`Dòng nhận thầu cho ${row.sub.code || row.sub.description}`}
          value={row.draft.mainLineKey}
          disabled={!canEdit}
          onChange={(e) => setRowDraft(row.sub.lineKey, { mainLineKey: e.target.value })}
        >
          <option value="">— Chưa ghép —</option>
          {mainLines.map((m) => (
            <option key={m.lineKey} value={m.lineKey}>
              {boqLabel(m)}
            </option>
          ))}
        </SelectInput>
        <div className="ui-thanh">
          <TextInput
            label={`Hệ số quy đổi (${row.sub.code || row.sub.lineKey})`}
            value={row.draft.heSoQuyDoi}
            disabled={!canEdit}
            onChange={(e) => setRowDraft(row.sub.lineKey, { heSoQuyDoi: e.target.value })}
          />
          {canEdit && (
            <>
              <Button
                small
                icon={<Check />}
                disabled={!apiAvailable || busy || !row.draft.mainLineKey || (!isModified && Boolean(row.saved))}
                onClick={() => handleConfirm(row)}
              >
                {row.saved ? 'Lưu sửa' : 'Xác nhận'}
              </Button>
              {row.saved && (
                <Button
                  variant="phu"
                  small
                  icon={<Trash2 />}
                  disabled={!apiAvailable || busy}
                  onClick={() => handleRemove(row)}
                >
                  Bỏ ghép
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  const columns: Column<MappingDisplayRow>[] = [
    {
      key: 'giaoThau',
      header: 'Dòng BOQ giao thầu',
      wide: true,
      render: (row) => (
        <div className="ui-ghep-cot">
          <strong>{row.sub.code ? `${row.sub.code} — ${row.sub.description}` : row.sub.description}</strong>
          <span className="ui-chu-phu ui-chu-nho">
            Đơn vị: {row.sub.unit ?? '—'} · KL giao thầu: {formatQuantity(row.sub.quantity)}
            {row.sub.section ? ` · ${row.sub.section}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'nhanThau',
      header: 'Dòng BOQ nhận thầu & hệ số quy đổi',
      wide: true,
      render: (row) => renderMappingControls(row),
    },
  ];

  const unmappedMainCols: Column<BoqLineItem>[] = [
    { key: 'code', header: 'Mã hiệu', render: (m) => m.code ?? '—' },
    { key: 'description', header: 'Nội dung công việc (nhận thầu)', wide: true, render: (m) => m.description },
    { key: 'unit', header: 'Đơn vị', render: (m) => m.unit ?? '—' },
    { key: 'quantity', header: 'Khối lượng', numeric: true, render: (m) => formatQuantity(m.quantity) },
  ];

  return (
    <Status state={contracts}>
      {() => {
        if (mainContracts.length === 0 || subContracts.length === 0) {
          return (
            <EmptyState
              title="Chưa đủ hợp đồng để ghép nhận – giao."
              hint="Dự án cần có ít nhất một hợp đồng nhận thầu và một hợp đồng giao thầu (đã nhập BOQ) để lập bảng ghép."
            />
          );
        }

        const mappedCount = subLines.filter((l) => savedBySubKey.has(l.lineKey)).length;
        const unmappedSubCount = subLines.length - mappedCount;

        return (
          <>
            <Card title="Chọn cặp hợp đồng nhận – giao">
              <div className="ui-luoi-o">
                <SelectInput label="Hợp đồng giao thầu" value={subId} onChange={(e) => setSubId(e.target.value)}>
                  {subContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number}
                      {c.title ? ` — ${c.title}` : ''}
                      {c.partyB?.name ? ` (${c.partyB.name})` : ''}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Hợp đồng nhận thầu" value={mainId} onChange={(e) => setMainId(e.target.value)}>
                  {mainContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number}
                      {c.title ? ` — ${c.title}` : ''}
                    </option>
                  ))}
                </SelectInput>
              </div>
              {!apiAvailable && (
                <Notice passive tone="cho" title="API lưu bảng ghép nhận – giao chưa có trên máy chủ (việc M25-3)">
                  Hiện đang ở chế độ xem trước đối chiếu BOQ của hai hợp đồng và thử gợi ý theo mã/tên. Khi việc M25-3 hoàn thành, nút "Xác nhận" và "Bỏ ghép" sẽ tự kích hoạt để lưu xuống cơ sở dữ liệu.
                </Notice>
              )}
              {!canEdit && (
                <Notice passive tone="tin">
                  Bạn đang ở chế độ chỉ xem. Cần quyền sửa ghép nhận – giao ({SUBCONTRACT_MAPPING_PERMISSION}) để xác nhận hoặc bỏ ghép.
                </Notice>
              )}
            </Card>

            <KpiRow>
              <Kpi label="Dòng BOQ giao thầu" value={subLines.length} icon={<Link2 />} />
              <Kpi label="Đã xác nhận ghép" value={mappedCount} tone="dat" />
              <Kpi label="Chỉ có ở giao thầu" value={unmappedSubCount} tone={unmappedSubCount > 0 ? 'cho' : 'dat'} />
              <Kpi label="Chỉ có ở nhận thầu" value={unmappedMainLines.length} tone="nhap" />
            </KpiRow>

            {loadError && <Notice tone="loi">{loadError}</Notice>}
            {actionError && <Notice tone="loi">{actionError}</Notice>}
            {actionNotice && <Notice tone="dat">{actionNotice}</Notice>}

            {loadingData ? (
              <Skeleton lines={5} />
            ) : (
              <>
                <Card
                  title="Bảng ghép dòng BOQ giao thầu ↔ nhận thầu"
                  actions={
                    <Button variant="phu" icon={<Sparkles />} disabled={suggesting || !subLines.length || !mainLines.length} onClick={handleSuggest}>
                      {suggesting ? 'Đang gợi ý…' : 'Gợi ý ghép'}
                    </Button>
                  }
                >
                  <div className="ui-thanh ui-thanh-khung">
                    <TextInput
                      label="Tìm dòng BOQ"
                      placeholder="Tìm theo mã hiệu hoặc nội dung…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="ui-thanh" role="group" aria-label="Lọc trạng thái ghép">
                      <Button variant={filter === 'TAT_CA' ? 'chinh' : 'phu'} small onClick={() => setFilter('TAT_CA')}>
                        Tất cả ({subLines.length})
                      </Button>
                      <Button variant={filter === 'DA_GHEP' ? 'chinh' : 'phu'} small onClick={() => setFilter('DA_GHEP')}>
                        Đã ghép ({mappedCount})
                      </Button>
                      <Button variant={filter === 'CHUA_GHEP' ? 'chinh' : 'phu'} small onClick={() => setFilter('CHUA_GHEP')}>
                        Chưa ghép ({unmappedSubCount})
                      </Button>
                    </div>
                  </div>

                  {displayRows.length === 0 ? (
                    <EmptyState
                      title="Không có dòng BOQ giao thầu nào khớp bộ lọc."
                      hint="Kiểm tra hợp đồng giao thầu đã nhập BOQ hoặc chọn lọc Tất cả."
                    />
                  ) : narrow ? (
                    <div className="ui-bc-the-luoi">
                      {displayRows.map((row) => (
                        <Card key={row.sub.lineKey} title={row.sub.code ? `${row.sub.code} — ${row.sub.description}` : row.sub.description}>
                          <p className="ui-chu-phu ui-chu-nho">
                            Đơn vị: {row.sub.unit ?? '—'} · KL giao thầu: {formatQuantity(row.sub.quantity)}
                          </p>
                          {renderMappingControls(row)}
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <DataTable
                      caption="Bảng ghép dòng BOQ giao thầu với dòng BOQ nhận thầu"
                      columns={columns}
                      rows={displayRows}
                      rowKey={(r) => r.sub.lineKey}
                    />
                  )}
                </Card>

                <Card title={`Dòng chỉ có ở nhận thầu — chưa ghép (${unmappedMainLines.length})`}>
                  <DataTable
                    caption="Dòng BOQ chỉ có ở hợp đồng nhận thầu"
                    columns={unmappedMainCols}
                    rows={unmappedMainLines}
                    rowKey={(m) => m.lineKey}
                    empty={{ title: 'Tất cả dòng BOQ nhận thầu đã được ghép với ít nhất một dòng giao thầu.' }}
                  />
                </Card>
              </>
            )}
          </>
        );
      }}
    </Status>
  );
}

/** Trang độc lập Ghép nhận – giao theo dự án (#/du-an/:id/ghep-nhan-giao), thuộc mục Hợp đồng. */
export function SubcontractMappingPage({ projectId, subcontractId }: { projectId: string; subcontractId: string | null }) {
  const project = useLoad(() => api.get<ProjectHeader>(`/du-an/${projectId}`), [projectId]);
  return (
    <section>
      <Breadcrumb
        items={[
          { label: 'Dự án', href: href('du-an') },
          { label: project.data ? `${project.data.code} — ${project.data.name}` : 'Dự án', href: href(`du-an/${projectId}`) },
          { label: 'Ghép nhận – giao' },
        ]}
      />
      <PageHeader title={project.data ? `Ghép nhận – giao — ${project.data.name}` : 'Ghép nhận – giao'}>
        <p className="ui-chu-phu">
          Ghép từng dòng BOQ của hợp đồng giao thầu với dòng BOQ nhận thầu tương ứng kèm hệ số quy đổi khối lượng (mặc định 1).
        </p>
      </PageHeader>
      <ContractMappingWorkspace projectId={projectId} initialSubId={subcontractId} />
    </section>
  );
}
