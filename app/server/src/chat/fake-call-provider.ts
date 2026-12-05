// M29-9: nhà cung cấp giả lập. Không mở mạng. Dùng trong bài kiểm thử và khi cấu hình là GIA_LAP.
import { randomOpaque, signJoinToken, verifyFakeWebhook } from './call-rules.js';
import { PUBLISH_AND_SUBSCRIBE, type CallProvider, type JoinTokenInput, type RecordingKind, type RecordingOutput, type RoomInput } from './call-provider.js';

export class FakeCallProvider implements CallProvider {
  /**
   * M29-11 (kiểm thử 7 số 14): bài kiểm thử gắn hàm này để xem lúc nhà cung cấp nhận lệnh ghi thì
   * tin hệ thống và sự kiện "đã bắt đầu ghi" đã có chưa. Mặc định không gắn.
   */
  static onStartRecording: ((phong: string) => Promise<void>) | null = null;

  async createRoom(_input: RoomInput): Promise<void> {
    return undefined;
  }

  async issueJoinToken(input: JoinTokenInput): Promise<{ ma: string; hetHanLuc: Date; quyen: typeof PUBLISH_AND_SUBSCRIBE }> {
    const signed = signJoinToken(
      { phienId: input.phienId, danhTinh: input.danhTinh, phong: input.phong },
      input.ttlSeconds,
      input.nowMs,
    );
    return { ma: signed.token, hetHanLuc: signed.hetHanLuc, quyen: PUBLISH_AND_SUBSCRIBE };
  }

  async endRoom(_phong: string): Promise<void> {
    return undefined;
  }

  async startRecording(phong: string, _loai?: RecordingKind): Promise<{ ma: string }> {
    if (FakeCallProvider.onStartRecording) await FakeCallProvider.onStartRecording(phong);
    return { ma: randomOpaque('ghi') };
  }

  /** Tệp giả lập (không phải âm thanh thật), đủ để lưu vào kho và kiểm mã băm. */
  async stopRecording(ma: string, loai: RecordingKind = 'AM_THANH'): Promise<RecordingOutput> {
    const video = loai === 'HINH_VA_TIENG';
    return {
      tep: Buffer.from(`GIA-LAP-${video ? 'GHI-HINH' : 'GHI-AM'}:${ma}`, 'utf8'),
      tenTep: video ? 'ghi-hinh-cuoc-goi.mp4' : 'ghi-am-cuoc-goi.ogg',
      loaiTep: video ? 'video/mp4' : 'audio/ogg',
    };
  }

  async verifyWebhook(raw: Buffer, authorization: string | undefined): Promise<boolean> {
    return verifyFakeWebhook(raw, authorization);
  }

  async ping(): Promise<'on'> {
    return 'on';
  }
}
