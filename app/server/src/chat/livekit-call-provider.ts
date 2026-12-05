// M29-9 (docs/62 mục 4.7, 8): nhà cung cấp LiveKit. Khóa chỉ ở biến môi trường.
// Không có khóa hoặc địa chỉ máy chủ thì không gọi ra mạng: phiên vẫn lưu ở máy mình.
import { AccessToken, EgressClient, EncodedFileOutput, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import { randomOpaque } from './call-rules.js';
import { PUBLISH_AND_SUBSCRIBE, type CallProvider, type JoinTokenInput, type RecordingKind, type RecordingOutput, type RoomInput } from './call-provider.js';

const MISSING_KEY = 'Chưa cấu hình khóa máy chủ gọi.';

interface LiveKitCreds {
  host: string;
  key: string;
  secret: string;
}

export class LiveKitCallProvider implements CallProvider {
  constructor(private readonly host: string | null) {}

  private creds(): LiveKitCreds | null {
    const key = process.env.LIVEKIT_API_KEY?.trim() ?? '';
    const secret = process.env.LIVEKIT_API_SECRET?.trim() ?? '';
    const host = this.host?.trim() ?? '';
    if (!key || !secret || !host) return null;
    return { host, key, secret };
  }

  private keys(): { key: string; secret: string } | null {
    const key = process.env.LIVEKIT_API_KEY?.trim() ?? '';
    const secret = process.env.LIVEKIT_API_SECRET?.trim() ?? '';
    if (!key || !secret) return null;
    return { key, secret };
  }

  async createRoom(input: RoomInput): Promise<void> {
    const creds = this.creds();
    if (!creds) return;
    const client = new RoomServiceClient(creds.host, creds.key, creds.secret);
    await client.createRoom({ name: input.phong, emptyTimeout: 10 * 60, maxParticipants: input.soNguoiToiDa });
  }

  async issueJoinToken(input: JoinTokenInput): Promise<{ ma: string; hetHanLuc: Date; quyen: typeof PUBLISH_AND_SUBSCRIBE }> {
    const keys = this.keys();
    if (!keys) throw new Error(MISSING_KEY);
    const token = new AccessToken(keys.key, keys.secret, {
      identity: input.danhTinh,
      name: input.tenHienThi,
      ttl: input.ttlSeconds,
    });
    token.addGrant({ roomJoin: true, room: input.phong, canPublish: true, canSubscribe: true });
    const ma = await token.toJwt();
    return { ma, hetHanLuc: new Date(input.nowMs + input.ttlSeconds * 1000), quyen: PUBLISH_AND_SUBSCRIBE };
  }

  async endRoom(phong: string): Promise<void> {
    const creds = this.creds();
    if (!creds) return;
    const client = new RoomServiceClient(creds.host, creds.key, creds.secret);
    await client.deleteRoom(phong);
  }

  /**
   * M29-11: ghi qua LiveKit Egress (Apache-2.0). Tệp ghi ra thư mục của máy Egress, tên tệp là mã ngẫu nhiên
   * (không có tên người, dự án). Lấy tệp về máy chủ phần mềm là phần hạ tầng (docs/62 mục 8) — chưa làm.
   */
  async startRecording(phong: string, loai: RecordingKind = 'AM_THANH'): Promise<{ ma: string }> {
    const creds = this.creds();
    if (!creds) throw new Error(MISSING_KEY);
    const client = new EgressClient(creds.host, creds.key, creds.secret);
    const audioOnly = loai === 'AM_THANH';
    const output = new EncodedFileOutput({ filepath: `${randomOpaque('ghi')}.${audioOnly ? 'ogg' : 'mp4'}` });
    const info = await client.startRoomCompositeEgress(phong, output, { audioOnly });
    return { ma: info.egressId };
  }

  async stopRecording(ma: string): Promise<RecordingOutput | null> {
    const creds = this.creds();
    if (!creds) return null;
    await new EgressClient(creds.host, creds.key, creds.secret).stopEgress(ma);
    return null;
  }

  async verifyWebhook(raw: Buffer, authorization: string | undefined): Promise<boolean> {
    const keys = this.keys();
    if (!keys || !authorization) return false;
    try {
      await new WebhookReceiver(keys.key, keys.secret).receive(raw.toString('utf8'), authorization);
      return true;
    } catch {
      return false;
    }
  }

  /** Thiếu địa chỉ hoặc khóa thì dừng trước khi tạo máy khách — không gọi listRooms. */
  async ping(): Promise<'on' | 'thieu-dia-chi' | 'thieu-khoa'> {
    const host = this.host?.trim() ?? '';
    if (!host) return 'thieu-dia-chi';
    const keys = this.keys();
    if (!keys) return 'thieu-khoa';
    const client = new RoomServiceClient(host, keys.key, keys.secret);
    await client.listRooms();
    return 'on';
  }
}
