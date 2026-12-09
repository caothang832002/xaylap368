// M29-6 (docs/62 mục 6 số 1): màn Tin nhắn trên máy tính — danh sách, khung trò chuyện, ô soạn, menu tin, cột thông tin.
// M29-7 (docs/62 mục 4.5, mục 6 số 2 và số 7): điện thoại toàn màn hình, hàng đợi mất mạng, nén ảnh, 50 tin gần đây.
// Gắn căn cứ là M29-8. Màn gọi là M29-9/M29-10. Thanh dưới và Thông báo trên trang tài khoản nằm ở menu và ChatNotifications.
import { BellOff, Clock, MapPin, Phone, Video } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { api, ApiError, downloadFile, getToken } from '../api';
import { CALL_EVENT, callsConfigured, needsJoinBar, type CallView } from '../chat/call-model';
import { EvidenceDialog } from '../chat/EvidenceDialog';
import { compressChatImage, DEFAULT_LONG_EDGE, DEFAULT_QUALITY_PERCENT, isCompressibleImage, keepsOriginal, type ImageSource } from '../chat/image';
import { chatSocketUrl, LIVE_POLL_MS, liveSocketAvailable, parseLiveFrame, type LiveSeen } from '../chat/live';
import {
  CHAT_FILE_ACCEPT,
  NOTIFY_LEVELS,
  RECALLED_TEXT,
  activeMembers,
  allowMentionAll,
  badgeLabels,
  canManageMembers,
  chatWhen,
  copyableText,
  dayLabel,
  filterByName,
  formatByteSize,
  formatCoordinate,
  groupMessages,
  insertMention,
  isImageFile,
  isMuted,
  memberRoleLabel,
  mentionQuery,
  mentionSuggestions,
  mentionsIn,
  muteUntil,
  nameInitial,
  objectHref,
  objectLabel,
  parseCoordinate,
  previewText,
  queuedClockLabel,
  type ChatDetail,
  type ChatFile,
  type ChatListItem,
  type ChatMessage,
  type MentionChoice,
} from '../chat/model';
import { chatQueue, type ChatQueued } from '../chat/queue';
import { notifyUnreadChange } from '../chat/unread';
import { useChatOutbox } from '../chat/use-outbox';
import { canDo, errorText, useLoad, type Me } from '../components/common';
import { Button, ButtonLink, CheckInput, Dialog, EmptyState, Notice, SelectInput, Skeleton, StatusBadge, TextArea, TextInput } from '../components/ui';
import { VoiceButton, appendSpoken } from '../diary/voice';
import { href, useRoute } from '../router';
import { useNarrow } from '../schedule/useNarrow';

interface ChatUser extends Me {
  id: string;
  hoTen: string;
}

interface MessagePage {
  tin: ChatMessage[];
  conTrang: boolean;
  truocSeq: number | null;
}

interface ReaderRow {
  id: string;
  hoTen: string;
  docDen: number;
}

interface DirectoryPerson {
  id: string;
  hoTen: string;
  tenDangNhap: string;
}

interface ChatSettings {
  batGoi?: boolean;
  nhaCungCapGoi?: string;
  nguongNhacTatCa?: number;
  kichThuocTepToiDaMb?: number;
  nenAnh?: { canhDai?: number; chatLuong?: number };
}

type NotifyLevel = (typeof NOTIFY_LEVELS)[number]['id'];
type DialogName = 'direct' | 'group' | 'place' | 'recall' | 'evidence' | 'readers' | 'remove' | null;
type CallKind = 'thoai' | 'video' | null;

function clientId(): string {
  return crypto.randomUUID();
}

function apiPath(path: string): string {
  if (path.startsWith('/api/')) return path;
  return `/api${path.startsWith('/') ? path : `/${path}`}`;
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const map = new Map(current.map((row) => [row.id, row]));
  for (const row of incoming) map.set(row.id, row);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

function isDetail(value: unknown): value is ChatDetail {
  if (!value || typeof value !== 'object') return false;
  const row = value as ChatDetail;
  return typeof row.id === 'string' && Array.isArray(row.thanhVien) && row.cuaToi != null;
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<ChatMessage>;
  return typeof row.id === 'string' && typeof row.seq === 'number' && typeof row.taoLuc === 'string' && Array.isArray(row.tep);
}

function isListItem(value: unknown): value is ChatListItem {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<ChatListItem>;
  return typeof row.id === 'string' && typeof row.ten === 'string' && typeof row.soChuaDoc === 'number';
}

/** Mất mạng hoặc hết phiên thì giữ tin trong máy. Máy chủ từ chối (4xx khác 401) thì không xếp hàng. */
function shouldHoldSend(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(error instanceof ApiError)) return true;
  return error.status === 401;
}

/** 403/404 là từ chối thật, không thay bằng bản nhớ trong máy. */
function cacheableFailure(error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return false;
  if (!(error instanceof ApiError)) return true;
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isLevel(value: unknown): value is NotifyLevel {
  return value === 'TAT_CA' || value === 'CHI_NHAC_TEN' || value === 'TAT';
}

function ChatPhotoImage({ path, name }: { path: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const token = getToken();
    fetch(apiPath(path), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((response) => {
        if (!response.ok) throw new Error('ảnh');
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (failed) return <p>không tải được ảnh</p>;
  if (!src) return null;
  return <img className="ui-tin-anh" src={src} alt={name} />;
}

function ChatPhoto({ path, fullPath, name }: { path: string; fullPath: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <figure>
      <ChatPhotoImage path={path} name={name} />
      <figcaption>{name}</figcaption>
      <Button variant="chu" small aria-label={`Xem ảnh gốc ${name}`} onClick={() => setOpen(true)}>Xem ảnh gốc</Button>
      {open ? <ChatPhotoImage path={fullPath} name={name} /> : null}
    </figure>
  );
}

export function ChatPage() {
  const route = useRoute();
  const conversationId = route.page === 'tin-nhan' ? route.id : null;
  const me = useLoad(() => api.get<ChatUser>('/toi'), []);
  const list = useLoad(() => api.get<{ cuoc?: ChatListItem[] }>('/lien-lac/cuoc-tro-chuyen'), []);
  const meId = me.data?.id ?? null;
  const narrow = useNarrow();
  const outbox = useChatOutbox(meId);
  const listReload = useRef(list.reload);
  listReload.current = list.reload;

  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [beforeSeq, setBeforeSeq] = useState<number | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [cursor, setCursor] = useState(0);
  const [reply, setReply] = useState<{ id: string; trichDan: string } | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [seen, setSeen] = useState<Record<string, number>>({});
  const [showInfo, setShowInfo] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [level, setLevel] = useState<NotifyLevel>('TAT_CA');
  const [sharedFiles, setSharedFiles] = useState<ChatFile[]>([]);
  const [config, setConfig] = useState<ChatSettings | null>(null);
  const [processing, setProcessing] = useState<{ noiDung: string; daDoc: boolean } | null>(null);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [callKind, setCallKind] = useState<CallKind>(null);
  const [callNote, setCallNote] = useState<string | null>(null);
  const [roomCalls, setRoomCalls] = useState<CallView[]>([]);
  const [recallId, setRecallId] = useState<string | null>(null);
  const [readersFor, setReadersFor] = useState<string | null>(null);
  const [readers, setReaders] = useState<ReaderRow[] | null>(null);
  const [readersError, setReadersError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; hoTen: string } | null>(null);
  const [people, setPeople] = useState<DirectoryPerson[]>([]);
  const [directQuery, setDirectQuery] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupQuery, setGroupQuery] = useState('');
  const [chosen, setChosen] = useState<DirectoryPerson[]>([]);
  const [addQuery, setAddQuery] = useState('');
  const [addPeople, setAddPeople] = useState<DirectoryPerson[]>([]);
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [placeLabel, setPlaceLabel] = useState('');
  const [latError, setLatError] = useState<string | null>(null);
  const [lonError, setLonError] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [sendOriginal, setSendOriginal] = useState(false);
  const [pressed, setPressed] = useState<ChatMessage | null>(null);
  const [evidenceAnchor, setEvidenceAnchor] = useState<ChatMessage | null>(null);
  const [cachedList, setCachedList] = useState<ChatListItem[] | null>(null);

  const readRef = useRef(0);
  const seqRef = useRef(0);
  const stick = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pressTimer = useRef<number | null>(null);
  const threadFailure = useRef<unknown>(null);
  const acceptRef = useRef<(rows: ChatMessage[]) => void>(() => undefined);
  const liveRef = useRef<{
    conversationId: string | null;
    onMessage: (tin: ChatMessage) => void;
    onSeen: (row: LiveSeen) => void;
    onMembers: () => void;
    onList: () => void;
  }>({
    conversationId: null,
    onMessage: () => undefined,
    onSeen: () => undefined,
    onMembers: () => undefined,
    onList: () => undefined,
  });

  const acceptMessages = (rows: ChatMessage[]) => {
    if (!rows.length) return;
    for (const row of rows) if (row.seq > seqRef.current) seqRef.current = row.seq;
    setMessages((current) => mergeMessages(current, rows));
  };
  acceptRef.current = acceptMessages;
  liveRef.current.conversationId = conversationId;
  liveRef.current.onMessage = (tin) => acceptRef.current([tin]);
  liveRef.current.onSeen = (row) => setSeen((current) => ({ ...current, [row.nguoiId]: Math.max(current[row.nguoiId] ?? 0, row.docDen) }));
  liveRef.current.onMembers = () => {
    const id = liveRef.current.conversationId;
    if (!id) return;
    api.get<ChatDetail>(`/lien-lac/cuoc-tro-chuyen/${id}`).then((next) => {
      if (liveRef.current.conversationId === id) setDetail(next);
    }).catch(() => undefined);
  };
  liveRef.current.onList = () => {
    listReload.current();
    notifyUnreadChange();
  };

  useEffect(() => {
    api.get<ChatSettings>('/lien-lac/cau-hinh').then(setConfig).catch(() => setConfig(null));
    api.get<{ noiDung?: string; daDoc?: boolean }>('/lien-lac/thong-bao-xu-ly').then((body) => {
      if (typeof body?.noiDung === 'string') setProcessing({ noiDung: body.noiDung, daDoc: body.daDoc === true });
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    let stop = false;
    const load = () => {
      api.get<CallView[]>('/lien-lac/cuoc-goi-cua-toi')
        .then((rows) => {
          if (!stop) setRoomCalls(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {
          if (!stop) setRoomCalls([]);
        });
    };
    load();
    const timer = window.setInterval(load, LIVE_POLL_MS);
    window.addEventListener(CALL_EVENT, load);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener(CALL_EVENT, load);
    };
  }, []);

  useEffect(() => {
    setMessages([]);
    setDetail(null);
    setPending(null);
    setSeen({});
    setReply(null);
    setComposeError(null);
    setHasOlder(false);
    setBeforeSeq(null);
    readRef.current = 0;
    seqRef.current = 0;
    stick.current = true;
    threadFailure.current = null;
    if (!conversationId) return;
    let cancelled = false;
    setThreadLoading(true);
    setThreadError(null);
    Promise.all([
      api.get<ChatDetail>(`/lien-lac/cuoc-tro-chuyen/${conversationId}`),
      api.get<MessagePage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`),
    ])
      .then(([nextDetail, page]) => {
        if (cancelled) return;
        const rows = Array.isArray(page.tin) ? page.tin : [];
        readRef.current = nextDetail.cuaToi?.docDen ?? 0;
        seqRef.current = rows.at(-1)?.seq ?? 0;
        setDetail(nextDetail);
        setMessages(rows);
        setHasOlder(page.conTrang === true);
        setBeforeSeq(page.truocSeq ?? null);
        setThreadLoading(false);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          threadFailure.current = e;
          setThreadError(errorText(e));
          setThreadLoading(false);
        }
      });
    api.get<{ muc?: unknown }>(`/lien-lac/cai-dat-thong-bao?cuocTroChuyenId=${encodeURIComponent(conversationId)}`)
      .then((body) => {
        if (!cancelled && isLevel(body?.muc)) setLevel(body.muc);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  useEffect(() => {
    if (!meId || !conversationId || !detail || detail.id !== conversationId || threadLoading || threadError) return;
    void chatQueue.remember(meId, conversationId, messages, detail);
  }, [meId, conversationId, detail, messages, threadLoading, threadError]);

  useEffect(() => {
    if (!meId || !conversationId || !threadError || threadLoading || !cacheableFailure(threadFailure.current)) return;
    let cancelled = false;
    void Promise.all([chatQueue.recall(meId, conversationId), chatQueue.recallDetail(meId, conversationId)]).then(([cached, detailCached]) => {
      if (cancelled) return;
      const rows = cached.filter(isChatMessage);
      const cachedDetail = isDetail(detailCached) ? detailCached : null;
      if (!rows.length && !cachedDetail) return;
      if (cachedDetail) setDetail(cachedDetail);
      if (rows.length) {
        readRef.current = cachedDetail?.cuaToi.docDen ?? 0;
        seqRef.current = rows.at(-1)?.seq ?? 0;
        setMessages(rows);
      }
      setThreadError(null);
    });
    return () => {
      cancelled = true;
    };
  }, [meId, conversationId, threadError, threadLoading]);

  useEffect(() => {
    if (!meId || !Array.isArray(list.data?.cuoc)) return;
    void chatQueue.rememberList(meId, list.data.cuoc);
    setCachedList(null);
  }, [meId, list.data]);

  useEffect(() => {
    if (!meId || !list.error || navigator.onLine !== false) return;
    let cancelled = false;
    void chatQueue.recallList(meId).then((rows) => {
      if (cancelled) return;
      const parsed = rows.filter(isListItem);
      setCachedList(parsed.length ? parsed : null);
    });
    return () => {
      cancelled = true;
    };
  }, [meId, list.error]);

  useEffect(() => {
    if (!conversationId || !detail || detail.id !== conversationId || messages.length === 0) return;
    const last = messages.at(-1);
    if (!last || last.seq <= readRef.current) return;
    const seq = last.seq;
    readRef.current = seq;
    api.post(`/lien-lac/cuoc-tro-chuyen/${conversationId}/da-doc`, { seq }).then(() => {
      listReload.current();
      notifyUnreadChange();
    }).catch(() => undefined);
  }, [conversationId, detail, messages]);

  const latestOwn = [...messages].reverse().find((row) => row.nguoiGui?.id === meId && row.loai !== 'HE_THONG' && !row.daThuHoi);
  useEffect(() => {
    if (!conversationId || !latestOwn) return;
    let cancelled = false;
    api.get<{ danhSach?: ReaderRow[] }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin/${latestOwn.id}/da-xem`)
      .then((body) => {
        if (cancelled) return;
        const next: Record<string, number> = {};
        for (const row of body.danhSach ?? []) next[row.id] = row.docDen;
        setSeen(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [conversationId, latestOwn?.id, meId]);

  useEffect(() => {
    if (!showInfo || !conversationId) return;
    let cancelled = false;
    api.get<{ tep?: ChatFile[] }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tep`)
      .then((body) => {
        if (!cancelled) setSharedFiles(Array.isArray(body.tep) ? body.tep : []);
      })
      .catch(() => {
        if (!cancelled) setSharedFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showInfo, conversationId]);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    if (!stick.current) {
      stick.current = true;
      return;
    }
    node.scrollTop = node.scrollHeight;
  }, [conversationId, messages, pending]);

  useEffect(() => {
    if (!liveSocketAvailable()) return;
    const token = getToken();
    if (!token) return;
    const bag = { stopped: false, socket: null as WebSocket | null };
    const run = async () => {
      let cursorMark = '0';
      for (let page = 0; page < 5 && !bag.stopped; page += 1) {
        try {
          const body = await api.get<{ conTro?: string; conTrang?: boolean }>(`/lien-lac/cap-nhat?sau=${encodeURIComponent(cursorMark)}`);
          if (typeof body?.conTro === 'string' && body.conTro) cursorMark = body.conTro;
          if (!body?.conTrang) break;
        } catch {
          break;
        }
      }
      if (bag.stopped) return;
      let socket: WebSocket;
      try {
        socket = new WebSocket(chatSocketUrl(token));
      } catch {
        return;
      }
      if (bag.stopped) {
        socket.close();
        return;
      }
      bag.socket = socket;
      socketRef.current = socket;
      socket.onmessage = (event) => {
        const frame = parseLiveFrame(typeof event.data === 'string' ? event.data : '');
        if (!frame) return;
        if (frame.loai === 'SAN_SANG') {
          socket.send(JSON.stringify({ loai: 'THEO_DOI', sau: cursorMark }));
          const openId = liveRef.current.conversationId;
          if (openId) socket.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: openId }));
          return;
        }
        const openId = liveRef.current.conversationId;
        if ((frame.loai === 'TIN_MOI' || frame.loai === 'THU_HOI') && frame.tin) {
          if (frame.cuocTroChuyenId === openId) liveRef.current.onMessage(frame.tin);
          liveRef.current.onList();
        } else if (frame.loai === 'DA_XEM' && frame.daXem && frame.cuocTroChuyenId === openId) {
          liveRef.current.onSeen(frame.daXem);
        } else if (frame.loai === 'THANH_VIEN' && frame.cuocTroChuyenId === openId) {
          liveRef.current.onMembers();
        }
      };
      socket.onerror = () => undefined;
    };
    void run();
    return () => {
      bag.stopped = true;
      bag.socket?.close();
      if (socketRef.current === bag.socket) socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ loai: 'DONG_CUOC' }));
    if (conversationId) socket.send(JSON.stringify({ loai: 'MO_CUOC', cuocTroChuyenId: conversationId }));
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    const timer = window.setInterval(() => {
      const seq = seqRef.current;
      api.get<{ tin?: ChatMessage[] }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/cap-nhat?sauSeq=${seq}`)
        .then((body) => acceptRef.current(Array.isArray(body?.tin) ? body.tin : []))
        .catch(() => undefined);
    }, LIVE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [conversationId]);

  useEffect(() => {
    if (dialog !== 'direct' && dialog !== 'group') return;
    const q = dialog === 'direct' ? directQuery : groupQuery;
    let cancelled = false;
    api.get<{ nguoi?: DirectoryPerson[] }>(`/lien-lac/danh-ba?q=${encodeURIComponent(q.trim())}`)
      .then((body) => {
        if (!cancelled) setPeople(Array.isArray(body.nguoi) ? body.nguoi : []);
      })
      .catch((e: unknown) => {
        if (!cancelled) setDialogError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [dialog, directQuery, groupQuery]);

  const manage = detail ? canManageMembers(detail) : false;
  useEffect(() => {
    if (!showInfo || !manage) return;
    const q = addQuery.trim();
    if (!q) {
      setAddPeople([]);
      return;
    }
    let cancelled = false;
    api.get<{ nguoi?: DirectoryPerson[] }>(`/lien-lac/danh-ba?q=${encodeURIComponent(q)}`)
      .then((body) => {
        if (!cancelled) setAddPeople(Array.isArray(body.nguoi) ? body.nguoi : []);
      })
      .catch((e: unknown) => {
        if (!cancelled) setInfoError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [showInfo, manage, addQuery]);

  const serverRows = Array.isArray(list.data?.cuoc) ? list.data.cuoc : null;
  const conversations = serverRows ?? (list.error && navigator.onLine === false ? cachedList ?? [] : []);
  const rows = filterByName(conversations, query);
  const queuedHere = conversationId ? outbox.items.filter((item) => item.conversationId === conversationId) : [];
  const threshold = config?.nguongNhacTatCa ?? 20;
  const allowAll = detail != null && allowMentionAll(detail.cuaToi.vaiTro, activeMembers(detail.thanhVien).length, threshold);
  const mentionNames = detail ? activeMembers(detail.thanhVien).filter((member) => member.id !== meId).map((member) => member.hoTen) : [];
  const mentionNeedle = mentionQuery(draft, cursor, mentionNames);
  const choices = mentionNeedle == null || !detail || !meId ? [] : mentionSuggestions(detail.thanhVien, mentionNeedle, meId, allowAll);
  const closed = detail != null && (detail.daLuuTru || detail.cuaToi.daRoi);
  const canGroup = me.data != null && canDo(me.data, 'LIEN_LAC_NHOM_TAO', 'BAT_KY');
  const seenByOther = latestOwn != null && Object.entries(seen).some(([id, seq]) => id !== meId && seq >= latestOwn.seq);

  const rememberCaret = (el: HTMLTextAreaElement) => {
    setDraft(el.value);
    setCursor(el.selectionStart ?? el.value.length);
  };

  const applyChoice = (choice: MentionChoice) => {
    const next = insertMention(draft, cursor, choice.label);
    setDraft(next.text);
    setCursor(next.cursor);
    queueMicrotask(() => {
      const el = document.getElementById('tin-soan');
      if (el instanceof HTMLTextAreaElement) {
        el.focus();
        el.setSelectionRange(next.cursor, next.cursor);
      }
    });
  };

  const queueText = async (input: { clientMessageId: string; text: string; soanLuc: string; nhac: string[]; nhacTatCa: boolean; traLoiId: string | null }) => {
    if (!conversationId || !meId) return;
    await chatQueue.enqueue({
      clientMessageId: input.clientMessageId,
      ownerId: meId,
      conversationId,
      kind: 'VAN_BAN',
      noiDung: input.text,
      traLoiId: input.traLoiId,
      nhac: input.nhac,
      nhacTatCa: input.nhacTatCa,
      viDo: null,
      kinhDo: null,
      doChinhXac: null,
      nhan: null,
      tepKhoa: null,
      tenTep: null,
      loaiTep: null,
      banSao: input.text,
      soanLuc: input.soanLuc,
    });
  };

  const sendText = async () => {
    if (!conversationId || !detail || !meId || closed || pending) return;
    const text = draft.trim();
    if (!text) return;
    const mentioned = mentionsIn(text, detail.thanhVien, meId, allowAll);
    const sentReply = reply;
    const clientMessageId = clientId();
    const soanLuc = new Date().toISOString();
    const body: Record<string, unknown> = { clientMessageId, noiDung: text, soanLuc };
    if (mentioned.ids.length) body.nhac = mentioned.ids;
    if (mentioned.all) body.nhacTatCa = true;
    if (sentReply) body.traLoiId = sentReply.id;
    const queued = { clientMessageId, text, soanLuc, nhac: mentioned.ids, nhacTatCa: mentioned.all, traLoiId: sentReply?.id ?? null };
    if (navigator.onLine === false) {
      await queueText(queued);
      setDraft('');
      setCursor(0);
      setReply(null);
      setComposeError(null);
      return;
    }
    setPending(text);
    setDraft('');
    setCursor(0);
    setReply(null);
    setComposeError(null);
    try {
      const tin = await api.post<ChatMessage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`, body);
      acceptMessages([tin]);
      listReload.current();
      notifyUnreadChange();
    } catch (e) {
      if (shouldHoldSend(e)) {
        await queueText(queued);
        setComposeError(null);
      } else {
        setComposeError(errorText(e));
        setDraft((current) => (current.trim() ? current : text));
        setReply(sentReply);
      }
    } finally {
      setPending(null);
    }
  };

  const onComposeKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    if (choices.length) {
      const first = choices[0];
      if (first) applyChoice(first);
      return;
    }
    void sendText();
  };

  const prepareBlob = async (file: File, source: ImageSource): Promise<Blob> => {
    if (keepsOriginal(source, sendOriginal) || !isCompressibleImage(file)) return file;
    return compressChatImage(file, {
      longEdge: config?.nenAnh?.canhDai ?? DEFAULT_LONG_EDGE,
      qualityPercent: config?.nenAnh?.chatLuong ?? DEFAULT_QUALITY_PERCENT,
    });
  };

  const queueFile = async (file: File, blob: Blob, clientMessageId: string, soanLuc: string, caption: string) => {
    if (!conversationId || !meId) return;
    await chatQueue.enqueue({
      clientMessageId,
      ownerId: meId,
      conversationId,
      kind: 'TEP',
      noiDung: caption || null,
      traLoiId: null,
      nhac: [],
      nhacTatCa: false,
      viDo: null,
      kinhDo: null,
      doChinhXac: null,
      nhan: null,
      tepKhoa: clientMessageId,
      tenTep: file.name,
      loaiTep: blob.type || file.type || null,
      banSao: caption || file.name,
      soanLuc,
      blob,
    });
  };

  const sendFile = async (listFiles: FileList | null, source: ImageSource) => {
    const file = listFiles?.[0];
    if (!file || !conversationId || closed || pending) return;
    const maxMb = config?.kichThuocTepToiDaMb ?? 25;
    if (file.size > maxMb * 1024 * 1024) {
      setComposeError(`Tệp vượt quá ${maxMb} MB.`);
      return;
    }
    const caption = draft.trim();
    const clientMessageId = clientId();
    const soanLuc = new Date().toISOString();
    const blob = await prepareBlob(file, source);
    if (navigator.onLine === false) {
      if (!meId) {
        setComposeError('Chưa tải được người đang đăng nhập.');
        return;
      }
      await queueFile(file, blob, clientMessageId, soanLuc, caption);
      setComposeError(null);
      if (caption) setDraft('');
      return;
    }
    const form = new FormData();
    if (blob === file) form.set('tep', file);
    else form.set('tep', blob, file.name);
    form.set('clientMessageId', clientMessageId);
    form.set('soanLuc', soanLuc);
    if (caption) form.set('noiDung', caption);
    setPending(file.name);
    setComposeError(null);
    if (caption) setDraft('');
    try {
      const tin = await api.upload<ChatMessage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tep`, form);
      acceptMessages([tin]);
      listReload.current();
      notifyUnreadChange();
    } catch (e) {
      if (shouldHoldSend(e)) {
        await queueFile(file, blob, clientMessageId, soanLuc, caption);
        setComposeError(null);
      } else {
        setComposeError(errorText(e));
        if (caption) setDraft((current) => (current.trim() ? current : caption));
      }
    } finally {
      setPending(null);
    }
  };

  const sendPlace = async () => {
    if (!conversationId || closed || pending) return;
    const viDo = parseCoordinate(lat, 90);
    const kinhDo = parseCoordinate(lon, 180);
    setLatError(viDo ? null : 'Vĩ độ không hợp lệ.');
    setLonError(kinhDo ? null : 'Kinh độ không hợp lệ.');
    if (!viDo || !kinhDo) return;
    const clientMessageId = clientId();
    const soanLuc = new Date().toISOString();
    const nhan = placeLabel.trim() || null;
    const doChinhXac = accuracy != null && Number.isFinite(accuracy) ? accuracy : null;
    const body: Record<string, unknown> = { loai: 'VI_TRI', clientMessageId, viDo, kinhDo, soanLuc };
    if (nhan) body.nhan = nhan;
    if (doChinhXac != null) body.doChinhXac = doChinhXac;
    const hold = async () => {
      if (!meId) return;
      await chatQueue.enqueue({
        clientMessageId,
        ownerId: meId,
        conversationId,
        kind: 'VI_TRI',
        noiDung: null,
        traLoiId: null,
        nhac: [],
        nhacTatCa: false,
        viDo,
        kinhDo,
        doChinhXac,
        nhan,
        tepKhoa: null,
        tenTep: null,
        loaiTep: null,
        banSao: nhan || 'Vị trí',
        soanLuc,
      });
    };
    if (navigator.onLine === false) {
      await hold();
      setDialog(null);
      setPlaceError(null);
      setLat('');
      setLon('');
      setPlaceLabel('');
      setAccuracy(null);
      return;
    }
    setPending(nhan || 'Vị trí');
    setPlaceError(null);
    try {
      const tin = await api.post<ChatMessage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin`, body);
      acceptMessages([tin]);
      setDialog(null);
      setLat('');
      setLon('');
      setPlaceLabel('');
      setAccuracy(null);
      listReload.current();
      notifyUnreadChange();
    } catch (e) {
      if (shouldHoldSend(e)) {
        await hold();
        setDialog(null);
        setLat('');
        setLon('');
        setPlaceLabel('');
        setAccuracy(null);
      } else {
        setPlaceError(errorText(e));
      }
    } finally {
      setPending(null);
    }
  };

  const useDevicePlace = () => {
    if (!navigator.geolocation) {
      setPlaceError('Trình duyệt không lấy được vị trí máy.');
      return;
    }
    setPlaceError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = formatCoordinate(pos.coords.latitude, 90);
        const nextLon = formatCoordinate(pos.coords.longitude, 180);
        if (nextLat) setLat(nextLat);
        if (nextLon) setLon(nextLon);
        if (Number.isFinite(pos.coords.accuracy)) setAccuracy(pos.coords.accuracy);
      },
      () => setPlaceError('Không lấy được vị trí máy.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const copyMessage = async (message: ChatMessage) => {
    const text = copyableText(message);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no-clipboard');
      await navigator.clipboard.writeText(text);
      setCopiedId(message.id);
    } catch {
      setComposeError('Trình duyệt không cho chép.');
    }
  };

  const confirmRecall = async () => {
    if (!conversationId || !recallId) return;
    try {
      const tin = await api.post<ChatMessage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin/${recallId}/thu-hoi`);
      acceptMessages([tin]);
      setRecallId(null);
    } catch (e) {
      setComposeError(errorText(e));
      setRecallId(null);
    }
  };

  const openReaders = (messageId: string) => {
    if (!conversationId) return;
    setReadersFor(messageId);
    setReaders(null);
    setReadersError(null);
    api.get<{ danhSach?: ReaderRow[] }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin/${messageId}/da-xem`)
      .then((body) => setReaders(body.danhSach ?? []))
      .catch((e: unknown) => setReadersError(errorText(e)));
  };

  const loadOlder = async () => {
    if (!conversationId || beforeSeq == null || loadingOlder) return;
    setLoadingOlder(true);
    stick.current = false;
    try {
      const page = await api.get<MessagePage>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/tin?truocSeq=${beforeSeq}`);
      setMessages((current) => mergeMessages(Array.isArray(page.tin) ? page.tin : [], current));
      setHasOlder(page.conTrang === true);
      setBeforeSeq(page.truocSeq ?? null);
    } catch (e) {
      setThreadError(errorText(e));
    } finally {
      setLoadingOlder(false);
    }
  };

  const openCreated = (id: string) => {
    setDialog(null);
    setDialogError(null);
    window.location.hash = href(`tin-nhan/${id}`);
    listReload.current();
  };

  const startDirect = async (person: DirectoryPerson) => {
    try {
      const created = await api.post<ChatDetail>('/lien-lac/mot-mot', { nguoiId: person.id });
      openCreated(created.id);
    } catch (e) {
      setDialogError(errorText(e));
    }
  };

  const startGroup = async () => {
    const ten = groupName.trim();
    if (!ten) {
      setDialogError('Cần đặt tên nhóm.');
      return;
    }
    try {
      const created = await api.post<ChatDetail>('/lien-lac/nhom', { ten, thanhVienIds: chosen.map((person) => person.id) });
      setGroupName('');
      setChosen([]);
      openCreated(created.id);
    } catch (e) {
      setDialogError(errorText(e));
    }
  };

  const saveLevel = async (next: NotifyLevel) => {
    if (!conversationId) return;
    const previous = level;
    setLevel(next);
    try {
      await api.put('/lien-lac/cai-dat-thong-bao', { muc: next, cuocTroChuyenId: conversationId });
    } catch (e) {
      setLevel(previous);
      setInfoError(errorText(e));
    }
  };

  const pin = async () => {
    if (!detail) return;
    try {
      const next = await api.post<ChatDetail>(`/lien-lac/cuoc-tro-chuyen/${detail.id}/ghim`, { ghim: !detail.cuaToi.daGhim });
      if (isDetail(next)) setDetail(next);
      listReload.current();
    } catch (e) {
      setInfoError(errorText(e));
    }
  };

  const mute = async () => {
    if (!detail) return;
    const den = isMuted(detail.cuaToi.tatTiengDen) ? null : muteUntil(8);
    try {
      const next = await api.post<ChatDetail>(`/lien-lac/cuoc-tro-chuyen/${detail.id}/tat-tieng`, { den });
      if (isDetail(next)) setDetail(next);
      listReload.current();
    } catch (e) {
      setInfoError(errorText(e));
    }
  };

  const addMember = async (person: DirectoryPerson) => {
    if (!detail) return;
    try {
      const next = await api.post<ChatDetail>(`/lien-lac/cuoc-tro-chuyen/${detail.id}/thanh-vien`, { nguoiIds: [person.id] });
      if (isDetail(next)) setDetail(next);
      setAddQuery('');
      setAddPeople([]);
    } catch (e) {
      setInfoError(errorText(e));
    }
  };

  const confirmRemove = async () => {
    if (!detail || !removeTarget) return;
    try {
      const next = await api.delete<unknown>(`/lien-lac/cuoc-tro-chuyen/${detail.id}/thanh-vien/${removeTarget.id}`);
      if (isDetail(next)) setDetail(next);
      setRemoveTarget(null);
    } catch (e) {
      setInfoError(errorText(e));
      setRemoveTarget(null);
    }
  };

  const ackNotice = async () => {
    try {
      await api.post('/lien-lac/thong-bao-xu-ly/da-doc');
      setProcessing((current) => (current ? { ...current, daDoc: true } : current));
    } catch (e) {
      setComposeError(errorText(e));
    }
  };

  const download = async (file: ChatFile) => {
    try {
      await downloadFile(file.duongDan, file.tenTep);
    } catch (e) {
      setComposeError(errorText(e));
    }
  };

  const callMessage = () => {
    if (!me.data || !canDo(me.data, 'LIEN_LAC_GOI', 'BAT_KY')) return 'Bạn không có quyền gọi.';
    if (!callsConfigured(config)) return 'Chưa cấu hình máy chủ gọi.';
    return 'Màn hình gọi là bước sau. Chưa kết nối máy chủ gọi.';
  };

  const beginCall = async (kind: 'THOAI' | 'VIDEO') => {
    const label = kind === 'VIDEO' ? 'video' : 'thoai';
    if (!detail || !me.data || !canDo(me.data, 'LIEN_LAC_GOI', 'BAT_KY') || !callsConfigured(config)) {
      setCallNote(null);
      setCallKind(label);
      return;
    }
    try {
      const session = await api.post<CallView>(`/lien-lac/cuoc-tro-chuyen/${detail.id}/goi`, { loai: kind });
      window.dispatchEvent(new CustomEvent(CALL_EVENT, { detail: session }));
    } catch (e) {
      setCallNote(errorText(e));
      setCallKind(label);
    }
  };

  const joinListed = async (call: CallView) => {
    try {
      const session = await api.post<CallView>(`/lien-lac/cuoc-goi/${call.id}/vao`);
      window.dispatchEvent(new CustomEvent(CALL_EVENT, { detail: session }));
    } catch (e) {
      setCallNote(errorText(e));
      setCallKind('thoai');
    }
  };

  const memberIds = new Set(detail?.thanhVien.filter((member) => !member.daRoi).map((member) => member.id) ?? []);
  const pageClass = ['ui-tin-trang', narrow ? 'ui-tin-dien-thoai' : '', narrow && conversationId ? 'ui-tin-dang-xem-cuoc' : ''].filter(Boolean).join(' ');

  const cancelPress = () => {
    if (pressTimer.current != null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };
  const armPress = (message: ChatMessage) => {
    if (!narrow) return;
    cancelPress();
    pressTimer.current = window.setTimeout(() => setPressed(message), 500);
  };
  const openPressed = (event: ReactMouseEvent<HTMLElement>, message: ChatMessage) => {
    if (!narrow) return;
    event.preventDefault();
    cancelPress();
    setPressed(message);
  };

  const copyQueued = async (item: ChatQueued) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no-clipboard');
      await navigator.clipboard.writeText(item.banSao);
      setCopiedId(item.clientMessageId);
    } catch {
      setComposeError('Trình duyệt không cho chép.');
    }
  };

  const messageActions = (message: ChatMessage) => {
    const mine = message.nguoiGui?.id === meId;
    const system = message.loai === 'HE_THONG';
    const recalled = message.daThuHoi;
    const close = () => setPressed(null);
    return (
      <>
        {!system && !recalled ? <Button variant="chu" small onClick={() => { close(); setReply({ id: message.id, trichDan: message.noiDung ?? message.tep[0]?.tenTep ?? message.viTri?.nhan ?? '' }); }}>Trả lời</Button> : null}
        <Button variant="chu" small onClick={() => { close(); void copyMessage(message); }}>Sao chép</Button>
        {mine && !system && !recalled ? <Button variant="chu" small onClick={() => { close(); setRecallId(message.id); }}>Thu hồi</Button> : null}
        {!system && !recalled ? <Button variant="chu" small onClick={() => { close(); setEvidenceAnchor(message); setDialog('evidence'); }}>Gắn làm căn cứ</Button> : null}
        <Button variant="chu" small onClick={() => { close(); openReaders(message.id); }}>Xem ai đã xem</Button>
      </>
    );
  };

  return (
    <div className={pageClass}>
      <header className="ui-tin-dau">
        <h1>Tin nhắn</h1>
        <div className="ui-tin-nut">
          <Button variant="phu" onClick={() => { setDialog('direct'); setDialogError(null); setDirectQuery(''); }}>Tin nhắn mới</Button>
          {canGroup ? <Button onClick={() => { setDialog('group'); setDialogError(null); setGroupQuery(''); setGroupName(''); setChosen([]); }}>Nhóm mới</Button> : null}
        </div>
      </header>
      {processing && !processing.daDoc ? (
        <Notice tone="tin" title="Thông báo xử lý dữ liệu">
          <p>{processing.noiDung}</p>
          <Button variant="phu" onClick={() => void ackNotice()}>Đã đọc</Button>
        </Notice>
      ) : null}
      {me.error ? <Notice tone="loi">{me.error}</Notice> : null}
      {composeError ? <Notice tone="loi">{composeError}</Notice> : null}
      {outbox.offline ? <Notice tone="cho">Đang mất mạng — tin sẽ tự gửi khi có sóng</Notice> : null}
      <div className={showInfo ? 'ui-tin ui-tin-mo-thong-tin' : 'ui-tin'}>
        <section className="ui-tin-cot ui-tin-cot-ds" aria-label="Danh sách cuộc trò chuyện">
          <TextInput label="Tìm theo tên" value={query} onChange={(event) => setQuery(event.target.value)} />
          {list.error && conversations.length === 0 ? <Notice tone="loi">{list.error}</Notice> : null}
          {list.loading && !list.data ? <Skeleton quiet /> : null}
          {list.data && rows.length === 0 ? <EmptyState title={query.trim() ? 'Không có cuộc trò chuyện khớp.' : 'Chưa có cuộc trò chuyện.'} /> : null}
          <ul className="ui-tin-danh-sach" aria-label="Cuộc trò chuyện">
            {rows.map((row) => (
              <li key={row.id}>
                <a className="ui-tin-dong" href={href(`tin-nhan/${row.id}`)} aria-current={row.id === conversationId ? 'page' : undefined}>
                  <span className="ui-tin-avatar" aria-hidden="true">{nameInitial(row.ten)}</span>
                  <span className="ui-tin-dong-than">
                    <span className="ui-tin-dong-ten">
                      <span className="ui-tin-ten">{row.ten}</span>
                      {row.soChuaDoc > 0 ? <span className="ui-tin-chua-doc">{row.soChuaDoc}</span> : null}
                      {isMuted(row.tatTiengDen) ? <BellOff aria-hidden="true" /> : null}
                      {isMuted(row.tatTiengDen) ? <span className="ui-an">Đã tắt tiếng</span> : null}
                      {row.tinCuoiLuc ? <time dateTime={row.tinCuoiLuc}>{chatWhen(row.tinCuoiLuc)}</time> : null}
                    </span>
                    <span className="ui-tin-xem-truoc">{previewText(row.xemTruoc)}</span>
                    <span className="ui-tin-dong-ten">
                      {badgeLabels(row).map((label) => <StatusBadge key={label}>{label}</StatusBadge>)}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section className="ui-tin-khung" aria-label="Khung trò chuyện">
          {!conversationId ? <EmptyState title="Chọn một cuộc trò chuyện" hint="Chọn ở danh sách bên trái, hoặc tạo tin nhắn mới." /> : null}
          {conversationId && threadError ? <Notice tone="loi">{threadError}</Notice> : null}
          {conversationId && !threadError && (!detail || (me.loading && !me.data)) ? <Skeleton quiet /> : null}
          {detail && conversationId && (me.data != null || !me.loading) ? (
            <>
              <header className="ui-tin-dau-cuoc">
                <div>
                  {narrow ? <ButtonLink variant="phu" href={href('tin-nhan')}>Danh sách</ButtonLink> : null}
                  <h2>{detail.ten}</h2>
                  <p className="ui-chu-phu">{activeMembers(detail.thanhVien).length} người</p>
                </div>
                <div className="ui-tin-nut">
                  <Button variant="phu" icon={<Phone aria-hidden="true" />} onClick={() => void beginCall('THOAI')}>Gọi thoại</Button>
                  <Button variant="phu" icon={<Video aria-hidden="true" />} onClick={() => void beginCall('VIDEO')}>Gọi video</Button>
                  <Button variant="phu" aria-pressed={showInfo} onClick={() => setShowInfo((open) => !open)}>Thông tin</Button>
                </div>
              </header>
              {meId ? roomCalls.filter((call) => call.cuocTroChuyenId === detail.id && needsJoinBar(call, meId)).map((call) => (
                <div key={call.id} className="ui-goi-thanh" role="status">
                  <span>Đang có cuộc gọi — Tham gia</span>
                  <Button onClick={() => void joinListed(call)}>Tham gia</Button>
                </div>
              )) : null}
              <div className="ui-tin-luong" ref={scroller} aria-label="Tin nhắn trong cuộc">
                {hasOlder && beforeSeq != null ? <Button variant="phu" onClick={() => void loadOlder()} disabled={loadingOlder}>Xem tin cũ hơn</Button> : null}
                {messages.length === 0 && !threadLoading ? <EmptyState title="Chưa có tin nhắn." /> : null}
                {groupMessages(messages).map((group) => (
                  <section key={group.key}>
                    <p className="ui-tin-ngay">{group.label || dayLabel(group.items[0]?.taoLuc ?? '')}</p>
                    {group.items.map((message) => {
                      const mine = message.nguoiGui?.id === meId;
                      const system = message.loai === 'HE_THONG';
                      const recalled = message.daThuHoi;
                      return (
                        <article key={message.id} className={system ? 'ui-tin-he-thong' : mine ? 'ui-tin-bong ui-tin-bong-toi' : 'ui-tin-bong'} aria-label={`Tin ${message.seq}`} onPointerDown={() => armPress(message)} onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress} onContextMenu={(event) => openPressed(event, message)}>
                          {!mine && !system && detail.loai !== 'MOT_MOT' && message.nguoiGui ? <p className="ui-chu-phu">{message.nguoiGui.hoTen}</p> : null}
                          {message.traLoi ? <blockquote className="ui-tin-trich">{message.traLoi.an || !message.traLoi.trichDan ? 'Tin được trích đã thu hồi' : message.traLoi.trichDan}</blockquote> : null}
                          {recalled ? <p>{message.nhan ?? RECALLED_TEXT}</p> : message.noiDung ? <p>{message.noiDung}</p> : null}
                          {!recalled && (message.tep ?? []).map((file) => isImageFile(file) ? (
                            <ChatPhoto key={file.id} path={file.thuNho ?? file.duongDan} fullPath={file.duongDan} name={file.tenTep} />
                          ) : (
                            <div key={file.id}>
                              <span>{file.tenTep}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{formatByteSize(file.kichThuoc)}</span>
                              <Button variant="phu" small onClick={() => void download(file)}>Tải xuống {file.tenTep}</Button>
                            </div>
                          ))}
                          {!recalled && message.viTri ? (
                            <div className="ui-tin-vi-tri">
                              <p>{message.viTri.nhan ?? 'Vị trí'}</p>
                              <p>{message.viTri.viDo}, {message.viTri.kinhDo}</p>
                              <a href={message.viTri.lienKet || `geo:${message.viTri.viDo},${message.viTri.kinhDo}`}>Mở trên bản đồ của máy</a>
                            </div>
                          ) : null}
                          <p className="ui-chu-phu">{chatWhen(message.taoLuc)}{queuedClockLabel(message.soanLuc, message.taoLuc) ? ` · ${queuedClockLabel(message.soanLuc, message.taoLuc)}` : ''}{copiedId === message.id ? ' · Đã chép' : ''}</p>
                          {seenByOther && latestOwn?.id === message.id ? <p>Đã xem</p> : null}
                          {!narrow ? <div className="ui-tin-nut">{messageActions(message)}</div> : null}
                        </article>
                      );
                    })}
                  </section>
                ))}
                {queuedHere.map((item) => (
                  <article key={item.clientMessageId} className="ui-tin-bong ui-tin-bong-toi" aria-label={item.trangThai === 'KHONG_GUI_DUOC' ? 'Tin không gửi được' : 'Tin chờ gửi'}>
                    <p>{item.banSao}</p>
                    {item.trangThai === 'CHO_GUI' ? (
                      <p><Clock aria-hidden="true" /> chờ gửi</p>
                    ) : (
                      <>
                        <p>không gửi được</p>
                        {item.loi ? <p>{item.loi}</p> : null}
                        <div className="ui-tin-nut">
                          <Button variant="chu" small onClick={() => void chatQueue.remove(item.clientMessageId)}>Xóa</Button>
                          <Button variant="chu" small onClick={() => void copyQueued(item)}>Sao chép</Button>
                        </div>
                      </>
                    )}
                    {copiedId === item.clientMessageId ? <p>Đã chép</p> : null}
                  </article>
                ))}
                {pending ? (
                  <article className="ui-tin-bong ui-tin-bong-toi" aria-label="Tin đang gửi">
                    <p>{pending}</p>
                    <p><Clock aria-hidden="true" /> chờ gửi</p>
                  </article>
                ) : null}
              </div>
              {closed ? <Notice tone="tin" passive>{detail.daLuuTru ? 'Cuộc trò chuyện đã lưu trữ, không gửi thêm được.' : 'Bạn đã rời cuộc trò chuyện, không gửi thêm được.'}</Notice> : (
                <div className="ui-tin-soan">
                  {reply ? (
                    <div className="ui-tin-tra-loi">
                      <p>Đang trả lời</p>
                      <p className="ui-chu-phu">{reply.trichDan || 'Tin được trích đã thu hồi'}</p>
                      <Button variant="chu" small onClick={() => setReply(null)}>Bỏ</Button>
                    </div>
                  ) : null}
                  {choices.length > 0 ? (
                    <ul className="ui-tin-goi-y" role="listbox" aria-label="Gợi ý nhắc tên">
                      {choices.map((choice) => (
                        <li key={choice.id}>
                          <Button variant="phu" small onMouseDown={(event) => event.preventDefault()} onClick={() => applyChoice(choice)}>{choice.label}</Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <TextArea id="tin-soan" label="Soạn tin" rows={3} voice={false} maxLength={4000} value={draft} placeholder="Nhập tin nhắn. Gõ @ để nhắc tên." onChange={(event) => rememberCaret(event.target)} onKeyDown={onComposeKey} onClick={(event) => setCursor(event.currentTarget.selectionStart ?? draft.length)} />
                  <CheckInput checked={sendOriginal} onChange={(event) => setSendOriginal(event.target.checked)}>Gửi ảnh gốc</CheckInput>
                  <div className="ui-tin-nut">
                    <Button variant="phu" onClick={() => fileRef.current?.click()} disabled={pending != null}>Tệp</Button>
                    <Button variant="phu" onClick={() => imageRef.current?.click()} disabled={pending != null}>Ảnh</Button>
                    <Button variant="phu" onClick={() => cameraRef.current?.click()} disabled={pending != null}>Máy ảnh</Button>
                    <Button variant="phu" icon={<MapPin aria-hidden="true" />} onClick={() => { setDialog('place'); setPlaceError(null); }} disabled={pending != null}>Vị trí</Button>
                    <VoiceButton label="Đọc bằng giọng nói" onText={(spoken) => setDraft((current) => appendSpoken(current, spoken))} />
                    <Button onClick={() => void sendText()} disabled={pending != null || !draft.trim()}>Gửi</Button>
                  </div>
                  <input ref={fileRef} className="ui-an" type="file" aria-label="Chọn tệp" accept={CHAT_FILE_ACCEPT} onChange={(event: ChangeEvent<HTMLInputElement>) => { void sendFile(event.target.files, 'tep'); event.target.value = ''; }} />
                  <input ref={imageRef} className="ui-an" type="file" aria-label="Chọn ảnh" accept="image/jpeg,image/png,.jpg,.jpeg,.png" onChange={(event: ChangeEvent<HTMLInputElement>) => { void sendFile(event.target.files, 'thu-vien'); event.target.value = ''; }} />
                  <input ref={cameraRef} className="ui-an" type="file" aria-label="Chụp ảnh" accept="image/*" capture="environment" onChange={(event: ChangeEvent<HTMLInputElement>) => { void sendFile(event.target.files, 'may-anh'); event.target.value = ''; }} />
                </div>
              )}
            </>
          ) : null}
        </section>
        {showInfo && detail ? (
          <aside className="ui-tin-cot" aria-label="Thông tin cuộc trò chuyện">
            <h2>Thông tin</h2>
            {infoError ? <Notice tone="loi">{infoError}</Notice> : null}
            <ul className="ui-tin-thanh-vien" aria-label="Thành viên">
              {detail.thanhVien.map((member) => (
                <li key={member.id}>
                  <span>{member.hoTen}</span>
                  <span className="ui-chu-phu"> {memberRoleLabel(member.vaiTro)}{member.nguon === 'TU_GOM' ? ' · Tự gom' : ''}{member.daRoi ? ' · Đã rời' : ''}</span>
                  {manage && !member.daRoi && member.id !== meId ? <Button variant="nguy-hiem" small onClick={() => setRemoveTarget(member)}>Đưa {member.hoTen} ra</Button> : null}
                </li>
              ))}
            </ul>
            {manage ? (
              <div>
                <TextInput label="Thêm người" value={addQuery} onChange={(event) => setAddQuery(event.target.value)} />
                <ul className="ui-tin-goi-y">
                  {addPeople.filter((person) => person.id !== meId && !memberIds.has(person.id)).map((person) => (
                    <li key={person.id}><Button variant="phu" small onClick={() => void addMember(person)}>Mời {person.hoTen}</Button></li>
                  ))}
                </ul>
              </div>
            ) : null}
            <h3>Tệp và ảnh</h3>
            {sharedFiles.length === 0 ? <p>Chưa có tệp.</p> : (
              <ul className="ui-tin-tep" aria-label="Tệp và ảnh">
                {sharedFiles.map((file) => <li key={file.id}>{file.tenTep}</li>)}
              </ul>
            )}
            <h3>Đối tượng liên kết</h3>
            {detail.doiTuong ? (
              <p>
                {objectLabel(detail.doiTuong.loai)}
                {objectHref(detail.doiTuong.loai, detail.doiTuong.ma, detail.duAnId) ? (
                  <ButtonLink variant="chu" href={href(objectHref(detail.doiTuong.loai, detail.doiTuong.ma, detail.duAnId) ?? '')}>Mở {objectLabel(detail.doiTuong.loai)}</ButtonLink>
                ) : null}
              </p>
            ) : <p>Không gắn đối tượng.</p>}
            <SelectInput label="Mức thông báo" value={level} onChange={(event) => void saveLevel(event.target.value as NotifyLevel)}>
              {NOTIFY_LEVELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </SelectInput>
            <div className="ui-tin-nut">
              <Button variant="phu" onClick={() => void mute()}>{isMuted(detail.cuaToi.tatTiengDen) ? 'Bật tiếng' : 'Tắt tiếng 8 giờ'}</Button>
              <Button variant="phu" onClick={() => void pin()}>{detail.cuaToi.daGhim ? 'Bỏ ghim' : 'Ghim'}</Button>
            </div>
          </aside>
        ) : null}
      </div>

      <Dialog open={dialog === 'direct'} title="Tin nhắn mới" onClose={() => setDialog(null)}>
        {dialogError ? <Notice tone="loi">{dialogError}</Notice> : null}
        <TextInput label="Tìm người" value={directQuery} onChange={(event) => setDirectQuery(event.target.value)} />
        <ul className="ui-tin-goi-y">
          {people.filter((person) => person.id !== meId).map((person) => (
            <li key={person.id}><Button variant="phu" onClick={() => void startDirect(person)}>Nhắn {person.hoTen}</Button></li>
          ))}
        </ul>
      </Dialog>
      <Dialog open={dialog === 'group'} title="Nhóm mới" onClose={() => setDialog(null)}>
        {dialogError ? <Notice tone="loi">{dialogError}</Notice> : null}
        <TextInput label="Tên nhóm" value={groupName} onChange={(event) => setGroupName(event.target.value)} />
        <TextInput label="Tìm thành viên" value={groupQuery} onChange={(event) => setGroupQuery(event.target.value)} />
        <ul className="ui-tin-goi-y">
          {people.filter((person) => person.id !== meId).map((person) => {
            const on = chosen.some((item) => item.id === person.id);
            return (
              <li key={person.id}>
                <Button variant="phu" aria-pressed={on} onClick={() => setChosen((current) => on ? current.filter((item) => item.id !== person.id) : [...current, person])}>
                  {on ? `Bỏ ${person.hoTen}` : `Chọn ${person.hoTen}`}
                </Button>
              </li>
            );
          })}
        </ul>
        <Button onClick={() => void startGroup()}>Tạo nhóm</Button>
      </Dialog>
      <Dialog open={dialog === 'place'} title="Gửi vị trí" onClose={() => setDialog(null)} footer={<Button onClick={() => void sendPlace()}>Gửi vị trí</Button>}>
        {placeError ? <Notice tone="loi">{placeError}</Notice> : null}
        <Button variant="phu" onClick={useDevicePlace}>Lấy vị trí máy</Button>
        <TextInput label="Vĩ độ" value={lat} error={latError ?? undefined} onChange={(event) => setLat(event.target.value)} />
        <TextInput label="Kinh độ" value={lon} error={lonError ?? undefined} onChange={(event) => setLon(event.target.value)} />
        <TextInput label="Nhãn vị trí" value={placeLabel} onChange={(event) => setPlaceLabel(event.target.value)} />
      </Dialog>
      <Dialog open={recallId != null} title="Thu hồi tin" onClose={() => setRecallId(null)} footer={
        <>
          <Button variant="phu" onClick={() => setRecallId(null)}>Bỏ</Button>
          <Button variant="nguy-hiem" onClick={() => void confirmRecall()}>Thu hồi</Button>
        </>
      }>
        <p>Thu hồi tin này? Người trong cuộc sẽ thấy dòng thu hồi. Máy chủ quyết định còn trong thời gian thu hồi hay không.</p>
      </Dialog>
      <EvidenceDialog
        open={dialog === 'evidence'}
        conversationId={conversationId}
        anchor={evidenceAnchor}
        messages={messages}
        projectId={detail?.duAnId ?? null}
        onClose={() => { setDialog(null); setEvidenceAnchor(null); }}
        onLinked={(tin) => { acceptMessages([tin]); setDialog(null); setEvidenceAnchor(null); }}
      />
      <Dialog open={readersFor != null} title="Ai đã xem" onClose={() => setReadersFor(null)}>
        {readersError ? <Notice tone="loi">{readersError}</Notice> : null}
        {readers && readers.length === 0 ? <p>Chưa có ai xem tin này.</p> : null}
        {readers && readers.length > 0 ? (
          <ul aria-label="Người đã xem">
            {readers.map((row) => <li key={row.id}>{row.hoTen}</li>)}
          </ul>
        ) : null}
      </Dialog>
      <Dialog open={removeTarget != null} title="Đưa ra khỏi nhóm" onClose={() => setRemoveTarget(null)} footer={
        <>
          <Button variant="phu" onClick={() => setRemoveTarget(null)}>Bỏ</Button>
          <Button variant="nguy-hiem" onClick={() => void confirmRemove()}>Đưa ra</Button>
        </>
      }>
        <p>Đưa {removeTarget?.hoTen} ra khỏi nhóm?</p>
      </Dialog>
      <Dialog open={pressed != null} title="Thao tác với tin" onClose={() => setPressed(null)}>
        {pressed ? <div className="ui-tin-nut">{messageActions(pressed)}</div> : null}
      </Dialog>
      <Dialog open={callKind != null} title={callKind === 'video' ? 'Gọi video' : 'Gọi thoại'} onClose={() => { setCallKind(null); setCallNote(null); }}>
        <Notice tone="cho" passive>{callNote ?? callMessage()}</Notice>
      </Dialog>
    </div>
  );
}
