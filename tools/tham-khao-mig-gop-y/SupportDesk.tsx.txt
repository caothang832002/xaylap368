import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDraftAutosave } from '../../hooks/useDraftAutosave';
import { DraftRestoreNotice } from '../common/DraftRestoreNotice';
import { MessageSquarePlus, X, Paperclip, Camera, Video, Send, LifeBuoy } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { auth } from '../../lib/firebase';
import { SUBSYSTEMS } from '../../data/migData';
import { downloadCsv } from '../../utils/csv';
import {
  IMPACT_LABELS,
  IMPACTS,
  PRIORITIES,
  REPEAT_OPTIONS,
  STATUS_LABELS,
  SUPPORT_VENDOR_NAME,
  TICKET_STATUSES,
  TICKET_TYPES,
  TYPE_LABELS,
  WORKAROUND_LABELS,
  WORKAROUNDS,
  type Impact,
  type Priority,
  type SupportAttachment,
  type SupportTicket,
  type TicketStatus,
  type TicketType,
  type Workaround,
} from '../../support/model';
import { isPastDue } from '../../support/sla';
import { isDepartmentHead, isExecutive, isSupportOperator } from '../../support/access';
import {
  getSupportRouteContext,
  openSupportDesk,
  subscribeSupportRoute,
  type SupportDeskView,
} from '../../support/routeContext';
import {
  addReporterMessage,
  addVendorMessage,
  confirmTicketNotOk,
  confirmTicketOk,
  createSupportTicket,
  markReporterRead,
  vendorUpdateTicket,
  watchAllTickets,
  watchDepartmentTickets,
  watchInternalNotes,
  watchMessages,
  watchMyTickets,
  type TicketDraft,
} from '../../lib/supportStore';
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  captureDisplayFrame,
  blobUrlFor,
  getSupportStorage,
  isAllowedAttachment,
  startDisplayRecording,
  uploadSupportFile,
  compressImageFile,
} from '../../lib/supportStorage';
import {
  FILE_INPUT_ACCEPT,
  MOBILE_CAPTURE_HINT,
  canOfferDisplayCapture,
  contentTypeForUpload,
  currentCaptureEnvironment,
  mapCaptureError,
} from '../../support/captureSupport';
import { supportFileLeaf, unthreadedTicketAttachments, visibleMessageAttachments } from '../../support/attachmentAccess';
import { newReplyUploadId, replyDraftBody, replySendError } from '../../support/replyDraft';
import { grantSupportUpload } from '../../lib/supportUploadGrant';

interface PendingFile {
  id: string;
  file: File;
  progress: number;
}

const emptyDraft = (): TicketDraft => {
  const route = getSupportRouteContext();
  return {
    type: 'BUG',
    title: '',
    moduleCode: route.moduleCode,
    moduleLabel: route.moduleLabel,
    documentCode: '',
    steps: '',
    expected: '',
    actual: '',
    impact: '',
    workaround: '',
    reproducible: '',
    deadline: '',
    question: '',
    currentState: '',
    desired: '',
    benefit: '',
    userCount: 0,
    reporterUid: '',
    reporterName: '',
    reporterEmail: '',
    reporterDepartment: '',
    reporterDepartmentCode: '',
    reporterRole: '',
    reporterKind: route.audience,
    route: route.route,
  };
};

function formatWhen(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-[11px] font-bold text-slate-700 mb-1">{children}</label>;
}

const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs';

export const SupportDesk: React.FC = () => {
  const { currentUser } = useERP();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<SupportDeskView>('compose');
  const [routeTick, setRouteTick] = useState(0);
  const [claims, setClaims] = useState<Record<string, unknown> | null>(null);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);
  const [scopedTickets, setScopedTickets] = useState<SupportTicket[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => subscribeSupportRoute(() => setRouteTick((n) => n + 1)), []);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ view?: SupportDeskView; ticketId?: string }>).detail;
      setOpen(true);
      setView(detail?.view || 'compose');
      if (detail?.ticketId) setActiveId(detail.ticketId);
    };
    window.addEventListener('mig-support-open', onOpen);
    return () => window.removeEventListener('mig-support-open', onOpen);
  }, []);

  useEffect(() => {
    let alive = true;
    auth.currentUser
      ?.getIdTokenResult()
      .then((result) => {
        if (alive) setClaims(result.claims as Record<string, unknown>);
      })
      .catch(() => {
        if (alive) setClaims(null);
      });
    return () => {
      alive = false;
    };
  }, [currentUser?.id]);

  const operator = isSupportOperator(currentUser, claims);
  const executive = isExecutive(currentUser);
  const deptHead = isDepartmentHead(currentUser);
  const canSeeOthers = operator || executive || deptHead;

  useEffect(() => {
    if (!currentUser || !auth.currentUser) return;
    return watchMyTickets(auth.currentUser.uid, setMyTickets, () => setMyTickets([]));
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser || !canSeeOthers) {
      setScopedTickets([]);
      return;
    }
    if (operator || executive) return watchAllTickets(setScopedTickets, () => setScopedTickets([]));
    if (deptHead) return watchDepartmentTickets(currentUser.departmentCode, setScopedTickets, () => setScopedTickets([]));
    return;
  }, [currentUser, canSeeOthers, operator, executive, deptHead]);

  const unread = myTickets.filter((ticket) => ticket.unreadForReporter).length;
  const active = [...myTickets, ...scopedTickets].find((ticket) => ticket.id === activeId) || null;

  if (!currentUser) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setView(unread > 0 ? 'mine' : 'compose');
        }}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-700"
      >
        <MessageSquarePlus className="h-4 w-4" />
        Góp ý
        {unread > 0 && (
          <span className="rounded-full bg-amber-300 px-1.5 text-[11px] font-black text-slate-900">{unread}</span>
        )}
      </button>
      {open && (
        <div className={`fixed bottom-20 right-5 z-40 flex max-h-[82vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${view === 'center' ? 'w-[min(980px,calc(100vw-1.5rem))]' : 'w-[min(440px,calc(100vw-1.5rem))]'}`}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
            <div>
              <div className="text-sm font-bold">Góp ý & Hỗ trợ</div>
              <div className="text-[11px] text-slate-300">Phiếu được chuyển tới đội ngũ triển khai MIG</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-bold">
            <TabButton active={view === 'compose'} onClick={() => setView('compose')}>Gửi góp ý</TabButton>
            <TabButton active={view === 'mine'} onClick={() => setView('mine')}>
              Góp ý của tôi {unread > 0 ? `(${unread})` : ''}
            </TabButton>
            {canSeeOthers && (
              <TabButton active={view === 'center'} onClick={() => setView('center')}>
                {operator ? 'Trung tâm hỗ trợ' : executive ? 'Phiếu toàn hệ thống' : 'Phiếu của bộ phận'}
              </TabButton>
            )}
          </div>
          {error && <div className="mx-3 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-800">{error}</div>}
          {info && <div className="mx-3 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800">{info}</div>}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {view === 'compose' && (
              <Composer
                key={routeTick}
                onError={setError}
                onCreated={(ticket) => {
                  setError('');
                  setInfo(`Đã tạo phiếu ${ticket.code}.`);
                  setActiveId(ticket.id);
                  setView('thread');
                }}
              />
            )}
            {view === 'mine' && (
              <TicketList
                tickets={myTickets}
                onOpen={(id) => {
                  setActiveId(id);
                  setView('thread');
                }}
              />
            )}
            {view === 'thread' && active && (
              <TicketThread
                ticket={active}
                operator={operator}
                executive={executive}
                departmentCode={deptHead ? currentUser.departmentCode : ''}
                readOnly={active.reporterUid !== auth.currentUser?.uid && !operator}
                onBack={() => setView(active.reporterUid === auth.currentUser?.uid ? 'mine' : 'center')}
              />
            )}
            {view === 'thread' && !active && (
              <p className="text-xs text-slate-500">Chọn một phiếu trong danh sách.</p>
            )}
            {view === 'center' && (
              <SupportCenter
                tickets={operator || executive ? scopedTickets : scopedTickets}
                operator={operator}
                onOpen={(id) => {
                  setActiveId(id);
                  setView('thread');
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
};

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-lg px-2.5 py-1.5 ${active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
    >
      {children}
    </button>
  );
}

function Composer({ onCreated, onError }: { onCreated: (ticket: SupportTicket) => void; onError: (message: string) => void }) {
  const { currentUser } = useERP();
  const [draft, setDraft] = useState<TicketDraft>(() => emptyDraft());
  const { savedDraft, dismissDraft, clearSavedDraft } = useDraftAutosave(
    'support-ticket',
    draft as unknown as Record<string, unknown>
  );
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<{ stop: () => Promise<File>; cancel: () => void } | null>(null);

  useEffect(() => {
    const route = getSupportRouteContext();
    setDraft((prev) => ({
      ...prev,
      moduleCode: route.moduleCode,
      moduleLabel: route.moduleLabel,
      route: route.route,
      reporterKind: route.audience,
    }));
  }, []);

  const set = (patch: Partial<TicketDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const addFiles = (list: File[]) => {
    const next = [...files];
    for (const file of list) {
      if (next.length >= MAX_ATTACHMENTS) break;
      if (!isAllowedAttachment(file)) {
        onError('Chỉ nhận ảnh (png, jpg, webp, heic) và video (mp4, webm, mov).');
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        onError('Mỗi video tối đa khoảng 100 MB.');
        continue;
      }
      next.push({ id: crypto.randomUUID().replace(/-/g, ''), file, progress: 0 });
    }
    setFiles(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser) return;
    if (!draft.title.trim()) {
      onError('Nhập tiêu đề ngắn.');
      return;
    }
    if ((draft.type === 'BUG' || draft.type === 'DATA') && (!draft.steps.trim() || !draft.expected.trim() || !draft.actual.trim() || !draft.impact || !draft.workaround)) {
      onError('Với lỗi hoặc dữ liệu sai, hãy nhập các bước, mong muốn, thực tế, ảnh hưởng và cách làm tạm.');
      return;
    }
    if (draft.type === 'QUESTION' && !draft.question.trim()) {
      onError('Nhập nội dung câu hỏi.');
      return;
    }
    if (draft.type === 'IDEA' && (!draft.currentState.trim() || !draft.desired.trim() || !draft.benefit.trim())) {
      onError('Với đề xuất, hãy nhập hiện tại, mong muốn và lợi ích.');
      return;
    }
    if (files.length > 0 && !getSupportStorage()) {
      onError('Chưa cấu hình kho tệp. Gỡ tệp đính kèm hoặc cấu hình bucket rồi gửi lại.');
      return;
    }
    setBusy(true);
    onError('');
    let createdCode = '';
    try {
      const ticket = await createSupportTicket({
        ...draft,
        reporterUid: currentUser.id,
        reporterName: currentUser.fullName,
        reporterEmail: currentUser.email,
        reporterDepartment: currentUser.departmentName || '',
        reporterDepartmentCode: currentUser.departmentCode || '',
        reporterRole: currentUser.role,
        reporterKind: draft.reporterKind,
      });
      createdCode = ticket.code;
      if (files.length > 0) {
        const uid = auth.currentUser?.uid || '';
        if (!uid) throw new Error('Phiên đăng nhập chưa sẵn sàng. Hãy đăng nhập lại rồi gửi phiếu.');
        const prepared = [];
        for (const item of files) {
          const file = await compressImageFile(item.file);
          if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('Tệp vượt quá 100 MB.');
          prepared.push({ item, file, leaf: supportFileLeaf(item.id, file.name) });
        }
        await grantSupportUpload(
          ticket.id,
          prepared.map((row) => ({
            leaf: row.leaf,
            contentType: contentTypeForUpload(row.file),
            size: row.file.size,
          }))
        );
        const attachments: SupportAttachment[] = [];
        try {
          for (const row of prepared) {
            const uploaded = await uploadSupportFile({
              ticketId: ticket.id,
              fileId: row.item.id,
              file: row.file,
              uploaderUid: uid,
              alreadyPrepared: true,
              onProgress: (ratio) => {
                setFiles((prev) => prev.map((entry) => (entry.id === row.item.id ? { ...entry, progress: ratio } : entry)));
              },
            });
            attachments.push({
              id: row.item.id,
              name: uploaded.name,
              contentType: uploaded.contentType,
              size: uploaded.size,
              storagePath: uploaded.storagePath,
            });
          }
        } catch (uploadError) {
          if (attachments.length > 0) {
            await addReporterMessage(ticket, 'Tệp đính kèm khi gửi phiếu.', attachments).catch(() => undefined);
          }
          throw uploadError;
        }
        await addReporterMessage(ticket, 'Tệp đính kèm khi gửi phiếu.', attachments);
      }
      clearSavedDraft();
      setDraft(emptyDraft());
      onCreated(ticket);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const prefix = createdCode ? `Đã tạo phiếu ${createdCode}. ` : '';
      const known = raw.startsWith('Tệp vượt') || raw.startsWith('Chưa cấu hình') || raw.startsWith('Nhập ') || raw.startsWith('Với ') || raw.startsWith('Phiên ') || raw.startsWith('Chưa bật') || raw.startsWith('Email chưa') || raw.startsWith('Tài khoản') || raw.startsWith('Không thấy phiếu') || raw.startsWith('Không cấp') || raw.startsWith('Bạn không') || raw.startsWith('Chỉ nhận') || raw.startsWith('Tên tệp') || raw.startsWith('Mỗi ') || raw.startsWith('Mã phiếu') || raw.startsWith('Cần đăng nhập') || raw.startsWith('Đường dẫn');
      onError(known ? `${prefix}${raw}` : (createdCode ? `${prefix}Phiếu đã lưu nhưng chưa đính kèm được file. Hãy thử lại.` : 'Không gửi được phiếu hoặc tệp đính kèm. Hãy thử lại.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 text-xs">
      <DraftRestoreNotice
        visible={!!savedDraft}
        onDismiss={dismissDraft}
        onRestore={() => {
          if (savedDraft) setDraft({ ...emptyDraft(), ...(savedDraft as Partial<TicketDraft>) });
          dismissDraft();
        }}
      />
      <div>
        <FieldLabel>Loại</FieldLabel>
        <select className={inputClass} value={draft.type} onChange={(e) => set({ type: e.target.value as TicketType })}>
          {TICKET_TYPES.map((type) => (
            <option key={type} value={type}>{TYPE_LABELS[type]}</option>
          ))}
        </select>
      </div>
      <div>
        <FieldLabel>Tiêu đề ngắn</FieldLabel>
        <input className={inputClass} value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} />
      </div>
      <div>
        <FieldLabel>Phân hệ</FieldLabel>
        <select
          className={inputClass}
          value={draft.moduleCode}
          onChange={(e) => {
            const found = SUBSYSTEMS.find((item) => item.code === e.target.value);
            set({ moduleCode: e.target.value, moduleLabel: found?.title || e.target.value });
          }}
        >
          {!SUBSYSTEMS.some((item) => item.code === draft.moduleCode) && (
            <option value={draft.moduleCode}>{draft.moduleLabel}</option>
          )}
          {SUBSYSTEMS.map((item) => (
            <option key={item.code} value={item.code}>{item.number} · {item.title}</option>
          ))}
        </select>
      </div>
      <div>
        <FieldLabel>Mã chứng từ (không bắt buộc)</FieldLabel>
        <input className={inputClass} value={draft.documentCode} onChange={(e) => set({ documentCode: e.target.value })} />
      </div>
      {(draft.type === 'BUG' || draft.type === 'DATA') && (
        <>
          <div>
            <FieldLabel>Các bước đã làm</FieldLabel>
            <textarea className={inputClass} rows={3} value={draft.steps} onChange={(e) => set({ steps: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Mong muốn</FieldLabel>
            <textarea className={inputClass} rows={2} value={draft.expected} onChange={(e) => set({ expected: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Thực tế</FieldLabel>
            <textarea className={inputClass} rows={2} value={draft.actual} onChange={(e) => set({ actual: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <FieldLabel>Ảnh hưởng tới ai</FieldLabel>
              <select className={inputClass} value={draft.impact} onChange={(e) => set({ impact: e.target.value as Impact | '' })}>
                <option value="">Chọn</option>
                {IMPACTS.map((impact) => (
                  <option key={impact} value={impact}>{IMPACT_LABELS[impact]}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel>Có cách làm tạm</FieldLabel>
              <select className={inputClass} value={draft.workaround} onChange={(e) => set({ workaround: e.target.value as Workaround | '' })}>
                <option value="">Chọn</option>
                {WORKAROUNDS.map((item) => (
                  <option key={item} value={item}>{WORKAROUND_LABELS[item]}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <FieldLabel>Lặp lại</FieldLabel>
              <select className={inputClass} value={draft.reproducible} onChange={(e) => set({ reproducible: e.target.value })}>
                <option value="">Chọn</option>
                {REPEAT_OPTIONS.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel>Hạn chót</FieldLabel>
              <input type="date" className={inputClass} value={draft.deadline} onChange={(e) => set({ deadline: e.target.value })} />
            </div>
          </div>
        </>
      )}
      {draft.type === 'QUESTION' && (
        <div>
          <FieldLabel>Nội dung</FieldLabel>
          <textarea className={inputClass} rows={4} value={draft.question} onChange={(e) => set({ question: e.target.value })} />
        </div>
      )}
      {draft.type === 'IDEA' && (
        <>
          <div>
            <FieldLabel>Hiện tại</FieldLabel>
            <textarea className={inputClass} rows={2} value={draft.currentState} onChange={(e) => set({ currentState: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Mong muốn</FieldLabel>
            <textarea className={inputClass} rows={2} value={draft.desired} onChange={(e) => set({ desired: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Lợi ích</FieldLabel>
            <textarea className={inputClass} rows={2} value={draft.benefit} onChange={(e) => set({ benefit: e.target.value })} />
          </div>
          <div>
            <FieldLabel>Số người dùng</FieldLabel>
            <input type="number" min={0} className={inputClass} value={draft.userCount || ''} onChange={(e) => set({ userCount: Number(e.target.value) })} />
          </div>
        </>
      )}
      <AttachmentBox
        files={files}
        recording={Boolean(recording)}
        onAdd={addFiles}
        onRemove={(id) => setFiles((prev) => prev.filter((item) => item.id !== id))}
        onShot={async () => {
          try {
            addFiles([await captureDisplayFrame()]);
          } catch (err) {
            const message = mapCaptureError(err);
            if (message) onError(message);
          }
        }}
        onRecord={async () => {
          if (recording) {
            try {
              const file = await recording.stop();
              setRecording(null);
              if (file.size > 0) addFiles([file]);
            } catch (err) {
              setRecording(null);
              const message = mapCaptureError(err);
              if (message) onError(message);
            }
            return;
          }
          try {
            setRecording(await startDisplayRecording());
          } catch (err) {
            const message = mapCaptureError(err);
            if (message) onError(message);
          }
        }}
      />
      <p className="text-[10px] leading-relaxed text-slate-500">
        Hệ thống tự ghi người gửi, phòng ban, vai trò, địa chỉ màn hình, trình duyệt, kích thước màn hình và phiên bản ứng dụng. Bạn không cần nhập các mục này.
      </p>
      <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60">
        <Send className="h-3.5 w-3.5" /> {busy ? 'Đang gửi...' : 'Gửi phiếu góp ý'}
      </button>
    </form>
  );
}

function AttachmentBox({
  files,
  recording,
  onAdd,
  onRemove,
  onShot,
  onRecord,
}: {
  files: PendingFile[];
  recording: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  onShot: () => void;
  onRecord: () => void;
}) {
  const offerCapture = canOfferDisplayCapture(currentCaptureEnvironment());
  return (
    <div
      className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onAdd(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const images = Array.from(event.clipboardData.files);
        if (images.length) onAdd(images);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700">
          <Paperclip className="h-3.5 w-3.5" /> Chọn tệp
          <input
            type="file"
            className="hidden"
            multiple
            accept={FILE_INPUT_ACCEPT}
            onChange={(event) => {
              onAdd(Array.from(event.target.files || []));
              event.target.value = '';
            }}
          />
        </label>
        {offerCapture && (
          <>
            <button type="button" onClick={onShot} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700">
              <Camera className="h-3.5 w-3.5" /> Chụp màn hình
            </button>
            <button type="button" onClick={onRecord} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700">
              <Video className="h-3.5 w-3.5" /> {recording ? 'Dừng quay' : 'Quay màn hình'}
            </button>
          </>
        )}
      </div>
      {!offerCapture && (
        <p className="mt-2 text-[11px] font-semibold leading-relaxed text-slate-700">{MOBILE_CAPTURE_HINT}</p>
      )}
      <p className="mt-2 text-[10px] text-slate-500">Kéo thả hoặc dán ảnh từ clipboard. Tối đa 10 tệp, mỗi video khoảng 100 MB. Ảnh lớn được nén trước khi tải lên. Ảnh HEIC và video MOV từ máy ảnh vẫn đính kèm được.</p>
      <ul className="mt-2 space-y-1">
        {files.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1">
            <span className="truncate">{item.file.name}</span>
            <span className="shrink-0 text-[10px] text-slate-500">
              {item.progress > 0 ? `${Math.round(item.progress * 100)}%` : `${Math.ceil(item.file.size / 1024)} KB`}
            </span>
            <button type="button" onClick={() => onRemove(item.id)} className="text-slate-400 hover:text-red-600">Gỡ</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TicketList({ tickets, onOpen }: { tickets: SupportTicket[]; onOpen: (id: string) => void }) {
  const [status, setStatus] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [text, setText] = useState('');
  const rows = tickets.filter((ticket) => {
    if (status && ticket.status !== status) return false;
    if (type && ticket.type !== type) return false;
    const blob = `${ticket.code} ${ticket.title} ${ticket.moduleLabel}`.toLowerCase();
    return blob.includes(text.trim().toLowerCase());
  });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {TICKET_STATUSES.map((item) => (
            <option key={item} value={item}>{STATUS_LABELS[item]}</option>
          ))}
        </select>
        <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Mọi loại</option>
          {TICKET_TYPES.map((item) => (
            <option key={item} value={item}>{TYPE_LABELS[item]}</option>
          ))}
        </select>
        <input className={inputClass} placeholder="Tìm mã, tiêu đề" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {rows.length === 0 && <p className="text-xs text-slate-500">Chưa có phiếu phù hợp.</p>}
      {rows.map((ticket) => (
        <button key={ticket.id} type="button" onClick={() => onOpen(ticket.id)} className="w-full rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold text-indigo-700">{ticket.code}</span>
            <span className="text-[10px] font-bold text-slate-500">{ticket.priority} · {STATUS_LABELS[ticket.status]}</span>
          </div>
          <div className="mt-1 font-bold text-slate-900">{ticket.title}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">{ticket.moduleLabel}</div>
          {ticket.unreadForReporter && <div className="mt-1 text-[10px] font-bold text-amber-700">Có phản hồi mới</div>}
        </button>
      ))}
    </div>
  );
}

function TicketThread({
  ticket,
  operator,
  executive,
  departmentCode,
  readOnly,
  onBack,
}: {
  ticket: SupportTicket;
  operator: boolean;
  executive: boolean;
  departmentCode: string;
  readOnly: boolean;
  onBack: () => void;
}) {
  const { currentUser } = useERP();
  const [messages, setMessages] = useState<import('../../support/model').SupportMessage[]>([]);
  const [notes, setNotes] = useState<import('../../support/model').SupportInternalNote[]>([]);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [recording, setRecording] = useState<{ stop: () => Promise<File>; cancel: () => void } | null>(null);
  const recordingRef = useRef<{ stop: () => Promise<File>; cancel: () => void } | null>(null);
  const viewTicketId = useRef(ticket.id);
  viewTicketId.current = ticket.id;
  const [busy, setBusy] = useState(false);
  const [internal, setInternal] = useState(false);
  const [reason, setReason] = useState('');
  const [score, setScore] = useState(0);
  const [error, setError] = useState('');

  const rememberRecording = (next: { stop: () => Promise<File>; cancel: () => void } | null) => {
    recordingRef.current = next;
    setRecording(next);
  };

  useEffect(() => {
    setBody('');
    setFiles([]);
    setError('');
    setInternal(false);
    setBusy(false);
    rememberRecording(null);
    return () => {
      recordingRef.current?.cancel();
      recordingRef.current = null;
    };
  }, [ticket.id]);

  const addFiles = (list: File[]) => {
    if (busy) return;
    const next = [...files];
    for (const file of list) {
      if (next.length >= MAX_ATTACHMENTS) break;
      if (!isAllowedAttachment(file)) {
        setError('Chỉ nhận ảnh (png, jpg, webp, heic) và video (mp4, webm, mov).');
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError('Mỗi video tối đa khoảng 100 MB.');
        continue;
      }
      next.push({ id: crypto.randomUUID().replace(/-/g, ''), file, progress: 0 });
    }
    setFiles(next);
  };

  useEffect(() => {
    const unsub = watchMessages(
      ticket.id,
      operator
        ? { vendor: true }
        : !readOnly
          ? { reporterUid: currentUser?.id }
          : executive
            ? { executive: true }
            : { departmentCode },
      setMessages
    );
    const unsubNotes = operator ? watchInternalNotes(ticket.id, setNotes) : () => undefined;
    if (!readOnly && ticket.unreadForReporter && ticket.reporterUid === auth.currentUser?.uid) {
      markReporterRead(ticket.id).catch(() => undefined);
    }
    if (operator && ticket.unreadForVendor) {
      vendorUpdateTicket(ticket.id, { unreadForVendor: false }).catch(() => undefined);
    }
    return () => {
      unsub();
      unsubNotes();
    };
  }, [ticket.id, ticket.unreadForReporter, ticket.unreadForVendor, ticket.reporterUid, operator, executive, departmentCode, readOnly, currentUser?.id]);

  const attaching = !internal && files.length > 0;
  const messageBody = replyDraftBody(body, attaching ? files.length : 0, internal);

  const send = async () => {
    if (!messageBody || !currentUser || busy) return;
    if (attaching && !getSupportStorage()) {
      setError('Chưa cấu hình kho tệp. Gỡ tệp đính kèm hoặc cấu hình bucket rồi gửi lại.');
      return;
    }
    const sentFor = ticket.id;
    const stillHere = () => viewTicketId.current === sentFor;
    setBusy(true);
    setError('');
    if (attaching) setFiles((prev) => prev.map((entry) => ({ ...entry, progress: 0 })));
    try {
      let attachments: SupportAttachment[] = [];
      if (attaching) {
        const uid = auth.currentUser?.uid || '';
        if (!uid) throw new Error('Phiên đăng nhập chưa sẵn sàng. Hãy đăng nhập lại rồi gửi phiếu.');
        const prepared = [];
        for (const item of files) {
          const file = await compressImageFile(item.file);
          if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('Tệp vượt quá 100 MB.');
          const uploadId = newReplyUploadId();
          prepared.push({ item, file, uploadId, leaf: supportFileLeaf(uploadId, file.name) });
        }
        await grantSupportUpload(
          ticket.id,
          prepared.map((row) => ({
            leaf: row.leaf,
            contentType: contentTypeForUpload(row.file),
            size: row.file.size,
          }))
        );
        for (const row of prepared) {
          const uploaded = await uploadSupportFile({
            ticketId: ticket.id,
            fileId: row.uploadId,
            file: row.file,
            uploaderUid: uid,
            alreadyPrepared: true,
            onProgress: (ratio) => {
              if (!stillHere()) return;
              setFiles((prev) => prev.map((entry) => (entry.id === row.item.id ? { ...entry, progress: ratio } : entry)));
            },
          });
          attachments.push({
            id: row.uploadId,
            name: uploaded.name,
            contentType: uploaded.contentType,
            size: uploaded.size,
            storagePath: uploaded.storagePath,
          });
        }
      }
      if (operator) {
        await addVendorMessage({
          ticket,
          body: messageBody,
          authorUid: currentUser.id,
          internal,
          attachments: attaching ? attachments : undefined,
        });
      } else {
        await addReporterMessage(ticket, messageBody, attachments);
      }
      if (!stillHere()) return;
      setBody('');
      if (attaching) setFiles([]);
    } catch (err) {
      if (stillHere()) setError(replySendError(err));
    } finally {
      if (stillHere()) setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <button type="button" onClick={onBack} className="font-bold text-indigo-700">← Danh sách</button>
      <div className="rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-bold text-indigo-700">{ticket.code}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold">{STATUS_LABELS[ticket.status]}</span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">{ticket.priority}</span>
        </div>
        <h3 className="mt-1 text-sm font-black text-slate-900">{ticket.title}</h3>
        <p className="mt-1 text-[11px] text-slate-500">{TYPE_LABELS[ticket.type]} · {ticket.moduleLabel}{ticket.documentCode ? ` · ${ticket.documentCode}` : ''}</p>
        <Detail ticket={ticket} />
        {unthreadedTicketAttachments(ticket, messages).map((file) => (
          <AttachmentLink key={file.storagePath} file={file} />
        ))}
        <p className="mt-2 text-[10px] text-slate-500">
          Phản hồi trước {formatWhen(ticket.slaResponseDueAt)}
          {ticket.slaFixDueAt ? ` · Xử lý trước ${formatWhen(ticket.slaFixDueAt)}` : ' · Hạn xử lý theo kế hoạch'}
          {ticket.reopenCount > 0 ? ` · Mở lại ${ticket.reopenCount} lần` : ''}
        </p>
      </div>
      <div className="space-y-2">
        {messages.map((message) => (
          <div key={message.id} className={`rounded-xl border px-3 py-2 ${message.authorRole === 'VENDOR' ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
            <div className="font-bold text-slate-900">{message.authorRole === 'VENDOR' ? SUPPORT_VENDOR_NAME : message.authorName}</div>
            <div className="whitespace-pre-wrap text-slate-700">{message.body}</div>
            {visibleMessageAttachments(ticket, message.attachments).map((file) => (
              <AttachmentLink key={file.storagePath || file.id} file={file} />
            ))}
            <div className="mt-1 text-[10px] text-slate-400">{formatWhen(message.createdAt)}</div>
          </div>
        ))}
        {operator && notes.map((note) => (
          <div key={note.id} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2">
            <div className="font-bold text-amber-950">Ghi chú nội bộ · {SUPPORT_VENDOR_NAME}</div>
            <div className="whitespace-pre-wrap">{note.body}</div>
          </div>
        ))}
      </div>
      {error && <div className="rounded-lg bg-red-50 px-2 py-1 font-semibold text-red-800">{error}</div>}
      {!readOnly && ticket.status === 'WAITING_CONFIRM' && ticket.reporterUid === auth.currentUser?.uid && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="font-bold text-emerald-900">Đội ngũ triển khai đang chờ bạn xác nhận</div>
          <div>
            <FieldLabel>Mức hài lòng (không bắt buộc)</FieldLabel>
            <select className={inputClass} value={score} onChange={(e) => setScore(Number(e.target.value))}>
              <option value={0}>Bỏ qua</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>{n}/5</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => confirmTicketOk(ticket.id, score).catch((err) => setError(err instanceof Error ? err.message : 'Không đóng được phiếu.'))}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white"
          >
            Đã ổn
          </button>
          <textarea className={inputClass} rows={2} placeholder="Lý do chưa ổn" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button
            type="button"
            onClick={() => {
              if (!reason.trim()) {
                setError('Nhập lý do chưa ổn.');
                return;
              }
              confirmTicketNotOk(ticket.id, reason, ticket.reopenCount).catch((err) => setError(err instanceof Error ? err.message : 'Không mở lại được phiếu.'));
            }}
            className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-bold text-amber-900"
          >
            Chưa ổn
          </button>
        </div>
      )}
      {!readOnly && (
        <div className="space-y-2">
          <textarea className={inputClass} rows={3} placeholder="Nhập tin nhắn" value={body} disabled={busy} onChange={(e) => setBody(e.target.value)} />
          {!internal && (
            <AttachmentBox
              files={files}
              recording={Boolean(recording)}
              onAdd={addFiles}
              onRemove={(id) => {
                if (!busy) setFiles((prev) => prev.filter((item) => item.id !== id));
              }}
              onShot={async () => {
                if (busy) return;
                try {
                  addFiles([await captureDisplayFrame()]);
                } catch (err) {
                  const message = mapCaptureError(err);
                  if (message) setError(message);
                }
              }}
              onRecord={async () => {
                if (busy) return;
                if (recording) {
                  try {
                    const file = await recording.stop();
                    rememberRecording(null);
                    if (file.size > 0) addFiles([file]);
                  } catch (err) {
                    rememberRecording(null);
                    const message = mapCaptureError(err);
                    if (message) setError(message);
                  }
                  return;
                }
                try {
                  rememberRecording(await startDisplayRecording());
                } catch (err) {
                  const message = mapCaptureError(err);
                  if (message) setError(message);
                }
              }}
            />
          )}
          {operator && (
            <label className="flex items-center gap-2 font-semibold text-amber-900">
              <input
                type="checkbox"
                checked={internal}
                disabled={busy}
                onChange={(e) => {
                  const next = e.target.checked;
                  setInternal(next);
                  if (next && recordingRef.current) {
                    recordingRef.current.cancel();
                    rememberRecording(null);
                  }
                }}
              />
              Ghi chú nội bộ (người gửi phiếu không thấy)
            </label>
          )}
          <button type="button" onClick={() => void send()} disabled={busy || !messageBody} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white disabled:opacity-60">
            {busy ? 'Đang gửi...' : 'Gửi'}
          </button>
        </div>
      )}
      {readOnly && <p className="text-[11px] text-slate-500">Bạn đang xem phiếu của người khác, chỉ được đọc.</p>}
    </div>
  );
}

function Detail({ ticket }: { ticket: SupportTicket }) {
  const lines: string[] = [];
  if (ticket.steps) lines.push(`Các bước đã làm: ${ticket.steps}`);
  if (ticket.expected) lines.push(`Mong muốn: ${ticket.expected}`);
  if (ticket.actual) lines.push(`Thực tế: ${ticket.actual}`);
  if (ticket.impact) lines.push(`Ảnh hưởng: ${IMPACT_LABELS[ticket.impact]}`);
  if (ticket.workaround) lines.push(`Cách làm tạm: ${WORKAROUND_LABELS[ticket.workaround]}`);
  if (ticket.reproducible) lines.push(`Lặp lại: ${ticket.reproducible}`);
  if (ticket.deadline) lines.push(`Hạn chót: ${ticket.deadline}`);
  if (ticket.question) lines.push(ticket.question);
  if (ticket.currentState) lines.push(`Hiện tại: ${ticket.currentState}`);
  if (ticket.desired) lines.push(`Mong muốn: ${ticket.desired}`);
  if (ticket.benefit) lines.push(`Lợi ích: ${ticket.benefit}`);
  if (ticket.userCount) lines.push(`Số người dùng: ${ticket.userCount}`);
  if (ticket.reopenReason) lines.push(`Lý do mở lại: ${ticket.reopenReason}`);
  if (!lines.length) return null;
  return <div className="mt-2 whitespace-pre-wrap text-slate-700">{lines.join('\n')}</div>;
}

function AttachmentLink({ file }: { file: SupportAttachment }) {
  const [problem, setProblem] = useState('');
  return (
    <button
      type="button"
      className="mt-1 block text-left font-semibold text-indigo-700 underline"
      onClick={() => {
        const popup = window.open('', '_blank');
        if (popup) popup.opener = null;
        setProblem('');
        void blobUrlFor(file.storagePath)
          .then((url) => {
            if (popup) popup.location.href = url;
            else window.location.assign(url);
            window.setTimeout(() => URL.revokeObjectURL(url), 120000);
          })
          .catch((error: unknown) => {
            popup?.close();
            setProblem(error instanceof Error ? error.message : 'Không mở được tệp.');
          });
      }}
    >
      {problem || file.name}
    </button>
  );
}

function SupportCenter({
  tickets,
  operator,
  onOpen,
}: {
  tickets: SupportTicket[];
  operator: boolean;
  onOpen: (id: string) => void;
}) {
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [type, setType] = useState('');
  const [moduleCode, setModuleCode] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [assignee, setAssignee] = useState('');
  const [fixVersion, setFixVersion] = useState('');
  const [duplicateOf, setDuplicateOf] = useState('');
  const [nextStatus, setNextStatus] = useState<TicketStatus | ''>('');
  const [nextPriority, setNextPriority] = useState<Priority | ''>('');
  const [selected, setSelected] = useState('');

  const rows = tickets.filter((ticket) => {
    if (status && ticket.status !== status) return false;
    if (priority && ticket.priority !== priority) return false;
    if (type && ticket.type !== type) return false;
    if (moduleCode && ticket.moduleCode !== moduleCode) return false;
    if (!overdueOnly) return true;
    const waitingReply = !ticket.firstResponseAt && isPastDue(ticket.slaResponseDueAt);
    const waitingFix = Boolean(ticket.slaFixDueAt) && ticket.status !== 'CLOSED' && isPastDue(ticket.slaFixDueAt);
    return waitingReply || waitingFix;
  });

  const counts = useMemo(() => {
    const byStatus = Object.fromEntries(TICKET_STATUSES.map((item) => [item, 0])) as Record<TicketStatus, number>;
    const byPriority = Object.fromEntries(PRIORITIES.map((item) => [item, 0])) as Record<Priority, number>;
    let responseTotal = 0;
    let responseCount = 0;
    for (const ticket of tickets) {
      byStatus[ticket.status] += 1;
      byPriority[ticket.priority] += 1;
      if (ticket.firstResponseAt) {
        responseTotal += new Date(ticket.firstResponseAt).getTime() - new Date(ticket.createdAt).getTime();
        responseCount += 1;
      }
    }
    return { byStatus, byPriority, avgHours: responseCount ? responseTotal / responseCount / 36e5 : 0 };
  }, [tickets]);

  const overdue = tickets.filter((ticket) => {
    const waitingReply = !ticket.firstResponseAt && isPastDue(ticket.slaResponseDueAt);
    const waitingFix = Boolean(ticket.slaFixDueAt) && ticket.status !== 'CLOSED' && isPastDue(ticket.slaFixDueAt);
    return waitingReply || waitingFix;
  });

  const apply = async () => {
    if (!selected) return;
    const patch: Parameters<typeof vendorUpdateTicket>[1] = {};
    if (nextStatus) patch.status = nextStatus;
    if (nextPriority) {
      patch.priority = nextPriority;
      patch.priorityOverridden = true;
    }
    if (assignee.trim()) patch.assigneeName = assignee.trim();
    if (fixVersion.trim()) patch.fixVersion = fixVersion.trim();
    if (duplicateOf.trim()) patch.duplicateOf = duplicateOf.trim();
    await vendorUpdateTicket(selected, patch);
  };

  const exportCsv = () => {
    downloadCsv('trung-tam-ho-tro.csv', [
      ['Mã', 'Loại', 'Tiêu đề', 'Trạng thái', 'Ưu tiên', 'Phân hệ', 'Người gửi', 'Phòng ban', 'Tạo lúc', 'Hạn phản hồi', 'Hạn xử lý', 'Phụ trách', 'Phiên bản xử lý', 'Trùng với'],
      ...rows.map((ticket) => [
        ticket.code,
        TYPE_LABELS[ticket.type],
        ticket.title,
        STATUS_LABELS[ticket.status],
        ticket.priority,
        ticket.moduleLabel,
        ticket.reporterName,
        ticket.reporterDepartment,
        formatWhen(ticket.createdAt),
        formatWhen(ticket.slaResponseDueAt),
        ticket.slaFixDueAt ? formatWhen(ticket.slaFixDueAt) : 'Theo kế hoạch',
        ticket.assigneeName,
        ticket.fixVersion,
        ticket.duplicateOf,
      ]),
    ]);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {TICKET_STATUSES.map((item) => (
          <div key={item} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-bold uppercase text-slate-500">{STATUS_LABELS[item]}</div>
            <div className="font-mono text-lg font-black">{counts.byStatus[item]}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-[11px]">
        {PRIORITIES.map((item) => (
          <span key={item} className="rounded-full bg-amber-100 px-2 py-1 font-bold text-amber-950">{item}: {counts.byPriority[item]}</span>
        ))}
        <span className="rounded-full bg-slate-100 px-2 py-1 font-bold">Phản hồi đầu trung bình: {counts.avgHours ? `${counts.avgHours.toFixed(1)} giờ` : 'chưa có'}</span>
      </div>
      {overdue.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-2">
          <div className="font-bold text-red-800">Quá hạn ({overdue.length})</div>
          {overdue.slice(0, 6).map((ticket) => (
            <button key={ticket.id} type="button" onClick={() => onOpen(ticket.id)} className="block text-left font-semibold text-red-900 hover:underline">
              {ticket.code} · {ticket.title}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Trạng thái</option>
          {TICKET_STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABELS[item]}</option>)}
        </select>
        <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Ưu tiên</option>
          {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Loại</option>
          {TICKET_TYPES.map((item) => <option key={item} value={item}>{TYPE_LABELS[item]}</option>)}
        </select>
        <select className={inputClass} value={moduleCode} onChange={(e) => setModuleCode(e.target.value)}>
          <option value="">Phân hệ</option>
          {SUBSYSTEMS.map((item) => <option key={item.code} value={item.code}>{item.number}</option>)}
        </select>
        <label className="flex items-center gap-1 font-semibold">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Quá hạn
        </label>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={exportCsv} className="rounded-lg border border-slate-300 px-2 py-1 font-bold">Xuất CSV / Excel</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-slate-100 font-bold uppercase text-slate-600">
            <tr>
              <th className="p-2">Mã</th>
              <th className="p-2">Tiêu đề</th>
              <th className="p-2">Ưu tiên</th>
              <th className="p-2">Trạng thái</th>
              <th className="p-2">Người gửi</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((ticket) => (
              <tr key={ticket.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => onOpen(ticket.id)}>
                <td className="p-2 font-mono font-bold text-indigo-700">{ticket.code}{ticket.unreadForVendor ? ' •' : ''}</td>
                <td className="p-2">{ticket.title}</td>
                <td className="p-2">{ticket.priority}</td>
                <td className="p-2">{STATUS_LABELS[ticket.status]}</td>
                <td className="p-2">{ticket.reporterName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {operator && (
        <div className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-3">
          <select className={inputClass} value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">Chọn phiếu để cập nhật</option>
            {rows.map((ticket) => <option key={ticket.id} value={ticket.id}>{ticket.code}</option>)}
          </select>
          <select className={inputClass} value={nextStatus} onChange={(e) => setNextStatus(e.target.value as TicketStatus | '')}>
            <option value="">Giữ trạng thái</option>
            {TICKET_STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABELS[item]}</option>)}
          </select>
          <select className={inputClass} value={nextPriority} onChange={(e) => setNextPriority(e.target.value as Priority | '')}>
            <option value="">Giữ ưu tiên</option>
            {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input className={inputClass} placeholder="Người phụ trách" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
          <input className={inputClass} placeholder="Phiên bản xử lý / PR / commit" value={fixVersion} onChange={(e) => setFixVersion(e.target.value)} />
          <input className={inputClass} placeholder="Trùng với mã GY-...." value={duplicateOf} onChange={(e) => setDuplicateOf(e.target.value)} />
          <button type="button" onClick={() => apply().catch(() => undefined)} className="rounded-lg bg-slate-900 px-3 py-2 font-bold text-white">Lưu cập nhật</button>
        </div>
      )}
      {!operator && <p className="text-[11px] text-slate-500">Bạn xem phiếu của phạm vi được cấp. Chỉ đội hỗ trợ được đổi trạng thái và ghi chú nội bộ.</p>}
    </div>
  );
}

export function SupportSidebarButton() {
  const { currentUser } = useERP();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!currentUser || !auth.currentUser) return;
    return watchMyTickets(auth.currentUser.uid, (rows) => {
      setUnread(rows.filter((ticket) => ticket.unreadForReporter).length);
    }, () => setUnread(0));
  }, [currentUser]);
  return (
    <button
      type="button"
      onClick={() => openSupportDesk(unread > 0 ? 'mine' : 'compose')}
      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-bold text-indigo-800 hover:bg-indigo-50"
    >
      <span className="inline-flex items-center gap-2"><LifeBuoy className="h-3.5 w-3.5" /> Góp ý & Hỗ trợ</span>
      {unread > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-black text-slate-900">{unread}</span>}
    </button>
  );
}
