// docs/70: kênh email và Zalo cắm vào Notifier. Không gửi thật — SMTP giả và fetch giả.
// Dữ liệu trong tệp này đều là giả lập.
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decideChannel } from '../../app/server/src/reminders/channel-opt-in.js';
import { dueText, type ReminderMessage } from '../../app/server/src/reminders/notifier.js';
import { OptInNotifier, reminderOutbound, sendZalo, type ZaloConfig } from '../../app/server/src/reminders/outbound-channels.js';
import { sendSmtp, type SmtpConfig } from '../../app/server/src/reminders/smtp-client.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const tin = (userId: string): ReminderMessage => ({
  nguoiNhanId: userId,
  nguoiNhan: 'Người dùng giả lập',
  khoa: 'BAO_HIEM:gl:MOC-7',
  loai: 'BAO_HIEM',
  doiTuongId: '00000000-0000-4000-8000-000000000001',
  duAnId: null,
  noiDung: 'Bảo hiểm giả lập sắp hết hạn',
  hetHan: new Date('2026-12-20T00:00:00.000Z'),
  muc: { kind: 'MOC', moc: 7, daysLeft: 5 },
});

describe('kênh thông báo: hàm thuần', () => {
  it('chưa đăng ký thì không gửi; tắt tay thì tắt dù vai trò được bật; bật mà thiếu địa chỉ thì không gửi', () => {
    expect(decideChannel(null, ['KE_TOAN'], []).gui).toBe(false);
    expect(decideChannel(null, ['KE_TOAN'], ['KE_TOAN'])).toMatchObject({ gui: false, lyDo: 'CHUA_CO_DIA_CHI' });
    expect(decideChannel({ enabled: false, destination: 'a@example.com' }, ['KE_TOAN'], ['KE_TOAN'])).toMatchObject({ gui: false, lyDo: 'TAT' });
    expect(decideChannel({ enabled: true, destination: '  ke-toan.gialap@example.com  ' }, [], [])).toMatchObject({ gui: true, diaChi: 'ke-toan.gialap@example.com' });
    expect(decideChannel({ enabled: null, destination: 'zalo-user-gialap' }, ['DOI_TRUONG'], ['DOI_TRUONG']).gui).toBe(true);
  });

  it('nội dung thư nhắc dùng câu thời hạn sẵn có', () => {
    const text = reminderOutbound(tin('u1'));
    expect(text.subject).toContain('Bảo hiểm giả lập');
    expect(text.text).toContain(dueText({ kind: 'MOC', moc: 7, daysLeft: 5 }));
  });
});

describe('SMTP giả lập', () => {
  it('gửi MAIL FROM, RCPT TO và DATA, không cần mạng bên ngoài', async () => {
    const seen: string[] = [];
    const server = net.createServer((socket) => {
      socket.write('220 gia-lap\r\n');
      socket.on('data', (chunk) => {
        const line = chunk.toString('utf8');
        seen.push(line);
        if (line.startsWith('EHLO')) socket.write('250-gia-lap\r\n250 AUTH LOGIN\r\n');
        else if (line.startsWith('AUTH')) socket.write('334 VXNlcm5hbWU6\r\n');
        else if (line.startsWith('a2U')) socket.write('334 UGFzc3dvcmQ6\r\n');
        else if (line.includes('bWF0')) socket.write('235 ok\r\n');
        else if (line.startsWith('MAIL')) socket.write('250 ok\r\n');
        else if (line.startsWith('RCPT')) socket.write('250 ok\r\n');
        else if (line.startsWith('DATA')) socket.write('354 go\r\n');
        else if (line.includes('\r\n.\r\n')) socket.write('250 queued\r\n');
        else if (line.startsWith('QUIT')) socket.end('221 bye\r\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Không mở được cổng SMTP giả lập.');
    const config: SmtpConfig = { host: '127.0.0.1', port: address.port, secure: false, user: 'ke', pass: 'mat', from: 'nhac@example.com' };
    await sendSmtp(config, { to: 'nguoi.gialap@example.com', subject: 'Nhắc hạn giả lập', text: 'Nội dung giả lập' });
    server.close();
    expect(seen.join('')).toContain('MAIL FROM:<nhac@example.com>');
    expect(seen.join('')).toContain('RCPT TO:<nguoi.gialap@example.com>');
    expect(seen.join('')).toContain('Nội dung giả lập');
  });

  it('máy chủ đóng kết nối trước lời chào thì báo lỗi, không treo', async () => {
    const server = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Không mở được cổng SMTP giả lập.');
    const config: SmtpConfig = { host: '127.0.0.1', port: address.port, secure: false, user: null, pass: null, from: 'nhac@example.com' };
    await expect(sendSmtp(config, { to: 'nguoi.gialap@example.com', subject: 'x', text: 'x' })).rejects.toThrow(/đóng kết nối|không trả lời/);
    server.close();
  });
});

describe('Zalo giả lập', () => {
  it('không có mã mẫu thì gọi tin OA; có mã mẫu thì gọi ZNS; mã lỗi của Zalo thì ném lỗi, không gửi lần hai', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchImpl = async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) as unknown });
      return { ok: true, status: 200, json: async () => ({ error: 0 }) };
    };
    const base: ZaloConfig = { accessToken: 'token-gia-lap', templateId: null, endpointCs: 'https://oa.gia-lap/cs', endpointZns: 'https://zns.gia-lap/template' };
    await sendZalo(base, { to: 'zalo-user-gialap', subject: 's', text: 'Nhắc giả lập', trackingId: 'k1' }, fetchImpl);
    expect(calls[0]?.url).toBe(base.endpointCs);
    expect(calls[0]?.body).toMatchObject({ recipient: { user_id: 'zalo-user-gialap' } });
    await sendZalo({ ...base, templateId: 'TMP-GL' }, { to: '0000000000', subject: 's', text: 'Nhắc ZNS giả lập', trackingId: 'k2' }, fetchImpl);
    expect(calls[1]?.url).toBe(base.endpointZns);
    expect(calls[1]?.body).toMatchObject({ phone: '0000000000', template_id: 'TMP-GL' });
    const fail = async () => ({ ok: true, status: 200, json: async () => ({ error: -124, message: 'sai token giả lập' }) });
    await expect(sendZalo(base, { to: 'zalo-user-gialap', subject: 's', text: 'x', trackingId: 'k3' }, fail)).rejects.toThrow(/-124/);
  });
});

describe.skipIf(!hasDatabase)('kênh thông báo: opt-in (PostgreSQL)', () => {
  let t: TestApp;
  let user: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    const projectId = await createProject(t.prisma, 'Dự án kênh nhắc giả lập');
    user = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bật email thì kênh giả nhận đúng một thư; tắt thì ghi bỏ qua, không gửi', async () => {
    const sent: string[] = [];
    const notifier = new OptInNotifier('EMAIL', t.prisma, async (message) => {
      sent.push(message.to);
    });
    await notifier.gui(tin(user.id));
    expect(sent).toEqual([]);
    expect((await t.prisma.notificationDelivery.findFirst({ where: { userId: user.id, channel: 'EMAIL' } }))?.status).toBe('BO_QUA');
    await api(t.app, user).put('/thong-bao/kenh', { kenh: 'EMAIL', bat: true, diaChi: 'khong-phai-email' }).expect(400);
    await api(t.app, user).put('/thong-bao/kenh', { kenh: 'EMAIL', bat: true, diaChi: 'ke-toan.gialap@example.com' }).expect(200);
    await notifier.gui(tin(user.id));
    expect(sent).toEqual(['ke-toan.gialap@example.com']);
    await api(t.app, user).put('/thong-bao/kenh', { kenh: 'EMAIL', bat: false, diaChi: 'ke-toan.gialap@example.com' }).expect(200);
    await notifier.gui(tin(user.id));
    expect(sent).toEqual(['ke-toan.gialap@example.com']);
  });

  it('quản trị chọn vai trò được bật sẵn; người không có quyền quản trị thì không sửa', async () => {
    await api(t.app, user).put('/cau-hinh/kenh-thong-bao', { email: ['KE_TOAN'], zalo: [] }).expect(403);
    const saved = (await api(t.app, admin).put('/cau-hinh/kenh-thong-bao', { email: ['KE_TOAN'], zalo: ['DOI_TRUONG'] }).expect(200)).body;
    expect(saved.email).toEqual(['KE_TOAN']);
    expect(saved.zalo).toEqual(['DOI_TRUONG']);
    await api(t.app, admin).put('/cau-hinh/kenh-thong-bao', { email: ['KHONG_CO'], zalo: [] }).expect(400);
  });
});
