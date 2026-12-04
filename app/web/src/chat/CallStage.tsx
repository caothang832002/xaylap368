// M29-10 (docs/62 mục 6 số 4): chuông và phòng gọi. Giả lập không xin micro, không phát tiếng.
import { useState } from 'react';
import { Avatar, Button, Notice } from '../components/ui';
import { RECORDING_CLOSED, RECORDING_LABEL, SIM_LABEL, type CallView } from './call-model';

export function CallStage({
  mode,
  call,
  meId,
  narrow,
  coQuyenGhi,
  busy,
  onAnswer,
  onDecline,
  onLeave,
  onToggleShare,
}: {
  mode: 'ring' | 'room';
  call: CallView;
  meId: string;
  narrow: boolean;
  coQuyenGhi: boolean;
  busy?: boolean;
  onAnswer: () => void;
  onDecline: () => void;
  onLeave: () => void;
  onToggleShare: () => void;
}) {
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facing, setFacing] = useState<'truoc' | 'sau'>('truoc');
  const [recordNote, setRecordNote] = useState<string | null>(null);
  const video = call.loai === 'VIDEO';
  const inRoom = call.nguoi.filter((row) => row.vaoLuc && !row.roiLuc);

  return (
    <div className="ui-goi-lop" role="dialog" aria-modal="true" aria-label={mode === 'ring' ? 'Cuộc gọi đến' : 'Trong cuộc gọi'}>
      <div className="ui-goi-khung">
        <h2>{mode === 'ring' ? (call.tenNguoiGoi || 'Cuộc gọi đến') : (call.tenCuoc || call.tenNguoiGoi || 'Cuộc gọi')}</h2>
        <p className="ui-chu-phu">{video ? 'Gọi video' : 'Gọi thoại'}</p>
        {call.cheDoGiaLap ? <p>{SIM_LABEL}</p> : null}
        {call.canhBao ? <Notice tone="cho" passive>{call.canhBao}</Notice> : null}
        {mode === 'room' && call.dangGhi ? (
          <p className="ui-goi-ghi" role="status"><span className="ui-goi-cham" aria-hidden="true" /> {RECORDING_LABEL}</p>
        ) : null}
        {mode === 'room' && call.chiaSeManHinh ? <p role="status">Đang chia sẻ màn hình</p> : null}
        {mode === 'room' ? (
          <ul className="ui-goi-luoi" aria-label="Người trong cuộc gọi">
            {inRoom.map((person) => {
              const speaking = call.cheDoGiaLap === true && person.id === meId && !muted;
              const name = person.hoTen || 'Người trong cuộc';
              return (
                <li key={person.id} aria-label={speaking ? `${name}, đang nói` : name}>
                  <Avatar name={name} seed={person.id} size="lg" className={speaking ? 'ui-goi-vong' : undefined} />
                  <p>{name}</p>
                  {video ? <p className="ui-chu-phu">{person.id === meId && cameraOff ? 'Camera tắt' : 'Hình giả lập'}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {mode === 'ring' ? (
          <div className="ui-thanh">
            <Button onClick={onAnswer} disabled={busy}>Nghe</Button>
            <Button variant="nguy-hiem" onClick={onDecline} disabled={busy}>Từ chối</Button>
          </div>
        ) : (
          <div className="ui-thanh">
            <Button variant="phu" aria-pressed={muted} onClick={() => setMuted((value) => !value)}>{muted ? 'Bật tiếng' : 'Tắt tiếng'}</Button>
            {video ? <Button variant="phu" aria-pressed={cameraOff} onClick={() => setCameraOff((value) => !value)}>{cameraOff ? 'Bật camera' : 'Tắt camera'}</Button> : null}
            {video && narrow && !cameraOff ? <Button variant="phu" onClick={() => setFacing((value) => (value === 'truoc' ? 'sau' : 'truoc'))}>Đổi camera</Button> : null}
            {video && narrow ? <p className="ui-chu-phu">{facing === 'truoc' ? 'Camera trước' : 'Camera sau'}</p> : null}
            {!narrow ? (
              <Button variant="phu" aria-pressed={call.chiaSeManHinh === true} onClick={onToggleShare}>
                {call.chiaSeManHinh ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
              </Button>
            ) : null}
            {coQuyenGhi ? <Button variant="phu" onClick={() => setRecordNote(RECORDING_CLOSED)}>Ghi</Button> : null}
            <Button variant="nguy-hiem" onClick={onLeave} disabled={busy}>Rời</Button>
          </div>
        )}
        {recordNote ? <p role="status">{recordNote}</p> : null}
      </div>
    </div>
  );
}
