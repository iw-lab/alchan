// src/pages/market/PersonalShop.js
// 개인 상점 시스템 - 학생들이 자기만의 가게를 만들고 상품/서비스를 판매
// 10% 부가세 자동 적용

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import { Pencil, Trash2, ShoppingCart, Plus, Store, ShoppingBag, BarChart3 } from "lucide-react";
import { PageHeader } from "../../components/PageWrapper";
import { itemLook } from "../../utils/itemIcon";
import { db, functions, httpsCallable } from "../../firebase";
import { useAuth } from "../../contexts/AuthContext";
import { currentNickname } from "../../utils/displayName";
import { useCurrency } from "../../contexts/CurrencyContext";
import { useItems } from "../../contexts/ItemContext";
import { useBackClose } from "../../hooks/useBackClose";
import pageCss from "./PersonalShop.css?inline";
import { usePageCss } from "../../hooks/usePageCss";
import { logger } from "../../utils/logger";
import { formatKoreanCurrency, formatShopPrice } from "../../utils/numberFormatter";
import {
  isNetAssetsNegative,
  NEGATIVE_ASSETS_MESSAGE,
} from "../../utils/netAssets";
import { toast } from "../../utils/toast";
import { confirmDialog } from "../../utils/confirmDialog";
import {
  getCachedFirestoreData,
  setCachedFirestoreData,
} from "../../utils/firestoreHelpers";

// 부가세율 (10%)
const VAT_RATE = 0.1;

// 개인상점 상품 가격·재고 상한(2026-09-15).
// 서버는 결제 총액 100억 초과를 거부한다(purchasePersonalShopItem). 수량 상한 10개를 곱해도
// 그 벽에 닿지 않도록 단가 상한을 10억으로 둔다 — 상한이 없으면 "등록은 되는데 아무도 못 사는"
// 상품이 만들어진다.
const MAX_PRODUCT_PRICE = 1000000000;
const MAX_PRODUCT_STOCK = 10000;

// 서버(purchasePersonalShopItem)가 거부하는 결제 총액 상한. 클라에서 같은 벽을 먼저 알려준다.
const MAX_PURCHASE_TOTAL = 10000000000;

// 상점 목록 캐시 TTL. 짧게 둔다 — 친구가 새 상점을 열면 곧 보여야 하지만,
// 화면을 오갈 때마다 학급 인원만큼(20~25문서) 다시 읽을 이유는 없다.
// 내 상점 변경은 loadShops({ force: true }) 로 즉시 반영한다.
const SHOPS_CACHE_TTL = 5 * 60 * 1000;

// 업종 카테고리
const SHOP_CATEGORIES = [
  { value: "food", label: "음식/간식", icon: "🍔" },
  { value: "craft", label: "수공예/만들기", icon: "🎨" },
  { value: "digital", label: "디지털/IT", icon: "💻" },
  { value: "education", label: "교육/과외", icon: "📚" },
  { value: "entertainment", label: "엔터테인먼트", icon: "🎮" },
  { value: "service", label: "서비스/대행", icon: "🛠️" },
  { value: "other", label: "기타", icon: "📦" },
];

// 상품/서비스 타입
const PRODUCT_TYPES = [
  {
    value: "product",
    label: "상품",
    icon: "📦",
    description: "물건을 판매합니다",
  },
  {
    value: "service",
    label: "서비스",
    icon: "🛠️",
    description: "서비스를 제공합니다",
  },
];

// ==================== 상점 생성/수정 모달 ====================
const ShopModal = ({ isOpen, onClose, shop, onSave }) => {
  const [formData, setFormData] = useState({
    shopName: "",
    description: "",
    category: "other",
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (shop) {
      setFormData({
        shopName: shop.shopName || "",
        description: shop.description || "",
        category: shop.category || "other",
      });
    } else {
      setFormData({ shopName: "", description: "", category: "other" });
    }
  }, [shop, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.shopName.trim()) {
      toast.error("상점 이름을 입력해주세요!");
      return;
    }
    setLoading(true);
    try {
      await onSave(formData);
      onClose();
    } catch (error) {
      logger.error("상점 저장 오류:", error);
      toast.error("저장 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 뒤로가기 = 모달 닫기
  useBackClose(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{shop ? "상점 수정" : "새 상점 만들기"}</h3>
          <button className="close-button" onClick={onClose}>
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit} className="modal-content">
          <div className="form-group">
            <label>상점 이름 *</label>
            <input
              type="text"
              value={formData.shopName}
              onChange={(e) =>
                setFormData({ ...formData, shopName: e.target.value })
              }
              placeholder="예: 민수네 간식가게"
              maxLength={20}
            />
          </div>

          <div className="form-group">
            <label>업종</label>
            <select
              value={formData.category}
              onChange={(e) =>
                setFormData({ ...formData, category: e.target.value })
              }
            >
              {SHOP_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.icon} {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>상점 소개</label>
            <textarea
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="우리 가게를 소개해주세요!"
              rows={3}
              maxLength={100}
            />
          </div>

          <div className="modal-footer">
            <button
              type="button"
              onClick={onClose}
              className="modal-button cancel"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={loading}
              className="modal-button confirm"
            >
              {loading ? "저장 중..." : shop ? "수정하기" : "만들기"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==================== 상품/서비스 등록 모달 ====================
const ProductModal = ({ isOpen, onClose, product, shopId, onSave }) => {
  // 화폐 단위는 학급 설정값이다. **훅으로** 받아야 교사가 바꿨을 때 이 화면도 다시 그려진다
  //   (모듈 전역을 읽는 getCurrencyUnit() 은 값은 맞지만 리렌더를 일으키지 않는다).
  const { currencyUnit } = useCurrency();
  const [formData, setFormData] = useState({
    type: "product",
    name: "",
    description: "",
    price: "",
    stock: "",
  });
  const [loading, setLoading] = useState(false);

  // 부가세 계산
  const taxAmount = useMemo(() => {
    const price = parseInt(formData.price) || 0;
    return Math.round(price * VAT_RATE);
  }, [formData.price]);

  const totalPrice = useMemo(() => {
    const price = parseInt(formData.price) || 0;
    return price + taxAmount;
  }, [formData.price, taxAmount]);

  useEffect(() => {
    if (product) {
      setFormData({
        type: product.type || "product",
        name: product.name || "",
        description: product.description || "",
        price: product.price?.toString() || "",
        stock: product.stock >= 0 ? product.stock.toString() : "",
      });
    } else {
      setFormData({
        type: "product",
        name: "",
        description: "",
        price: "",
        stock: "",
      });
    }
  }, [product, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("상품/서비스 이름을 입력해주세요!");
      return;
    }
    // 🔒 가격 상한(2026-09-15): 상한이 없어서 학생이 지수 표기(1e148 등)나 자릿수 폭주를
    //    입력하면 parseInt 결과가 안전정수 범위를 넘어 Firestore에 double로 저장됐다.
    //    그런 상품은 등록은 되는데 구매 시 서버가 결제 총액 상한(100억)에서 무조건 거부한다
    //    (= 아무도 못 사는 유령 상품). 실측 3건: "꽝" 1e19, "기부" 1e148, "6767" 6.7e307.
    const priceNum = parseInt(formData.price, 10);
    if (!Number.isSafeInteger(priceNum) || priceNum <= 0) {
      toast.error("올바른 가격을 입력해주세요!");
      return;
    }
    if (priceNum > MAX_PRODUCT_PRICE) {
      toast.error(
        `가격은 ${formatKoreanCurrency(MAX_PRODUCT_PRICE)} 이하로 정해주세요!`,
      );
      return;
    }
    const stockNum = parseInt(formData.stock, 10);
    if (
      formData.type === "product" &&
      (!Number.isSafeInteger(stockNum) || stockNum <= 0)
    ) {
      toast.error("상품의 재고 수량을 입력해주세요!");
      return;
    }
    if (formData.type === "product" && stockNum > MAX_PRODUCT_STOCK) {
      toast.error(`재고는 ${MAX_PRODUCT_STOCK}개 이하로 입력해주세요!`);
      return;
    }

    setLoading(true);
    try {
      const productData = {
        type: formData.type,
        name: formData.name.trim(),
        description: formData.description.trim(),
        price: priceNum,
        taxAmount: taxAmount,
        totalPrice: totalPrice,
        stock: formData.type === "service" ? -1 : stockNum,
      };
      await onSave(productData);
      onClose();
    } catch (error) {
      logger.error("상품 저장 오류:", error);
      toast.error("저장 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 뒤로가기 = 모달 닫기
  useBackClose(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{product ? "상품/서비스 수정" : "새 상품/서비스 등록"}</h3>
          <button className="close-button" onClick={onClose}>
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit} className="modal-content">
          {/* 타입 선택 */}
          <div className="form-group">
            <label>종류 *</label>
            <div className="type-selector">
              {PRODUCT_TYPES.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  onClick={() => setFormData({ ...formData, type: type.value })}
                  className={`type-button ${formData.type === type.value ? "active" : ""}`}
                >
                  <span className="type-icon">{type.icon}</span>
                  <span className="type-label">{type.label}</span>
                  <span className="type-desc">{type.description}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 이름 */}
          <div className="form-group">
            <label>
              {formData.type === "product" ? "상품명" : "서비스명"} *
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              placeholder={
                formData.type === "product" ? "예: 수제 쿠키" : "예: 수학 과외"
              }
              maxLength={30}
            />
          </div>

          {/* 설명 */}
          <div className="form-group">
            <label>설명</label>
            <textarea
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="상품/서비스에 대해 설명해주세요"
              rows={2}
              maxLength={100}
            />
          </div>

          {/* 가격 */}
          <div className="form-group">
            <label>가격 (세전) *</label>
            <div className="input-with-suffix">
              <input
                type="number"
                value={formData.price}
                onChange={(e) =>
                  setFormData({ ...formData, price: e.target.value })
                }
                placeholder="0"
                min="1"
                max={MAX_PRODUCT_PRICE}
              />
              <span className="suffix">{currencyUnit}</span>
            </div>
          </div>

          {/* 부가세 안내 */}
          {formData.price && parseInt(formData.price) > 0 && (
            <div className="tax-info-box">
              <div className="tax-row">
                <span>상품 가격</span>
                <span>{formatKoreanCurrency(parseInt(formData.price))}</span>
              </div>
              <div className="tax-row highlight">
                <span>+ 부가세 (10%)</span>
                <span>+{formatKoreanCurrency(taxAmount)}</span>
              </div>
              <div className="tax-row total">
                <span>판매 가격</span>
                <span className="neon-text">
                  {formatKoreanCurrency(totalPrice)}
                </span>
              </div>
              <p className="tax-notice">
                부가세 10%는 국세청에 자동 납부됩니다
              </p>
            </div>
          )}

          {/* 재고 (상품인 경우만) */}
          {formData.type === "product" && (
            <div className="form-group">
              <label>재고 수량 *</label>
              <div className="input-with-suffix">
                <input
                  type="number"
                  value={formData.stock}
                  onChange={(e) =>
                    setFormData({ ...formData, stock: e.target.value })
                  }
                  placeholder="0"
                  min="1"
                  max={MAX_PRODUCT_STOCK}
                />
                <span className="suffix">개</span>
              </div>
            </div>
          )}

          <div className="modal-footer">
            <button
              type="button"
              onClick={onClose}
              className="modal-button cancel"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={loading}
              className="modal-button confirm"
            >
              {loading ? "저장 중..." : product ? "수정하기" : "등록하기"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==================== 구매 확인 모달 ====================
const PurchaseModal = ({ isOpen, onClose, product, shop, onConfirm }) => {
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(false);

  const totalAmount = useMemo(() => {
    return product ? product.totalPrice * quantity : 0;
  }, [product, quantity]);

  const handleConfirm = async () => {
    // 🚨 중복 결제 방지 — 이미 처리 중이면 무시
    if (loading) return;
    setLoading(true);
    try {
      await onConfirm(quantity);
      onClose();
    } catch (error) {
      toast.error(error.message || "구매 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 뒤로가기 = 모달 닫기
  useBackClose(isOpen && !!product, onClose);

  if (!isOpen || !product) return null;

  const maxQuantity =
    product.type === "service" ? 10 : Math.min(product.stock, 10);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>구매 확인</h3>
          <button className="close-button" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-content">
          <div className="purchase-item-info">
            <div className="item-icon">
              <ProductMark name={product.name} />
            </div>
            <div className="item-details">
              <h4>{product.name}</h4>
              <p className="shop-name">{shop?.shopName}</p>
              <p className="item-price">
                {formatKoreanCurrency(product.totalPrice)} (부가세 포함)
              </p>
            </div>
          </div>

          {/* 수량 선택 */}
          <div className="quantity-selector">
            <label>
              {product.type === "product" ? "구매 수량" : "이용 횟수"}
            </label>
            <div className="quantity-controls">
              <button
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="quantity-btn"
              >
                -
              </button>
              <span className="quantity-value">{quantity}</span>
              <button
                onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                className="quantity-btn"
              >
                +
              </button>
              {product.type === "product" && (
                <span className="stock-info">(재고: {product.stock}개)</span>
              )}
            </div>
          </div>

          {/* 결제 금액 */}
          <div className="total-amount-box">
            <span>총 결제 금액</span>
            <span className="total-price neon-text">
              {formatKoreanCurrency(totalAmount)}
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button onClick={onClose} className="modal-button cancel">
            취소
          </button>
          <button
            onClick={handleConfirm}
            disabled={loading}
            className="modal-button confirm"
          >
            {loading ? "처리 중..." : "구매하기"}
          </button>
        </div>
      </div>
    </div>
  );
};

// 단추 안 그림은 선 아이콘(spec 2-6) — 글과 한 줄로
const IconText = ({ icon: Icon, children }) => (
  <span className="inline-flex items-center justify-center gap-1.5">
    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
    {children}
  </span>
);

// 상품 그림 자리 — 이름 낱말로 고른 선 아이콘 + 기능 색 바탕(utils/itemIcon)
const ProductMark = ({ name, size = "w-11 h-11" }) => {
  const look = itemLook(name);
  const Icon = look.icon;
  return (
    <span
      className={`tone-${look.tone} ${size} inline-flex items-center justify-center rounded-xl shrink-0`}
      style={{ background: "var(--tone-bg)", color: "var(--tone)", border: "1px solid var(--tone-line)" }}
      aria-hidden="true"
    >
      <Icon className="w-6 h-6" strokeWidth={1.75} />
    </span>
  );
};

// ==================== 상점 카드 컴포넌트 ====================
const ShopCard = ({ shop, ownerLabel, onClick }) => {
  const category = SHOP_CATEGORIES.find((c) => c.value === shop.category);

  return (
    <div onClick={onClick} className="shop-card">
      <div className="shop-card-header">
        <div className="shop-icon">{category?.icon || "🏪"}</div>
        <div className="shop-info">
          <h3 className="shop-name">{shop.shopName}</h3>
          <p className="shop-owner">{ownerLabel}님의 가게</p>
        </div>
      </div>
      {shop.description && (
        <p className="shop-description">{shop.description}</p>
      )}
      <div className="shop-card-footer">
        <span className="shop-category">{category?.label || "기타"}</span>
        <span className="shop-sales">
          총 매출: {formatKoreanCurrency(shop.totalSales || 0)}
        </span>
      </div>
    </div>
  );
};

// ==================== 상품 카드 컴포넌트 ====================
const ProductCard = ({ product, shop, onBuy, isOwner, onEdit, onDelete }) => {
  return (
    <div className="product-card">
      <div className="product-card-header">
        <div className="product-icon">
          <ProductMark name={product.name} />
        </div>
        <div className="product-info">
          <div className="product-title-row">
            <h4 className="product-name">{product.name}</h4>
            <span className={`product-type-badge ${product.type}`}>
              {product.type === "product" ? "상품" : "서비스"}
            </span>
          </div>
          {product.description && (
            <p className="product-description">{product.description}</p>
          )}
          <div className="product-price-row">
            <span className="product-price neon-text">
              {formatShopPrice(product.totalPrice)}
            </span>
            <span className="vat-included">(VAT 포함)</span>
            {product.type === "product" && (
              <span
                className={`stock-badge ${product.stock > 0 ? "" : "soldout"}`}
              >
                {product.stock > 0 ? `재고 ${product.stock}개` : "품절"}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="product-card-actions">
        {isOwner ? (
          <>
            <button onClick={() => onEdit(product)} className="action-btn edit">
              <IconText icon={Pencil}>수정</IconText>
            </button>
            <button
              onClick={() => onDelete(product)}
              className="action-btn delete"
            >
              <IconText icon={Trash2}>삭제</IconText>
            </button>
          </>
        ) : (
          <button
            onClick={() => onBuy(product, shop)}
            disabled={product.type === "product" && product.stock <= 0}
            className="action-btn buy"
          >
            {product.type === "product" && product.stock <= 0 ? (
              "품절"
            ) : (
              <IconText icon={ShoppingCart}>구매하기</IconText>
            )}
          </button>
        )}
      </div>
    </div>
  );
};

// ==================== 메인 컴포넌트 ====================
const PersonalShop = () => {
  usePageCss(pageCss);
  const {
    user: currentUser,
    userDoc: userProfile,
    refreshUserDocument,
    optimisticUpdate,
    allClassMembers,
  } = useAuth();
  // 가게 주인·거래 상대는 문서에 굳은 이름(ownerName·sellerName…)이 아니라 지금 별명으로(spec 1-9)
  const nameOf = useCallback(
    (memberId) => currentNickname(memberId, allClassMembers),
    [allClassMembers],
  );
  // 🔥 구매 후 인벤토리 반영용(2026-09-15): 개인상점 구매는 ItemContext를 거치지 않고
  //    purchasePersonalShopItem CF를 직접 부른다. 그래서 「내 아이템」이 읽는 itemCtx 세션 캐시
  //    (TTL 27분·sessionStorage persist)가 그대로 남아, 서버 인벤토리에는 들어갔는데 화면에는
  //    최대 27분간 안 보였다(학생 신고 "돈만 빠지고 아이템이 안 들어옴"). 일반 상점 구매는
  //    ItemContext.purchaseItem이 refreshData()를 불러 이 구멍이 없었다 — 여기만 빠져 있었다.
  const { refreshData: refreshItemData } = useItems() || {};

  // 탭 상태
  const [activeTab, setActiveTab] = useState("browse"); // browse, myshop, sales

  // 상점 데이터
  const [shops, setShops] = useState([]);
  const [myShop, setMyShop] = useState(null);
  const [myProducts, setMyProducts] = useState([]);
  const [selectedShop, setSelectedShop] = useState(null);
  const [selectedShopProducts, setSelectedShopProducts] = useState([]);

  // 모달 상태
  const [showShopModal, setShowShopModal] = useState(false);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [purchaseProduct, setPurchaseProduct] = useState(null);
  const [purchaseShop, setPurchaseShop] = useState(null);

  // 로딩 상태
  const [loading, setLoading] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // 판매/구매 내역
  const [salesHistory, setSalesHistory] = useState([]);
  const [loadingSales, setLoadingSales] = useState(false);
  const [salesFilter, setSalesFilter] = useState("all"); // all, sold, bought

  // 필터/검색
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // 뒤로가기 = 상점 상세 → 목록으로 (기존 «← 상점 목록으로» 단추와 동일한 닫기)
  useBackClose(!!selectedShop, () => {
    setSelectedShop(null);
    setSelectedShopProducts([]);
  });
  // 뒤로가기 = 기본 탭(browse)으로
  useBackClose(activeTab !== "browse", () => setActiveTab("browse"));

  // 상점 목록 로드 (같은 학급만)
  //
  // ⚠️ 캐시를 거친다. 이 화면은 마운트마다 학급 전체의 활성 상점을 전량 조회했고
  //    (학급 인원만큼 = 20~25문서) 캐시가 전혀 없어 재방문마다 그대로 반복됐다.
  //    상점 목록은 분 단위로 바뀌는 데이터가 아니라 짧은 TTL 로 충분하다.
  //    ⚠️ 내 상점을 만들거나 고친 직후에는 반드시 force 로 우회해야 한다 —
  //       안 그러면 **자기가 방금 한 변경이 자기 화면에 안 보인다**(호출부 2곳에 force:true).
  const loadShops = useCallback(async (options = {}) => {
    const { force = false } = options;
    try {
      setLoading(true);
      const shopsRef = collection(db, "personalShops");
      const userClassCode = userProfile?.classCode;
      const cacheScope = userClassCode || "all";
      if (!force) {
        const cached = getCachedFirestoreData(
          "personalShops",
          cacheScope,
          SHOPS_CACHE_TTL,
        );
        if (cached) {
          setShops(cached);
          setLoading(false);
          return;
        }
      }
      // 같은 학급 상점만 조회 (classCode 없는 기존 문서 제외)
      const q = userClassCode
        ? query(shopsRef, where("status", "==", "active"), where("classCode", "==", userClassCode))
        : query(shopsRef, where("status", "==", "active"));

      const snapshot = await getDocs(q);
      const shopsData = snapshot.docs
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        // 클라이언트에서 정렬 및 제한
        .sort((a, b) => {
          const dateA = a.createdAt?.toDate?.() || new Date(0);
          const dateB = b.createdAt?.toDate?.() || new Date(0);
          return dateB - dateA; // 최신순
        })
        .slice(0, 50);

      setShops(shopsData);
      setCachedFirestoreData("personalShops", cacheScope, shopsData);
    } catch (error) {
      logger.error("상점 목록 로드 오류:", error);
    } finally {
      setLoading(false);
    }
    // deps는 실제 사용 필드(classCode)만 — userProfile 전체 객체를 넣으면
    // cash/coupon 등 무관 필드 변동마다 재생성돼 상점목록 재fetch(읽기폭주). 거래 후 갱신은 명시 호출로 처리.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.classCode]);

  // 내 상점 로드
  const loadMyShop = useCallback(async () => {
    if (!currentUser) return;
    try {
      const shopsRef = collection(db, "personalShops");
      const q = query(
        shopsRef,
        where("ownerId", "==", currentUser.uid),
        limit(1),
      );
      const snapshot = await getDocs(q);

      if (!snapshot.empty) {
        const shopData = {
          id: snapshot.docs[0].id,
          ...snapshot.docs[0].data(),
        };

        // classCode 누락된 상점 자동 패치 (둘러보기 필터에서 보이도록)
        if (!shopData.classCode && userProfile?.classCode) {
          await updateDoc(doc(db, "personalShops", shopData.id), {
            classCode: userProfile.classCode,
            updatedAt: serverTimestamp(),
          });
          shopData.classCode = userProfile.classCode;
          logger.info("상점 classCode 자동 패치:", shopData.id);
        }

        setMyShop(shopData);

        // 내 상품 로드 (복합 인덱스 불필요 - 클라이언트 정렬)
        const productsRef = collection(db, "shopProducts");
        const pq = query(productsRef, where("shopId", "==", shopData.id));
        const pSnapshot = await getDocs(pq);
        const products = pSnapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const dateA = a.createdAt?.toDate?.() || new Date(0);
            const dateB = b.createdAt?.toDate?.() || new Date(0);
            return dateB - dateA;
          });

        // classCode 누락 상품 자동 패치(2026-09-15). 상점에는 자동 패치가 있었는데 상품에는
        // 없어서, 초기에 만든 상품 12건이 classCode 없이 남아 있었다(실측). 그 문서는
        // firestore.rules 의 하위호환 분기(classCode == null 이면 읽기 허용)를 타서
        // **다른 학급 학생에게도 읽힌다**. 구매 자체는 서버가 판매자 학급을 확인해 막지만,
        // 읽기 노출은 여기서 닫는다. 내 상점 = 내 상품이라 rules 상 소유자 수정으로 통과.
        const cc = shopData.classCode || userProfile?.classCode;
        if (cc) {
          const orphans = products.filter((pr) => !pr.classCode);
          if (orphans.length > 0) {
            await Promise.all(
              orphans.map((pr) =>
                updateDoc(doc(db, "shopProducts", pr.id), {
                  classCode: cc,
                  updatedAt: serverTimestamp(),
                }).catch((e) =>
                  logger.warn("상품 classCode 패치 실패:", pr.id, e),
                ),
              ),
            );
            orphans.forEach((pr) => {
              pr.classCode = cc;
            });
            logger.info("상품 classCode 자동 패치:", orphans.length, "건");
          }
        }

        setMyProducts(products);
      }
    } catch (error) {
      logger.error("내 상점 로드 오류:", error);
    }
    // deps는 안정 primitive만(uid·classCode) — userProfile 전체를 넣으면 무관 필드 변동마다 재fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid, userProfile?.classCode]);

  // 상점의 상품 로드 (복합 인덱스 불필요 - 클라이언트 필터+정렬)
  const loadShopProducts = useCallback(async (shopId) => {
    try {
      setLoadingProducts(true);
      const productsRef = collection(db, "shopProducts");
      const q = query(productsRef, where("shopId", "==", shopId));
      const snapshot = await getDocs(q);
      const products = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((p) => p.status === "available")
        .sort((a, b) => {
          const dateA = a.createdAt?.toDate?.() || new Date(0);
          const dateB = b.createdAt?.toDate?.() || new Date(0);
          return dateB - dateA;
        });
      setSelectedShopProducts(products);
    } catch (error) {
      logger.error("상품 로드 오류:", error);
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  // 판매/구매 내역 로드 (복합 인덱스 불필요 - 단일 필드 쿼리 + 클라이언트 필터링)
  const loadSalesHistory = useCallback(async () => {
    if (!currentUser) return;
    try {
      setLoadingSales(true);
      const activitiesRef = collection(db, "activities");

      // 단일 필드 쿼리로 조회 후 클라이언트에서 type 필터링
      // 🔻 [읽기 절감 2026-07-25] 상한이 없어서 학생 1명의 **1년치 거래 기록 전부**를 읽었다.
      //    거래는 계속 쌓이므로 이 화면을 여는 비용이 학년 내내 커지는 구조였다.
      //    orderBy를 붙이면 복합 인덱스(sellerId+timestamp)가 필요한데 CI가 인덱스를 배포하지
      //    않으므로, 정렬은 지금처럼 클라에서 하고 상한만 건다(정렬 후 화면 표기는 동일).
      //    학급 상점 거래가 1인 100건을 넘는 일은 사실상 없어 표시 손실은 없다.
      const HISTORY_LIMIT = 100;
      const soldQuery = query(
        activitiesRef,
        where("sellerId", "==", currentUser.uid),
        limit(HISTORY_LIMIT),
      );
      const boughtQuery = query(
        activitiesRef,
        where("buyerId", "==", currentUser.uid),
        limit(HISTORY_LIMIT),
      );

      const [soldSnap, boughtSnap] = await Promise.all([
        getDocs(soldQuery),
        getDocs(boughtQuery),
      ]);

      const allHistory = [];

      soldSnap.docs.forEach((d) => {
        const data = d.data();
        if (data.type === "shop_purchase") {
          allHistory.push({ id: d.id, ...data, role: "seller" });
        }
      });

      boughtSnap.docs.forEach((d) => {
        const data = d.data();
        if (data.type === "shop_purchase") {
          allHistory.push({ id: d.id, ...data, role: "buyer" });
        }
      });

      // 최신순 정렬
      allHistory.sort((a, b) => {
        const dateA = a.timestamp?.toDate?.() || new Date(0);
        const dateB = b.timestamp?.toDate?.() || new Date(0);
        return dateB - dateA;
      });

      setSalesHistory(allHistory);

      // 🔥 자동 동기화 제거 (2026-05-20): 사용된 아이템(inventory에서 삭제됨)도
      // 거래 내역에는 영구히 남아 있어서, loadSalesHistory가 호출될 때마다
      // "inventory에 없음 → 누락" 으로 오판하여 자동 복원 → 사용한 아이템이 다시 나타남.
      // handlePurchase의 transaction.set이 atomic이라 누락 가능성이 거의 없음.
    } catch (error) {
      logger.error("거래 내역 로드 오류:", error);
    } finally {
      setLoadingSales(false);
    }
    // ⚡ 본문은 currentUser.uid만 사용 — 객체 전체 dep이면 판매내역 탭 체류 중 currentUser
    //   churn마다 activities 2쿼리 재실행. uid로 좁혀 탭 진입 시 1회.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid]);

  // 초기 로드 - loadMyShop 먼저 실행 (classCode 자동 패치 후 loadShops 실행)
  useEffect(() => {
    const init = async () => {
      await loadMyShop();
      await loadShops();
    };
    init();
  }, [loadShops, loadMyShop]);

  // 판매 내역 탭 진입 시 로드
  useEffect(() => {
    if (activeTab === "sales") {
      loadSalesHistory();
    }
  }, [activeTab, loadSalesHistory]);

  // 상점 선택 시 상품 로드
  useEffect(() => {
    if (selectedShop) {
      loadShopProducts(selectedShop.id);
    }
  }, [selectedShop, loadShopProducts]);

  // 상점 생성/수정
  const handleSaveShop = async (formData) => {
    if (!currentUser) return;

    if (myShop) {
      // 수정
      await updateDoc(doc(db, "personalShops", myShop.id), {
        ...formData,
        updatedAt: serverTimestamp(),
      });
    } else {
      // 생성
      await addDoc(collection(db, "personalShops"), {
        ...formData,
        ownerId: currentUser.uid,
        ownerName: userProfile?.name || "익명",
        classCode: userProfile?.classCode || null,
        status: "active",
        totalSales: 0,
        totalTaxPaid: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await loadMyShop();
    // 방금 만든/고친 내 상점이 목록에 즉시 보여야 하므로 캐시를 우회한다.
    await loadShops({ force: true });
  };

  // 상품 등록/수정
  const handleSaveProduct = async (productData) => {
    if (!myShop) return;

    if (editingProduct) {
      // 수정 — status 를 재고에 맞춰 다시 계산한다(2026-09-15).
      //   종전엔 수정이 status 를 건드리지 않아서, 품절(soldout)된 상품을 **재입고해도**
      //   status 가 soldout 으로 남아 둘러보기 목록(status==='available' 필터)에 영영
      //   안 나왔다. 서비스는 재고 개념이 없으므로 항상 판매중.
      //   숨김(hidden) 처리된 상품도 주인이 고치면 이 계산으로 다시 살아난다.
      const restocked =
        productData.type === "service" || Number(productData.stock) > 0;
      await updateDoc(doc(db, "shopProducts", editingProduct.id), {
        ...productData,
        status: restocked ? "available" : "soldout",
        updatedAt: serverTimestamp(),
      });
    } else {
      // 등록
      await addDoc(collection(db, "shopProducts"), {
        ...productData,
        shopId: myShop.id,
        ownerId: currentUser.uid,
        classCode: userProfile?.classCode || myShop.classCode || null,
        status: "available",
        soldCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    setEditingProduct(null);
    await loadMyShop();
  };

  // 상품 삭제
  const handleDeleteProduct = async (product) => {
    if (!(await confirmDialog(`"${product.name}"을(를) 삭제하시겠습니까?`, { danger: true }))) return;

    await deleteDoc(doc(db, "shopProducts", product.id));
    await loadMyShop();
  };

  // 구매 처리
  const handlePurchase = async (quantity) => {
    if (!currentUser || !purchaseProduct || !purchaseShop) {
      throw new Error("구매 정보가 올바르지 않습니다.");
    }

    // 순자산(자산-대출미상환금) 마이너스면 구매 금지
    if (
      await isNetAssetsNegative({
        id: currentUser.uid,
        cash: userProfile?.cash,
        coupons: userProfile?.coupons,
        name: userProfile?.name,
        classCode: userProfile?.classCode,
      })
    ) {
      throw new Error(NEGATIVE_ASSETS_MESSAGE);
    }

    // 낙관적 업데이트·롤백·잔액검증용 클라 추정치(실제 금액은 서버 CF가 재계산).
    const totalAmount = purchaseProduct.totalPrice * quantity;

    // 서버 결제 총액 상한(100억)에 걸리는 상품은 "결제 금액이 올바르지 않습니다"라는
    // 원인 모를 오류로 끝난다. 원인(판매자가 정한 가격)을 사는 쪽에 그대로 알려준다.
    if (!Number.isFinite(totalAmount) || totalAmount > MAX_PURCHASE_TOTAL) {
      throw new Error(
        "판매자가 가격을 너무 높게 정한 상품이라 살 수 없어요. 판매자에게 가격을 낮춰달라고 해주세요!",
      );
    }

    // 잔액 확인
    if ((userProfile?.cash || 0) < totalAmount) {
      throw new Error(
        `모으는 중이에요. ${formatKoreanCurrency(totalAmount - (userProfile?.cash || 0))} 더 모으면 살 수 있어요.`,
      );
    }

    // 본인 상점 구매 불가
    if (purchaseShop.ownerId === currentUser.uid) {
      throw new Error("본인 상점에서는 구매할 수 없습니다!");
    }

    // 🔥 낙관적 업데이트: 즉시 현금 차감 표시
    if (optimisticUpdate) {
      optimisticUpdate({ cash: -totalAmount });
    }

    try {
      // 🔒 구매(구매자·판매자·국고 cash + 재고/인벤/거래내역)을 purchasePersonalShopItem CF로 처리(배치6-c).
      //   가격·VAT는 서버 shopProducts에서 재계산(판매자 taxAmount:0 위조=VAT 탈세 차단). 구 클라 runTransaction 대체.
      const purchaseFn = httpsCallable(functions, "purchasePersonalShopItem");
      await purchaseFn({
        productId: purchaseProduct.id,
        shopId: purchaseShop.id,
        quantity,
        idempotencyKey: crypto.randomUUID(),
      });
    } catch (error) {
      // CF 실패 시 낙관적 업데이트 롤백
      if (optimisticUpdate) {
        optimisticUpdate({ cash: totalAmount });
      }
      throw error;
    }

    // 잔액 갱신
    if (refreshUserDocument) {
      await refreshUserDocument();
    }

    // 인벤토리 갱신(캐시 우회) — 구매 즉시 「내 아이템」에 보이게 한다.
    if (refreshItemData) {
      try {
        await refreshItemData();
      } catch (e) {
        // 갱신 실패는 구매 자체를 되돌릴 이유가 아니다(서버는 이미 커밋됨).
        logger.warn("[PersonalShop] 구매 후 아이템 갱신 실패:", e);
      }
    }

    // 상품 목록 갱신
    if (selectedShop) {
      await loadShopProducts(selectedShop.id);
    }

    setPurchaseProduct(null);
    setPurchaseShop(null);
    toast.success("구매가 완료되었습니다!");
  };

  // 필터링된 거래 내역
  const filteredSalesHistory = useMemo(() => {
    if (salesFilter === "all") return salesHistory;
    if (salesFilter === "sold") return salesHistory.filter((h) => h.role === "seller");
    if (salesFilter === "bought") return salesHistory.filter((h) => h.role === "buyer");
    return salesHistory;
  }, [salesHistory, salesFilter]);

  // 판매 통계
  const salesStats = useMemo(() => {
    const sold = salesHistory.filter((h) => h.role === "seller");
    const bought = salesHistory.filter((h) => h.role === "buyer");
    return {
      totalSold: sold.length,
      totalBought: bought.length,
      totalRevenue: sold.reduce((sum, h) => sum + (h.totalAmount - h.taxAmount), 0),
      totalSpent: bought.reduce((sum, h) => sum + h.totalAmount, 0),
      totalTaxPaid: sold.reduce((sum, h) => sum + h.taxAmount, 0),
    };
  }, [salesHistory]);

  // 필터링된 상점 목록
  const filteredShops = useMemo(() => {
    return shops.filter((shop) => {
      if (categoryFilter !== "all" && shop.category !== categoryFilter)
        return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (
          (shop.shopName || "").toLowerCase().includes(q) ||
          nameOf(shop.ownerId).toLowerCase().includes(q) ||
          (shop.description && shop.description.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [shops, categoryFilter, searchQuery, nameOf]);

  // 탭 콘텐츠 렌더링
  const renderTabContent = () => {
    switch (activeTab) {
      case "browse":
        return (
          <div className="tab-content">
            {/* 상점 상세 보기 */}
            {selectedShop ? (
              <div className="shop-detail-view">
                <button
                  onClick={() => {
                    setSelectedShop(null);
                    setSelectedShopProducts([]);
                  }}
                  className="back-button"
                >
                  ← 상점 목록으로
                </button>

                {/* 상점 정보 */}
                <div className="shop-detail-header">
                  <div className="shop-detail-icon">
                    {SHOP_CATEGORIES.find(
                      (c) => c.value === selectedShop.category,
                    )?.icon || "🏪"}
                  </div>
                  <div className="shop-detail-info">
                    <h2>{selectedShop.shopName}</h2>
                    <p className="owner">{nameOf(selectedShop.ownerId)}님의 가게</p>
                    {selectedShop.description && (
                      <p className="description">{selectedShop.description}</p>
                    )}
                  </div>
                </div>

                {/* 상품 목록 */}
                <div className="products-section">
                  <h3>판매 상품</h3>
                  {loadingProducts ? (
                    <div className="loading-state">상품을 불러오는 중...</div>
                  ) : selectedShopProducts.length === 0 ? (
                    <div className="empty-state">
                      <span className="empty-icon">📭</span>
                      <p>등록된 상품이 없습니다</p>
                    </div>
                  ) : (
                    <div className="products-grid">
                      {selectedShopProducts.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          shop={selectedShop}
                          onBuy={(p, s) => {
                            setPurchaseProduct(p);
                            setPurchaseShop(s);
                          }}
                          isOwner={false}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* 상점 목록 */
              <div className="shop-list-view">
                {/* 필터 & 검색 */}
                <div className="controls-section">
                  <div className="search-box">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="상점 검색..."
                      className="search-input"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="category-filter"
                  >
                    <option value="all">전체 업종</option>
                    {SHOP_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.icon} {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 상점 그리드 */}
                {loading ? (
                  <div className="loading-state">상점을 불러오는 중...</div>
                ) : filteredShops.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-icon">🏪</span>
                    <p>
                      {searchQuery || categoryFilter !== "all"
                        ? "검색 결과가 없습니다"
                        : "아직 등록된 상점이 없습니다"}
                    </p>
                  </div>
                ) : (
                  <div className="shops-grid">
                    {filteredShops.map((shop) => (
                      <ShopCard
                        key={shop.id}
                        shop={shop}
                        ownerLabel={nameOf(shop.ownerId)}
                        onClick={() => setSelectedShop(shop)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );

      case "myshop":
        return (
          <div className="tab-content">
            {myShop ? (
              <div className="my-shop-view">
                {/* 내 상점 정보 */}
                <div className="my-shop-header">
                  <div className="my-shop-info">
                    <div className="my-shop-icon">
                      {SHOP_CATEGORIES.find((c) => c.value === myShop.category)
                        ?.icon || "🏪"}
                    </div>
                    <div className="my-shop-details">
                      <h2>{myShop.shopName}</h2>
                      <p className="category">
                        {
                          SHOP_CATEGORIES.find(
                            (c) => c.value === myShop.category,
                          )?.label
                        }
                      </p>
                      {myShop.description && (
                        <p className="description">{myShop.description}</p>
                      )}
                    </div>
                    <button
                      onClick={() => setShowShopModal(true)}
                      className="edit-shop-btn"
                    >
                      <IconText icon={Pencil}>수정</IconText>
                    </button>
                  </div>
                  <div className="my-shop-stats">
                    <div className="stat-item">
                      <span className="stat-label">총 매출</span>
                      <span className="stat-value neon-text">
                        {formatKoreanCurrency(myShop.totalSales || 0)}
                      </span>
                    </div>
                    <div className="stat-item">
                      <span className="stat-label">납부한 부가세</span>
                      <span className="stat-value">
                        {formatKoreanCurrency(myShop.totalTaxPaid || 0)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 상품 등록 버튼 */}
                <div className="products-header">
                  <h3>내 상품/서비스 ({myProducts.length})</h3>
                  <button
                    onClick={() => {
                      setEditingProduct(null);
                      setShowProductModal(true);
                    }}
                    className="add-product-btn"
                  >
                    <IconText icon={Plus}>등록하기</IconText>
                  </button>
                </div>

                {/* 내 상품 목록 */}
                {myProducts.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-icon">📦</span>
                    <p>등록된 상품이 없습니다</p>
                    <span className="empty-hint">
                      상품이나 서비스를 등록해보세요!
                    </span>
                  </div>
                ) : (
                  <div className="products-grid">
                    {myProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        shop={myShop}
                        isOwner={true}
                        onEdit={(p) => {
                          setEditingProduct(p);
                          setShowProductModal(true);
                        }}
                        onDelete={handleDeleteProduct}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* 상점 없음 - 생성 안내 */
              <div className="create-shop-view">
                <div className="create-shop-card">
                  <span className="create-icon">🏪</span>
                  <h2>나만의 상점을 만들어보세요!</h2>
                  <p>상품이나 서비스를 판매하고 수익을 올려보세요</p>
                  <button
                    onClick={() => setShowShopModal(true)}
                    className="create-shop-btn"
                  >
                    <IconText icon={Store}>상점 만들기</IconText>
                  </button>
                </div>
              </div>
            )}
          </div>
        );

      case "sales":
        return (
          <div className="tab-content">
            {/* 통계 요약 */}
            <div className="sales-stats">
              <div className="stat-card sold">
                <span className="stat-label">판매 수입</span>
                <span className="stat-value">{formatKoreanCurrency(salesStats.totalRevenue)}</span>
                <span className="stat-sub">{salesStats.totalSold}건 판매 / 세금 {formatKoreanCurrency(salesStats.totalTaxPaid)}</span>
              </div>
              <div className="stat-card bought">
                <span className="stat-label">구매 지출</span>
                <span className="stat-value">{formatKoreanCurrency(salesStats.totalSpent)}</span>
                <span className="stat-sub">{salesStats.totalBought}건 구매</span>
              </div>
            </div>

            {/* 필터 */}
            <div className="sales-filter">
              {[
                { id: "all", label: "전체" },
                { id: "sold", label: "판매" },
                { id: "bought", label: "구매" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSalesFilter(f.id)}
                  className={`filter-chip ${salesFilter === f.id ? "active" : ""}`}
                >
                  {f.label}
                </button>
              ))}
              <button
                onClick={loadSalesHistory}
                className="refresh-btn"
                disabled={loadingSales}
              >
                {loadingSales ? "..." : "새로고침"}
              </button>
            </div>

            {/* 내역 목록 */}
            {loadingSales ? (
              <div className="loading-state">거래 내역 불러오는 중...</div>
            ) : filteredSalesHistory.length === 0 ? (
              <div className="empty-state">
                <span className="empty-icon">📊</span>
                <p>거래 내역이 없습니다</p>
                <span className="empty-hint">상품을 사고팔면 여기에 기록됩니다</span>
              </div>
            ) : (
              <div className="sales-list">
                {filteredSalesHistory.map((record) => {
                  const isSeller = record.role === "seller";
                  const date = record.timestamp?.toDate?.();
                  const dateStr = date
                    ? `${date.getMonth() + 1}/${date.getDate()} ${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`
                    : "";
                  return (
                    <div key={record.id} className={`sales-record ${isSeller ? "record-sold" : "record-bought"}`}>
                      <div className="record-icon">
                        {isSeller ? "💰" : "🛒"}
                      </div>
                      <div className="record-info">
                        <div className="record-title">
                          <span className={`record-badge ${isSeller ? "badge-sold" : "badge-bought"}`}>
                            {isSeller ? "판매" : "구매"}
                          </span>
                          <span className="record-product">{record.productName}</span>
                          {record.quantity > 1 && (
                            <span className="record-qty">x{record.quantity}</span>
                          )}
                        </div>
                        <div className="record-detail">
                          {isSeller
                            ? `구매자: ${nameOf(record.buyerId)}`
                            : `판매자: ${nameOf(record.sellerId)} (${record.shopName})`}
                        </div>
                      </div>
                      <div className="record-amount-area">
                        <span className={`record-amount ${isSeller ? "amount-plus" : "amount-minus"}`}>
                          {isSeller ? "+" : "-"}{formatKoreanCurrency(isSeller ? record.totalAmount - record.taxAmount : record.totalAmount)}
                        </span>
                        {isSeller && record.taxAmount > 0 && (
                          <span className="record-tax">세금 -{formatKoreanCurrency(record.taxAmount)}</span>
                        )}
                        <span className="record-date">{dateStr}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="personal-shop-container">
      {/* 헤더 */}
      <PageHeader menuId="personalShop" />

      {/* 탭 네비게이션 */}
      <div className="market-tabs">
        {[
          { id: "browse", label: "상점 둘러보기", icon: ShoppingBag },
          { id: "myshop", label: "내 상점", icon: Store },
          { id: "sales", label: "판매 내역", icon: BarChart3 },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setSelectedShop(null);
            }}
            className={`tab-button ${activeTab === tab.id ? "active" : ""}`}
          >
            <span className="tab-icon" aria-hidden="true"><tab.icon className="w-4 h-4" /></span>
            <span className="tab-label">{tab.label}</span>
          </button>
        ))}
      </div>

      {/* 콘텐츠 */}
      {renderTabContent()}

      {/* 모달들 */}
      <ShopModal
        isOpen={showShopModal}
        onClose={() => setShowShopModal(false)}
        shop={myShop}
        onSave={handleSaveShop}
      />

      <ProductModal
        isOpen={showProductModal}
        onClose={() => {
          setShowProductModal(false);
          setEditingProduct(null);
        }}
        product={editingProduct}
        shopId={myShop?.id}
        onSave={handleSaveProduct}
      />

      <PurchaseModal
        isOpen={!!purchaseProduct}
        onClose={() => {
          setPurchaseProduct(null);
          setPurchaseShop(null);
        }}
        product={purchaseProduct}
        shop={purchaseShop}
        onConfirm={handlePurchase}
      />
    </div>
  );
};

export default PersonalShop;
