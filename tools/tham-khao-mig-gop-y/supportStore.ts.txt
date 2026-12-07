import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
  type UpdateData,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  formatTicketCode,
  computePriority,
  SUPPORT_VENDOR_NAME,
  type Impact,
  type Priority,
  type ReporterKind,
  type SupportAttachment,
  type SupportInternalNote,
  type SupportMessage,
  type SupportTicket,
  type TicketStatus,
  type TicketType,
  type Workaround,
} from '../support/model';
import { mergeSupportAttachments } from '../support/attachmentAccess';
import { computeSla } from '../support/sla';
import { APP_BUILD_TIME, APP_VERSION } from '../support/buildInfo';

export interface TicketDraft {
  type: TicketType;
  title: string;
  moduleCode: string;
  moduleLabel: string;
  documentCode: string;
  steps: string;
  expected: string;
  actual: string;
  impact: Impact | '';
  workaround: Workaround | '';
  reproducible: string;
  deadline: string;
  question: string;
  currentState: string;
  desired: string;
  benefit: string;
  userCount: number;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterDepartment: string;
  reporterDepartmentCode: string;
  reporterRole: string;
  reporterKind: ReporterKind;
  route: string;
}

export function buildTicketRecord(code: string, draft: TicketDraft, now = new Date()): SupportTicket {
  const priority = computePriority(draft);
  const sla = computeSla(priority, now);
  const iso = now.toISOString();
  const departmentCode = draft.reporterKind === 'STAFF' ? draft.reporterDepartmentCode : '';
  return {
    id: code,
    code,
    type: draft.type,
    title: draft.title.trim(),
    moduleCode: draft.moduleCode,
    moduleLabel: draft.moduleLabel,
    documentCode: draft.documentCode.trim(),
    steps: draft.steps.trim(),
    expected: draft.expected.trim(),
    actual: draft.actual.trim(),
    impact: draft.impact,
    workaround: draft.workaround,
    reproducible: draft.reproducible.trim(),
    deadline: draft.deadline.trim(),
    question: draft.question.trim(),
    currentState: draft.currentState.trim(),
    desired: draft.desired.trim(),
    benefit: draft.benefit.trim(),
    userCount: Number(draft.userCount) || 0,
    status: 'NEW',
    priority,
    priorityOverridden: false,
    assigneeUid: '',
    assigneeName: '',
    duplicateOf: '',
    fixVersion: '',
    reopenCount: 0,
    reopenReason: '',
    satisfaction: 0,
    reporterUid: draft.reporterUid,
    reporterName: draft.reporterName,
    reporterEmail: draft.reporterEmail.trim().toLowerCase(),
    reporterDepartment: draft.reporterDepartment,
    reporterDepartmentCode: draft.reporterDepartmentCode,
    reporterRole: draft.reporterRole,
    reporterKind: draft.reporterKind,
    departmentCode,
    route: draft.route,
    url: typeof window === 'undefined' ? draft.route : window.location.href,
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
    screenSize:
      typeof window === 'undefined'
        ? ''
        : `${window.screen.width}x${window.screen.height} / viewport ${window.innerWidth}x${window.innerHeight}`,
    appVersion: `${APP_VERSION} @ ${APP_BUILD_TIME}`,
    createdAt: iso,
    updatedAt: iso,
    lastMessageAt: iso,
    lastMessageFrom: 'REPORTER',
    firstResponseAt: '',
    closedAt: '',
    slaResponseDueAt: sla.responseDueAt,
    slaFixDueAt: sla.fixDueAt,
    unreadForReporter: false,
    unreadForVendor: true,
    attachments: [],
  };
}

export async function createSupportTicket(draft: TicketDraft): Promise<SupportTicket> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Phiên đăng nhập chưa sẵn sàng. Hãy đăng nhập lại rồi gửi phiếu.');
  const counterRef = doc(db, 'support_counters', 'tickets');
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const next = (snap.exists() ? Number(snap.data().value) : 0) + 1;
    const code = formatTicketCode(next);
    const ticket = buildTicketRecord(code, { ...draft, reporterUid: uid });
    tx.set(counterRef, { value: next });
    tx.set(doc(db, 'support_tickets', code), ticket);
    return ticket;
  });
}

export function watchMyTickets(
  reporterUid: string,
  onData: (tickets: SupportTicket[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'support_tickets'),
    where('reporterUid', '==', reporterUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((item) => item.data() as SupportTicket);
      rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      onData(rows);
    },
    (error) => onError?.(error.message)
  );
}

export function watchDepartmentTickets(
  departmentCode: string,
  onData: (tickets: SupportTicket[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(
    collection(db, 'support_tickets'),
    where('departmentCode', '==', departmentCode),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((item) => item.data() as SupportTicket);
      rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      onData(rows);
    },
    (error) => onError?.(error.message)
  );
}

export function watchAllTickets(
  onData: (tickets: SupportTicket[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(collection(db, 'support_tickets'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((item) => item.data() as SupportTicket);
      rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      onData(rows);
    },
    (error) => onError?.(error.message)
  );
}

export function watchMessages(
  ticketId: string,
  access: { vendor?: boolean; executive?: boolean; reporterUid?: string; departmentCode?: string },
  onData: (messages: SupportMessage[]) => void
): Unsubscribe {
  const base = collection(db, 'support_tickets', ticketId, 'messages');
  const q = access.vendor
    ? query(base, limit(200))
    : access.executive
      ? query(base, where('internal', '==', false), limit(200))
      : access.departmentCode
        ? query(base, where('internal', '==', false), where('departmentCode', '==', access.departmentCode), limit(200))
        : query(base, where('internal', '==', false), where('reporterUid', '==', access.reporterUid || ''), limit(200));
  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map((item) => item.data() as SupportMessage);
    rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    onData(rows);
  });
}

export function watchInternalNotes(
  ticketId: string,
  onData: (notes: SupportInternalNote[]) => void
): Unsubscribe {
  const q = query(collection(db, 'support_tickets', ticketId, 'internal_notes'), limit(100));
  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map((item) => item.data() as SupportInternalNote);
    rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    onData(rows);
  });
}

export async function addReporterMessage(ticket: SupportTicket, body: string, attachments: SupportAttachment[]) {
  const now = new Date().toISOString();
  const message: SupportMessage = {
    id: crypto.randomUUID(),
    ticketId: ticket.id,
    authorUid: ticket.reporterUid,
    authorName: ticket.reporterName,
    authorRole: 'REPORTER',
    body: body.trim(),
    internal: false,
    reporterUid: ticket.reporterUid,
    departmentCode: ticket.departmentCode,
    attachments,
    createdAt: now,
  };
  const ticketRef = doc(db, 'support_tickets', ticket.id);
  await runTransaction(db, async (tx) => {
    const snap = attachments.length > 0 ? await tx.get(ticketRef) : null;
    tx.set(doc(db, 'support_tickets', ticket.id, 'messages', message.id), message);
    const patch: UpdateData<DocumentData> = {
      unreadForVendor: true,
      lastMessageAt: now,
      lastMessageFrom: 'REPORTER',
      updatedAt: now,
    };
    if (snap) patch.attachments = mergeSupportAttachments(snap.data()?.attachments, attachments);
    tx.update(ticketRef, patch);
  });
}

export async function markReporterRead(ticketId: string) {
  await updateDoc(doc(db, 'support_tickets', ticketId), {
    unreadForReporter: false,
    updatedAt: new Date().toISOString(),
  });
}

export async function confirmTicketOk(ticketId: string, satisfaction: number) {
  const now = new Date().toISOString();
  const patch: Record<string, string | number | boolean> = {
    status: 'CLOSED',
    updatedAt: now,
    closedAt: now,
  };
  if (satisfaction >= 1 && satisfaction <= 5) patch.satisfaction = satisfaction;
  await updateDoc(doc(db, 'support_tickets', ticketId), patch);
}

export async function confirmTicketNotOk(ticketId: string, reason: string, reopenCount: number) {
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'support_tickets', ticketId), {
    status: 'REOPENED',
    reopenCount: reopenCount + 1,
    reopenReason: reason.trim(),
    updatedAt: now,
    unreadForVendor: true,
  });
}

export async function vendorUpdateTicket(
  ticketId: string,
  patch: Partial<Pick<SupportTicket, 'status' | 'priority' | 'assigneeName' | 'assigneeUid' | 'duplicateOf' | 'fixVersion' | 'unreadForVendor'>> & {
    priorityOverridden?: boolean;
  }
) {
  await updateDoc(doc(db, 'support_tickets', ticketId), {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

export async function addVendorMessage(params: {
  ticket: SupportTicket;
  body: string;
  authorUid: string;
  attachments?: SupportAttachment[];
  internal?: boolean;
  status?: TicketStatus;
  priority?: Priority;
}) {
  const now = new Date().toISOString();
  if (params.internal) {
    const note: SupportInternalNote = {
      id: crypto.randomUUID(),
      ticketId: params.ticket.id,
      authorUid: params.authorUid,
      authorName: SUPPORT_VENDOR_NAME,
      body: params.body.trim(),
      createdAt: now,
    };
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'support_tickets', params.ticket.id, 'internal_notes', note.id), note);
      const ticketPatch: Record<string, string | number | boolean> = { updatedAt: now };
      if (params.status) ticketPatch.status = params.status;
      if (params.priority) {
        ticketPatch.priority = params.priority;
        ticketPatch.priorityOverridden = true;
      }
      tx.update(doc(db, 'support_tickets', params.ticket.id), ticketPatch);
    });
    return;
  }
  const message: SupportMessage = {
    id: crypto.randomUUID(),
    ticketId: params.ticket.id,
    authorUid: params.authorUid,
    authorName: SUPPORT_VENDOR_NAME,
    authorRole: 'VENDOR',
    body: params.body.trim(),
    internal: false,
    reporterUid: params.ticket.reporterUid,
    departmentCode: params.ticket.departmentCode,
    attachments: params.attachments || [],
    createdAt: now,
  };
  const ticketRef = doc(db, 'support_tickets', params.ticket.id);
  const attachments = params.attachments || [];
  await runTransaction(db, async (tx) => {
    const snap = attachments.length > 0 ? await tx.get(ticketRef) : null;
    tx.set(doc(db, 'support_tickets', params.ticket.id, 'messages', message.id), message);
    const ticketPatch: UpdateData<DocumentData> = {
      unreadForReporter: true,
      unreadForVendor: false,
      lastMessageAt: now,
      lastMessageFrom: 'VENDOR',
      updatedAt: now,
    };
    if (!params.ticket.firstResponseAt) ticketPatch.firstResponseAt = now;
    if (params.status) ticketPatch.status = params.status;
    if (params.priority) {
      ticketPatch.priority = params.priority;
      ticketPatch.priorityOverridden = true;
    }
    if (snap) ticketPatch.attachments = mergeSupportAttachments(snap.data()?.attachments, attachments);
    tx.update(ticketRef, ticketPatch);
  });
}

export { SUPPORT_VENDOR_NAME };
