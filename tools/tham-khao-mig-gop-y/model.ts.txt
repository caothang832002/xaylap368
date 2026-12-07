export const SUPPORT_VENDOR_NAME = 'Đội ngũ triển khai MIG';

export const TICKET_TYPES = ['BUG', 'QUESTION', 'IDEA', 'DATA'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_STATUSES = [
  'NEW',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING_CONFIRM',
  'CLOSED',
  'REOPENED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const IMPACTS = ['SELF', 'DEPARTMENT', 'MANY'] as const;
export type Impact = (typeof IMPACTS)[number];

export const WORKAROUNDS = ['YES', 'NO'] as const;
export type Workaround = (typeof WORKAROUNDS)[number];

export type ReporterKind = 'STAFF' | 'CUSTOMER' | 'PARTNER';

export interface SupportAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  storagePath: string;
}

export interface SupportTicket {
  id: string;
  code: string;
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
  status: TicketStatus;
  priority: Priority;
  priorityOverridden: boolean;
  assigneeUid: string;
  assigneeName: string;
  duplicateOf: string;
  fixVersion: string;
  reopenCount: number;
  reopenReason: string;
  satisfaction: number;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterDepartment: string;
  reporterDepartmentCode: string;
  reporterRole: string;
  reporterKind: ReporterKind;
  departmentCode: string;
  route: string;
  url: string;
  userAgent: string;
  screenSize: string;
  appVersion: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
  lastMessageFrom: 'REPORTER' | 'VENDOR' | '';
  firstResponseAt: string;
  closedAt: string;
  slaResponseDueAt: string;
  slaFixDueAt: string;
  unreadForReporter: boolean;
  unreadForVendor: boolean;
  /** Tệp được công nhận. Đường dẫn không có trong danh sách này không hiện trên phiếu. */
  attachments?: SupportAttachment[];
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  authorUid: string;
  authorName: string;
  authorRole: 'REPORTER' | 'VENDOR';
  body: string;
  internal: boolean;
  reporterUid: string;
  departmentCode: string;
  attachments: SupportAttachment[];
  createdAt: string;
}

export interface SupportInternalNote {
  id: string;
  ticketId: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export const TYPE_LABELS: Record<TicketType, string> = {
  BUG: 'Lỗi – phần mềm chạy sai',
  QUESTION: 'Câu hỏi – cần hướng dẫn',
  IDEA: 'Đề xuất cải tiến',
  DATA: 'Dữ liệu sai cần chỉnh',
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  NEW: 'Mới',
  ACCEPTED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang xử lý',
  WAITING_CONFIRM: 'Chờ MIG xác nhận',
  CLOSED: 'Đã đóng',
  REOPENED: 'Mở lại',
};

export const IMPACT_LABELS: Record<Impact, string> = {
  SELF: 'Chỉ mình tôi',
  DEPARTMENT: 'Cả bộ phận',
  MANY: 'Nhiều bộ phận hoặc khách hàng',
};

export const WORKAROUND_LABELS: Record<Workaround, string> = {
  YES: 'Có',
  NO: 'Không',
};

export const REPEAT_OPTIONS = ['Luôn lặp lại', 'Thỉnh thoảng', 'Chỉ một lần', 'Chưa rõ'] as const;

export function formatTicketCode(sequence: number): string {
  return `GY-${String(sequence).padStart(4, '0')}`;
}

export function computePriority(input: {
  type: TicketType;
  impact?: Impact | '';
  workaround?: Workaround | '';
}): Priority {
  if (input.type === 'QUESTION' || input.type === 'IDEA') return 'P4';
  if (input.impact === 'MANY' && input.workaround === 'NO') return 'P1';
  if (
    (input.impact === 'MANY' && input.workaround === 'YES') ||
    (input.impact === 'DEPARTMENT' && input.workaround === 'NO')
  ) {
    return 'P2';
  }
  return 'P3';
}

const STATUS_ALIASES: Record<string, TicketStatus> = {
  new: 'NEW',
  moi: 'NEW',
  'mới': 'NEW',
  accepted: 'ACCEPTED',
  'da-tiep-nhan': 'ACCEPTED',
  'đã tiếp nhận': 'ACCEPTED',
  in_progress: 'IN_PROGRESS',
  progress: 'IN_PROGRESS',
  'dang-xu-ly': 'IN_PROGRESS',
  'đang xử lý': 'IN_PROGRESS',
  waiting: 'WAITING_CONFIRM',
  waiting_confirm: 'WAITING_CONFIRM',
  'cho-xac-nhan': 'WAITING_CONFIRM',
  'chờ mig xác nhận': 'WAITING_CONFIRM',
  closed: 'CLOSED',
  'da-dong': 'CLOSED',
  'đã đóng': 'CLOSED',
  reopened: 'REOPENED',
  reopen: 'REOPENED',
  'mo-lai': 'REOPENED',
  'mở lại': 'REOPENED',
};

export function parseTicketStatus(raw: string): TicketStatus | null {
  const key = raw.trim().toLowerCase();
  if ((TICKET_STATUSES as readonly string[]).includes(key.toUpperCase())) {
    return key.toUpperCase() as TicketStatus;
  }
  return STATUS_ALIASES[key] || null;
}

export function parsePriority(raw: string): Priority | null {
  const value = raw.trim().toUpperCase();
  return (PRIORITIES as readonly string[]).includes(value) ? (value as Priority) : null;
}
