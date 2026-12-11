// SX-9 (docs/73): hàm thuần — trạng thái tiến độ của cấu kiện IFC theo công việc tiến độ đã gắn (TN-8) và lũy kế nghiệm thu (M3).
// Chỉ để HIỆN (tô màu, đối chiếu): không ghi gì, không đổi % tiến độ, không đổi số nghiệm thu hay thanh toán.
// Tệp này không phụ thuộc Node để giao diện dùng chung nhãn và màu.

export const TASK_STATES = ['CHUA_LAM', 'DANG_LAM', 'DA_XONG', 'DA_NGHIEM_THU'] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const ELEMENT_STATES = ['CHUA_GAN', ...TASK_STATES] as const;
export type ElementState = (typeof ELEMENT_STATES)[number];

export const ELEMENT_STATE_LABELS: Record<ElementState, string> = {
  CHUA_GAN: 'Chưa gắn tiến độ',
  CHUA_LAM: 'Chưa làm',
  DANG_LAM: 'Đang làm',
  DA_XONG: 'Làm xong, chưa nghiệm thu',
  DA_NGHIEM_THU: 'Đã nghiệm thu',
};

/** Màu tô trên bộ xem 3D. Chưa gắn tiến độ để xám nhạt, mờ, để nổi phần đã gắn. */
export const ELEMENT_STATE_COLORS: Record<ElementState, string> = {
  CHUA_GAN: '#c7ccd3',
  CHUA_LAM: '#9aa5b1',
  DANG_LAM: '#f0b429',
  DA_XONG: '#3b82f6',
  DA_NGHIEM_THU: '#2f9e44',
};

export const FULL_BP = 10_000;

/**
 * Trạng thái của một công việc tiến độ: đã nghiệm thu (theo lũy kế nghiệm thu) > làm xong (100% hoặc có ngày kết thúc thực tế)
 * > đang làm (có % thực tế hoặc có ngày bắt đầu thực tế) > chưa làm.
 */
export function taskState(input: { accepted: boolean; actualBp: number; actualStart: Date | string | null; actualEnd: Date | string | null }): TaskState {
  if (input.accepted) return 'DA_NGHIEM_THU';
  if (input.actualBp >= FULL_BP || input.actualEnd) return 'DA_XONG';
  if (input.actualBp > 0 || input.actualStart) return 'DANG_LAM';
  return 'CHUA_LAM';
}

/**
 * Trạng thái của cấu kiện gắn với nhiều công việc: mọi việc đã nghiệm thu → đã nghiệm thu; mọi việc đã xong trở lên → xong;
 * mọi việc chưa làm → chưa làm; còn lại → đang làm. Không gắn việc nào → chưa gắn.
 */
export function elementState(states: readonly TaskState[]): ElementState {
  if (!states.length) return 'CHUA_GAN';
  if (states.every((s) => s === 'DA_NGHIEM_THU')) return 'DA_NGHIEM_THU';
  if (states.every((s) => s === 'DA_NGHIEM_THU' || s === 'DA_XONG')) return 'DA_XONG';
  if (states.every((s) => s === 'CHUA_LAM')) return 'CHUA_LAM';
  return 'DANG_LAM';
}

export interface AcceptTask {
  id: string;
  start: Date;
  end: Date;
  sortOrder: number;
  /** Dòng BOQ gắn với công việc và khối lượng kế hoạch (bigint × 10.000). */
  lines: readonly { lineKey: string; planned: bigint }[];
}

export interface AcceptResult {
  /** Mọi dòng có khối lượng kế hoạch > 0 đều đã được lũy kế nghiệm thu phủ đủ. Việc không có dòng nào: `false`. */
  accepted: boolean;
  /** Khối lượng nghiệm thu chia về việc này theo từng dòng BOQ (bigint × 10.000). */
  lines: Map<string, bigint>;
}

/**
 * Chia lũy kế nghiệm thu của hợp đồng (theo dòng BOQ) về các công việc của cùng bản tiến độ: một dòng BOQ gắn nhiều việc thì
 * phủ lần lượt việc bắt đầu sớm hơn trước (ngày bắt đầu, ngày kết thúc, thứ tự, mã) — biên bản nghiệm thu không ghi công việc
 * tiến độ nên đây là cách chia quy ước, ghi rõ trên màn hình.
 */
export function allocateAccepted(tasks: readonly AcceptTask[], accepted: ReadonlyMap<string, bigint>): Map<string, AcceptResult> {
  const order = [...tasks].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime() || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const remaining = new Map(accepted);
  const out = new Map<string, AcceptResult>();
  for (const task of order) {
    const lines = new Map<string, bigint>();
    let covered = true;
    let any = false;
    for (const line of task.lines) {
      const left = remaining.get(line.lineKey) ?? 0n;
      const planned = line.planned > 0n ? line.planned : 0n;
      const take = left > 0n ? (left < planned ? left : planned) : 0n;
      remaining.set(line.lineKey, left - take);
      lines.set(line.lineKey, (lines.get(line.lineKey) ?? 0n) + take);
      if (planned > 0n) {
        any = true;
        if (take < planned) covered = false;
      }
    }
    out.set(task.id, { accepted: any && covered, lines });
  }
  return out;
}

/** Việc tóm tắt: đã nghiệm thu khi có ít nhất một việc con (không tóm tắt) và mọi việc con như vậy đã nghiệm thu. */
export function summaryAccepted(taskId: string, children: ReadonlyMap<string, readonly string[]>, leafAccepted: (id: string) => boolean): boolean {
  const leaves: string[] = [];
  const stack = [...(children.get(taskId) ?? [])];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const sub = children.get(id) ?? [];
    if (sub.length) stack.push(...sub);
    else leaves.push(id);
  }
  return leaves.length > 0 && leaves.every(leafAccepted);
}
