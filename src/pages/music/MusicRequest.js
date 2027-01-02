import React, { useState } from "react";
import { db } from "../../firebase";
import {
  collection,
  addDoc,
  query,
  where,
  getDocs,
  doc,
  getDoc,
  deleteDoc,
} from "firebase/firestore";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { usePolling } from "../../hooks/usePolling";
import pageCss from "../../MusicRequest.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { logger } from "../../utils/logger";
import { toast } from "../../utils/toast";
import { confirmDialog } from "../../utils/confirmDialog";
import { useAuth } from "../../contexts/AuthContext";
import { getCurrencyUnit } from "../../utils/numberFormatter";
import { splitRooms, toMillis, withLastRequests } from "./roomAge";
import { fetchLastSongRequests } from "../../firebase/db/lastActivity";
import { PageHeader } from "../../components/PageWrapper";
import { Trash2 } from "lucide-react";

const MusicRequest = ({ user }) => {
  usePageCss(pageCss);
  const [roomName, setRoomName] = useState("");
  const [pricePerSong, setPricePerSong] = useState(0);
  const [createdRoom, setCreatedRoom] = useState(null); // 새로 생성된 방 정보
  const [error, setError] = useState("");
  // 관리자 여부·학급 코드는 이미 로그인 컨텍스트에 있다 — 종전엔 이 화면이 users 문서를 따로 한 번 더 읽고
  //   30분마다 다시 읽었다(방문마다 읽기 1회 낭비).
  const { userDoc, isAdmin: isAdminFn, loading: adminLoading } = useAuth();
  const isAdmin = !!(isAdminFn && isAdminFn());
  const classCode = userDoc?.classCode || null; // 본인 학급 코드
  // 본인 학급의 방 목록만 폴링으로 가져옵니다 (학급 격리)
  const {
    data: myRooms,
    refetch,
  } = usePolling(
    async () => {
      if (!user || !classCode) return [];
      const q = query(
        collection(db, "musicRooms"),
        where("classCode", "==", classCode),
      );
      const snap = await getDocs(q);
      return withLastRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })), fetchLastSongRequests);
    },
    {
      interval: 10 * 60 * 1000,
      enabled: !!user && !!classCode,
      deps: [user, classCode],
      // 🔥 [읽기 절감 1단계] 방 목록 재방문 중복 차단. 새 방 개설 가시성 위해 TTL 2분.
      cacheKey: classCode ? `musicRooms:${classCode}` : null,
      cacheTTL: 2 * 60 * 1000,
    },
  );

  // 방이 삭제되었을 경우를 대비하여, 현재 보고 있는 createdRoom이 실제로 존재하는지 확인합니다.
  usePolling(
    async () => {
      if (!createdRoom) return null;
      const docSnap = await getDoc(doc(db, "musicRooms", createdRoom.id));
      if (!docSnap.exists()) {
        setCreatedRoom(null); // 방이 삭제되었다면 상태를 초기화합니다.
      }
      return docSnap.exists();
    },
    { interval: 10 * 60 * 1000, enabled: !!createdRoom, deps: [createdRoom] }, // 🔥 [비용 최적화] 5분 → 10분
  );

  const createRoom = async () => {
    if (!isAdmin) {
      setError("관리자만 방을 만들 수 있습니다.");
      return;
    }
    if (!roomName.trim()) {
      setError("방 이름을 입력해주세요.");
      return;
    }
    if (!classCode) {
      setError("학급 정보가 확인되지 않습니다. 잠시 후 다시 시도해주세요.");
      return;
    }
    setError("");
    try {
      const q = query(
        collection(db, "musicRooms"),
        where("name", "==", roomName.trim()),
        where("classCode", "==", classCode),
        where("teacherId", "==", user.uid),
      );
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        setError("이미 같은 이름의 방이 존재합니다.");
        return;
      }

      const docRef = await addDoc(collection(db, "musicRooms"), {
        name: roomName,
        teacherId: user.uid,
        classCode, // 학급 격리용
        pricePerSong: pricePerSong || 0,
        createdAt: new Date(),
      });
      refetch(); // 방 목록 즉시 갱신
      // 새로 생성된 방의 정보를 상태에 저장합니다.
      setCreatedRoom({ id: docRef.id, name: roomName, pricePerSong });
      setRoomName(""); // 입력 필드 초기화
      setPricePerSong(0);
    } catch (e) {
      logger.error("Error adding document: ", e);
      setError("방을 만드는 중 오류가 발생했습니다.");
    }
  };

  const getRoomUrl = (roomId) => {
    return `${window.location.origin}/student-request/${roomId}`;
  };

  const deleteRoom = async (roomId, roomName) => {
    if (!isAdmin) {
      toast.error("관리자만 방을 삭제할 수 있습니다.");
      return;
    }

    if (
      !(await confirmDialog(
        `"${roomName}" 방을 정말 삭제하시겠습니까?\n모든 재생목록이 함께 삭제됩니다.`, { danger: true, confirmText: "삭제하기" }))
    ) {
      return;
    }

    try {
      // 재생목록 서브컬렉션 삭제
      const playlistQuery = query(
        collection(db, "musicRooms", roomId, "playlist"),
      );
      const playlistSnapshot = await getDocs(playlistQuery);
      const deletePromises = playlistSnapshot.docs.map((docSnapshot) =>
        deleteDoc(docSnapshot.ref),
      );
      await Promise.all(deletePromises);

      // 방 삭제
      await deleteDoc(doc(db, "musicRooms", roomId));

      // 방 목록 새로고침
      refetch();

      // 현재 생성된 방이 삭제된 방이면 초기화
      if (createdRoom && createdRoom.id === roomId) {
        setCreatedRoom(null);
      }

      toast.success("방이 삭제되었습니다.");
    } catch (error) {
      logger.error("Error deleting room: ", error);
      toast.error("방을 삭제하는 중 오류가 발생했습니다.");
    }
  };

  const renderRoom = (room) => (
    <li key={room.id} className="my-room-item">
      <Link
        to={
          isAdmin
            ? `/music-room/${room.id}`
            : `/student-request/${room.id}`
        }
      >
        <span>{room.name}</span>
        {room.pricePerSong > 0 && (
          <small
            style={{
              background: "rgba(99,102,241,0.2)",
              color: "#3730a3",
              whiteSpace: "nowrap",
              padding: "2px 8px",
              borderRadius: "6px",
              marginLeft: "8px",
            }}
          >
            {room.pricePerSong.toLocaleString()}{getCurrencyUnit()}/곡
          </small>
        )}
        {toMillis(room.createdAt) > 0 && (
          <small>
            {new Date(toMillis(room.createdAt)).toLocaleDateString("ko-KR")}에 만듦
          </small>
        )}
      </Link>
      {isAdmin && (
        <button
          className="delete-room-btn-small"
          onClick={(e) => {
            e.preventDefault();
            deleteRoom(room.id, room.name);
          }}
          title="방 삭제"
          aria-label={`«${room.name}» 방 삭제`}
        >
          <Trash2 size={18} aria-hidden="true" />
        </button>
      )}
    </li>
  );

  if (!user) {
    return <div>로그인이 필요합니다.</div>;
  }

  if (adminLoading) {
    return <div>권한 확인 중...</div>;
  }

  return (
    <div className="music-request-container">
      {/* 제목 줄 한 벌(2-2) — 이름·아이콘·색은 옆 메뉴(musicRequest). 들어간 방(MusicRoom)은 몰입 화면이라 그대로 */}
      <PageHeader menuId="musicRequest" />

      {/* 관리자만 방 만들기 섹션 표시 */}
      {isAdmin && (
        <>
          <div className="create-room-section">
            <h3>새로운 방 만들기</h3>
            <input
              type="text"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="방 이름을 입력하세요"
              className="room-name-input"
            />
            <input
              type="number"
              value={pricePerSong || ""}
              onChange={(e) => setPricePerSong(Number(e.target.value) || 0)}
              placeholder="1곡당 가격 (0=무료)"
              className="room-name-input"
              min="0"
              style={{ maxWidth: "160px" }}
            />
            <button onClick={createRoom} className="create-room-btn">
              방 만들기
            </button>
            {error && <p className="error-message">{error}</p>}
          </div>

          {/* 새로 생성된 방 정보 표시 */}
          {createdRoom && (
            <div className="room-created-section">
              <h3>"{createdRoom.name}" 방이 생성되었습니다!</h3>
              <p>학생들에게 아래 QR코드를 보여주거나 링크를 공유해주세요.</p>
              <div className="qr-code-container">
                <QRCodeSVG value={getRoomUrl(createdRoom.id)} size={256} />
              </div>
              <p className="room-link">{getRoomUrl(createdRoom.id)}</p>
              <Link
                to={`/music-room/${createdRoom.id}`}
                className="enter-room-link"
              >
                음악 재생 목록 보기
              </Link>
            </div>
          )}
        </>
      )}

      {/* 방 목록 */}
      <div className="my-rooms-section">
        <h3>
          {isAdmin ? "모든 음악 신청방 목록" : "음악 신청 가능한 방 목록"}
        </h3>
        {myRooms && myRooms.length > 0 ? (
          (() => {
            // 14일 넘고 새 신청 없는 방은 «지난 방»으로 접는다(지우지 않음, 누르면 지금처럼 들어감). roomAge.js 참고.
            const { current, past } = splitRooms(myRooms);
            return (
              <>
                {current.length > 0 ? (
                  <ul className="my-rooms-list">{current.map(renderRoom)}</ul>
                ) : (
                  <p>최근 14일 안에 만들거나 신청한 방이 없어요.</p>
                )}
                {past.length > 0 && (
                  <details className="past-rooms" data-testid="past-rooms">
                    <summary className="past-rooms-toggle">지난 방 ({past.length})</summary>
                    <ul className="my-rooms-list">{past.map(renderRoom)}</ul>
                  </details>
                )}
              </>
            );
          })()
        ) : (
          <p>
            {isAdmin
              ? "아직 생성한 방이 없습니다."
              : "현재 이용 가능한 방이 없습니다."}
          </p>
        )}
      </div>
    </div>
  );
};

export default MusicRequest;
