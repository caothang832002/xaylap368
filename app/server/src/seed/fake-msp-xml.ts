// GL-4f (docs/59 mục 3, docs/48 mục M12-2): dựng tệp XML Microsoft Project GIẢ LẬP theo hạng mục – BOQ của một dự án giả lập,
// để lệnh nạp bộ công ty nhập qua ĐÚNG API nhập tiến độ (tien-do/:id/nhap-tep/...). Tệp theo định dạng XML công khai do Microsoft
// Project lưu ("Save As → XML"), như tệp mẫu data/gia-lap/tien-do-mau-msp.xml; không lấy từ tệp thật của 368.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả):
// - Mỗi hạng mục có dòng BOQ (phần việc của 368), hoặc có hạng mục con như vậy, là một việc TÓM TẮT; mã WBS theo mã hạng mục, tên =
//   tên hạng mục (để bước xem trước gợi ý được hạng mục theo mã/tên — không tự gắn, đúng docs/48 mục 12 điểm 7).
// - Dưới mỗi hạng mục, mỗi dòng BOQ gắn hạng mục đó là một việc con; mã WBS = "<mã WBS của hạng mục>.<số thứ tự>", tên = "<mã hiệu> <nội
//   dung>". Các việc con chia đều khoảng ngày của công việc cùng hạng mục trong bản tiến độ đang dùng (GL-4b), nối tiếp nhau
//   bằng liên kết FS (Type = 1, không độ trễ).
// - Mã hạng mục chỉ duy nhất trong cùng hạng mục cha (dự án hai cầu đều có "M1", "T1"), nên mã WBS ghép đường dẫn mã từ gốc bằng
//   dấu chấm: "P1-CAU.M1", việc con "P1-CAU.M1.3".
// - Hạng mục không có khoảng ngày trong bản đang dùng thì lấy khoảng của cả bản đang dùng.
// - Baseline 0 trong tệp trùng ngày kế hoạch (bộ nhập ghi thành baseline NHÁP vì bản mới chưa có baseline nào).
// - Không có chi phí, tài nguyên (bộ nhập bỏ qua các phần đó).

export interface MspWbsNode {
  id: string;
  code: string;
  name: string;
  children?: MspWbsNode[];
}

export interface MspBoqLine {
  wbsNodeId: string;
  code: string | null;
  description: string;
}

export interface MspRange {
  /** Ngày dạng yyyy-mm-dd. */
  start: string;
  end: string;
}

export interface MspBuildInput {
  title: string;
  tree: MspWbsNode[];
  lines: MspBoqLine[];
  /** Khoảng ngày theo hạng mục (từ bản tiến độ đang dùng). */
  ranges: Map<string, MspRange>;
  /** Khoảng ngày dùng khi hạng mục không có trong `ranges`. */
  fallback: MspRange;
}

export interface MspTask {
  uid: number;
  wbs: string;
  name: string;
  level: number;
  start: string;
  end: string;
  summary: boolean;
  predecessorUid: number | null;
}

const DAY_MS = 86_400_000;
const toDay = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Chia khoảng [start, end] (tính cả hai đầu) thành n đoạn liền nhau gần bằng nhau; khoảng ngắn hơn n ngày thì các đoạn cuối dồn vào ngày cuối. */
export function splitRange(range: MspRange, n: number): MspRange[] {
  const s = toDay(range.start);
  const days = Math.max(1, Math.round((toDay(range.end) - s) / DAY_MS) + 1);
  const out: MspRange[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.min(days - 1, Math.floor((i * days) / n));
    const b = Math.max(a, Math.min(days - 1, Math.floor(((i + 1) * days) / n) - 1));
    out.push({ start: fromDay(s + a * DAY_MS), end: fromDay(s + b * DAY_MS) });
  }
  return out;
}

/** Danh sách công việc theo thứ tự cây (việc tóm tắt đứng trước việc con). */
export function buildMspTasks(input: MspBuildInput): MspTask[] {
  const byNode = new Map<string, MspBoqLine[]>();
  for (const l of input.lines) byNode.set(l.wbsNodeId, [...(byNode.get(l.wbsNodeId) ?? []), l]);
  const tasks: MspTask[] = [];
  let uid = 0;

  const hasContent = (n: MspWbsNode): boolean => byNode.has(n.id) || (n.children ?? []).some(hasContent);
  const emit = (n: MspWbsNode, level: number, prefix: string): void => {
    if (!hasContent(n)) return;
    const path = prefix ? `${prefix}.${n.code}` : n.code;
    const summary: MspTask = { uid: ++uid, wbs: path, name: n.name, level, start: '', end: '', summary: true, predecessorUid: null };
    tasks.push(summary);
    const from = tasks.length;
    const own = byNode.get(n.id) ?? [];
    const parts = splitRange(input.ranges.get(n.id) ?? input.fallback, own.length);
    let previous: number | null = null;
    own.forEach((l, i) => {
      const name = [l.code, l.description].filter((x) => x && x.trim()).join(' ');
      const task: MspTask = { uid: ++uid, wbs: `${path}.${i + 1}`, name: name || `Dòng BOQ ${i + 1}`, level: level + 1, start: parts[i].start, end: parts[i].end, summary: false, predecessorUid: previous };
      tasks.push(task);
      previous = task.uid;
    });
    for (const c of n.children ?? []) emit(c, level + 1, path);
    const inside = tasks.slice(from);
    summary.start = inside.reduce((m, t) => (t.start < m ? t.start : m), inside[0].start);
    summary.end = inside.reduce((m, t) => (t.end > m ? t.end : m), inside[0].end);
  };
  for (const root of input.tree) emit(root, 1, '');
  return tasks;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Tệp XML theo định dạng công khai của Microsoft Project. Không có DOCTYPE/ENTITY (bộ nhập từ chối các khai báo đó). */
export function buildMspXml(input: MspBuildInput): { xml: string; tasks: MspTask[] } {
  const tasks = buildMspTasks(input);
  const start = tasks.reduce((m, t) => (t.start < m ? t.start : m), tasks[0]?.start ?? input.fallback.start);
  const finish = tasks.reduce((m, t) => (t.end > m ? t.end : m), tasks[0]?.end ?? input.fallback.end);
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<!-- Tệp GIẢ LẬP do lệnh nạp bộ công ty giả lập dựng từ hạng mục – BOQ của dự án (việc GL-4f). Không phải tệp thật của Xây lắp 368. -->',
    '<Project xmlns="http://schemas.microsoft.com/project">',
    '  <SaveVersion>14</SaveVersion>',
    `  <Title>${esc(input.title)}</Title>`,
    `  <StartDate>${start}T08:00:00</StartDate>`,
    `  <FinishDate>${finish}T17:00:00</FinishDate>`,
    '  <MinutesPerDay>480</MinutesPerDay>',
    '  <Tasks>',
    '    <Task><UID>0</UID><ID>0</ID>',
    `      <Name>${esc(input.title)}</Name><WBS>0</WBS><OutlineLevel>0</OutlineLevel><Summary>1</Summary>`,
    `      <Start>${start}T08:00:00</Start><Finish>${finish}T17:00:00</Finish>`,
    '    </Task>',
  ];
  for (const t of tasks) {
    out.push(
      `    <Task><UID>${t.uid}</UID><ID>${t.uid}</ID>`,
      `      <Name>${esc(t.name)}</Name><WBS>${esc(t.wbs)}</WBS><OutlineLevel>${t.level}</OutlineLevel>`,
      `      <Start>${t.start}T08:00:00</Start><Finish>${t.end}T17:00:00</Finish>`,
      `      <Milestone>0</Milestone><Summary>${t.summary ? 1 : 0}</Summary><Critical>0</Critical><PercentComplete>0</PercentComplete>`,
    );
    if (t.predecessorUid !== null) out.push(`      <PredecessorLink><PredecessorUID>${t.predecessorUid}</PredecessorUID><Type>1</Type><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`);
    out.push(`      <Baseline><Number>0</Number><Start>${t.start}T08:00:00</Start><Finish>${t.end}T17:00:00</Finish></Baseline>`, '    </Task>');
  }
  out.push('  </Tasks>', '</Project>', '');
  return { xml: out.join('\n'), tasks };
}
