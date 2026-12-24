// DEMO-2 (anh Cao Thắng duyệt 24/12/2026): đổi máy chạy thử sang cơ sở dữ liệu giả lập vừa nạp sạch. KHÔNG xóa cơ sở dữ liệu cũ: chỉ đổi tên
// để cất, quay lại được. Máy chạy thử gọi qua deploy/windows/nap-lai-du-lieu.ps1:
//   node dist/seed/reset-cli.js tao       tạo cơ sở dữ liệu trống "<tên>_moi" (bỏ bản "_moi" dở của lần trước nếu có)
//   node dist/seed/reset-cli.js doi [tệp]       chép phần phải giữ (reset-carry-over.ts), kiểm, rồi đổi tên: <tên> → <tên>_truoc_<giờ>, <tên>_moi → <tên>
//   node dist/seed/reset-cli.js tra-lai [tệp]   quay về bản cất gần nhất (bản vừa đổi sang thành <tên>_bo_<giờ>)
// Có [tệp]: "doi" ghi tên bản cất vào tệp trước khi đổi tên, "tra-lai" chỉ quay về đúng bản đó; bản đó đã về chỗ (hoặc chưa hề đổi) thì không làm gì.
// DATABASE_URL trỏ tới cơ sở dữ liệu ĐANG DÙNG. Trước "doi" và "tra-lai" phải dừng máy chủ. Chỉ chạy khi CHO_PHEP_NAP_GIA_LAP=co.
import 'reflect-metadata';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { COMPANY_PROGRESS_KEY, type CompanyProgress } from './fake-company-loader.js';
import { carryOver, type CarryOverSummary } from './reset-carry-over.js';

const connect = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/** Tên cơ sở dữ liệu trong DATABASE_URL; chỉ nhận chữ thường, số, gạch dưới vì tên được ghép vào câu lệnh. */
export function databaseName(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) throw new Error('Tên cơ sở dữ liệu trong DATABASE_URL không hợp lệ.');
  return name;
}

export function withDatabase(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

/** 2026-12-24T01:02:03Z → 20261224_010203 (giờ UTC). */
export const stamp = (now: Date) => now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');

/** Bản cất gần nhất của `name`. */
export const latestBackup = (names: readonly string[], name: string) => names.filter((n) => new RegExp(`^${name}_truoc_\\d{8}_\\d{6}$`).test(n)).sort().at(-1) ?? null;

async function withServer<T>(url: string, run: (server: PrismaClient) => Promise<T>): Promise<T> {
  const server = connect(withDatabase(url, 'postgres'));
  try {
    return await run(server);
  } finally {
    await server.$disconnect();
  }
}

const listDatabases = async (server: PrismaClient) => (await server.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE NOT datistemplate`).map((r) => r.datname);

/** Đổi tên lần lượt; hỏng giữa chừng thì đổi ngược những bước đã làm để không mất cơ sở dữ liệu đang dùng. */
async function rename(server: PrismaClient, steps: readonly [from: string, to: string][]): Promise<void> {
  const done: [string, string][] = [];
  try {
    for (const [from, to] of steps) {
      await server.$executeRaw`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ${from} AND pid <> pg_backend_pid()`;
      await server.$executeRawUnsafe(`ALTER DATABASE "${from}" RENAME TO "${to}"`);
      done.push([from, to]);
    }
  } catch (error) {
    for (const [from, to] of done.reverse()) await server.$executeRawUnsafe(`ALTER DATABASE "${to}" RENAME TO "${from}"`);
    throw error;
  }
}

export async function createEmpty(url: string): Promise<string> {
  const fresh = `${databaseName(url)}_moi`;
  await withServer(url, async (server) => {
    await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${fresh}" WITH (FORCE)`);
    await server.$executeRawUnsafe(`CREATE DATABASE "${fresh}"`);
  });
  return fresh;
}

/** Lý do chưa được đổi; rỗng = được. Đếm sau khi chép, trước khi đụng tới tên. */
export async function problems(from: PrismaClient, to: Prisma.TransactionClient): Promise<string[]> {
  const out: string[] = [];
  const progress = (await to.appSetting.findUnique({ where: { key: COMPANY_PROGRESS_KEY } }))?.value as CompanyProgress | undefined;
  if (!progress?.daNap?.length) out.push('Bản mới chưa nạp bộ công ty giả lập.');
  const [oldTickets, newTickets, oldMessages, newMessages] = await Promise.all([from.feedback.count(), to.feedback.count(), from.feedbackMessage.count(), to.feedbackMessage.count()]);
  if (oldTickets !== newTickets || oldMessages !== newMessages) out.push(`Phiếu góp ý không khớp: cũ ${oldTickets} phiếu ${oldMessages} tin, mới ${newTickets} phiếu ${newMessages} tin.`);
  const admins = await to.user.count({ where: { active: true, roles: { some: { role: 'QUAN_TRI', projectId: null, orgUnitId: null } } } });
  if (!admins) out.push('Bản mới không có quản trị nào đang dùng được.');
  return out;
}

export async function swap(url: string, now = new Date(), announce: (backup: string) => void = () => {}): Promise<CarryOverSummary & { banCat: string }> {
  const name = databaseName(url);
  const from = connect(url);
  const to = connect(withDatabase(url, `${name}_moi`));
  let summary: CarryOverSummary;
  try {
    summary = await carryOver(from, to, async (tx) => {
      const found = await problems(from, tx);
      if (found.length) throw new Error(`Chưa đổi cơ sở dữ liệu: ${found.join(' ')}`);
    });
  } finally {
    await from.$disconnect();
    await to.$disconnect();
  }
  const backup = `${name}_truoc_${stamp(now)}`;
  announce(backup);
  await withServer(url, (server) => rename(server, [[name, backup], [`${name}_moi`, name]]));
  return { ...summary, banCat: backup };
}

/** `wanted`: chỉ quay về đúng bản này; trả null khi không cần làm gì. */
export async function restore(url: string, now = new Date(), wanted?: string): Promise<string | null> {
  const name = databaseName(url);
  return withServer(url, async (server) => {
    const names = await listDatabases(server);
    if (wanted !== undefined && latestBackup([wanted], name) !== wanted) throw new Error('Tên bản cất không hợp lệ.');
    if (wanted !== undefined && !names.includes(wanted) && names.includes(name)) return null;
    const backup = wanted === undefined ? latestBackup(names, name) : names.includes(wanted) ? wanted : null;
    if (!backup) throw new Error('Không có bản cất nào để quay lại.');
    await rename(server, [...(names.includes(name) ? [[name, `${name}_bo_${stamp(now)}`] as [string, string]] : []), [backup, name]]);
    return backup;
  });
}

async function main(): Promise<void> {
  if (process.env.CHO_PHEP_NAP_GIA_LAP !== 'co') throw new Error('Chỉ dùng trên máy chạy thử (CHO_PHEP_NAP_GIA_LAP=co).');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Thiếu DATABASE_URL.');
  const file = process.argv[3];
  switch (process.argv[2]) {
    case 'tao':
      console.log(`Đã tạo cơ sở dữ liệu trống ${await createEmpty(url)}.`);
      return;
    case 'doi': {
      const { boQua, ...counts } = await swap(url, new Date(), (backup) => file && writeFileSync(file, backup));
      console.log(`Đã đổi sang dữ liệu gốc: ${JSON.stringify(counts)}`);
      for (const note of boQua) console.log(`  Không chép: ${note}`);
      return;
    }
    case 'tra-lai': {
      const backup = await restore(url, new Date(), file ? readFileSync(file, 'utf8').trim() : undefined);
      console.log(backup ? `Đã quay về bản cất ${backup}.` : 'Dữ liệu cũ đang ở đúng chỗ, không phải làm gì.');
      return;
    }
    default:
      throw new Error('Cách dùng: reset-cli.js tao | doi | tra-lai');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
