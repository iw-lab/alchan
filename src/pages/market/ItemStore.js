// src/ItemStore.js
import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { collection, getDocs, query, limit } from "firebase/firestore";
import { Settings, ShoppingCart } from "lucide-react";
import { db } from "../../firebase";
import { useAuth } from "../../contexts/AuthContext";
import { useItems } from "../../contexts/ItemContext"; // ItemContext가 classCode를 사용하도록 수정되어야 함
import pageCss from "./ItemStore.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import pageCss2 from "../admin/AdminPanel.css?inline";
import LoginWarning from "../../components/LoginWarning";
import AdminItemPage from "../admin/AdminItemPage"; // AdminPanel 대신 AdminItemPage를 import 합니다.
import { logger } from "../../utils/logger";
import { useBackClose } from "../../hooks/useBackClose";
import { formatKoreanCurrency, formatShopPrice } from "../../utils/numberFormatter";
import {
  storeButtonState,
  noneAffordable,
  PICK_JOB_PATH,
  STORE_TEXT,
} from "../../utils/storeButtonText";
import { useStoreJobState } from "./useStoreJobState";
import {
  isNetAssetsNegative,
  NEGATIVE_ASSETS_MESSAGE,
} from "../../utils/netAssets";

const StockBadge = ({ stock, autoRestock }) => {
  if (stock === undefined || stock === null) return null;
  let badgeClass = "";
  if (stock <= 0) {
    badgeClass = autoRestock ? "stock-medium" : "stock-low";
  } else if (stock <= 3) {
    badgeClass = "stock-low";
  } else if (stock <= 5) {
    badgeClass = "stock-medium";
  } else {
    badgeClass = "stock-high";
  }
  const label =
    stock <= 0
      ? autoRestock
        ? "자동충전"
        : "품절"
      : `재고(${stock}개)`;
  return <span className={`stock-badge ${badgeClass}`}>{label}</span>;
};

const ItemStore = () => {
  usePageCss(pageCss);
  usePageCss(pageCss2);
  const { user, userDoc, isAdmin } = useAuth() || {
    user: null,
    userDoc: null,
    isAdmin: () => false,
  };

  const {
    items,
    purchaseItem,
    deleteItem,
    updateItem,
    addItem,
    adminPriceIncreasePercentage,
  } = useItems() || {
    items: [],
    purchaseItem: null,
    updateItem: null,
    deleteItem: null,
    addItem: null,
    setAdminPriceIncrease: null,
    adminPriceIncreasePercentage: 10,
  };

  const [shopItems, setShopItems] = useState([]);
  const [notification, setNotification] = useState(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [purchaseQuantities, setPurchaseQuantities] = useState({});
  // 🔥 중복 결제 방지 — 진행 중인 아이템 id 추적
  const [purchasingIds, setPurchasingIds] = useState(new Set());
  const [loanBalance, setLoanBalance] = useState(0);
  // 카드마다 붙은 수정·삭제는 위쪽 «관리»를 켠 때만(spec 1-6). 들어올 때 늘 꺼짐 — 저장하지 않는다.
  const [manageMode, setManageMode] = useState(false);
  // 물건 이름을 누르면 설명 전체·모자란 금액을 펼친다(카드에는 모자란 금액을 크게 적지 않는다)
  const [openItemId, setOpenItemId] = useState(null);
  const navigate = useNavigate();

  const isCurrentUserAdmin = isAdmin();
  const currentUserClassCode = userDoc?.classCode; // 현재 사용자의 classCode
  const { hasJob, pendingJob } = useStoreJobState(
    user?.uid,
    userDoc,
    isCurrentUserAdmin,
  );

  // 사용자의 미상환 대출 합계 로드
  const loadLoanBalance = useCallback(async () => {
    if (!user?.uid) {
      setLoanBalance(0);
      return;
    }
    try {
      const productsRef = query(
        collection(db, "users", user.uid, "products"),
        limit(50),
      );
      const snap = await getDocs(productsRef);
      let total = 0;
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.type === "loan") {
          total += Number(data.remainingPrincipal) || Number(data.balance) || 0;
        }
      });
      setLoanBalance(total);
    } catch (error) {
      logger.error("[ItemStore] 대출 잔액 로드 실패:", error);
      setLoanBalance(0);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadLoanBalance();
  }, [loadLoanBalance]);

  // 사용 가능 현금 = 보유 현금 - 미상환 대출금
  const rawCash = userDoc?.cash !== undefined ? userDoc.cash : user?.cash;
  const spendableCash = Math.max(0, (Number(rawCash) || 0) - loanBalance);

  useEffect(() => {
    if (items && Array.isArray(items)) {
      const itemsWithDefaults = items.map((item) => ({
        ...item,
        initialStock: item.initialStock ?? item.stock ?? 10,
      }));
      const availableItems = itemsWithDefaults.filter(
        (item) => item?.available !== false,
      );
      setShopItems(availableItems);

      const initialQuantities = {};
      availableItems.forEach((item) => {
        initialQuantities[item.id] = 1;
      });
      setPurchaseQuantities(initialQuantities);
    } else {
      setShopItems([]);
    }
  }, [items]);

  useEffect(() => {
  }, [adminPriceIncreasePercentage]);


  const showNotification = (type, message) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 3000);
  };

  const handleEditItem = (item) => {
    setEditingItem({ ...item });
    setShowAdminPanel(true);
  };

  const handleDeleteConfirm = (item) => {
    setItemToDelete(item);
    setShowDeleteConfirm(true);
  };

  const handleDeleteItem = async () => {
    if (!deleteItem || !itemToDelete || !currentUserClassCode) {
      showNotification("error", "삭제 기능 오류 또는 학급 코드 없음");
      return;
    }
    try {
      await deleteItem(itemToDelete.id); // classCode는 서버에서 처리하므로 ID만 전달
      showNotification("success", `${itemToDelete.name} 삭제 완료`);
    } catch (error) {
      logger.error("아이템 삭제 중 오류:", error);
      showNotification("error", "아이템 삭제 중 오류가 발생했습니다.");
    } finally {
      setShowDeleteConfirm(false);
      setItemToDelete(null);
    }
  };


  const handleQuantityChange = (itemId, value) => {
    const item = shopItems.find((item) => item.id === itemId);
    if (!item) return;
    let quantity = parseInt(value, 10);
    if (isNaN(quantity) || quantity < 1) quantity = 1;
    const maxStock = item.stock <= 0 && item.initialStock > 0 ? item.initialStock : item.stock;
    if (quantity > maxStock) quantity = maxStock;
    setPurchaseQuantities((prev) => ({ ...prev, [itemId]: quantity }));
  };

  const handlePurchase = async (item) => {
    // 🚨 중복 결제 방지 — 같은 아이템 이미 처리 중이면 무시
    if (purchasingIds.has(item.id)) {
      logger.warn("[ItemStore] 중복 클릭 차단:", item.id);
      return;
    }
    setPurchasingIds((prev) => new Set([...prev, item.id]));

    const canAutoRestock = item.initialStock > 0;
    if (!item || (item.stock <= 0 && !canAutoRestock)) {
      setPurchasingIds((prev) => { const n = new Set(prev); n.delete(item.id); return n; });
      return showNotification("error", "재고 없음");
    }
    if (!user || !currentUserClassCode) {
      setPurchasingIds((prev) => { const n = new Set(prev); n.delete(item.id); return n; });
      return showNotification("error", "로그인 또는 학급 정보 필요");
    }

    const releaseLock = () => {
      setPurchasingIds((prev) => { const n = new Set(prev); n.delete(item.id); return n; });
    };

    const quantity = purchaseQuantities[item.id] || 1;
    if (rawCash === undefined) {
      releaseLock();
      return showNotification("error", "잔액 정보 오류");
    }

    if (await isNetAssetsNegative(userDoc)) {
      releaseLock();
      return showNotification("error", NEGATIVE_ASSETS_MESSAGE);
    }

    const totalPrice = item.price * quantity;

    // 대출금은 상점에서 사용 불가 — 미상환 대출 제외한 사용 가능 금액으로 체크
    if (spendableCash < totalPrice) {
      releaseLock();
      if (loanBalance > 0 && rawCash >= totalPrice) {
        return showNotification(
          "error",
          `${STORE_TEXT.loan}. 갚지 않은 돈 ${formatKoreanCurrency(loanBalance)}을 먼저 갚아 주세요.`,
        );
      }
      return showNotification(
        "error",
        `${STORE_TEXT.saving}이에요. ${formatKoreanCurrency(totalPrice - spendableCash)} 더 모으면 살 수 있어요.`,
      );
    }

    if (!purchaseItem) {
      releaseLock();
      return showNotification("error", "구매 기능 오류");
    }

    // 🔥 낙관적 업데이트: 즉시 성공 표시 + 재고 로컬 차감
    showNotification("success", `${item.name} ${quantity}개 구매 완료!`);
    setShopItems((prev) =>
      prev.map((shopItem) =>
        shopItem.id === item.id
          ? { ...shopItem, stock: Math.max(0, shopItem.stock - quantity) }
          : shopItem,
      ),
    );
    setPurchaseQuantities((prev) => ({ ...prev, [item.id]: 1 }));

    // 🔥 백그라운드에서 서버 확인 (purchaseItem 내부에서 이미 cash/userItems 낙관적 처리)
    try {
      const purchaseResult = await purchaseItem(item.id, quantity);

      if (!purchaseResult.success) {
        // 서버 실패 시: 재고 복원 + 에러 알림
        setShopItems((prev) =>
          prev.map((shopItem) =>
            shopItem.id === item.id
              ? { ...shopItem, stock: item.stock }
              : shopItem,
          ),
        );
        showNotification(
          "error",
          purchaseResult.message || "구매에 실패했습니다. 다시 시도해 주세요.",
        );
      }
    } catch (error) {
      // 서버 에러 시: 재고 복원 + 에러 알림
      logger.error("구매 처리 중 오류:", error);
      setShopItems((prev) =>
        prev.map((shopItem) =>
          shopItem.id === item.id
            ? { ...shopItem, stock: item.stock }
            : shopItem,
        ),
      );
      showNotification(
        "error",
        error.message || "구매 중 문제가 발생했습니다.",
      );
    } finally {
      releaseLock();
    }
  };

  const handleAddItemViaAdminPanel = async (newItemData) => {
    if (!addItem || !currentUserClassCode) {
      showNotification(
        "error",
        "아이템 추가 기능 사용 불가 또는 학급 코드 없음",
      );
      return false;
    }
    try {
      // addItem 함수는 newItemData 객체 하나만 받도록 ItemContext에서 처리
      const result = await addItem(newItemData);
      if (result.success) {
        showNotification("success", `${newItemData.name} 추가 완료`);
        return true;
      }
      showNotification("error", result.message || "아이템 추가 실패");
      return false;
    } catch (error) {
      logger.error("아이템 추가 중 오류:", error);
      showNotification("error", "아이템 추가 중 오류가 발생했습니다.");
      return false;
    }
  };

  const handleUpdateItemViaAdminPanel = async (updatedItemData) => {
    if (!updateItem || !currentUserClassCode) {
      showNotification(
        "error",
        "아이템 업데이트 기능 사용 불가 또는 학급 코드 없음",
      );
      return false;
    }
    try {
      // [수정] 객체에서 ID와 나머지 업데이트 내용을 분리
      const { id: itemId, ...updatesToApply } = updatedItemData;

      if (!itemId) {
        showNotification("error", "업데이트할 아이템의 ID가 없습니다.");
        return false;
      }

      // [수정] updateItem 함수에 (itemId, updatesToApply) 두 개의 인자로 전달
      const result = await updateItem(itemId, updatesToApply);

      if (result.success) {
        showNotification("success", `${updatedItemData.name} 업데이트 완료`);
        return true;
      }
      showNotification("error", result.message || "아이템 업데이트 실패");
      return false;
    } catch (error) {
      logger.error("아이템 업데이트 중 오류:", error);
      showNotification("error", "아이템 업데이트 중 오류가 발생했습니다.");
      return false;
    }
  };

  const isSoldOut = (item) => item.stock <= 0 && !(item.initialStock > 0);

  const getButtonState = (item, quantity = purchaseQuantities[item.id] || 1) =>
    storeButtonState({
      price: (Number(item.price) || 0) * quantity,
      soldOut: isSoldOut(item),
      cash: user ? rawCash : undefined,
      loanBalance,
      isTeacher: isCurrentUserAdmin,
      hasJob,
      pendingJob,
      lastNetSalary: userDoc?.lastNetSalary,
    });

  const handleStoreButton = (item, buttonState) => {
    if (buttonState.action === "pickJob") {
      navigate(PICK_JOB_PATH);
      return;
    }
    if (buttonState.action === "buy") handlePurchase(item);
  };

  // 맨 위 한 줄 — 한 개씩 사도 살 수 있는 물건이 하나도 없을 때(학생만)
  const showPaydayHint =
    !!user &&
    !isCurrentUserAdmin &&
    noneAffordable(shopItems.map((item) => getButtonState(item, 1)));

  const canOpenAdminPanel = isCurrentUserAdmin && currentUserClassCode;

  // 뒤로가기 = 관리자 패널(AdminItemPage 전체화면) 닫기(기존 onClose와 동일)
  useBackClose(showAdminPanel && canOpenAdminPanel, () => {
    setShowAdminPanel(false);
    setEditingItem(null);
  });

  return (
    <div
      className={`page-container ${
        showAdminPanel && canOpenAdminPanel ? "admin-mode" : ""
      }`}
    >
      <div className="page-header-container">
        <h2 className="page-title">
          {showAdminPanel && canOpenAdminPanel
            ? "관리자 페이지"
            : "아이템 상점"}
        </h2>
        {isCurrentUserAdmin && !showAdminPanel && currentUserClassCode && (
          <button
            type="button"
            onClick={() => setManageMode((on) => !on)}
            className="admin-icon-button"
            aria-pressed={manageMode}
            data-testid="store-manage-toggle"
            title={manageMode ? "수정·삭제 단추 숨기기" : "수정·삭제 단추 보이기"}
            style={manageMode ? undefined : { background: "#ffffff", color: "#4338ca", border: "1px solid #c7d2fe" }}
          >
            관리
          </button>
        )}
        {isCurrentUserAdmin && (
          <button
            onClick={() => {
              if (!currentUserClassCode) {
                showNotification(
                  "error",
                  "관리자의 학급 코드가 없어 관리자 패널을 열 수 없습니다.",
                );
                return;
              }
              setShowAdminPanel((prev) => !prev);
              if (showAdminPanel) setEditingItem(null);
            }}
            className="admin-icon-button"
            title={showAdminPanel ? "상점 보기" : "아이템 상점 설정"}
          >
            {showAdminPanel && canOpenAdminPanel ? (
              <>
                <ShoppingCart size={16} aria-hidden="true" /> 상점 보기
              </>
            ) : (
              <>
                <Settings size={16} aria-hidden="true" /> 아이템 상점 설정
              </>
            )}
          </button>
        )}
      </div>

      {notification && (
        <div
          className={`notification ${
            notification.type === "success"
              ? "bg-green-100 text-green-800"
              : notification.type === "error"
                ? "bg-red-100 text-red-800"
                : "bg-blue-100 text-blue-800"
          }`}
        >
          {notification.message}
        </div>
      )}

      {showDeleteConfirm && canOpenAdminPanel && (
        <div className="delete-confirm-modal">
          <div className="delete-confirm-content">
            <h3>아이템 삭제 확인</h3>
            <p>
              <strong>{itemToDelete?.name}</strong> 아이템을 정말
              삭제하시겠습니까? <br />이 작업은 되돌릴 수 없습니다.
            </p>
            <div className="delete-confirm-buttons">
              <button
                onClick={handleDeleteItem}
                className="delete-confirm-button"
              >
                삭제
              </button>
              <button
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setItemToDelete(null);
                }}
                className="delete-cancel-button"
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      {showAdminPanel && canOpenAdminPanel ? (
        <div className="admin-panel-full-container">
          <AdminItemPage
            classCode={currentUserClassCode}
            editingItemFromStore={editingItem}
            onAddItem={handleAddItemViaAdminPanel}
            onUpdateItem={handleUpdateItemViaAdminPanel}
            onClose={() => {
              setShowAdminPanel(false);
              setEditingItem(null);
            }}
          />
        </div>
      ) : (
        <>
          {!user && <LoginWarning />}
          {user &&
            (!currentUserClassCode ? (
              <div
                className="empty-message"
                style={{ padding: "20px", textAlign: "center", color: "red" }}
              >
                학급 코드 정보가 없어 상점 기능을 이용할 수 없습니다. 관리자에게
                문의하세요.
              </div>
            ) : shopItems.length > 0 ? (
              <div className="shop-content">
                {showPaydayHint && (
                  <p
                    className="tone-tint tone-amber rounded-xl px-4 py-2 mb-3 text-sm"
                    style={{ color: "var(--tone)" }}
                    data-testid="store-payday-hint"
                  >
                    {STORE_TEXT.paydayHint}
                  </p>
                )}
                <div className="content-card-section">
                  <div className="items-grid">
                    {shopItems.map((item) => {
                      const buttonState = getButtonState(item);
                      const isBuyLook =
                        buttonState.action === "buy" ||
                        buttonState.kind === "soldOut" ||
                        buttonState.kind === "unknown";
                      const isOpen = openItemId === item.id;
                      const hasDescription = !!(item.description && item.description.trim());
                      return (
                      <div
                        key={item.id}
                        className="store-item-card shop-item-card compact-card"
                      >
                        <div className="item-content">
                          <div className="item-header-compact">
                            <h3 className="item-name-compact">
                              <button
                                type="button"
                                className="shop-more-toggle"
                                aria-expanded={isOpen}
                                onClick={() => setOpenItemId(isOpen ? null : item.id)}
                                style={{
                                  background: "none",
                                  border: "none",
                                  padding: 0,
                                  margin: 0,
                                  minHeight: 0,
                                  minWidth: 0,
                                  color: "inherit",
                                  font: "inherit",
                                  textAlign: "left",
                                  cursor: "pointer",
                                }}
                              >
                                {item.name}
                              </button>
                            </h3>
                            <StockBadge stock={item.stock} autoRestock={item.initialStock > 0} />
                          </div>
                          {isOpen ? (
                            <div className="shop-more-box" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                              {hasDescription && (
                                <p style={{ margin: 0, fontSize: "0.85rem", color: "#334155", lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
                                  {item.description}
                                </p>
                              )}
                              {buttonState.shortfall > 0 && (
                                <p style={{ margin: 0, fontSize: "0.75rem", color: "#92400e" }}>
                                  {formatKoreanCurrency(buttonState.shortfall)} 더 있으면 살 수 있어요
                                </p>
                              )}
                            </div>
                          ) : (
                            hasDescription && (
                              <p className="item-description-compact">
                                {item.description}
                              </p>
                            )
                          )}
                          <div
                            className="item-actions-primary"
                            style={{
                              display: "flex",
                              flexDirection: "row",
                              flexWrap: "wrap",
                              alignItems: "center",
                              gap: "10px",
                              marginTop: "auto",
                              paddingTop: "4px",
                              borderTop: "none",
                            }}
                          >
                            <span
                              className="item-price"
                              style={{
                                flex: "1 1 auto",
                                fontSize: "0.95rem",
                                fontWeight: 800,
                                color: "#1e293b",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                minWidth: 0,
                                display: "block",
                                margin: 0,
                                padding: 0,
                              }}
                            >
                              {formatShopPrice(item.price)}
                            </span>
                            <div
                              className="quantity-and-buy-container"
                              style={{
                                display: "flex",
                                gap: "6px",
                                flex: "0 0 auto",
                                alignItems: "center",
                                width: "auto",
                              }}
                            >
                              <input
                                type="number"
                                min="1"
                                aria-label={`${item.name} 살 개수`}
                                max={item.stock <= 0 && item.initialStock > 0 ? item.initialStock : item.stock}
                                value={purchaseQuantities[item.id] || 1}
                                onChange={(e) =>
                                  handleQuantityChange(item.id, e.target.value)
                                }
                                className="quantity-input"
                                disabled={isSoldOut(item)}
                              />
                              <button
                                type="button"
                                onClick={() => handleStoreButton(item, buttonState)}
                                className={
                                  isBuyLook
                                    ? "buy-item-button"
                                    : "shop-wait-button tone-tint tone-amber"
                                }
                                data-kind={buttonState.kind}
                                style={
                                  isBuyLook
                                    ? undefined
                                    : {
                                        color: "var(--tone)",
                                        borderRadius: "8px",
                                        padding: "8px 12px",
                                        fontSize: "0.85rem",
                                        whiteSpace: "nowrap",
                                        cursor: buttonState.enabled ? "pointer" : "default",
                                      }
                                }
                                disabled={
                                  !user ||
                                  purchasingIds.has(item.id) ||
                                  !buttonState.enabled
                                }
                              >
                                {purchasingIds.has(item.id) ? "처리 중..." : buttonState.text}
                              </button>
                            </div>
                          </div>
                          {isCurrentUserAdmin && currentUserClassCode && manageMode && (
                            <div className="item-actions-admin">
                              <button
                                onClick={() => handleEditItem(item)}
                                className="edit-item-button"
                                title="아이템 수정"
                              >
                                수정
                                <span className="admin-button-icon">✏️</span>
                              </button>
                              <button
                                onClick={() => handleDeleteConfirm(item)}
                                className="delete-item-button"
                                title="아이템 삭제"
                              >
                                삭제
                                <span className="admin-button-icon">🗑️</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div
                className="empty-message"
                style={{ padding: "20px", textAlign: "center" }}
              >
                <p>판매 중인 아이템이 없습니다.</p>
                {isCurrentUserAdmin && currentUserClassCode && (
                  <p>관리자 기능을 통해 아이템을 추가할 수 있습니다.</p>
                )}
              </div>
            ))}
        </>
      )}
    </div>
  );
};

export default ItemStore;
