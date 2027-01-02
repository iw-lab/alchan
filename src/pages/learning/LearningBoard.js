// src/pages/learning/LearningBoard.js
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import pageCss from "./LearningBoard.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { useAuth } from "../../contexts/AuthContext";
import { db, storage, functions, addActivityLog } from "../../firebase";
import { httpsCallable } from "firebase/functions";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  writeBatch,
  runTransaction,
} from "firebase/firestore";
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";

// 첨부파일 정책
const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024; // 20MB
const ALLOWED_ATTACHMENT_EXTS = [
  "jpg","jpeg","png","gif","webp","bmp",
  "pdf","hwp","hwpx",
  "doc","docx","xls","xlsx","ppt","pptx",
  "txt","zip"
];
const formatFileSize = (bytes) => {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
};
const getFileExt = (name) => (name.split(".").pop() || "").toLowerCase();
import { usePolling } from "../../hooks/usePolling";
import { useBackClose } from "../../hooks/useBackClose";
import { logger } from "../../utils/logger";
import { toast } from "../../utils/toast";
import { confirmDialog } from "../../utils/confirmDialog";
import {
  timeAgo,
  isPostTooShort,
  SHORT_POST_MESSAGE,
  boardWriterLabel,
  previewText,
  readLastPostMap,
  rememberLastPost,
  latestPostMs,
  isQuietBoard,
  QUIET_LABEL,
  quietBoardsNotice,
  boardsToAsk,
  NEW_BOARD_GUIDE,
} from "./boardCard";
import { fetchLastBoardPosts } from "../../firebase/db/lastActivity";
import { PageHeader } from "../../components/PageWrapper";
import {
  Settings,
  Lock,
  FolderOpen,
  Paperclip,
  MessageCircle,
  ThumbsUp,
  ThumbsDown,
  Trash2,
  Pencil,
  Save,
  Undo2,
} from "lucide-react";

// 붙여넣기는 교사 요청으로 다시 허용(Ctrl+V 정상 작동). 파일 드롭만 차단 유지.
// (복사·잘라내기·우클릭 선택 차단은 아래 blockCopyProps에서 별도 유지)
const blockPasteProps = {
  onDrop: (e) => e.preventDefault(),
};
const blockCopyProps = {
  onCopy: (e) => { e.preventDefault(); },
  onCut: (e) => { e.preventDefault(); },
  onContextMenu: (e) => { e.preventDefault(); },
  style: { userSelect: "none", WebkitUserSelect: "none", MozUserSelect: "none", msUserSelect: "none" },
};

// URL을 클릭 가능한 링크로 변환
const linkifyContent = (text) => {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s<]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) => {
    // global flag regex의 lastIndex 문제 방지 - 별도 regex 사용
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer"
          style={{ color: '#60a5fa', textDecoration: 'underline', wordBreak: 'break-all' }}
          onClick={(e) => e.stopPropagation()}>
          {part}
        </a>
      );
    }
    return part;
  });
};

const formatDate = (isoString) => {
  if (!isoString) return "";
  try {
    const date = new Date(isoString);
    return date.toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const LearningBoard = () => {
  usePageCss(pageCss);
  const {
    userDoc: currentUser,
    isAdmin,
    loading: authLoading,
    allClassMembers,
  } = useAuth();

  const currentUserId = currentUser?.id;
  const classCode = currentUser?.classCode;

  const [selectedBoard, setSelectedBoard] = useState(null);
  const [selectedPost, setSelectedPost] = useState(null);
  const [isWriting, setIsWriting] = useState(false);
  const [newPost, setNewPost] = useState({ title: "", content: "" });
  const [customCouponAmount, setCustomCouponAmount] = useState(0);
  const [newBoardName, setNewBoardName] = useState("");
  const [newBoardAnonymous, setNewBoardAnonymous] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showHiddenBoardsView, setShowHiddenBoardsView] = useState(false);
  const [editingBoardId, setEditingBoardId] = useState(null);
  const [editingBoardName, setEditingBoardName] = useState("");
  const [isEditingPost, setIsEditingPost] = useState(false);
  const [editPost, setEditPost] = useState({ title: "", content: "" });
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  // 첨부파일: 작성/수정 시 추가될 파일 목록(File 객체) + 수정 시 기존 첨부 목록
  const [pendingFiles, setPendingFiles] = useState([]);
  const [editPendingFiles, setEditPendingFiles] = useState([]);
  const [editAttachments, setEditAttachments] = useState([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [shortPostWarning, setShortPostWarning] = useState(false);
  const POSTS_PER_PAGE = 10;

  // 뒤로가기 = 관리자 패널 닫기(board/post 는 이미 URL로 처리됨, 겹치지 않음)
  useBackClose(showAdminPanel, () => setShowAdminPanel(false));
  // 글쓰기 화면 — 뒤로가기 = «← 목록으로»(쓰던 글은 임시저장에 남는다)
  useBackClose(isWriting, () => { setIsWriting(false); setPendingFiles([]); });

  // =========================================================
  // 💾 글쓰기 임시 자동저장 (localStorage)
  //  - 작성 중 내용을 0.6초 디바운스로 자동 저장 → 앱 종료/새로고침/크래시 후 복구
  //  - 게시판·사용자별 키. 등록 성공 시 삭제. (첨부파일은 저장 대상 아님)
  // =========================================================
  const draftKey =
    classCode && selectedBoard && currentUserId
      ? `alchan_lb_draft_${classCode}_${selectedBoard.id}_${currentUserId}`
      : null;
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const clearDraft = useCallback(() => {
    if (draftKey) {
      try { localStorage.removeItem(draftKey); } catch { /* noop */ }
    }
    setDraftSavedAt(null);
    setDraftRestored(false);
  }, [draftKey]);

  // 현재 작성 내용을 즉시 저장 (디바운스/탭 닫힘 공용)
  const saveDraftNow = useCallback(() => {
    if (!draftKey) return;
    const title = newPost.title || "";
    const content = newPost.content || "";
    if (!title.trim() && !content.trim()) return; // 빈 내용은 저장 안 함
    try {
      const savedAt = Date.now();
      localStorage.setItem(draftKey, JSON.stringify({ title, content, savedAt }));
      setDraftSavedAt(savedAt);
    } catch { /* 용량 초과 등 무시 */ }
  }, [draftKey, newPost]);

  // 글쓰기 화면 진입 시 임시저장 복구 (작성 중인 내용이 없을 때만)
  useEffect(() => {
    if (!isWriting || !draftKey) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && (d.title || d.content)) {
        // 이미 입력 중인 내용이 있으면 덮어쓰지 않음
        if (!newPost.title && !newPost.content) {
          setNewPost({ title: d.title || "", content: d.content || "" });
          setDraftRestored(true);
        }
        setDraftSavedAt(d.savedAt || null);
      }
    } catch { /* noop */ }
    // 진입(isWriting/draftKey 변경) 시 1회만 — newPost는 의도적으로 deps 제외
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWriting, draftKey]);

  // 작성 내용 변경 시 디바운스 자동 저장 (0.3초 — 갑작스런 리로드 대비 짧게)
  useEffect(() => {
    if (!isWriting || !draftKey) return;
    if (!newPost.title?.trim() && !newPost.content?.trim()) return;
    const t = setTimeout(saveDraftNow, 300);
    return () => clearTimeout(t);
  }, [newPost, isWriting, draftKey, saveDraftNow]);

  // 탭 닫힘/숨김/언로드(앱 백그라운드·자동 새로고침·크래시) 시 즉시 저장 — 디바운스 누락 방지
  useEffect(() => {
    if (!isWriting) return;
    const handler = () => saveDraftNow();
    window.addEventListener("pagehide", handler);
    window.addEventListener("beforeunload", handler);
    document.addEventListener("visibilitychange", handler);
    return () => {
      window.removeEventListener("pagehide", handler);
      window.removeEventListener("beforeunload", handler);
      document.removeEventListener("visibilitychange", handler);
    };
  }, [isWriting, saveDraftNow]);

  const boardsCollectionRef = useMemo(() => {
    if (classCode) return collection(db, "classes", classCode, "learningBoards");
    return null;
  }, [classCode]);

  const boardsQueryFn = useCallback(async () => {
    if (!classCode) return [];
    const ref = collection(db, "classes", classCode, "learningBoards");
    const q = query(ref, orderBy("name"), limit(100));
    const snapshot = await getDocs(q);
    // 생성순(오래된→최신) 정렬 — 새로 만든 게시판이 아래(뒤)로 추가되도록. createdAt 없는
    // 구 게시판은 맨 앞. (Firestore orderBy(createdAt)는 필드 없는 문서를 누락시키므로 클라 정렬)
    return snapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
        isHidden: typeof doc.data().isHidden === "boolean" ? doc.data().isHidden : false,
        isAnonymous: typeof doc.data().isAnonymous === "boolean" ? doc.data().isAnonymous : false,
      }))
      .sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
  }, [classCode]);

  const { data: rawBoards, loading: boardsLoading, refetch: refetchBoards } = usePolling(boardsQueryFn, {
    interval: 30 * 60 * 1000,
    enabled: !!classCode,
    deps: [classCode],
    // 🔥 [읽기 절감 1단계] 게시판 목록 재방문 중복 차단. 교사가 수업 중 새 게시판을
    // 만들면 학생이 바로 봐야 하므로 TTL 5분으로 제한.
    cacheKey: classCode ? `learningBoards:${classCode}` : null,
    cacheTTL: 5 * 60 * 1000,
  });

  // usePolling의 data 초기값이 null이므로 항상 배열로 보장
  const boards = rawBoards || [];

  // 게시판 목록(추가/이름변경/숨김/복구/삭제) 변경 시 사이드바를 즉시 갱신.
  // 사이드바(AlchanSidebar)는 자체적으로 1회만 로드하므로 이 이벤트로 재조회를 트리거한다.
  const notifyBoardsChanged = useCallback(() => {
    refetchBoards();
    try {
      window.dispatchEvent(new Event("learningBoards:changed"));
    } catch {
      /* noop */
    }
  }, [refetchBoards]);

  const postsQueryFn = useCallback(async () => {
    if (!selectedBoard || !classCode) return [];
    const ref = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts");
    const q = query(ref, orderBy("timestamp", "desc"), limit(100));
    const snapshot = await getDocs(q);
    const posts = snapshot.docs.map((d) => ({
      id: d.id,
      _boardId: selectedBoard.id, // 어느 게시판 글인지 태그(전환 중 stale 렌더 방어)
      ...d.data(),
      adminCouponGiven: typeof d.data().adminCouponGiven === "boolean" ? d.data().adminCouponGiven : false,
      coupons: Number(d.data().coupons) || 0,
      likes: Number(d.data().likes) || 0,
      dislikes: Number(d.data().dislikes) || 0,
      likedBy: Array.isArray(d.data().likedBy) ? d.data().likedBy : [],
      dislikedBy: Array.isArray(d.data().dislikedBy) ? d.data().dislikedBy : [],
      commentCount: d.data().commentCount,
      attachments: Array.isArray(d.data().attachments) ? d.data().attachments : [],
      timestamp: d.data().timestamp?.toDate ? d.data().timestamp.toDate().toISOString() : new Date().toISOString(),
    }));
    // commentCount가 없는 글은 실제 댓글 수 조회 후 Firestore에 저장 (1회성 보정)
    const needsFix = posts.filter(p => typeof p.commentCount !== 'number');
    if (needsFix.length > 0) {
      await Promise.all(needsFix.map(async (post) => {
        try {
          const commentsRef = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", post.id, "comments");
          const commentsSnap = await getDocs(commentsRef);
          post.commentCount = commentsSnap.size;
          // Firestore에 저장해서 다음부터는 조회 안 함
          await updateDoc(doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", post.id), { commentCount: commentsSnap.size });
        } catch { post.commentCount = 0; }
      }));
    }
    return posts;
  }, [selectedBoard, classCode]);

  const { data: rawPosts, loading: postsLoading, refetch: refetchPosts } = usePolling(postsQueryFn, {
    interval: 10 * 60 * 1000,
    enabled: !!selectedBoard && !!classCode,
    deps: [selectedBoard?.id, classCode],
    // 🔥 [읽기 절감 1단계] 게시판 왕복 시 중복 차단. 급우 새 글 가시성 위해 TTL 2분.
    // 자기 글/댓글/좋아요는 refetchPosts(force)로 즉시 반영.
    cacheKey: selectedBoard && classCode ? `learningPosts:${classCode}:${selectedBoard.id}` : null,
    cacheTTL: 2 * 60 * 1000,
  });

  // 🐛 게시판 전환 중 usePolling이 이전 게시판의 글(data)을 잠깐 유지 → 다른 게시판 글이
  //    보이고 그걸 클릭하면 엉뚱한 글이 열리던 버그. 현재 선택 게시판과 태그가 일치하는
  //    글만 노출하고, 불일치(전환 중)면 로딩으로 취급.
  const rawPostsArr = rawPosts || [];
  const postsBelongToBoard =
    rawPostsArr.length === 0 || rawPostsArr[0]._boardId === selectedBoard?.id;
  const selectedBoardPosts = postsBelongToBoard ? rawPostsArr : [];
  const postsLoadingEffective = postsLoading || !postsBelongToBoard;

  const currentUserIsAdmin = useMemo(() => isAdmin && isAdmin(), [isAdmin]);

  // 🌙 «요즘 조용해요» — 게시판 문서엔 마지막 글 시각이 없고 학생은 게시판 문서를 못 쓴다(rules).
  //   마지막 글 시각을 이 기기에 기억하고, **최근 글이 있는 줄 모르는** 게시판만 맨 위 글 한 건을 읽는다
  //   (화면을 연 동안 게시판마다 한 번). 60일 안의 글을 이미 아는 게시판은 묻지 않는다.
  const [lastPostMap, setLastPostMap] = useState(() => readLastPostMap(classCode));
  useEffect(() => {
    setLastPostMap(readLastPostMap(classCode));
  }, [classCode]);
  useEffect(() => {
    // rawPosts 가 null(첫 조회 전·실패)일 때는 «글 없음»으로 적지 않는다 — 조용한 게시판으로 잘못 보인다.
    if (!classCode || !selectedBoard || !rawPosts || postsLoadingEffective) return;
    const boardId = selectedBoard.id;
    // 여기까지 왔으면 postsBelongToBoard 가 참이라 rawPosts 가 곧 이 게시판 글 목록이다.
    const lastMs = latestPostMs(rawPosts);
    // 같은 값이면 rememberLastPost 가 같은 객체를 돌려줘 다시 그리지 않는다(무한 갱신 없음).
    setLastPostMap((prev) => rememberLastPost(classCode, prev, boardId, lastMs));
  }, [classCode, selectedBoard, rawPosts, postsLoadingEffective]);
  const askedBoardsRef = useRef(new Set());
  useEffect(() => {
    if (!classCode) return;
    const ids = boardsToAsk(rawBoards, readLastPostMap(classCode)).filter((id) => !askedBoardsRef.current.has(`${classCode}/${id}`));
    if (ids.length === 0) return;
    ids.forEach((id) => askedBoardsRef.current.add(`${classCode}/${id}`));
    fetchLastBoardPosts(classCode, ids).then((found) => {
      setLastPostMap((prev) => Object.entries(found).reduce((map, [id, ms]) => rememberLastPost(classCode, map, id, ms), prev));
    });
  }, [classCode, rawBoards]);

  const [searchParams, setSearchParams] = useSearchParams();
  const reactingRef = useRef(false); // 좋아요·싫어요 연타 차단(서버도 1인 1회로 막는다)

  // URL의 board/post 파라미터 조작 헬퍼 (게시판 선택의 단일 진실원 = URL)
  const setBoardParam = useCallback((boardId, { replace = false } = {}) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (boardId) next.set('board', boardId);
      else next.delete('board');
      next.delete('post'); // 게시판이 바뀌면 열려 있던 글 파라미터는 무효
      return next;
    }, { replace });
  }, [setSearchParams]);

  // Auto-select board: URL param > first visible board
  useEffect(() => {
    if (boards.length === 0) return;
    const boardIdFromUrl = searchParams.get('board');
    if (boardIdFromUrl) {
      const board = boards.find(b => b.id === boardIdFromUrl);
      if (board) {
        if (board.id !== selectedBoard?.id) {
          setSelectedBoard(board);
          setSelectedPost(null);
          setIsWriting(false);
          setShowHiddenBoardsView(false);
        }
        return;
      }
      // 존재하지 않는(삭제된) 게시판 id → 파라미터를 지우고 기본 선택으로 폴백
      setBoardParam(null, { replace: true });
      return;
    }
    if (!selectedBoard && !showHiddenBoardsView) {
      const visible = boards.filter(b => !b.isHidden);
      if (visible.length > 0) {
        setSelectedBoard(visible[0]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boards, searchParams]);

  // 게시판 이름/속성 변경 후 selectedBoard 스냅샷 동기화 — 제목·'○○에 글쓰기' 헤더가
  // 옛 이름으로 남던 문제(수정 시 이상해 보이는 원인) 수정. 같은 id일 때 필드만 갱신.
  useEffect(() => {
    if (!selectedBoard) return;
    const fresh = boards.find((b) => b.id === selectedBoard.id);
    if (
      fresh &&
      (fresh.name !== selectedBoard.name ||
        fresh.isHidden !== selectedBoard.isHidden ||
        fresh.isAnonymous !== selectedBoard.isAnonymous)
    ) {
      setSelectedBoard(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boards]);

  // Comments (hooks must be before early returns)
  const loadComments = useCallback(async (boardId, postId) => {
    if (!classCode || !boardId || !postId) return;
    try {
      const ref = collection(db, "classes", classCode, "learningBoards", boardId, "posts", postId, "comments");
      // 🔻 [읽기 절감 2026-07-25] 글 1건의 댓글 상한이 200이었다. 학급 게시글에 댓글 200개는
    //    현실적으로 없고, 상한만큼 인덱스 스캔·문서 읽기 비용이 잡힌다. 60으로 축소.
    const q = query(ref, orderBy("timestamp", "asc"), limit(60));
      const snapshot = await getDocs(q);
      setComments(snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        timestamp: d.data().timestamp?.toDate ? d.data().timestamp.toDate().toISOString() : new Date().toISOString(),
      })));
    } catch (error) {
      logger.error("Error loading comments:", error);
      setComments([]);
    }
  }, [classCode]);

  useEffect(() => {
    if (selectedBoard && selectedPost) {
      loadComments(selectedBoard.id, selectedPost.id);
    } else {
      setComments([]);
    }
  }, [selectedBoard, selectedPost, loadComments]);

  // URL 파라미터로 글 상세 ↔ 목록 전환 (브라우저 뒤로가기 지원)
  // selectedBoardPosts 도 본다 — 주소로 바로 들어오면(새로고침·링크) 글 목록이 아직 없을 때 한 번 돌고
  // 끝나 상세가 영영 안 열렸다(2026-10-14 에뮬레이터 실측: ?board=…&post=… 가 목록만 보여 줌).
  useEffect(() => {
    const postIdFromUrl = searchParams.get('post');
    if (postIdFromUrl && selectedBoardPosts.length > 0 && !selectedPost) {
      const post = selectedBoardPosts.find(p => p.id === postIdFromUrl);
      if (post) setSelectedPost(post);
    }
    if (!postIdFromUrl && selectedPost) {
      setSelectedPost(null);
      setIsEditingPost(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, selectedBoardPosts]);

  // Loading / guard screens
  if (authLoading) return <div className="lb-msg">사용자 정보 로딩 중...</div>;
  if (!currentUser) return <div className="lb-msg">게시판을 이용하려면 로그인이 필요합니다.</div>;
  if (!classCode && !currentUserIsAdmin) return <div className="lb-msg">학급 코드가 설정되어야 합니다.</div>;
  if (classCode && boardsLoading) return <div className="lb-msg">게시판 목록 로딩 중...</div>;
  if (currentUserIsAdmin && !classCode) return <div className="lb-msg">학급 코드를 설정해주세요.</div>;

  // Board selection handler
  const handleBoardSelect = (boardId, fromHiddenView = false) => {
    const board = boards.find((b) => b.id === boardId);
    if (board && (fromHiddenView || !board.isHidden || currentUserIsAdmin)) {
      setSelectedBoard(board);
      setSelectedPost(null);
      setIsWriting(false);
      setCurrentPage(1);
      if (!fromHiddenView) setShowHiddenBoardsView(false);
      // 🐛 탭으로 게시판을 바꿀 때 URL의 board 파라미터도 함께 갱신해야 한다.
      //    (사이드바로 들어와 남아 있던 옛 board 값을 그대로 두면, 다음에 글을 클릭해
      //     post 파라미터를 붙이는 순간 자동선택 effect가 깨어나 이전 게시판으로 되돌린다
      //     = "글을 눌렀는데 옆 게시판으로 튀는" 버그.)
      setBoardParam(boardId);
    } else if (board && board.isHidden && !currentUserIsAdmin && !fromHiddenView) {
      toast.error("이 게시판은 현재 접근할 수 없습니다.");
    }
  };

  // 첨부파일 검증
  const validateFiles = (files) => {
    for (const f of files) {
      const ext = getFileExt(f.name);
      if (!ALLOWED_ATTACHMENT_EXTS.includes(ext)) {
        toast.error(`허용되지 않는 파일 형식입니다: ${f.name}\n(허용: ${ALLOWED_ATTACHMENT_EXTS.join(", ")})`);
        return false;
      }
      if (f.size > MAX_ATTACHMENT_SIZE) {
        toast.error(`파일 크기는 20MB 이하여야 합니다: ${f.name}`);
        return false;
      }
    }
    return true;
  };

  // 작성 폼 파일 선택
  const handlePendingFilesChange = (e, isEdit = false) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (!validateFiles(files)) {
      e.target.value = "";
      return;
    }
    if (isEdit) {
      setEditPendingFiles((prev) => [...prev, ...files]);
    } else {
      setPendingFiles((prev) => [...prev, ...files]);
    }
    e.target.value = "";
  };

  const removePendingFile = (idx, isEdit = false) => {
    if (isEdit) {
      setEditPendingFiles((prev) => prev.filter((_, i) => i !== idx));
    } else {
      setPendingFiles((prev) => prev.filter((_, i) => i !== idx));
    }
  };

  const removeExistingAttachment = (idx) => {
    setEditAttachments((prev) => prev.filter((_, i) => i !== idx));
  };

  // 첨부파일 업로드 → attachment 객체 배열 반환
  const uploadAttachments = async (files, boardId, postId) => {
    if (!files || files.length === 0) return [];
    const results = [];
    for (const file of files) {
      const safeName = file.name.replace(/[^\w\-.가-힣]/g, "_");
      const path = `learning-board/${classCode}/${boardId}/${postId}/${Date.now()}_${safeName}`;
      const sref = storageRef(storage, path);
      const snap = await uploadBytes(sref, file);
      const url = await getDownloadURL(snap.ref);
      results.push({
        name: file.name,
        size: file.size,
        type: file.type || "",
        url,
        path,
        uploadedAt: new Date().toISOString(),
      });
    }
    return results;
  };

  // Storage 첨부 삭제 (실패해도 계속 진행)
  const deleteAttachmentsFromStorage = async (attachments) => {
    if (!Array.isArray(attachments)) return;
    await Promise.all(
      attachments
        .filter((a) => a && a.path)
        .map(async (a) => {
          try {
            await deleteObject(storageRef(storage, a.path));
          } catch (err) {
            logger.error("Error deleting attachment:", a.path, err);
          }
        })
    );
  };

  // Post submit
  const handlePostSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!selectedBoard || !classCode || !currentUserId) return;
    if (selectedBoard.isHidden && !currentUserIsAdmin) {
      toast.error("숨겨진 게시판에는 글을 작성할 수 없습니다.");
      return;
    }
    if (!newPost.title.trim() || !newPost.content.trim()) {
      toast.error("제목과 내용을 모두 입력해주세요.");
      return;
    }
    // 새 글만 — 제목 2자·내용 10자부터. 옛 글(이미 있는 짧은 글)은 목록에 그대로 보인다.
    if (isPostTooShort(newPost.title, newPost.content)) {
      setShortPostWarning(true);
      return;
    }
    setShortPostWarning(false);
    if (pendingFiles.length > 0 && !currentUserIsAdmin) {
      toast.error("첨부파일은 담임 선생님만 추가할 수 있습니다.");
      return;
    }
    setIsSubmitting(true);
    try {
      const ref = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts");
      // 1) 게시글 먼저 생성 (postId 확보)
      const docRef = await addDoc(ref, {
        title: newPost.title,
        content: newPost.content,
        author: currentUser?.name || currentUser?.nickname || "익명",
        authorId: currentUserId,
        likes: 0, dislikes: 0, likedBy: [], dislikedBy: [],
        coupons: 0,
        commentCount: 0, // 없으면 목록을 열 때마다 댓글을 세어 보정 쓰기를 한다(postsQueryFn)
        timestamp: serverTimestamp(),
        adminCouponGiven: false,
        attachments: [],
        classCode,
      });
      // 2) 첨부 업로드 (담임만)
      if (pendingFiles.length > 0) {
        try {
          setIsUploadingAttachment(true);
          const uploaded = await uploadAttachments(pendingFiles, selectedBoard.id, docRef.id);
          await updateDoc(docRef, { attachments: uploaded });
        } catch (uploadErr) {
          logger.error("Error uploading attachments:", uploadErr);
          toast.error(`첨부파일 업로드 오류: ${uploadErr.message}\n(게시글은 등록되었습니다)`);
        } finally {
          setIsUploadingAttachment(false);
        }
      }
      refetchPosts();
      setNewPost({ title: "", content: "" });
      setPendingFiles([]);
      clearDraft(); // 등록 완료 → 임시저장 삭제
      setIsWriting(false);
      toast.success("게시글이 등록되었습니다!");
    } catch (error) {
      logger.error("Error submitting post:", error);
      toast.error("글을 올리지 못했어요. 잠시 후 다시 해 주세요."); // 영어 오류 글(Firebase)은 기록에만
    } finally {
      setIsSubmitting(false);
    }
  };

  // Post delete (학생 본인글 + 관리자)
  const handleDeletePost = async () => {
    if (!selectedBoard || !selectedPost || !classCode) return;
    if (!(await confirmDialog("게시글을 삭제하시겠습니까?", { danger: true }))) return;
    try {
      // 첨부파일 Storage 삭제 (담임이 올린 파일이라 담임만 실제 권한 있음)
      if (currentUserIsAdmin) {
        await deleteAttachmentsFromStorage(selectedPost.attachments);
      }
      // 댓글도 함께 삭제
      const commentsRef = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id, "comments");
      const commentsSnapshot = await getDocs(commentsRef);
      const batch = writeBatch(db);
      commentsSnapshot.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id));
      await batch.commit();
      setSelectedPost(null);
      setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('post'); return next; });
      refetchPosts();
      toast.success("게시글이 삭제되었습니다.");
    } catch (error) {
      logger.error("Error deleting post:", error);
      toast.error("게시글 삭제 오류.");
    }
  };

  // 목록에서 바로 삭제 (관리자 전용)
  const handleDeletePostFromList = async (e, post) => {
    e.stopPropagation();
    if (!selectedBoard || !classCode) return;
    if (!(await confirmDialog(`"${post.title}" 게시글을 삭제하시겠습니까?`, { danger: true }))) return;
    try {
      // 첨부파일 Storage 삭제
      await deleteAttachmentsFromStorage(post.attachments);
      const commentsRef = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", post.id, "comments");
      const commentsSnapshot = await getDocs(commentsRef);
      const batch = writeBatch(db);
      commentsSnapshot.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", post.id));
      await batch.commit();
      if (selectedPost?.id === post.id) {
        setSelectedPost(null);
        setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('post'); return next; });
      }
      refetchPosts();
    } catch (error) {
      logger.error("Error deleting post from list:", error);
      toast.error("게시글 삭제 오류.");
    }
  };

  // Post edit
  const handleStartEditPost = () => {
    setEditPost({ title: selectedPost.title, content: selectedPost.content });
    setEditAttachments(Array.isArray(selectedPost.attachments) ? [...selectedPost.attachments] : []);
    setEditPendingFiles([]);
    setIsEditingPost(true);
  };

  const handlePostUpdate = async (e) => {
    e.preventDefault();
    if (!selectedBoard || !classCode || !selectedPost) return;
    if (!editPost.title.trim() || !editPost.content.trim()) {
      toast.error("제목과 내용을 모두 입력해주세요.");
      return;
    }
    if ((editPendingFiles.length > 0 || (selectedPost.attachments?.length || 0) !== editAttachments.length) && !currentUserIsAdmin) {
      toast.error("첨부파일은 담임 선생님만 변경할 수 있습니다.");
      return;
    }
    try {
      const postRef = doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id);
      const updates = {
        title: editPost.title,
        content: editPost.content,
        updatedAt: serverTimestamp(),
      };

      // 첨부파일 동기화 (담임만)
      let nextAttachments = selectedPost.attachments || [];
      if (currentUserIsAdmin) {
        // 1) 제거된 기존 첨부 → Storage에서 삭제
        const original = Array.isArray(selectedPost.attachments) ? selectedPost.attachments : [];
        const keptPaths = new Set(editAttachments.map((a) => a.path));
        const removed = original.filter((a) => a.path && !keptPaths.has(a.path));
        if (removed.length > 0) {
          await deleteAttachmentsFromStorage(removed);
        }
        // 2) 새로 추가된 파일 업로드
        let uploaded = [];
        if (editPendingFiles.length > 0) {
          setIsUploadingAttachment(true);
          try {
            uploaded = await uploadAttachments(editPendingFiles, selectedBoard.id, selectedPost.id);
          } finally {
            setIsUploadingAttachment(false);
          }
        }
        nextAttachments = [...editAttachments, ...uploaded];
        updates.attachments = nextAttachments;
      }

      await updateDoc(postRef, updates);
      setSelectedPost({ ...selectedPost, title: editPost.title, content: editPost.content, attachments: nextAttachments });
      setIsEditingPost(false);
      setEditPendingFiles([]);
      setEditAttachments([]);
      refetchPosts();
      toast.success("게시글이 수정되었습니다!");
    } catch (error) {
      logger.error("Error updating post:", error);
      toast.error("글을 고치지 못했어요. 잠시 후 다시 해 주세요."); // 영어 오류 글(Firebase)은 기록에만
    }
  };

  const handleCommentSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBoard || !selectedPost || !classCode || !currentUserId || !newComment.trim()) return;
    try {
      const ref = collection(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id, "comments");
      await addDoc(ref, {
        content: newComment.trim(),
        author: currentUser?.name || currentUser?.nickname || "익명",
        authorId: currentUserId,
        timestamp: serverTimestamp(),
      });
      // 댓글 수 증가
      const postRef = doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id);
      await updateDoc(postRef, { commentCount: increment(1) });
      // 🔒 batch7-b: 댓글 쿠폰(+1, 하루 3개)을 grantGameReward CF로 이관(coupons rules 잠금 대비).
      //   구 addCouponsToUser(self)=클라 자가 increment는 sellCoupon 현금화 통로였다.
      //   서버가 일일한도(comment dailyLimit 3)를 진실원으로 강제 — localStorage는 UI 힌트일 뿐.
      const today = new Date().toDateString();
      const couponKey = `commentCoupon_${currentUserId}_${today}`;
      const usedCount = parseInt(localStorage.getItem(couponKey) || "0");
      if (usedCount < 3) {
        try {
          await httpsCallable(functions, "grantGameReward")({
            gameType: "comment",
            rewardType: "coupon",
            amount: 1,
            idempotencyKey:
              typeof crypto !== "undefined" && crypto.randomUUID
                ? crypto.randomUUID()
                : `comment_${currentUserId}_${today}_${usedCount}`,
          });
          localStorage.setItem(couponKey, String(usedCount + 1));
        } catch (rewardErr) {
          // resource-exhausted(일일한도)·already-exists(재시도 중복)는 정상 흐름 — 에러로그 제외. 댓글은 이미 등록됨.
          const code = rewardErr?.code || "";
          if (
            code !== "functions/resource-exhausted" &&
            code !== "functions/already-exists"
          ) {
            logger.error("[학습게시판] 댓글 쿠폰 지급 실패:", rewardErr);
          }
        }
      }
      setNewComment("");
      loadComments(selectedBoard.id, selectedPost.id);
      refetchPosts();
    } catch (error) {
      logger.error("Error adding comment:", error);
      toast.error("댓글 작성 오류.");
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (!selectedBoard || !selectedPost || !classCode) return;
    if (!(await confirmDialog("댓글을 삭제하시겠습니까?", { danger: true }))) return;
    try {
      await deleteDoc(doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id, "comments", commentId));
      // 댓글 수 감소
      const postRef = doc(db, "classes", classCode, "learningBoards", selectedBoard.id, "posts", selectedPost.id);
      await updateDoc(postRef, { commentCount: increment(-1) });
      loadComments(selectedBoard.id, selectedPost.id);
      refetchPosts();
    } catch (error) {
      logger.error("Error deleting comment:", error);
    }
  };

  // 좋아요·싫어요 = 서버(reactLearningPost)만 쓴다. 순좋아요 3단계마다 글쓴이 쿠폰도 서버가 같은 트랜잭션에서 준다.
  //   종전엔 클라가 글쓴이 coupons 를 직접 올렸는데, 학생은 남의 coupons 를 못 쓰게 잠긴 뒤(2026-07)
  //   학생이 누른 좋아요의 쿠폰이 조용히 사라지고 있었다.
  const handleReaction = async (boardId, postId, reaction) => {
    if (!classCode || !currentUserId || reactingRef.current) return;
    reactingRef.current = true;
    try {
      const res = await httpsCallable(functions, "reactLearningPost")({ boardId, postId, reaction });
      const { changed, likes, dislikes } = res.data || {};
      if (changed) {
        // 상세 화면 숫자·버튼 상태를 바로 바꾼다(목록은 refetch 로)
        setSelectedPost((prev) =>
          prev && prev.id === postId
            ? {
                ...prev,
                likes,
                dislikes,
                likedBy: reaction === "like" ? [...(prev.likedBy || []), currentUserId] : prev.likedBy,
                dislikedBy: reaction === "dislike" ? [...(prev.dislikedBy || []), currentUserId] : prev.dislikedBy,
              }
            : prev,
        );
      }
      refetchPosts();
    } catch (error) {
      logger.error(`[학습게시판] ${reaction} 실패:`, error);
      toast.error(error?.message || "처리 중 오류가 발생했습니다.");
    } finally {
      reactingRef.current = false;
    }
  };
  const handleLike = (boardId, postId) => handleReaction(boardId, postId, "like");
  const handleDislike = (boardId, postId) => handleReaction(boardId, postId, "dislike");

  // 교사 쿠폰 지급 — 글 표시(adminCouponGiven)와 글쓴이 쿠폰을 **한 트랜잭션**으로 쓴다.
  //   ① 처음엔 지급 호출이 트랜잭션 콜백 안의 별도 쓰기라, 경합으로 콜백이 재실행되면 두 번 나갈 수 있었다.
  //   ② 그래서 커밋 뒤로 뺐더니 이번엔 지급이 실패하면 «지급됨» 표시만 남아 재시도도 못 했다
  //      (2026-10-14 교차검증 codex·grok). 교사는 rules 상 자기 반 학생 쿠폰을 직접 쓸 수 있으므로,
  //      같은 트랜잭션의 쓰기로 넣으면 재실행돼도 커밋은 한 번이고 실패하면 둘 다 안 남는다.
  const handleGiveCoupons = async (boardId, postId, amount) => {
    if (!classCode || !currentUserIsAdmin || !Number.isInteger(amount) || amount <= 0) return;
    const postRef = doc(db, "classes", classCode, "learningBoards", boardId, "posts", postId);
    try {
      const res = await runTransaction(db, async (transaction) => {
        const postDoc = await transaction.get(postRef);
        if (!postDoc.exists()) throw new Error("게시글을 찾을 수 없습니다.");
        const postData = postDoc.data();
        if (postData.adminCouponGiven) return { already: true };
        const authorId = postData.authorId;
        if (!authorId) throw new Error("작성자 정보가 없는 글이라 쿠폰을 줄 수 없습니다.");
        const pays = authorId !== currentUserId; // 교사 자기 글은 표시만
        const authorRef = doc(db, "users", authorId);
        if (pays) {
          const authorDoc = await transaction.get(authorRef);
          if (!authorDoc.exists() || authorDoc.data().classCode !== classCode) {
            throw new Error("글쓴이가 이 학급에 없어 쿠폰을 줄 수 없습니다.");
          }
        }
        transaction.update(postRef, { adminCouponGiven: true, coupons: increment(amount), updatedAt: serverTimestamp() });
        if (pays) transaction.update(authorRef, { coupons: increment(amount), updatedAt: serverTimestamp() });
        return { already: false, authorId, pays };
      });
      if (res.already) {
        toast.error("이미 관리자 쿠폰이 지급되었습니다.");
        return;
      }
      if (res.pays) {
        addActivityLog(res.authorId, "쿠폰 획득", `학습 게시판 관리자 쿠폰 ${amount}개.`).catch(() => {});
      }
      setSelectedPost((prev) => (prev && prev.id === postId ? { ...prev, adminCouponGiven: true, coupons: (prev.coupons || 0) + amount } : prev));
      refetchPosts();
      toast.success(`관리자 쿠폰 ${amount}개가 지급되었습니다.`);
      setCustomCouponAmount(0);
    } catch (error) {
      logger.error("Error giving admin coupons:", error);
      toast.error(`처리 중 오류: ${error.message}`);
    }
  };

  // Board CRUD
  const handleAddBoard = async (e) => {
    e.preventDefault();
    if (!currentUserIsAdmin || !classCode || !boardsCollectionRef) return;
    const trimmedName = newBoardName.trim();
    if (!trimmedName) return toast.error("게시판 이름을 입력해주세요.");
    if (boards.some((b) => b.name === trimmedName)) return toast.error("이미 존재하는 이름입니다.");
    try {
      await addDoc(boardsCollectionRef, { name: trimmedName, isHidden: false, isAnonymous: newBoardAnonymous, createdAt: serverTimestamp(), classCode });
      notifyBoardsChanged();
      setNewBoardName("");
      setNewBoardAnonymous(false);
    } catch (error) {
      logger.error("Error adding board:", error);
      toast.error("게시판 추가 오류.");
    }
  };

  const handleStartEditBoard = (board) => { setEditingBoardId(board.id); setEditingBoardName(board.name); };
  const handleCancelEditBoard = () => { setEditingBoardId(null); setEditingBoardName(""); };

  const handleSaveEditBoard = async (e) => {
    e.preventDefault();
    if (!editingBoardId || !classCode || !currentUserIsAdmin) return;
    const trimmedName = editingBoardName.trim();
    if (!trimmedName) return toast.error("이름을 입력해주세요.");
    if (boards.some((b) => b.id !== editingBoardId && b.name === trimmedName)) return toast.error("이미 존재하는 이름입니다.");
    try {
      await updateDoc(doc(db, "classes", classCode, "learningBoards", editingBoardId), { name: trimmedName, updatedAt: serverTimestamp() });
      notifyBoardsChanged();
      handleCancelEditBoard();
    } catch (error) {
      logger.error("Error updating board name:", error);
    }
  };

  const handleHideBoard = async (boardId) => {
    if (!currentUserIsAdmin || !classCode) return;
    try {
      await updateDoc(doc(db, "classes", classCode, "learningBoards", boardId), { isHidden: true, updatedAt: serverTimestamp() });
      notifyBoardsChanged();
      if (selectedBoard?.id === boardId) { setSelectedBoard(null); setBoardParam(null); }
    } catch (error) { logger.error("Error hiding board:", error); }
  };

  const handleToggleAnonymous = async (boardId) => {
    if (!currentUserIsAdmin || !classCode) return;
    const board = boards.find((b) => b.id === boardId);
    if (!board) return;
    try {
      await updateDoc(doc(db, "classes", classCode, "learningBoards", boardId), { isAnonymous: !board.isAnonymous, updatedAt: serverTimestamp() });
      notifyBoardsChanged();
    } catch (error) { logger.error("Error toggling anonymous:", error); }
  };

  const handleRestoreBoard = async (boardId) => {
    if (!currentUserIsAdmin || !classCode) return;
    try {
      await updateDoc(doc(db, "classes", classCode, "learningBoards", boardId), { isHidden: false, updatedAt: serverTimestamp() });
      notifyBoardsChanged();
    } catch (error) { logger.error("Error restoring board:", error); }
  };

  const handleDeleteBoard = async (boardId) => {
    if (!currentUserIsAdmin || !classCode) return;
    const boardToDelete = boards.find((b) => b.id === boardId);
    if (!(await confirmDialog(`'${boardToDelete?.name}' 게시판과 모든 게시글을 영구 삭제하시겠습니까?`, { danger: true, confirmText: "삭제하기" }))) return;
    try {
      const boardRef = doc(db, "classes", classCode, "learningBoards", boardId);
      const postsRef = collection(boardRef, "posts");
      const postsSnapshot = await getDocs(postsRef);
      // 모든 게시글의 첨부파일 Storage 삭제 (담임 권한)
      await Promise.all(
        postsSnapshot.docs.map((d) => deleteAttachmentsFromStorage(d.data()?.attachments))
      );
      const batch = writeBatch(db);
      postsSnapshot.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(boardRef);
      await batch.commit();
      notifyBoardsChanged();
      if (selectedBoard?.id === boardId) { setSelectedBoard(null); setBoardParam(null); }
    } catch (error) {
      logger.error("Error deleting board:", error);
      toast.error("삭제 오류.");
    }
  };

  const visibleBoards = (boards || []).filter((b) => !b.isHidden);
  const hiddenBoards = (boards || []).filter((b) => b.isHidden);
  const writerOpts = { viewerId: currentUserId, viewerIsTeacher: !!currentUserIsAdmin };
  const nowMs = Date.now();
  const quietBoardIds = new Set(visibleBoards.filter((b) => isQuietBoard(b, lastPostMap, nowMs)).map((b) => b.id));

  const openHiddenManage = () => {
    setShowHiddenBoardsView(true);
    setSelectedBoard(null);
    setSelectedPost(null);
    setIsWriting(false);
    setBoardParam(null); // URL에 board가 남아 있으면 곧바로 다시 선택돼 버린다
  };

  const openPost = (post) => {
    setSelectedPost(post);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("post", post.id);
      return next;
    });
  };

  // 익명 게시판: 학생 «익명», 선생님 «익명 (지금 별명)». 글쓴이 id 없는 옛 글은 «친구».
  const renderWriter = (authorId, revealClassName) => {
    const { shown, reveal } = boardWriterLabel(authorId, allClassMembers, {
      anonymous: !!selectedBoard?.isAnonymous,
      ...writerOpts,
    });
    if (!reveal) return shown;
    return (
      <span>
        {shown} <span className={revealClassName}>({reveal})</span>
      </span>
    );
  };

  const canWriteHere = !(selectedBoard?.isHidden && !currentUserIsAdmin);

  return (
    <div className="lb">
      {/* 제목 줄 한 벌(2-2) — 제목·아이콘·색은 옆 메뉴(learningBoard)에서 온다 */}
      <PageHeader
        menuId="learningBoard"
        actions={
          currentUserIsAdmin
            ? [
                {
                  label: showAdminPanel ? "관리자 닫기" : "관리자 열기",
                  icon: Settings,
                  pressed: showAdminPanel,
                  onClick: () => setShowAdminPanel((p) => !p),
                  testId: "lb-admin-toggle",
                },
              ]
            : []
        }
      />
      {currentUserIsAdmin && quietBoardIds.size > 0 && (
        <button type="button" className="lb-quiet-notice" onClick={openHiddenManage}>
          {quietBoardsNotice(quietBoardIds.size)}
        </button>
      )}
      {/* Board Tabs + 관리자 토글 (기존의 중복 헤더 카드 제거, 탭 행에 통합) */}
      <div className="lb-tabs-row">
        <div className="lb-tabs">
          {visibleBoards.map((board) => (
            <button
              key={board.id}
              className={`lb-tab ${selectedBoard?.id === board.id && !showHiddenBoardsView ? "active" : ""}`}
              onClick={() => { handleBoardSelect(board.id, false); setShowHiddenBoardsView(false); }}
            >
              {board.isAnonymous && <Lock className="lb-ico" aria-label="익명 게시판" />}{board.name}
              {quietBoardIds.has(board.id) && <span className="lb-quiet">{QUIET_LABEL}</span>}
            </button>
          ))}
          {currentUserIsAdmin && (
            <button
              className={`lb-tab lb-tab-manage ${showHiddenBoardsView ? "active" : ""}`}
              onClick={() => {
                if (showHiddenBoardsView) setShowHiddenBoardsView(false);
                else openHiddenManage();
              }}
            >
              숨김 관리 ({hiddenBoards.length})
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="lb-body">
        {/* Empty state */}
        {!selectedBoard && !showHiddenBoardsView && (
          <div className="lb-empty">
            {visibleBoards.length === 0
              ? "게시판이 없습니다. 관리자에게 문의해주세요."
              : "게시판을 선택해주세요."}
          </div>
        )}

        {/* Post List (글 카드) — 표는 좁은 화면에서 머리글만 숨어 한 칸씩 어긋났다(1-7). 카드로 바꿔 표가 없다. */}
        {selectedBoard && !selectedPost && !isWriting && !showHiddenBoardsView && (
          <>
            <div className="lb-toolbar">
              <h2 className="lb-board-name">{selectedBoard.name}</h2>
              {/* 빈 게시판은 가운데 «글쓰기» 하나만 둔다(같은 이름 단추가 둘이면 헷갈린다) */}
              {(postsLoadingEffective || selectedBoardPosts.length > 0) && (
                <button
                  className="lb-write-btn"
                  onClick={() => setIsWriting(true)}
                  disabled={!canWriteHere}
                >
                  글쓰기
                </button>
              )}
            </div>

            {postsLoadingEffective ? (
              <div className="lb-empty">로딩 중...</div>
            ) : selectedBoardPosts.length === 0 ? (
              <div className="lb-empty lb-first-post">
                <p className="lb-first-post-text">첫 글을 써 볼까요?</p>
                <button
                  className="lb-write-btn"
                  onClick={() => setIsWriting(true)}
                  disabled={!canWriteHere}
                >
                  글쓰기
                </button>
              </div>
            ) : (
              <>
                {(() => {
                  const totalPages = Math.ceil(selectedBoardPosts.length / POSTS_PER_PAGE);
                  const safePage = Math.min(currentPage, totalPages || 1);
                  const startIdx = (safePage - 1) * POSTS_PER_PAGE;
                  const pagePosts = selectedBoardPosts.slice(startIdx, startIdx + POSTS_PER_PAGE);
                  return (
                    <ul className="lb-post-list">
                      {pagePosts.map((post) => (
                        <li key={post.id} className="lb-post" data-testid="lb-post">
                          <button
                            type="button"
                            className="lb-post-open"
                            onClick={() => openPost(post)}
                          >
                            <span className="lb-post-top">
                              <span className="lb-post-who">{renderWriter(post.authorId, "lb-post-reveal")}</span>
                              <span className="lb-post-when" title={formatDate(post.timestamp)}>
                                {timeAgo(post.timestamp, nowMs)}
                              </span>
                            </span>
                            <span className="lb-post-subj">
                              {post.title}
                              {Array.isArray(post.attachments) && post.attachments.length > 0 && (
                                <span className="lb-badge" title={`첨부 ${post.attachments.length}개`}><Paperclip className="lb-ico" aria-label={`첨부 ${post.attachments.length}개`} /></span>
                              )}
                              {post.adminCouponGiven && <span className="lb-badge" title="선생님 확인">✨</span>}
                            </span>
                            {post.content && <span className="lb-post-peek">{previewText(post.content)}</span>}
                            <span className="lb-post-meta">
                              <span className="lb-comment-num" aria-label={`댓글 ${post.commentCount || 0}개`}><MessageCircle className="lb-ico" aria-hidden="true" />{post.commentCount || 0}</span>
                              <span className="lb-like-num" aria-label={`좋아요 ${post.likes || 0}개`}><ThumbsUp className="lb-ico" aria-hidden="true" />{post.likes || 0}</span>
                            </span>
                          </button>
                          {currentUserIsAdmin && (
                            <button
                              type="button"
                              className="lb-delete-btn lb-post-del"
                              onClick={(e) => handleDeletePostFromList(e, post)}
                              title="게시글 삭제"
                              aria-label={`«${post.title}» 게시글 삭제`}
                            >
                              <Trash2 className="lb-ico" aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  );
                })()}

                {/* 페이지네이션 */}
                {selectedBoardPosts.length > POSTS_PER_PAGE && (
                  <div className="lb-pagination">
                    <button
                      className="lb-page-btn"
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage <= 1}
                    >
                      ‹ 이전
                    </button>
                    {Array.from({ length: Math.ceil(selectedBoardPosts.length / POSTS_PER_PAGE) }, (_, i) => (
                      <button
                        key={i + 1}
                        className={`lb-page-btn ${currentPage === i + 1 ? 'active' : ''}`}
                        onClick={() => setCurrentPage(i + 1)}
                      >
                        {i + 1}
                      </button>
                    ))}
                    <button
                      className="lb-page-btn"
                      onClick={() => setCurrentPage(p => Math.min(Math.ceil(selectedBoardPosts.length / POSTS_PER_PAGE), p + 1))}
                      disabled={currentPage >= Math.ceil(selectedBoardPosts.length / POSTS_PER_PAGE)}
                    >
                      다음 ›
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Post Detail */}
        {selectedBoard && selectedPost && !isWriting && !showHiddenBoardsView && (
          <div className="lb-detail">
            <button className="lb-back" onClick={() => { setSelectedPost(null); setIsEditingPost(false); setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('post'); return next; }); }}>← 목록으로</button>

            {/* Edit Form */}
            {isEditingPost ? (
              <div className="lb-write">
                <h2 className="lb-write-heading">게시글 수정</h2>
                <form onSubmit={handlePostUpdate} className="lb-form">
                  <div className="lb-field">
                    <label>제목</label>
                    <input
                      type="text"
                      value={editPost.title}
                      onChange={(e) => setEditPost({ ...editPost, title: e.target.value })}
                      placeholder="제목을 입력하세요"
                      required
                      {...(!currentUserIsAdmin ? blockPasteProps : {})}
                    />
                  </div>
                  <div className="lb-field">
                    <label>내용</label>
                    <textarea
                      value={editPost.content}
                      onChange={(e) => setEditPost({ ...editPost, content: e.target.value })}
                      placeholder="내용을 입력하세요"
                      required
                      rows="10"
                      {...(!currentUserIsAdmin ? blockPasteProps : {})}
                    />
                  </div>
                  {currentUserIsAdmin && (
                    <div className="lb-field">
                      <label>첨부파일 <span style={{fontSize:'0.75em',color:'#64748b'}}>(담임 전용 · 20MB 이하)</span></label>
                      {editAttachments.length > 0 && (
                        <ul className="lb-attach-list">
                          {editAttachments.map((a, i) => (
                            <li key={`exist-${i}`} className="lb-attach-item">
                              <span className="lb-attach-icon"><Paperclip className="lb-ico" aria-hidden="true" /></span>
                              <span className="lb-attach-name" title={a.name}>{a.name}</span>
                              <span className="lb-attach-size">{formatFileSize(a.size)}</span>
                              <button type="button" className="lb-attach-remove" onClick={() => removeExistingAttachment(i)}>제거</button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {editPendingFiles.length > 0 && (
                        <ul className="lb-attach-list">
                          {editPendingFiles.map((f, i) => (
                            <li key={`pend-${i}`} className="lb-attach-item lb-attach-new">
                              <span className="lb-attach-icon">＋</span>
                              <span className="lb-attach-name" title={f.name}>{f.name}</span>
                              <span className="lb-attach-size">{formatFileSize(f.size)}</span>
                              <button type="button" className="lb-attach-remove" onClick={() => removePendingFile(i, true)}>제거</button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <input
                        type="file"
                        multiple
                        onChange={(e) => handlePendingFilesChange(e, true)}
                        className="lb-file-input"
                      />
                    </div>
                  )}
                  <div className="lb-edit-btns">
                    <button type="submit" className="lb-submit" disabled={isUploadingAttachment}>
                      {isUploadingAttachment ? "업로드 중..." : "수정 완료"}
                    </button>
                    <button type="button" className="lb-cancel-btn" onClick={() => { setIsEditingPost(false); setEditPendingFiles([]); setEditAttachments([]); }}>취소</button>
                  </div>
                </form>
              </div>
            ) : (
            <div className="lb-detail-card">
              <div className="lb-detail-header-row">
                <h2 className="lb-detail-title">{selectedPost.title}</h2>
                {(selectedPost.authorId === currentUserId || currentUserIsAdmin) && (
                  <div style={{display:'flex',gap:'6px'}}>
                    <button className="lb-edit-post-btn" onClick={handleStartEditPost}><Pencil className="lb-ico" aria-hidden="true" /> 수정</button>
                    <button className="lb-edit-post-btn" style={{background:'#dc2626',borderColor:'#dc2626',color:'#fff'}} onClick={handleDeletePost}><Trash2 className="lb-ico" aria-hidden="true" /> 삭제</button>
                  </div>
                )}
              </div>
              <div className="lb-detail-meta">
                <span>작성자: {renderWriter(selectedPost.authorId, "lb-detail-reveal")}</span>
                <span>{formatDate(selectedPost.timestamp)}</span>
              </div>
              <div
                className="lb-detail-content"
                style={{
                  whiteSpace: 'pre-wrap',
                  ...(!currentUserIsAdmin ? blockCopyProps.style : {}),
                }}
                {...(!currentUserIsAdmin ? {
                  onCopy: blockCopyProps.onCopy,
                  onCut: blockCopyProps.onCut,
                  onContextMenu: blockCopyProps.onContextMenu,
                } : {})}
              >{linkifyContent(selectedPost.content)}</div>

              {/* 첨부파일 (담임만 업로드, 같은 학급은 다운로드) */}
              {Array.isArray(selectedPost.attachments) && selectedPost.attachments.length > 0 && (
                <div className="lb-attach-section">
                  <h4 className="lb-attach-heading"><Paperclip className="lb-ico" aria-hidden="true" /> 첨부파일 ({selectedPost.attachments.length})</h4>
                  <ul className="lb-attach-list">
                    {selectedPost.attachments.map((a, i) => (
                      <li key={i} className="lb-attach-item lb-attach-download">
                        <span className="lb-attach-icon"><Paperclip className="lb-ico" aria-hidden="true" /></span>
                        <a
                          href={a.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="lb-attach-name lb-attach-link"
                          title={a.name}
                          download={a.name}
                        >
                          {a.name}
                        </a>
                        <span className="lb-attach-size">{formatFileSize(a.size)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Like / Dislike */}
              <div className="lb-detail-actions">
                <div className="lb-action-row">
                  <button
                    className={`lb-like-btn ${selectedPost.likedBy?.includes(currentUserId) ? "active" : ""}`}
                    onClick={() => handleLike(selectedBoard.id, selectedPost.id)}
                    disabled={
                      selectedPost.likedBy?.includes(currentUserId) ||
                      selectedPost.dislikedBy?.includes(currentUserId) ||
                      (!currentUserIsAdmin && selectedPost.authorId === currentUserId)
                    }
                  >
                    <ThumbsUp className="lb-ico" aria-hidden="true" /> 좋아요 {selectedPost.likes || 0}
                  </button>
                  <button
                    className={`lb-dislike-btn ${selectedPost.dislikedBy?.includes(currentUserId) ? "active" : ""}`}
                    onClick={() => handleDislike(selectedBoard.id, selectedPost.id)}
                    disabled={
                      selectedPost.likedBy?.includes(currentUserId) ||
                      selectedPost.dislikedBy?.includes(currentUserId) ||
                      (!currentUserIsAdmin && selectedPost.authorId === currentUserId)
                    }
                  >
                    <ThumbsDown className="lb-ico" aria-hidden="true" /> 싫어요 {selectedPost.dislikes || 0}
                  </button>
                  <span className="lb-stat">획득 쿠폰: {selectedPost.coupons || 0}개</span>
                  <span className="lb-stat">실효 좋아요: {(selectedPost.likes || 0) - (selectedPost.dislikes || 0)}</span>
                  {selectedPost.adminCouponGiven && !currentUserIsAdmin && (
                    <span className="lb-verified-badge">✨ 선생님 확인</span>
                  )}
                </div>

                {/* Admin coupon controls */}
                {currentUserIsAdmin && (
                  <div className="lb-admin-coupon">
                    <h4>관리자 쿠폰 지급</h4>
                    {selectedPost.adminCouponGiven ? (
                      <p className="lb-coupon-done">이미 지급되었습니다.</p>
                    ) : (
                      <div className="lb-coupon-row">
                        {[1, 3, 5].map((amount) => (
                          <button
                            key={amount}
                            className="lb-coupon-quick"
                            onClick={() => handleGiveCoupons(selectedBoard.id, selectedPost.id, amount)}
                          >
                            +{amount}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="1"
                          value={customCouponAmount === 0 ? "" : customCouponAmount}
                          onChange={(e) => setCustomCouponAmount(parseInt(e.target.value) || 0)}
                          placeholder="직접"
                          className="lb-coupon-input"
                        />
                        <button
                          className="lb-coupon-give"
                          onClick={() => handleGiveCoupons(selectedBoard.id, selectedPost.id, customCouponAmount)}
                          disabled={customCouponAmount <= 0}
                        >
                          지급
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="lb-comments">
                <h3 className="lb-comments-title">댓글 {comments.length > 0 && <span className="lb-comments-count">{comments.length}</span>}</h3>
                <div className="lb-comments-list">
                  {comments.length === 0 && <p className="lb-no-comments">아직 댓글이 없습니다.</p>}
                  {comments.map((comment) => (
                    <div key={comment.id} className="lb-comment">
                      <div className="lb-comment-header">
                        <span className="lb-comment-author">
                          {renderWriter(comment.authorId, "lb-comment-reveal")}
                        </span>
                        <span className="lb-comment-date">{formatDate(comment.timestamp)}</span>
                        {(comment.authorId === currentUserId || currentUserIsAdmin) && (
                          <button className="lb-comment-delete" onClick={() => handleDeleteComment(comment.id)}>삭제</button>
                        )}
                      </div>
                      <div
                        className="lb-comment-content"
                        style={!currentUserIsAdmin ? blockCopyProps.style : undefined}
                        {...(!currentUserIsAdmin ? {
                          onCopy: blockCopyProps.onCopy,
                          onCut: blockCopyProps.onCut,
                          onContextMenu: blockCopyProps.onContextMenu,
                        } : {})}
                      >{linkifyContent(comment.content)}</div>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleCommentSubmit} className="lb-comment-form">
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder={selectedBoard?.isAnonymous ? "익명으로 댓글 작성..." : "댓글을 입력하세요..."}
                    required
                    {...(!currentUserIsAdmin ? blockPasteProps : {})}
                  />
                  <button type="submit" disabled={!newComment.trim()}>등록</button>
                </form>
              </div>
            </div>
            )}
          </div>
        )}

        {/* Write Form */}
        {isWriting && selectedBoard && (!selectedBoard.isHidden || currentUserIsAdmin) && !showHiddenBoardsView && (
          <div className="lb-write">
            <button className="lb-back" onClick={() => { setIsWriting(false); setPendingFiles([]); setShortPostWarning(false); }}>← 목록으로</button>
            <h2 className="lb-write-heading">{selectedBoard.name}에 글쓰기</h2>
            <div className="lb-draft-bar">
              <span className="lb-draft-status">
                {draftRestored ? <FolderOpen className="lb-ico" aria-hidden="true" /> : <Save className="lb-ico" aria-hidden="true" />}
                {draftRestored
                  ? "임시저장된 글을 불러왔어요"
                  : draftSavedAt
                    ? `임시저장됨 · ${new Date(draftSavedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`
                    : "작성 중인 내용은 자동 저장돼요"}
              </span>
              {(newPost.title || newPost.content) && (
                <button
                  type="button"
                  className="lb-draft-clear"
                  onClick={async () => {
                    if (await confirmDialog("작성 중인 내용을 지우고 새로 쓸까요?")) {
                      setNewPost({ title: "", content: "" });
                      clearDraft();
                    }
                  }}
                >
                  새로 쓰기
                </button>
              )}
            </div>
            <form onSubmit={handlePostSubmit} className="lb-form">
              <div className="lb-field">
                <label>제목</label>
                <input
                  type="text"
                  value={newPost.title}
                  onChange={(e) => setNewPost({ ...newPost, title: e.target.value })}
                  placeholder="제목을 입력하세요"
                  required
                  {...(!currentUserIsAdmin ? blockPasteProps : {})}
                />
              </div>
              <div className="lb-field">
                <label>내용</label>
                <textarea
                  value={newPost.content}
                  onChange={(e) => setNewPost({ ...newPost, content: e.target.value })}
                  placeholder="내용을 입력하세요"
                  required
                  rows="10"
                  {...(!currentUserIsAdmin ? blockPasteProps : {})}
                />
              </div>
              {currentUserIsAdmin && (
                <div className="lb-field">
                  <label>첨부파일 <span style={{fontSize:'0.75em',color:'#64748b'}}>(담임 전용 · 20MB 이하)</span></label>
                  {pendingFiles.length > 0 && (
                    <ul className="lb-attach-list">
                      {pendingFiles.map((f, i) => (
                        <li key={i} className="lb-attach-item lb-attach-new">
                          <span className="lb-attach-icon">＋</span>
                          <span className="lb-attach-name" title={f.name}>{f.name}</span>
                          <span className="lb-attach-size">{formatFileSize(f.size)}</span>
                          <button type="button" className="lb-attach-remove" onClick={() => removePendingFile(i, false)}>제거</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <input
                    type="file"
                    multiple
                    onChange={(e) => handlePendingFilesChange(e, false)}
                    className="lb-file-input"
                  />
                </div>
              )}
              {selectedBoard?.isAnonymous && (
                <p className="lb-anon-note"><Lock className="lb-ico" aria-hidden="true" /> 이 게시판은 익명 게시판입니다. 작성자가 표시되지 않습니다.</p>
              )}
              {shortPostWarning && isPostTooShort(newPost.title, newPost.content) && (
                <p className="lb-short-warn" role="alert">{SHORT_POST_MESSAGE}</p>
              )}
              <button type="submit" className="lb-submit" disabled={isSubmitting || isUploadingAttachment}>
                {isSubmitting ? (isUploadingAttachment ? "파일 업로드 중..." : "등록 중...") : "게시하기"}
              </button>
            </form>
          </div>
        )}

        {/* Hidden Board Management */}
        {showHiddenBoardsView && currentUserIsAdmin && (
          <div className="lb-hidden-manage">
            <h2>숨김 게시판 관리</h2>

            {/* All boards for selection */}
            <div className="lb-hidden-tabs">
              {boards.map((board) => (
                <button
                  key={board.id}
                  className={`lb-tab ${selectedBoard?.id === board.id ? "active" : ""} ${board.isHidden ? "lb-tab-hidden" : ""}`}
                  onClick={() => handleBoardSelect(board.id, true)}
                >
                  {board.isHidden ? <Lock className="lb-ico" aria-label="숨김" /> : <FolderOpen className="lb-ico" aria-label="공개" />} {board.name}
                </button>
              ))}
            </div>

            {/* If a board is selected in hidden view, show write/view */}
            {selectedBoard && (
              <div className="lb-hidden-actions">
                <button className="lb-write-btn" onClick={() => { setIsWriting(true); setShowHiddenBoardsView(false); }}>
                  '{selectedBoard.name}' 글쓰기
                </button>
                <button className="lb-view-btn-sm" onClick={() => { setShowHiddenBoardsView(false); setSelectedPost(null); setIsWriting(false); }}>
                  '{selectedBoard.name}' 글보기
                </button>
              </div>
            )}

            {/* Board management list */}
            <h3>숨김/복구/삭제</h3>
            <div className="lb-manage-list">
              {boards.sort((a, b) => a.name.localeCompare(b.name)).map((board) => (
                <div key={board.id} className={`lb-manage-item ${board.isHidden ? "hidden" : "visible"}`}>
                  <span className="lb-manage-name">
                    {board.name} ({board.isHidden ? "숨김" : "공개"}{board.isAnonymous ? ", 익명" : ""})
                  </span>
                  <div className="lb-manage-btns">
                    <button
                      className={board.isAnonymous ? "lb-btn-restore" : "lb-btn-hide"}
                      onClick={() => handleToggleAnonymous(board.id)}
                      title={board.isAnonymous ? "익명 해제" : "익명 설정"}
                    >
                      {board.isAnonymous ? "익명 해제" : "익명"}
                    </button>
                    {board.isHidden ? (
                      <button className="lb-btn-restore" onClick={() => handleRestoreBoard(board.id)}>공개로</button>
                    ) : (
                      <button className="lb-btn-hide" onClick={() => handleHideBoard(board.id)}>숨기기</button>
                    )}
                    <button className="lb-btn-delete" onClick={() => handleDeleteBoard(board.id)}>삭제</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Admin Side Panel */}
      {currentUserIsAdmin && showAdminPanel && (
        <div className="lb-admin-panel">
          <button className="lb-admin-close" onClick={() => setShowAdminPanel(false)}>×</button>
          <h2>관리자 기능</h2>

          <div className="lb-admin-section">
            <h3>게시판 추가</h3>
            <form onSubmit={handleAddBoard} className="lb-admin-form">
              <input
                type="text"
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                placeholder="새 게시판 이름"
                required
              />
              <label style={{display:'flex',alignItems:'center',gap:'6px',fontSize:'0.85em',cursor:'pointer'}}>
                <input type="checkbox" checked={newBoardAnonymous} onChange={(e) => setNewBoardAnonymous(e.target.checked)} />
                익명 게시판
              </label>
              <p className="lb-board-guide">{NEW_BOARD_GUIDE}</p>
              <button type="submit">추가</button>
            </form>
          </div>

          <div className="lb-admin-section">
            <h3>게시판 이름 변경</h3>
            <ul className="lb-admin-board-list">
              {[...boards].sort((a, b) => a.name.localeCompare(b.name)).map((board) => (
                <li key={board.id} className={board.isHidden ? "hidden" : ""}>
                  {editingBoardId === board.id ? (
                    <form onSubmit={handleSaveEditBoard} className="lb-edit-form">
                      <input type="text" value={editingBoardName} onChange={(e) => setEditingBoardName(e.target.value)} autoFocus />
                      <button type="submit" aria-label="이름 저장" title="이름 저장"><Save className="lb-ico" aria-hidden="true" /></button>
                      <button type="button" onClick={handleCancelEditBoard} aria-label="바꾸지 않기" title="바꾸지 않기"><Undo2 className="lb-ico" aria-hidden="true" /></button>
                    </form>
                  ) : (
                    <div className="lb-board-row">
                      <span>{board.name} {board.isHidden ? "(숨김)" : ""}</span>
                      <button onClick={() => handleStartEditBoard(board)} aria-label={`«${board.name}» 이름 바꾸기`} title="이름 바꾸기"><Pencil className="lb-ico" aria-hidden="true" /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="lb-admin-section">
            <h3>통계</h3>
            <ul className="lb-stats-list">
              <li>공개 게시판: {visibleBoards.length}개</li>
              <li>숨김 게시판: {hiddenBoards.length}개</li>
              <li>선택된 게시판 게시글: {selectedBoardPosts?.length || 0}개</li>
              <li>선택된 게시판 총 쿠폰: {(selectedBoardPosts || []).reduce((s, p) => s + (p.coupons || 0), 0)}개</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default LearningBoard;
