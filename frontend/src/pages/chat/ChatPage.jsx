import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Building2,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  CornerUpRight,
  Crown,
  Forward,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  LogOut,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  RotateCw,
  Search,
  SendHorizontal,
  Smile,
  SmilePlus,
  SquarePen,
  ThumbsUp,
  Trash2,
  Undo2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import { useAvatarCropper } from '@/hooks/useAvatarCropper';
import { usePreferences } from '@/context/preferences';
import { useImagePicker } from '@/hooks/useImagePicker';
import { usePresence } from '@/hooks/usePresence';
import { useProfilePhoto } from '@/hooks/useProfilePhoto';
import { t } from '@/i18n';
import { getCurrentUser } from '@/utils/currentUser';
import {
  firstName,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatSeparator,
  isSameDay,
  shortAgo,
} from '@/utils/format';
import { isMobile } from '@/utils/mobile';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { hasPermission } from '@/services/authService';
import {
  addGroupMembers,
  CHAT_FILE_MAX_BYTES,
  CHAT_FILE_MAX_MB,
  CHAT_UPDATED_EVENT,
  countUnread,
  createGroup,
  deleteGroup,
  forwardMessage,
  getChatId,
  getDirectConvId,
  getGroupConvId,
  getGroupPhotoKey,
  downloadChatFile,
  hideConversation,
  hideMessage,
  isBlockedFileName,
  isChatLoaded,
  loadAllMessages,
  loadGroups,
  loadMutedConversations,
  loadReadState,
  markConversationRead,
  MESSAGE_REACTIONS,
  pinMessage,
  reactMessage,
  recallMessage,
  refreshGroups,
  removeGroupMember,
  sendMessage,
  setConversationMuted,
  uploadChatFile,
  updateGroup,
  updateGroupMember,
} from '@/services/chatService';
import { removeProfilePhoto, setProfilePhoto } from '@/services/photoService';
import { attachmentPreview, formatAudioTime, prepareChatFile } from '@/utils/chatFiles';
import { ChatAudio, ChatFileCard, ChatImage, ChatThumb, ImageViewer } from './ChatAttachment';
import { getDepartmentName, getPositionLabel, getPresenceLabel } from '@/utils/labels';
import DepartmentGroupModal from './DepartmentGroupModal';
import ForwardModal from './ForwardModal';
import GroupModal from './GroupModal';
import './ChatPage.css';

const FILTERS = [
  { id: 'all', labelKey: 'common.all' },
  { id: 'unread', labelKey: 'chat.filter.unread' },
  { id: 'group', labelKey: 'chat.filter.group' },
  { id: 'direct', labelKey: 'chat.filter.direct' },
];

const EMOJIS = [
  '😀',
  '😂',
  '😍',
  '🥰',
  '😎',
  '🤔',
  '😅',
  '😢',
  '😡',
  '👍',
  '👏',
  '🙏',
  '💪',
  '🙌',
  '🤝',
  '👀',
  '🎉',
  '❤️',
  '🔥',
  '✅',
  '📌',
  '📞',
  '📅',
  '☕',
];

const SECTIONS_COLLAPSED = { about: false, manage: false, members: false, media: false };
const VOICE_MAX_SECONDS = 300;

// Lỗi gửi tệp -> khóa i18n
function uploadErrorKey(e) {
  if (e?.status === 413) return 'chat.fileTooLarge';
  if (e?.status === 415) return 'chat.fileBlocked';
  if (e?.status === 429) return 'common.rateLimited';
  return 'chat.uploadFailed';
}

function guessKind(file) {
  if (file.type?.startsWith('image/')) return 'image';
  if (file.type?.startsWith('audio/')) return 'audio';
  return 'file';
}

const GROUP_GAP_MS = 5 * 60 * 1000;
const SEPARATOR_GAP_MS = 20 * 60 * 1000;
const EVENT_NAMES_SHOWN = 3;
const DEPARTMENT_GROUP_PERMISSION = 'chat.department_group';

const GROUP_ERRORS = {
  forbidden: 'chat.group.errorForbidden',
  rate_limited: 'common.rateLimited',
  group_deleted: 'chat.group.errorDeleted',
  last_admin: 'chat.group.errorLastAdmin',
  no_members: 'chat.group.errorNoMembers',
  department_forbidden: 'chat.dept.errorForbidden',
  department_group_exists: 'chat.dept.errorExists',
};

const REACTION_NAMES = { '👍': 'like', '❤️': 'love', '😆': 'haha', '😮': 'wow', '😢': 'sad', '😡': 'angry' };
const MAX_SAME_REACTION = 50;

// Tóm tắt cảm xúc của một tin
function reactionSummary(m, me) {
  const list = MESSAGE_REACTIONS.map((emoji) => [emoji, m.reactions?.[emoji] || []]).filter(
    ([, users]) => users.length
  );
  const mine = new Set(list.filter(([, users]) => users.includes(me)).map(([emoji]) => emoji));
  return { list, mine };
}

// Tin chỉ có emoji
function isEmojiOnly(text) {
  if (!text) return false;
  const compact = text.replace(/\s/g, '');
  return compact.length <= 12 && /^(\p{Extended_Pictographic}|‍|️)+$/u.test(compact);
}

// Avatar nhóm
function GroupAvatar({ conv, size }) {
  const photo = useProfilePhoto(conv.photoKey);
  if (photo) return <Avatar name={conv.name} src={photo} size={size} />;
  const { members } = conv;
  if (members.length < 2) {
    return (
      <span className="ms-group-icon" style={{ width: size, height: size }}>
        <Users size={Math.round(size * 0.45)} />
      </span>
    );
  }
  const small = Math.round(size * 0.66);
  return (
    <span className="ms-group-avatar" style={{ width: size, height: size }}>
      <Avatar name={members[1].name} extension={members[1].extension} size={small} className="back" />
      <Avatar name={members[0].name} extension={members[0].extension} size={small} className="front" />
    </span>
  );
}

function ConversationAvatar({ conv, size }) {
  if (conv.type === 'group') return <GroupAvatar conv={conv} size={size} />;
  return <Avatar name={conv.name} extension={conv.person.extension} size={size} online={conv.online} />;
}

function conversationSubtitle(conv) {
  if (conv.type === 'group') return t('chat.members', { count: conv.members.length });
  return `${getPresenceLabel(conv.person, conv.online)} · ${getDepartmentName(conv.person.department)}`;
}

// Nội dung tin hệ thống của nhóm
function eventText(m, userExt, names) {
  const own = m.senderExt === userExt;
  if (m.event.type === 'created') {
    return own ? t('chat.event.youCreated') : t('chat.event.created', { name: m.senderName });
  }
  if (m.event.type === 'pinned' || m.event.type === 'unpinned') {
    const pinned = m.event.type === 'pinned';
    if (own) return t(pinned ? 'chat.event.youPinned' : 'chat.event.youUnpinned');
    return t(pinned ? 'chat.event.pinned' : 'chat.event.unpinned', { name: m.senderName });
  }
  if (m.event.type !== 'added') return '';
  const ids = m.event.members || [];
  const list = [...ids.filter((id) => id === userExt), ...ids.filter((id) => id !== userExt)].map((id) =>
    id === userExt ? t('chat.event.you') : names[id] || id
  );
  const shown = list.slice(0, EVENT_NAMES_SHOWN).join(', ');
  const members =
    list.length > EVENT_NAMES_SHOWN
      ? t('chat.event.more', { names: shown, count: list.length - EVENT_NAMES_SHOWN })
      : shown;
  return own ? t('chat.event.youAdded', { members }) : t('chat.event.added', { name: m.senderName, members });
}

// Nội dung rút gọn của một tin
function messagePreview(m) {
  if (m.attachment) return attachmentPreview(m.attachment);
  if (m.meeting) return m.meeting.title || t('chat.startedVideoPreview');
  return m.text;
}

function previewText(conv, userExt, names) {
  if (conv.group?.deletedAt) return t('chat.group.deletedPreview');
  const last = conv.last;
  if (!last) {
    if (conv.type === 'group') return t('chat.group.preview');
    if (conv.noAccount) return t('chat.noAccountPreview');
    return getDepartmentName(conv.person.department);
  }
  if (last.event) return eventText(last, userExt, names);
  let body = last.text;
  if (last.recalled) body = t('chat.msg.recalled');
  else if (last.meeting) body = t('chat.startedVideoPreview');
  else if (last.attachment) body = attachmentPreview(last.attachment);
  if (last.senderExt === userExt) return `${t('chat.you')}: ${body}`;
  return conv.type === 'group' ? `${firstName(last.senderName)}: ${body}` : body;
}

function InfoSection({ title, open, onToggle, children }) {
  return (
    <section className="ms-info-section">
      <button className="ms-info-section-header" onClick={onToggle}>
        <span>{title}</span>
        <ChevronDown size={18} className={open ? 'open' : ''} />
      </button>
      {open && <div className="ms-info-section-body">{children}</div>}
    </section>
  );
}

function ChatPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { lang } = usePreferences();
  const online = usePresence();
  const [user] = useState(getCurrentUser);
  const [staff, setStaff] = useState(loadStaff);
  const [allMessages, setAllMessages] = useState(loadAllMessages);
  const [readState, setReadState] = useState(loadReadState);
  const [groups, setGroups] = useState(loadGroups);
  const [muted, setMuted] = useState(loadMutedConversations);
  const [chatLoaded, setChatLoaded] = useState(isChatLoaded);
  const [selectedId, setSelectedId] = useState(() => location.state?.convId ?? null);
  const [threadOpen, setThreadOpen] = useState(() => Boolean(location.state?.convId));
  const [seenLocation, setSeenLocation] = useState(location.key);
  if (seenLocation !== location.key) {
    setSeenLocation(location.key);
    if (location.state?.convId) {
      setSelectedId(location.state.convId);
      setThreadOpen(true);
    }
  }
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [showInfo, setShowInfo] = useState(() => window.innerWidth >= 1200);
  const [showEmoji, setShowEmoji] = useState(false);
  const [sections, setSections] = useState(SECTIONS_COLLAPSED);
  const [profileOpen, setProfileOpen] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [groupModal, setGroupModal] = useState(null);
  const [memberMenu, setMemberMenu] = useState(null);
  const [renameDraft, setRenameDraft] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [infoError, setInfoError] = useState('');
  const [convMenu, setConvMenu] = useState(null);
  const [convConfirm, setConvConfirm] = useState(null);
  const [listError, setListError] = useState('');
  const convMenuRef = useRef(null);
  const [msgMenu, setMsgMenu] = useState(null);
  const [forwarding, setForwarding] = useState(null);
  const [msgError, setMsgError] = useState('');
  const [pinsOpen, setPinsOpen] = useState(false);
  const [highlightId, setHighlightId] = useState(null);
  const msgMenuRef = useRef(null);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);
  const emojiRef = useRef(null);
  const [uploads, setUploads] = useState([]);
  const uploadChain = useRef(Promise.resolve());
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [viewer, setViewer] = useState(null);
  const [recording, setRecording] = useState(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef(null);
  const stopRecordingRef = useRef(() => {});

  useEffect(() => {
    const refreshStaff = () => setStaff(loadStaff());
    const refreshChat = () => {
      setAllMessages(loadAllMessages());
      setReadState(loadReadState());
      setGroups(loadGroups());
      setMuted(loadMutedConversations());
      setChatLoaded(isChatLoaded());
    };
    const refreshAll = () => {
      refreshStaff();
      refreshChat();
    };
    window.addEventListener(STAFF_UPDATED_EVENT, refreshStaff);
    window.addEventListener(CHAT_UPDATED_EVENT, refreshChat);
    window.addEventListener('storage', refreshAll);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refreshStaff);
      window.removeEventListener(CHAT_UPDATED_EVENT, refreshChat);
      window.removeEventListener('storage', refreshAll);
    };
  }, []);

  const contacts = useMemo(
    () => staff.filter((p) => p.extension).map((p) => ({ ...p, chatId: getChatId(p) })),
    [staff]
  );
  const names = useMemo(() => Object.fromEntries(contacts.map((p) => [p.chatId, p.name])), [contacts]);

  const conversations = useMemo(() => {
    const myReads = readState[user.extension] || {};
    const mutedIds = new Set(muted);
    const staffByChatId = Object.fromEntries(contacts.map((p) => [p.chatId, p]));
    const groupChats = groups.map((g) => ({
      id: getGroupConvId(g.id),
      type: 'group',
      name: g.name,
      group: g,
      photoKey: getGroupPhotoKey(g.id),
      members: g.members.map((m) => ({
        ...(staffByChatId[m.username] || { id: m.username, name: m.username, extension: m.username, position: '' }),
        chatId: m.username,
        admin: m.admin,
        blocked: m.blocked,
      })),
    }));
    const directs = contacts
      .filter((p) => p.chatId !== user.extension)
      .map((p) => ({
        id: getDirectConvId(user.extension, p.chatId),
        type: 'direct',
        name: p.name,
        person: p,
        online: online.has(p.extension),
        noAccount: !p.username,
      }));

    return [...groupChats, ...directs]
      .map((c) => {
        const messages = allMessages[c.id] || [];
        return {
          ...c,
          messages,
          muted: mutedIds.has(c.id),
          last: messages[messages.length - 1] || null,
          unread: countUnread(messages, user.extension, myReads[c.id]),
        };
      })
      .sort((a, b) => {
        if (a.last && b.last) return new Date(b.last.time) - new Date(a.last.time);
        if (a.last || b.last) return a.last ? -1 : 1;
        if (a.type !== b.type) return a.type === 'group' ? -1 : 1;
        return a.name.localeCompare(b.name, lang);
      });
  }, [contacts, groups, muted, online, allMessages, readState, user.extension, lang]);

  const visibleConversations = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'unread' && c.unread === 0) return false;
      if (filter === 'group' && c.type !== 'group') return false;
      if (filter === 'direct' && c.type !== 'direct') return false;
      if (!keyword) return true;
      const extra = c.type === 'direct' ? `${getDepartmentName(c.person.department)} ${c.person.extension}` : '';
      return `${c.name} ${extra}`.toLowerCase().includes(keyword);
    });
  }, [conversations, filter, search]);

  const active = chatLoaded ? conversations.find((c) => c.id === selectedId) || conversations[0] || null : null;
  const activeId = active?.id ?? null;
  const activeUnread = active?.unread ?? 0;
  const activeCount = active?.messages.length ?? 0;

  const activeGroup = active?.type === 'group' ? active.group : null;
  const me = activeGroup ? active.members.find((p) => p.chatId === user.extension) : null;
  const groupDeleted = Boolean(activeGroup?.deletedAt);
  const isLeader = Boolean(me?.admin) && !groupDeleted;
  let sendBlockKey = '';
  if (groupDeleted) sendBlockKey = 'chat.group.cannotSendDeleted';
  else if (me?.blocked) sendBlockKey = 'chat.group.cannotSendBlocked';
  else if (activeGroup?.adminsOnly && !isLeader) sendBlockKey = 'chat.group.cannotSendAdminsOnly';
  else if (active?.noAccount) sendBlockKey = 'chat.cannotSendNoAccount';
  const activeUploads = uploads.filter((u) => u.convId === active?.id);

  let confirmKey = 'chat.group.confirmLeave';
  if (confirming === 'delete') confirmKey = 'chat.group.confirmDelete';
  else if (groupDeleted) confirmKey = 'chat.group.confirmRemoveFromList';

  const groupPhoto = useProfilePhoto(active?.photoKey);
  const groupPhotoCropper = useAvatarCropper();
  const photoPicker = useImagePicker(groupPhotoCropper.process, (dataUrl) => setProfilePhoto(active.photoKey, dataUrl));

  useEffect(() => {
    if (!threadOpen && isMobile()) return;
    if (activeId && activeUnread > 0) markConversationRead(user.extension, activeId);
  }, [activeId, activeUnread, user.extension, threadOpen]);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeId, activeCount, threadOpen, activeUploads.length]);

  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => {
      const seconds = (Date.now() - recording.startedAt) / 1000;
      setRecordSeconds(seconds);
      if (seconds >= VOICE_MAX_SECONDS) stopRecordingRef.current(true);
    }, 250);
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(
    () => () => {
      const current = recorderRef.current;
      if (!current) return;
      current.recorder.onstop = null;
      if (current.recorder.state !== 'inactive') current.recorder.stop();
      current.stream.getTracks().forEach((track) => track.stop());
    },
    []
  );

  useEffect(() => {
    if (!showEmoji) return undefined;
    const onDown = (e) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target)) setShowEmoji(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showEmoji]);

  useEffect(() => {
    if (msgMenu === null) return undefined;
    const onDown = (e) => {
      if (msgMenuRef.current && !msgMenuRef.current.contains(e.target)) setMsgMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [msgMenu]);

  const forwardTargets = useMemo(
    () =>
      conversations
        .filter((c) => {
          if (c.type === 'direct') return !c.noAccount;
          if (c.group.deletedAt) return false;
          const mine = c.members.find((p) => p.chatId === user.extension);
          return mine && !mine.blocked && (!c.group.adminsOnly || mine.admin);
        })
        .map((c) => ({
          id: c.id,
          name: c.name,
          sub:
            c.type === 'group'
              ? t('chat.members', { count: c.members.length })
              : getDepartmentName(c.person.department),
          conv: c,
        })),
    [conversations, user.extension]
  );

  const rows = useMemo(() => {
    if (!active) return [];
    const list = active.messages;
    const gap = (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime();
    const needsSeparator = (prev, cur) => !prev || gap(prev, cur) > SEPARATOR_GAP_MS || !isSameDay(prev.time, cur.time);
    const joins = (a, b) =>
      !!a &&
      !!b &&
      a.senderExt === b.senderExt &&
      !a.meeting &&
      !b.meeting &&
      !a.event &&
      !b.event &&
      gap(a, b) <= GROUP_GAP_MS &&
      !needsSeparator(a, b);

    return list.map((m, i) => {
      const joinsPrev = joins(list[i - 1], m);
      const joinsNext = joins(m, list[i + 1]);
      let position = 'single';
      if (joinsPrev && joinsNext) position = 'middle';
      else if (joinsPrev) position = 'last';
      else if (joinsNext) position = 'first';
      return {
        m,
        position,
        own: m.senderExt === user.extension,
        separator: needsSeparator(list[i - 1], m),
      };
    });
  }, [active, user.extension]);

  const lastRow = rows[rows.length - 1];
  const pinnedMessages = (active?.messages || [])
    .filter((m) => m.pinned)
    .sort((a, b) => new Date(b.pinnedAt) - new Date(a.pinnedAt));
  const shownPins = pinsOpen ? pinnedMessages : pinnedMessages.slice(0, 1);

  // Nút quay lại trên điện thoại
  const backToList = () => {
    setThreadOpen(false);
    setShowInfo(false);
  };

  const selectConversation = (id) => {
    stopRecordingRef.current(false);
    setSelectedId(id);
    setThreadOpen(true);
    setShowEmoji(false);
    setSections(SECTIONS_COLLAPSED);
    setProfileOpen(false);
    setMemberMenu(null);
    setRenameDraft(null);
    setConfirming(null);
    setInfoError('');
    setMsgMenu(null);
    setMsgError('');
    setPinsOpen(false);
  };

  // Thu hồi / xóa ở phía tôi / ghim
  const runMessageAction = async (action) => {
    setMsgMenu(null);
    setMsgError('');
    try {
      await action();
    } catch (e) {
      if (e.status === 403) refreshGroups().catch(() => {});
      setMsgError(e.code === 'pin_limit' ? 'chat.pin.limit' : 'chat.msg.actionFailed');
    }
  };

  const openForward = (m) => {
    setMsgMenu(null);
    setMsgError('');
    setForwarding(m);
  };

  // Bấm tin trên thanh ghim
  const jumpToMessage = (id) => {
    const el = document.getElementById(`ms-msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightId(id);
  };

  useEffect(() => {
    if (highlightId === null) return undefined;
    const timer = setTimeout(() => setHighlightId(null), 1600);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // Chuyển tiếp
  const submitForward = async (convIds) => {
    try {
      await forwardMessage(forwarding.id, convIds);
      setForwarding(null);
      return null;
    } catch (e) {
      if (e.status === 403) refreshGroups().catch(() => {});
      return e.status === 403 ? 'chat.forward.errorForbidden' : 'chat.forward.errorFailed';
    }
  };

  // Gửi tin nhắn
  const send = async (payload) => {
    if (!active) return false;
    try {
      await sendMessage(active.id, { senderName: user.name, ...payload });
      setSendFailed(false);
      return true;
    } catch (e) {
      if (e.status === 403) refreshGroups().catch(() => {});
      setSendFailed(true);
      return false;
    }
  };

  // Thao tác quản lý nhóm
  const runGroupAction = async (action) => {
    setInfoError('');
    try {
      await action();
      return true;
    } catch (e) {
      setInfoError(GROUP_ERRORS[e.code] || 'common.saveFailed');
      return false;
    }
  };

  const toggleMute = () => runGroupAction(() => setConversationMuted(active.id, !active.muted));

  // Tạo nhóm / thêm thành viên
  const submitGroupModal = async ({ name, members, leader, department }) => {
    try {
      if (groupModal === 'add') {
        await addGroupMembers(activeGroup.id, members);
      } else {
        const id = await createGroup({ name, members, leader, department });
        selectConversation(getGroupConvId(id));
      }
      setGroupModal(null);
      return null;
    } catch (e) {
      return GROUP_ERRORS[e.code] || 'common.saveFailed';
    }
  };

  const saveRename = async () => {
    const clean = renameDraft.trim();
    if (!clean || clean === activeGroup.name) {
      setRenameDraft(null);
      return;
    }
    if (await runGroupAction(() => updateGroup(activeGroup.id, { name: clean }))) setRenameDraft(null);
  };

  const changeMember = (person, patch) => {
    setMemberMenu(null);
    runGroupAction(() => updateGroupMember(activeGroup.id, person.chatId, patch));
  };

  const removeMember = (person) => {
    setMemberMenu(null);
    runGroupAction(() => removeGroupMember(activeGroup.id, person.chatId));
  };

  // Rời nhóm / xóa nhóm
  const exitGroup = async (groupId, kind, run) => {
    const deleting = kind === 'delete';
    const ok = await run(() => (deleting ? deleteGroup(groupId) : removeGroupMember(groupId, user.extension)));
    if (ok && !deleting && selectedId === getGroupConvId(groupId)) {
      setSelectedId(null);
      setThreadOpen(false);
    }
    return ok;
  };

  const confirmGroupExit = () => {
    const kind = confirming;
    setConfirming(null);
    exitGroup(activeGroup.id, kind, runGroupAction);
  };

  const runListAction = async (action) => {
    setListError('');
    try {
      await action();
      return true;
    } catch (e) {
      setListError(GROUP_ERRORS[e.code] || 'common.saveFailed');
      return false;
    }
  };

  // Mở menu ngay dưới nút "..."
  const toggleConvMenu = (e, conv) => {
    e.stopPropagation();
    if (convMenu?.id === conv.id) {
      setConvMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const up = rect.bottom + 260 > window.innerHeight;
    setConvMenu({
      id: conv.id,
      left: Math.max(8, rect.right - 240),
      top: up ? rect.top - 4 : rect.bottom + 4,
      up,
    });
  };

  useEffect(() => {
    if (!convMenu) return undefined;
    const onDown = (e) => {
      if (convMenuRef.current && !convMenuRef.current.contains(e.target)) setConvMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setConvMenu(null);
    };
    const close = () => setConvMenu(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [convMenu]);

  const menuConv = convMenu ? conversations.find((c) => c.id === convMenu.id) : null;

  const openConvInfo = (conv) => {
    setConvMenu(null);
    selectConversation(conv.id);
    setShowInfo(true);
    if (conv.type === 'direct') setProfileOpen(true);
  };

  const toggleConvMute = (conv) => {
    setConvMenu(null);
    runListAction(() => setConversationMuted(conv.id, !conv.muted));
  };

  const markConvRead = (conv) => {
    setConvMenu(null);
    markConversationRead(user.extension, conv.id);
  };

  const askConvConfirm = (conv, kind) => {
    setConvMenu(null);
    setListError('');
    setConvConfirm({ conv, kind });
  };

  const submitConvConfirm = async () => {
    const { conv, kind } = convConfirm;
    setConvConfirm(null);
    if (kind === 'clear') runListAction(() => hideConversation(conv.id));
    else exitGroup(conv.group.id, kind, runListAction);
  };

  let convConfirmKey = 'chat.confirmClearChat';
  if (convConfirm?.kind === 'delete') convConfirmKey = 'chat.group.confirmDelete';
  else if (convConfirm?.kind === 'leave') {
    convConfirmKey = convConfirm.conv.group.deletedAt ? 'chat.group.confirmRemoveFromList' : 'chat.group.confirmLeave';
  }

  const handleSend = () => {
    if (!text.trim()) return;
    const value = text;
    send({ text: value }).then((ok) => {
      if (!ok) setText((current) => current || value);
    });
    setText('');
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.focus();
    }
  };

  // Ô nhập tự giãn
  const handleChange = (e) => {
    setText(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const insertEmoji = (emoji) => {
    setText((prev) => prev + emoji);
    inputRef.current?.focus();
  };

  const updateUpload = (key, patch) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  const removeUpload = (key) => setUploads((list) => list.filter((u) => u.key !== key));

  const runUpload = (entry) => {
    uploadChain.current = uploadChain.current.then(async () => {
      try {
        const info = entry.info || (await prepareChatFile(entry.file));
        if (info.blob.size > CHAT_FILE_MAX_BYTES) {
          updateUpload(entry.key, { error: 'chat.fileTooLarge', retry: false });
          return;
        }
        updateUpload(entry.key, { info, kind: info.kind, progress: 0, error: '' });
        await uploadChatFile(entry.convId, info.blob, {
          ...info,
          onProgress: (progress) => updateUpload(entry.key, { progress }),
        });
        removeUpload(entry.key);
        setSendFailed(false);
      } catch (e) {
        if (e.status === 403) refreshGroups().catch(() => {});
        updateUpload(entry.key, { error: uploadErrorKey(e), retry: ![413, 415].includes(e.status) });
      }
    });
  };

  // Đưa tệp vào hàng chờ gửi
  const queueFiles = (files, info = null, convId = active?.id) => {
    if (!convId || sendBlockKey) return;
    setMsgError('');
    [...files].filter(Boolean).forEach((file, index) => {
      const name = info?.name || file.name || 'tep';
      const entry = {
        key: `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
        convId,
        name,
        kind: info?.kind || guessKind(file),
        progress: 0,
        error: '',
        retry: true,
        file,
        info,
      };
      if (isBlockedFileName(name)) Object.assign(entry, { error: 'chat.fileBlocked', retry: false });
      else if (file.size > CHAT_FILE_MAX_BYTES && entry.kind !== 'image')
        Object.assign(entry, { error: 'chat.fileTooLarge', retry: false });
      setUploads((list) => [...list, entry]);
      if (!entry.error) runUpload(entry);
    });
  };

  const retryUpload = (entry) => {
    updateUpload(entry.key, { error: '', progress: 0 });
    runUpload(entry);
  };

  const onPickFiles = (e) => {
    queueFiles(e.target.files);
    e.target.value = '';
  };

  // Dán ảnh chụp màn hình / tệp vào ô nhập
  const handlePaste = (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    queueFiles(files);
  };

  // Kiểm tra kéo thả tệp
  const canDrop = (e) => Boolean(active) && !sendBlockKey && [...(e.dataTransfer?.types || [])].includes('Files');
  const onDragEnter = (e) => {
    if (!canDrop(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragOver = (e) => {
    if (!canDrop(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e) => {
    if (!canDrop(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  };
  const onDrop = (e) => {
    if (!canDrop(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    queueFiles(e.dataTransfer.files);
  };

  // Ghi tin nhắn thoại bằng micro
  const startRecording = async () => {
    if (recording || !active || sendBlockKey) return;
    setMsgError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMsgError('chat.voiceUnsupported');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMsgError('chat.micDenied');
      return;
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) =>
      MediaRecorder.isTypeSupported?.(type)
    );
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    const startedAt = Date.now();
    recorderRef.current = { recorder, stream, chunks, startedAt, convId: active.id };
    recorder.start(250);
    setRecordSeconds(0);
    setRecording({ startedAt });
  };

  // Dừng ghi âm
  const stopRecording = (send) => {
    const current = recorderRef.current;
    if (!current) return;
    recorderRef.current = null;
    setRecording(null);
    const { recorder, stream, chunks, startedAt, convId } = current;
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const seconds = (Date.now() - startedAt) / 1000;
      if (!send || seconds < 0.5 || !chunks.length) return;
      const type = (recorder.mimeType || chunks[0].type || 'audio/webm').split(';')[0];
      let ext = 'webm';
      if (type.includes('mp4')) ext = 'm4a';
      else if (type.includes('ogg')) ext = 'ogg';
      const blob = new Blob(chunks, { type });
      const time = new Date().toTimeString().slice(0, 8).replace(/:/g, '-');
      const name = `${t('chat.voiceFileName', { time })}.${ext}`;
      queueFiles([blob], { blob, name, kind: 'audio', voice: true, duration: seconds }, convId);
    };
    if (recorder.state !== 'inactive') recorder.stop();
    else recorder.onstop();
  };
  stopRecordingRef.current = stopRecording;

  const toggleSection = (key) => setSections((s) => ({ ...s, [key]: !s[key] }));

  // Thả / gỡ cảm xúc
  const changeReaction = (m, emoji, action) =>
    runMessageAction(async () => {
      const me = user.extension;
      const countOf = (reactions, e) => (reactions?.[e] || []).filter((u) => u === me).length;
      const before = m.reactions || {};
      const data = await reactMessage(m.id, emoji, action);
      const after = data?.reactions || {};
      const lostOther = MESSAGE_REACTIONS.some((e) => e !== emoji && countOf(before, e) > countOf(after, e));
      const wrong =
        action === 'add'
          ? countOf(after, emoji) <= countOf(before, emoji) && countOf(before, emoji) < MAX_SAME_REACTION
          : countOf(after, emoji) > 0;
      if (lostOther || wrong) setMsgError('chat.react.oldServer');
    });

  // Thanh cảm xúc dưới tin
  const renderReactions = (m) => {
    if (m.recalled) return null;
    const { list, mine } = reactionSummary(m, user.extension);
    if (!list.length) return null;
    const total = list.reduce((sum, [, users]) => sum + users.length, 0);
    return (
      <div className="ms-reactions-row">
        <div
          className={`ms-reactions-summary ${mine.size ? 'mine' : ''}`}
          tabIndex={0}
          aria-label={t('chat.react.summary', { count: total, list: list.map(([emoji]) => emoji).join(' ') })}
        >
          {total > 1 && <span className="ms-reactions-count">{total}</span>}
          <span className="ms-reactions-emoji">{list[0][0]}</span>
        </div>
        <div className="ms-reactions-wrap" role="group" aria-label={t('chat.react.group')}>
          {list.map(([emoji, users]) => {
            const isMine = mine.has(emoji);
            const label = t(isMine ? 'chat.react.remove' : 'chat.react.addThis', { emoji });
            return (
              <button
                key={emoji}
                type="button"
                className={`ms-reactions ${isMine ? 'mine' : ''}`}
                onClick={() => changeReaction(m, emoji, isMine ? 'remove' : 'add')}
                disabled={Boolean(sendBlockKey)}
                aria-pressed={isMine}
                aria-label={users.length > 1 ? `${users.length} ${label}` : label}
                title={label}
              >
                {users.length > 1 && <span className="ms-reactions-count">{users.length}</span>}
                <span className="ms-reactions-emoji">{emoji}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderBody = (m, own, position) => {
    if (m.recalled) {
      return (
        <div className={`ms-bubble ms-recalled ${own ? 'own' : 'other'} ${position}`} title={formatDateTime(m.time)}>
          {t('chat.msg.recalled')}
        </div>
      );
    }
    if (m.meeting) {
      return (
        <div className="ms-call-card">
          <span className="ms-call-icon">
            <Video size={18} />
          </span>
          <span className="ms-call-info">
            <strong>{own ? t('chat.youStartedCall') : t('chat.startedCall', { name: firstName(m.senderName) })}</strong>
            <span>{m.meeting.title}</span>
          </span>
          {hasPermission('conference.join') && (
            <button className="ms-call-join" onClick={() => navigate(`/conference/${m.meeting.code}`)}>
              {t('common.join')}
            </button>
          )}
        </div>
      );
    }
    if (m.attachment) {
      const title = formatDateTime(m.time);
      if (m.attachment.fileId && m.attachment.kind === 'image') {
        return <ChatImage attachment={m.attachment} own={own} position={position} title={title} onOpen={setViewer} />;
      }
      if (m.attachment.fileId && m.attachment.kind === 'audio') {
        return <ChatAudio attachment={m.attachment} own={own} title={title} />;
      }
      return <ChatFileCard attachment={m.attachment} own={own} title={title} />;
    }
    if (isEmojiOnly(m.text)) {
      return (
        <div className="ms-emoji-only" title={formatDateTime(m.time)}>
          {m.text}
        </div>
      );
    }
    return (
      <div className={`ms-bubble ${own ? 'own' : 'other'} ${position}`} title={formatDateTime(m.time)}>
        {m.text}
      </div>
    );
  };

  return (
    <MainLayout fullBleed>
      <div className={`ms-layout ${threadOpen ? 'thread-open' : ''}`}>
        <aside className="ms-sidebar">
          <div className="ms-sidebar-header">
            <div className="ms-sidebar-top">
              <h1 className="ms-sidebar-title">{t('chat.title')}</h1>
              <span className="ms-sidebar-actions">
                {hasPermission(DEPARTMENT_GROUP_PERMISSION) && (
                  <button
                    className="ms-icon-btn"
                    onClick={() => setGroupModal('department')}
                    title={t('chat.dept.create')}
                  >
                    <Building2 size={20} />
                  </button>
                )}
                <button className="ms-icon-btn" onClick={() => setGroupModal('create')} title={t('chat.group.create')}>
                  <SquarePen size={20} />
                </button>
              </span>
            </div>
            <label className="ms-search">
              <Search size={16} />
              <input
                autoComplete="off"
                type="text"
                placeholder={t('common.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>

          <div className="ms-filters">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                className={`ms-filter ${filter === f.id ? 'active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>

          <div className="ms-conv-list">
            {!chatLoaded && (
              <div className="ms-list-empty" role="status">
                {t('chat.loading')}
              </div>
            )}
            {chatLoaded && visibleConversations.length === 0 && (
              <div className="ms-list-empty">{filter === 'unread' ? t('chat.emptyUnread') : t('chat.emptySearch')}</div>
            )}
            {listError && (
              <div className="ms-send-error ms-list-error" role="alert">
                {t(listError)}
              </div>
            )}
            {chatLoaded &&
              visibleConversations.map((c) => (
                <div key={c.id} className={`ms-conv-item ${convMenu?.id === c.id ? 'menu-open' : ''}`}>
                  <button
                    className={`ms-conv ${c.id === activeId ? 'active' : ''} ${c.unread > 0 ? 'unread' : ''} ${c.group?.deletedAt ? 'deleted' : ''} ${c.noAccount ? 'no-account' : ''}`}
                    onClick={() => selectConversation(c.id)}
                    title={c.name}
                  >
                    <ConversationAvatar conv={c} size={48} />
                    <span className="ms-conv-body">
                      <span className="ms-conv-name">{c.name}</span>
                      <span className="ms-conv-preview">
                        <span className="ms-conv-text">{previewText(c, user.extension, names)}</span>
                        {c.last && <span className="ms-conv-time">&nbsp;· {shortAgo(c.last.time)}</span>}
                      </span>
                    </span>
                    {c.muted && <BellOff size={14} className="ms-conv-muted" aria-label={t('chat.muted')} />}
                    {c.unread > 0 && <span className={`ms-unread-dot ${c.muted ? 'muted' : ''}`} />}
                  </button>
                  <button
                    className="ms-conv-more"
                    onClick={(e) => toggleConvMenu(e, c)}
                    title={t('chat.convActions')}
                    aria-label={t('chat.convActions')}
                    aria-haspopup="menu"
                    aria-expanded={convMenu?.id === c.id}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </div>
              ))}
          </div>

          {menuConv &&
            (() => {
              const g = menuConv.group;
              const mine = g ? menuConv.members.find((p) => p.chatId === user.extension) : null;
              const leader = Boolean(mine?.admin) && !g?.deletedAt;
              return (
                <div
                  ref={convMenuRef}
                  className={`ms-conv-menu ${convMenu.up ? 'up' : ''}`}
                  style={{ top: convMenu.top, left: convMenu.left }}
                  role="menu"
                >
                  {menuConv.unread > 0 && (
                    <button role="menuitem" onClick={() => markConvRead(menuConv)}>
                      <CheckCheck size={17} /> {t('chat.markRead')}
                    </button>
                  )}
                  <button role="menuitem" onClick={() => openConvInfo(menuConv)}>
                    <Info size={17} /> {menuConv.type === 'direct' ? t('chat.viewProfile') : t('chat.viewGroupInfo')}
                  </button>
                  <button role="menuitem" onClick={() => toggleConvMute(menuConv)}>
                    {menuConv.muted ? <Bell size={17} /> : <BellOff size={17} />}
                    {menuConv.muted ? t('chat.unmute') : t('chat.mute')}
                  </button>
                  {(menuConv.messages.length > 0 || g) && <div className="ms-conv-menu-sep" />}
                  {menuConv.messages.length > 0 && (
                    <button role="menuitem" className="danger" onClick={() => askConvConfirm(menuConv, 'clear')}>
                      <Trash2 size={17} /> {t('chat.clearChat')}
                    </button>
                  )}
                  {g && (
                    <button role="menuitem" className="danger" onClick={() => askConvConfirm(menuConv, 'leave')}>
                      <LogOut size={17} /> {t(g.deletedAt ? 'chat.group.removeFromList' : 'chat.group.leave')}
                    </button>
                  )}
                  {leader && (
                    <button role="menuitem" className="danger" onClick={() => askConvConfirm(menuConv, 'delete')}>
                      <Trash2 size={17} /> {t('chat.group.delete')}
                    </button>
                  )}
                </div>
              );
            })()}
        </aside>

        <section
          className="ms-main"
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {dragging && (
            <div className="ms-drop-overlay" aria-hidden="true">
              <Upload size={28} />
              <span>{t('chat.dropHere')}</span>
            </div>
          )}
          {!active && (
            <div className="ms-placeholder">
              <Users size={40} />
              <span>{chatLoaded ? t('chat.noContacts') : t('chat.loading')}</span>
            </div>
          )}

          {active && (
            <>
              <header className="ms-thread-header">
                <button className="ms-icon-btn ms-back" onClick={backToList} title={t('chat.backToList')}>
                  <ArrowLeft size={20} />
                </button>
                <ConversationAvatar conv={active} size={40} />
                <div className="ms-thread-title">
                  <span className="ms-thread-name">
                    {active.name}
                    {active.muted && <BellOff size={14} className="ms-conv-muted" aria-label={t('chat.muted')} />}
                  </span>
                  <span className="ms-thread-sub">{conversationSubtitle(active)}</span>
                </div>
                <div className="ms-thread-actions">
                  <button
                    className={`ms-icon-btn ${showInfo ? 'active' : ''}`}
                    onClick={() => setShowInfo((v) => !v)}
                    title={t('chat.info')}
                  >
                    <Info size={20} />
                  </button>
                </div>
              </header>

              {groupDeleted && (
                <div className="ms-deleted-banner" role="status">
                  <Trash2 size={16} />
                  <span>{t('chat.group.deletedNotice', { date: formatDate(activeGroup.purgeAt) })}</span>
                </div>
              )}

              {pinnedMessages.length > 0 && (
                <div className="ms-pinned-bar">
                  {shownPins.map((p) => (
                    <div key={p.id} className="ms-pinned-item">
                      <Pin size={15} className="ms-pinned-icon" />
                      <button className="ms-pinned-main" onClick={() => jumpToMessage(p.id)} title={t('chat.pin.jump')}>
                        <span className="ms-pinned-text">{messagePreview(p)}</span>
                        <span className="ms-pinned-sub">{p.senderName}</span>
                      </button>
                      {!sendBlockKey && (
                        <button
                          className="ms-icon-btn small"
                          onClick={() => runMessageAction(() => pinMessage(p.id, false))}
                          title={t('chat.msg.unpin')}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                  {pinnedMessages.length > 1 && (
                    <button className="ms-pinned-toggle" onClick={() => setPinsOpen((v) => !v)}>
                      {pinsOpen ? t('chat.pin.collapse') : t('chat.pin.more', { count: pinnedMessages.length - 1 })}
                      <ChevronDown size={14} className={pinsOpen ? 'open' : ''} />
                    </button>
                  )}
                </div>
              )}

              <div className="ms-messages" ref={messagesRef}>
                <div className="ms-intro">
                  <ConversationAvatar conv={active} size={72} />
                  <span className="ms-intro-name">{active.name}</span>
                  <span className="ms-intro-sub">
                    {active.type === 'group'
                      ? t(activeGroup.department ? 'chat.dept.intro' : 'chat.group.intro', {
                          count: active.members.length,
                        })
                      : `${getPositionLabel(active.person.position) || t('chat.staffFallback')} · ${getDepartmentName(active.person.department)}`}
                  </span>
                </div>

                {rows.map(({ m, position, own, separator }) => (
                  <Fragment key={m.id}>
                    {separator && <div className="ms-separator">{formatSeparator(m.time)}</div>}
                    {m.event ? (
                      <div className="ms-event" title={formatDateTime(m.time)}>
                        {eventText(m, user.extension, names)}
                      </div>
                    ) : (
                      <div
                        id={`ms-msg-${m.id}`}
                        className={`ms-row ${own ? 'own' : ''} ${position} ${highlightId === m.id ? 'highlight' : ''}`}
                      >
                        {!own && (
                          <span className="ms-row-avatar">
                            {(position === 'last' || position === 'single') && (
                              <Avatar name={m.senderName} extension={m.senderExt} size={28} />
                            )}
                          </span>
                        )}
                        <div className="ms-row-content">
                          {!own && active.type === 'group' && (position === 'first' || position === 'single') && (
                            <span className="ms-sender">{m.senderName}</span>
                          )}
                          {(m.pinned || (m.forwarded && !m.recalled)) && (
                            <span className="ms-forwarded">
                              {m.pinned && (
                                <span className="ms-label-part">
                                  <Pin size={12} /> {t('chat.msg.pinnedLabel')}
                                </span>
                              )}
                              {m.forwarded && !m.recalled && (
                                <span className="ms-label-part">
                                  <CornerUpRight size={12} /> {t('chat.msg.forwarded')}
                                </span>
                              )}
                            </span>
                          )}
                          <div className="ms-bubble-line">
                            <div
                              className={`ms-body ${m.attachment?.fileId && m.attachment.kind === 'image' ? 'media' : ''}`}
                            >
                              {renderBody(m, own, position)}
                              {renderReactions(m)}
                            </div>
                            <div
                              className={`ms-msg-actions ${msgMenu === m.id || msgMenu === `react:${m.id}` ? 'open' : ''}`}
                              ref={msgMenu === m.id || msgMenu === `react:${m.id}` ? msgMenuRef : null}
                            >
                              {!m.recalled && !sendBlockKey && (
                                <button
                                  className="ms-msg-more"
                                  onClick={() => setMsgMenu(msgMenu === `react:${m.id}` ? null : `react:${m.id}`)}
                                  title={t('chat.react.add')}
                                  aria-haspopup="menu"
                                  aria-expanded={msgMenu === `react:${m.id}`}
                                >
                                  <SmilePlus size={16} />
                                </button>
                              )}
                              {msgMenu === `react:${m.id}` && (
                                <div
                                  className={`ms-react-picker ${own ? 'own' : ''}`}
                                  role="menu"
                                  aria-label={t('chat.react.add')}
                                >
                                  {MESSAGE_REACTIONS.map((emoji) => {
                                    const mine = reactionSummary(m, user.extension).mine.has(emoji);
                                    return (
                                      <button
                                        key={emoji}
                                        role="menuitem"
                                        className={mine ? 'active' : ''}
                                        title={t(`chat.react.${REACTION_NAMES[emoji]}`)}
                                        aria-pressed={mine}
                                        onClick={() => changeReaction(m, emoji, 'add')}
                                      >
                                        {emoji}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              <button
                                className="ms-msg-more"
                                onClick={() => setMsgMenu(msgMenu === m.id ? null : m.id)}
                                title={t('chat.msg.more')}
                                aria-haspopup="menu"
                                aria-expanded={msgMenu === m.id}
                              >
                                <MoreHorizontal size={16} />
                              </button>
                              {msgMenu === m.id && (
                                <div className={`ms-msg-menu ${own ? 'own' : ''}`} role="menu">
                                  {!m.recalled && !m.meeting && (
                                    <button role="menuitem" onClick={() => openForward(m)}>
                                      <Forward size={15} /> {t('chat.msg.forward')}
                                    </button>
                                  )}
                                  {!m.recalled && !sendBlockKey && (
                                    <button
                                      role="menuitem"
                                      onClick={() => runMessageAction(() => pinMessage(m.id, !m.pinned))}
                                    >
                                      {m.pinned ? <PinOff size={15} /> : <Pin size={15} />}{' '}
                                      {t(m.pinned ? 'chat.msg.unpin' : 'chat.msg.pin')}
                                    </button>
                                  )}
                                  {own && !m.recalled && (
                                    <button role="menuitem" onClick={() => runMessageAction(() => recallMessage(m.id))}>
                                      <Undo2 size={15} /> {t('chat.msg.recall')}
                                    </button>
                                  )}
                                  <button
                                    role="menuitem"
                                    className="danger"
                                    onClick={() => runMessageAction(() => hideMessage(m))}
                                  >
                                    <Trash2 size={15} /> {t('chat.msg.hide')}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </Fragment>
                ))}

                {lastRow?.own && !lastRow.m.event && !activeUploads.length && (
                  <div className="ms-status">{t('chat.sent')}</div>
                )}

                {activeUploads.map((u) => (
                  <div key={u.key} className="ms-row own single ms-upload-row">
                    <div className="ms-row-content">
                      <div className={`ms-upload ${u.error ? 'failed' : ''}`} role={u.error ? 'alert' : 'status'}>
                        <span className="ms-upload-icon" aria-hidden="true">
                          {u.kind === 'image' && <ImageIcon size={16} />}
                          {u.kind === 'audio' && <Mic size={16} />}
                          {u.kind === 'file' && <Paperclip size={16} />}
                        </span>
                        <span className="ms-upload-info">
                          <span className="ms-upload-name">{u.name}</span>
                          {u.error ? (
                            <span className="ms-upload-error">{t(u.error, { max: CHAT_FILE_MAX_MB })}</span>
                          ) : (
                            <span className="ms-upload-progress">
                              <span style={{ width: `${Math.round(u.progress * 100)}%` }} />
                            </span>
                          )}
                        </span>
                        {u.error ? (
                          <>
                            {u.retry && (
                              <button
                                type="button"
                                className="ms-upload-btn"
                                onClick={() => retryUpload(u)}
                                title={t('chat.retry')}
                                aria-label={t('chat.retry')}
                              >
                                <RotateCw size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="ms-upload-btn"
                              onClick={() => removeUpload(u.key)}
                              title={t('chat.dismissUpload')}
                              aria-label={t('chat.dismissUpload')}
                            >
                              <X size={15} />
                            </button>
                          </>
                        ) : (
                          <LoaderCircle size={16} className="ms-spin ms-upload-spinner" aria-hidden="true" />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {sendFailed && !sendBlockKey && (
                <div className="ms-send-error" role="alert">
                  {t('chat.sendFailed')}
                </div>
              )}
              {msgError && (
                <div className="ms-send-error" role="alert">
                  {t(msgError)}
                </div>
              )}
              {sendBlockKey ? (
                <div className="ms-composer-locked">
                  <Ban size={16} />
                  {t(sendBlockKey)}
                </div>
              ) : (
                <div className={`ms-composer ${text.trim() ? 'typing' : ''}`}>
                  {recording ? (
                    <div className="ms-recorder" role="status">
                      <button
                        type="button"
                        className="ms-icon-btn"
                        onClick={() => stopRecording(false)}
                        title={t('chat.recordCancel')}
                        aria-label={t('chat.recordCancel')}
                      >
                        <X size={20} />
                      </button>
                      <span className="ms-recorder-bar">
                        <span className="ms-recorder-dot" aria-hidden="true" />
                        <span className="ms-recorder-label">{t('chat.recording')}</span>
                        <span className="ms-recorder-time">{formatAudioTime(recordSeconds)}</span>
                      </span>
                      <button
                        type="button"
                        className="ms-icon-btn primary"
                        onClick={() => stopRecording(true)}
                        title={t('chat.recordSend')}
                        aria-label={t('chat.recordSend')}
                      >
                        <SendHorizontal size={20} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="ms-composer-tools">
                        <button
                          type="button"
                          className="ms-icon-btn"
                          onClick={() => imageInputRef.current?.click()}
                          title={t('chat.attachImage')}
                          aria-label={t('chat.attachImage')}
                        >
                          <ImageIcon size={20} />
                        </button>
                        <button
                          type="button"
                          className="ms-icon-btn"
                          onClick={() => fileInputRef.current?.click()}
                          title={t('chat.attachFile')}
                          aria-label={t('chat.attachFile')}
                        >
                          <Paperclip size={20} />
                        </button>
                        <button
                          type="button"
                          className="ms-icon-btn"
                          onClick={startRecording}
                          title={t('chat.recordVoice')}
                          aria-label={t('chat.recordVoice')}
                        >
                          <Mic size={20} />
                        </button>
                        <input
                          ref={imageInputRef}
                          type="file"
                          accept="image/*"
                          multiple
                          hidden
                          onChange={onPickFiles}
                        />
                        <input ref={fileInputRef} type="file" multiple hidden onChange={onPickFiles} />
                      </div>
                      <div className="ms-input-wrap">
                        <textarea
                          ref={inputRef}
                          rows={1}
                          placeholder="Aa"
                          value={text}
                          onChange={handleChange}
                          onKeyDown={handleKeyDown}
                          onPaste={handlePaste}
                        />
                        <div className="ms-emoji-wrap" ref={emojiRef}>
                          <button
                            className="ms-icon-btn small"
                            onClick={() => setShowEmoji((v) => !v)}
                            title={t('chat.emoji')}
                          >
                            <Smile size={20} />
                          </button>
                          {showEmoji && (
                            <div className="ms-emoji-popover">
                              {EMOJIS.map((emoji) => (
                                <button key={emoji} onClick={() => insertEmoji(emoji)}>
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      {text.trim() ? (
                        <button className="ms-icon-btn" onClick={handleSend} title={t('chat.send')}>
                          <SendHorizontal size={20} />
                        </button>
                      ) : (
                        <button className="ms-icon-btn" onClick={() => send({ text: '👍' })} title={t('chat.sendLike')}>
                          <ThumbsUp size={20} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {active && showInfo && (
          <aside className="ms-info">
            <div className="ms-info-profile">
              <span className="ms-info-avatar">
                <ConversationAvatar conv={active} size={80} />
                {isLeader && (
                  <button
                    className="ms-info-avatar-edit"
                    onClick={photoPicker.open}
                    disabled={photoPicker.busy}
                    title={t('chat.group.changePhoto')}
                  >
                    <Camera size={15} />
                  </button>
                )}
              </span>
              {isLeader && renameDraft !== null ? (
                <form
                  className="ms-rename"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveRename();
                  }}
                >
                  <input
                    autoComplete="off"
                    value={renameDraft}
                    maxLength={100}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    aria-label={t('chat.group.name')}
                    autoFocus
                  />
                  <button type="submit" className="ms-inline-btn" title={t('common.save')}>
                    <Check size={16} />
                  </button>
                  <button
                    type="button"
                    className="ms-inline-btn"
                    onClick={() => setRenameDraft(null)}
                    title={t('common.cancel')}
                  >
                    <X size={16} />
                  </button>
                </form>
              ) : (
                <span className="ms-info-name">
                  {active.name}
                  {isLeader && (
                    <button
                      className="ms-inline-btn"
                      onClick={() => setRenameDraft(active.name)}
                      title={t('chat.group.rename')}
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                </span>
              )}
              <span className="ms-info-sub">{conversationSubtitle(active)}</span>
              {photoPicker.input}
            </div>

            {(infoError || photoPicker.errorKey) && (
              <div className="ms-send-error ms-info-error" role="alert">
                {t(infoError || photoPicker.errorKey)}
              </div>
            )}

            <div className="ms-info-actions">
              {active.type === 'direct' && (
                <button
                  className={`ms-info-action ${profileOpen ? 'active' : ''}`}
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-expanded={profileOpen}
                >
                  <span className="ms-info-action-icon">
                    <Users size={18} />
                  </span>
                  {t('chat.profileAction')}
                </button>
              )}
              <button
                className="ms-info-action"
                onClick={toggleMute}
                title={active.muted ? t('chat.unmute') : t('chat.mute')}
              >
                <span className="ms-info-action-icon">{active.muted ? <BellOff size={18} /> : <Bell size={18} />}</span>
                {t('chat.notifications')}
              </button>
            </div>

            {active.type === 'direct' &&
              profileOpen &&
              (() => {
                const p = active.person;
                const notSet = <span className="ms-info-empty">{t('profile.notSet')}</span>;
                const hidden = <span className="ms-info-empty">{t('profile.private')}</span>;
                const rows = [
                  ['profile.fullName', p.name],
                  ['staffPage.position', getPositionLabel(p.position)],
                  ['staffPage.department', getDepartmentName(p.department)],
                  ['chat.profileExtension', p.extension],
                  ['profile.phone', p.phone === null ? hidden : p.phone],
                  ['staffPage.status', getPresenceLabel(p, active.online)],
                ];
                return (
                  <InfoSection title={t('chat.profileInfo')} open onToggle={() => setProfileOpen(false)}>
                    {rows.map(([label, value]) => (
                      <div key={label} className="ms-info-row">
                        <span>{t(label)}</span>
                        <span>{value || notSet}</span>
                      </div>
                    ))}
                  </InfoSection>
                );
              })()}

            {active.type === 'group' && (
              <InfoSection title={t('chat.about')} open={sections.about} onToggle={() => toggleSection('about')}>
                {activeGroup.department && (
                  <div className="ms-info-row">
                    <span>{t('staffPage.department')}</span>
                    <span>{getDepartmentName(activeGroup.department)}</span>
                  </div>
                )}
                <div className="ms-info-row">
                  <span>{t('chat.group.leader')}</span>
                  <span>
                    {active.members
                      .filter((p) => p.admin)
                      .map((p) => p.name)
                      .join(', ')}
                  </span>
                </div>
                <div className="ms-info-row">
                  <span>{t('chat.membersLabel')}</span>
                  <span>{t('common.people', { count: active.members.length })}</span>
                </div>
              </InfoSection>
            )}

            {activeGroup && (
              <InfoSection
                title={t('chat.group.settings')}
                open={sections.manage}
                onToggle={() => toggleSection('manage')}
              >
                {isLeader && (
                  <>
                    <label className="ms-switch-row">
                      <span className="ms-member-info">
                        <span className="ms-member-name">{t('chat.group.adminsOnly')}</span>
                        <span className="ms-member-sub">{t('chat.group.adminsOnlyHint')}</span>
                      </span>
                      <span className="ms-switch">
                        <input
                          type="checkbox"
                          checked={activeGroup.adminsOnly}
                          onChange={(e) => {
                            const adminsOnly = e.target.checked;
                            runGroupAction(() => updateGroup(activeGroup.id, { adminsOnly }));
                          }}
                        />
                        <span className="ms-switch-track" />
                      </span>
                    </label>
                    <button className="ms-manage-btn" onClick={() => setGroupModal('add')}>
                      <UserPlus size={16} /> {t('chat.group.addMembers')}
                    </button>
                    <button className="ms-manage-btn" onClick={photoPicker.open} disabled={photoPicker.busy}>
                      <Camera size={16} /> {t('chat.group.changePhoto')}
                    </button>
                    {groupPhoto && (
                      <button
                        className="ms-manage-btn"
                        onClick={() => runGroupAction(() => removeProfilePhoto(active.photoKey))}
                      >
                        <Trash2 size={16} /> {t('chat.group.removePhoto')}
                      </button>
                    )}
                  </>
                )}
                {confirming ? (
                  <div className="ms-confirm">
                    <span>{t(confirmKey)}</span>
                    <div className="ms-confirm-actions">
                      <button className="secondary-btn" onClick={() => setConfirming(null)}>
                        {t('common.cancel')}
                      </button>
                      <button className="ms-danger-btn" onClick={confirmGroupExit}>
                        {t('chat.group.confirm')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button className="ms-manage-btn danger" onClick={() => setConfirming('leave')}>
                      <LogOut size={16} /> {t(groupDeleted ? 'chat.group.removeFromList' : 'chat.group.leave')}
                    </button>
                    {isLeader && (
                      <button className="ms-manage-btn danger" onClick={() => setConfirming('delete')}>
                        <Trash2 size={16} /> {t('chat.group.delete')}
                      </button>
                    )}
                  </>
                )}
              </InfoSection>
            )}

            {(() => {
              const shared = active.messages.filter((m) => m.attachment?.fileId && !m.recalled).reverse();
              const images = shared.filter((m) => m.attachment.kind === 'image');
              const others = shared.filter((m) => m.attachment.kind !== 'image');
              return (
                <InfoSection title={t('chat.media')} open={sections.media} onToggle={() => toggleSection('media')}>
                  {shared.length === 0 && <span className="ms-info-empty">{t('chat.noMedia')}</span>}
                  {images.length > 0 && (
                    <div className="ms-media-grid">
                      {images.slice(0, 12).map((m) => (
                        <ChatThumb key={m.id} attachment={m.attachment} onOpen={setViewer} />
                      ))}
                    </div>
                  )}
                  {others.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="ms-media-file"
                      onClick={() => downloadChatFile(m.attachment).catch(() => setInfoError('chat.fileLoadFailed'))}
                      title={`${t('chat.download')}: ${m.attachment.name}`}
                    >
                      <span className="ms-file-icon">
                        {m.attachment.kind === 'audio' ? <Mic size={16} /> : <Paperclip size={16} />}
                      </span>
                      <span className="ms-member-info">
                        <span className="ms-member-name">{m.attachment.name}</span>
                        <span className="ms-member-sub">
                          {formatFileSize(m.attachment.size)} · {m.senderName}
                        </span>
                      </span>
                    </button>
                  ))}
                </InfoSection>
              );
            })()}

            {active.type === 'group' && (
              <InfoSection
                title={t('chat.membersCount', { count: active.members.length })}
                open={sections.members}
                onToggle={() => toggleSection('members')}
              >
                {active.members.map((p) => {
                  const canManage = isLeader && p.chatId !== user.extension;
                  const menuOpen = canManage && memberMenu === p.chatId;
                  return (
                    <div key={p.id} className="ms-member-block">
                      <div className="ms-member">
                        <Avatar name={p.name} extension={p.extension} size={34} online={online.has(p.extension)} />
                        <span className="ms-member-info">
                          <span className="ms-member-name">
                            {p.name}
                            {p.chatId === user.extension ? ` (${t('chat.you')})` : ''}
                          </span>
                          <span className="ms-member-sub">
                            {p.admin && (
                              <span className="ms-role-badge">
                                <Crown size={11} /> {t('chat.group.leader')}
                              </span>
                            )}
                            {p.blocked && (
                              <span className="ms-role-badge blocked">
                                <Ban size={11} /> {t('chat.group.blockedBadge')}
                              </span>
                            )}
                            {[getPositionLabel(p.position), p.extension].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {canManage && (
                          <button
                            className={`ms-inline-btn ${menuOpen ? 'active' : ''}`}
                            onClick={() => setMemberMenu(menuOpen ? null : p.chatId)}
                            title={t('chat.group.memberActions')}
                            aria-expanded={menuOpen}
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        )}
                      </div>
                      {menuOpen && (
                        <div className="ms-member-menu">
                          <button onClick={() => changeMember(p, { admin: !p.admin })}>
                            <Crown size={15} /> {p.admin ? t('chat.group.removeLeader') : t('chat.group.makeLeader')}
                          </button>
                          {!p.admin && (
                            <button onClick={() => changeMember(p, { blocked: !p.blocked })}>
                              <Ban size={15} /> {p.blocked ? t('chat.group.unblock') : t('chat.group.block')}
                            </button>
                          )}
                          <button className="danger" onClick={() => removeMember(p)}>
                            <Trash2 size={15} /> {t('chat.group.removeMember')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </InfoSection>
            )}
          </aside>
        )}
      </div>

      {groupModal === 'department' && (
        <DepartmentGroupModal staff={staff} onClose={() => setGroupModal(null)} onSubmit={submitGroupModal} />
      )}
      {(groupModal === 'create' || (groupModal === 'add' && activeGroup)) && (
        <GroupModal
          mode={groupModal}
          user={user}
          candidates={contacts.filter(
            (p) =>
              p.chatId !== user.extension &&
              !(groupModal === 'add' && active.members.some((m) => m.chatId === p.chatId))
          )}
          onClose={() => setGroupModal(null)}
          onSubmit={submitGroupModal}
        />
      )}
      {convConfirm && (
        <div className="modal-overlay" onClick={() => setConvConfirm(null)}>
          <div className="modal-box ms-confirm-modal" role="alertdialog" onClick={(e) => e.stopPropagation()}>
            <h3 className="ms-confirm-title">
              {convConfirm.kind === 'clear' && t('chat.clearChat')}
              {convConfirm.kind === 'leave' &&
                t(convConfirm.conv.group.deletedAt ? 'chat.group.removeFromList' : 'chat.group.leave')}
              {convConfirm.kind === 'delete' && t('chat.group.delete')}
            </h3>
            <p className="ms-confirm-text">
              <strong>{convConfirm.conv.name}</strong>
              <br />
              {t(convConfirmKey)}
            </p>
            <div className="modal-actions">
              <button className="secondary-btn" onClick={() => setConvConfirm(null)} autoFocus>
                {t('common.cancel')}
              </button>
              <button className="ms-danger-btn" onClick={submitConvConfirm}>
                {t('chat.group.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
      {forwarding && (
        <ForwardModal
          message={forwarding}
          targets={forwardTargets}
          renderAvatar={(c) => <ConversationAvatar conv={c.conv} size={32} />}
          onClose={() => setForwarding(null)}
          onSubmit={submitForward}
        />
      )}
      {groupPhotoCropper.dialog}
      <ImageViewer attachment={viewer} onClose={() => setViewer(null)} />
    </MainLayout>
  );
}

export default ChatPage;
