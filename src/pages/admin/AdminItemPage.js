// src/AdminItemPage.js
import { getCurrencyUnit } from "../../utils/numberFormatter";
import React, { useState, useEffect } from "react";
import {
  Store,
  Plus,
  Pencil,
  Lightbulb,
  Gem,
  Check,
  X as XIcon,
  Circle,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { confirmDialog } from "../../utils/confirmDialog";
import { useItems } from "../../contexts/ItemContext";
import { toast } from "../../utils/toast";
import AutoPricePanel from "./AutoPricePanel";

const styles = {
  container: {
    padding: '24px',
    maxWidth: '1000px',
    margin: '0 auto',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: '20px',
    boxShadow: '0 4px 24px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
    border: '1px solid #eef2f7',
    padding: '0',
    marginBottom: '24px',
    overflow: 'hidden'
  },
  header: {
    padding: '20px 24px',
    marginBottom: '0',
    background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)',
    borderBottom: '1px solid #eef2f7',
    display: 'flex',
    alignItems: 'center',
    gap: '12px'
  },
  headerIcon: {
    width: '40px',
    height: '40px',
    flexShrink: 0,
    borderRadius: '12px',
    background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#ffffff',
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)'
  },
  title: {
    fontSize: '18px',
    fontWeight: 700,
    color: '#0f172a',
    margin: 0,
    letterSpacing: '-0.01em'
  },
  subtitle: {
    fontSize: '13px',
    color: '#64748b',
    margin: '2px 0 0 0'
  },
  modeBadge: {
    marginLeft: 'auto',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '6px 12px',
    borderRadius: '999px',
    fontSize: '12px',
    fontWeight: 600
  },
  formSection: {
    backgroundColor: '#ffffff',
    padding: '24px',
    borderRadius: '16px',
    marginBottom: '20px',
    border: '1px solid #eef2f7'
  },
  formTitle: {
    fontSize: '16px',
    fontWeight: 700,
    color: '#0f172a',
    marginBottom: '20px',
    letterSpacing: '-0.01em'
  },
  inputGroup: {
    marginBottom: '20px'
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 600,
    color: '#334155',
    marginBottom: '8px'
  },
  input: {
    width: '100%',
    padding: '11px 14px',
    border: '1px solid #e2e8f0',
    borderRadius: '10px',
    fontSize: '14px',
    transition: 'all 0.15s ease',
    boxSizing: 'border-box',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    outline: 'none'
  },
  textarea: {
    width: '100%',
    padding: '12px 14px',
    border: '1px solid #e2e8f0',
    borderRadius: '10px',
    fontSize: '14px',
    minHeight: '110px',
    resize: 'vertical',
    boxSizing: 'border-box',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    outline: 'none',
    fontFamily: 'inherit',
    lineHeight: 1.6
  },
  gridTwo: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, 1fr)',
    gap: '16px'
  },
  button: {
    padding: '10px 18px',
    borderRadius: '10px',
    border: 'none',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px'
  },
  primaryButton: {
    background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
    color: 'white',
    boxShadow: '0 2px 8px rgba(99, 102, 241, 0.25)'
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    color: '#475569',
    border: '1px solid #e2e8f0'
  },
  priceIncreaseSection: {
    backgroundColor: '#fffbeb',
    border: '1px solid #fde68a',
    padding: '18px',
    borderRadius: '14px',
    marginBottom: '20px'
  },
  infoSection: {
    backgroundColor: '#f0f9ff',
    border: '1px solid #bae6fd',
    padding: '18px',
    borderRadius: '14px',
    marginBottom: '20px'
  },
  helpText: {
    fontSize: '12px',
    color: '#64748b',
    marginTop: '8px',
    lineHeight: 1.6
  },
  checkboxWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px'
  },
  checkbox: {
    width: '18px',
    height: '18px',
    cursor: 'pointer',
    accentColor: '#6366f1'
  },
  buttonGroup: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: '24px',
    paddingTop: '20px',
    borderTop: '1px solid #eef2f7'
  }
};

const EMPTY_ITEM = {
  name: "",
  description: "",
  price: "",
  stock: "",
  initialStock: "",
  available: true,
  priceIncreasePercentage: "10",
  excludeFromEconomicEvent: false,
  // 🎰 랜덤뽑기 (UI 상태)
  itemKind: "normal", // normal | drawFood | drawItem
  loseEnabled: false,
  losePercent: "30",
  drawCandidates: [], // [{ storeItemId, name, icon }]
};

const AdminItemPage = ({
  classCode,
  editingItemFromStore,
  onAddItem,
  onUpdateItem,
  onClose,
}) => {
  const isEditing = !!(editingItemFromStore && editingItemFromStore.id);
  const [successMsg, setSuccessMsg] = useState("");
  const [item, setItem] = useState(EMPTY_ITEM);

  // 🎰 랜덤뽑기 후보로 고를 수 있는 상점 아이템(랜덤뽑기 자신·다른 뽑기 제외)
  const { items: storeItems, adjustPrices } = useItems();
  // 물가 조정 진행 중 잠금 — 연타로 +10% 가 두 번 먹으면 물가가 21% 오른다.
  const [adjustingPercent, setAdjustingPercent] = useState(null);
  const candidatePool = (storeItems || []).filter(
    (it) => it.type !== "randomDraw" && it.id !== editingItemFromStore?.id,
  );
  // 후보별 실제 당첨 확률 계산: 비중 합 + 꽝 제외 지분
  const drawWeightSum =
    (item.drawCandidates || []).reduce((s, c) => {
      const w = Number(c.weight);
      return s + (Number.isFinite(w) && w > 0 ? w : 1);
    }, 0) || 1;
  const drawWinShare = item.loseEnabled
    ? Math.max(0, 100 - (parseInt(item.losePercent, 10) || 0))
    : 100;

  useEffect(() => {
    if (editingItemFromStore) {
      const isDraw = editingItemFromStore.type === "randomDraw";
      setItem({
        ...EMPTY_ITEM,
        ...editingItemFromStore,
        priceIncreasePercentage: editingItemFromStore.priceIncreasePercentage || "10",
        excludeFromEconomicEvent: editingItemFromStore.excludeFromEconomicEvent === true,
        itemKind: isDraw
          ? editingItemFromStore.drawSource === "item"
            ? "drawItem"
            : "drawFood"
          : "normal",
        loseEnabled: editingItemFromStore.loseEnabled === true,
        losePercent:
          editingItemFromStore.losePercent != null
            ? String(editingItemFromStore.losePercent)
            : "30",
        drawCandidates: Array.isArray(editingItemFromStore.drawCandidates)
          ? editingItemFromStore.drawCandidates
          : [],
      });
    } else {
      setItem(EMPTY_ITEM);
    }
  }, [editingItemFromStore]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setItem((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  // 🎰 랜덤뽑기 종류·후보 핸들러
  const setKind = (kind) => setItem((prev) => ({ ...prev, itemKind: kind }));
  // 상점 아이템을 후보로 토글(선택/해제)
  const toggleCandidate = (storeItem) =>
    setItem((prev) => {
      const list = prev.drawCandidates || [];
      const exists = list.some((c) => c.storeItemId === storeItem.id);
      return {
        ...prev,
        drawCandidates: exists
          ? list.filter((c) => c.storeItemId !== storeItem.id)
          : [
              ...list,
              {
                storeItemId: storeItem.id,
                name: storeItem.name || "아이템",
                icon: storeItem.icon || "🎁",
                weight: 1, // 당첨 비중(가중치). 클수록 자주 당첨
              },
            ],
      };
    });
  // 후보별 당첨 비중(가중치) 수정
  const updateWeight = (storeItemId, value) =>
    setItem((prev) => ({
      ...prev,
      drawCandidates: (prev.drawCandidates || []).map((c) =>
        c.storeItemId === storeItemId ? { ...c, weight: value } : c,
      ),
    }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (
      !item.name ||
      !item.price ||
      !item.stock ||
      isNaN(item.price) ||
      isNaN(item.stock) ||
      parseInt(item.price, 10) < 0 ||
      parseInt(item.stock, 10) < 0
    ) {
      toast.error("상품명, 가격, 재고를 올바르게 (0 이상 숫자) 입력해주세요.");
      return;
    }

    // 🎰 랜덤뽑기 검증·직렬화
    const kind = item.itemKind || "normal";
    const isDraw = kind === "drawFood" || kind === "drawItem";
    let drawFields = {};
    if (isDraw) {
      const loseEnabled = item.loseEnabled === true;
      const losePercent = loseEnabled ? parseInt(item.losePercent, 10) : 0;
      if (
        loseEnabled &&
        (isNaN(losePercent) || losePercent < 0 || losePercent > 50)
      ) {
        toast.error("꽝 확률은 0~50% 사이로 입력해주세요. (사행성 방지 상한 50%)");
        return;
      }
      // 간식·아이템 모두 상점 아이템에서 고른 후보(storeItemId)로 통일
      const candidates = (item.drawCandidates || [])
        .filter((c) => c && c.storeItemId)
        .map((c) => {
          const w = Number(c.weight);
          return {
            storeItemId: c.storeItemId,
            name: (c.name || "아이템").trim(),
            icon: (c.icon || "").trim() || "🎁",
            weight: Number.isFinite(w) && w > 0 ? w : 1,
          };
        });
      if (candidates.length < 1) {
        toast.error("후보 아이템을 상점에서 1개 이상 선택해주세요.");
        return;
      }
      drawFields = {
        type: "randomDraw",
        drawSource: kind === "drawFood" ? "food" : "item",
        loseEnabled,
        losePercent,
        drawCandidates: candidates,
      };
    }

    // UI 전용 필드 제거 후 직렬화
    const { ...rest } = item;
    const itemData = {
      ...rest,
      price: parseInt(item.price, 10),
      stock: parseInt(item.stock, 10),
      initialStock: item.initialStock
        ? parseInt(item.initialStock, 10)
        : parseInt(item.stock, 10),
      priceIncreasePercentage: parseFloat(item.priceIncreasePercentage) || 0,
      excludeFromEconomicEvent: item.excludeFromEconomicEvent === true,
      classCode,
      type: isDraw ? "randomDraw" : "product",
      ...drawFields,
    };

    const success = isEditing
      ? await onUpdateItem(itemData)
      : await onAddItem(itemData);

    if (success) {
      const msg = isEditing
        ? `"${itemData.name}" 아이템이 수정됐습니다!`
        : `"${itemData.name}" 아이템이 추가됐습니다!`;
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(""), 4000);

      if (!isEditing) {
        setItem(EMPTY_ITEM);
      }
    }
  };

  const handleCancel = () => {
    if (onClose) onClose();
    setItem(EMPTY_ITEM);
  };

  // 🏷️ 전체 물가 조정. 되돌리기 어려운 일괄 변경이라 **확인을 받고** 실행한다.
  //    (−10% 로 되돌려도 원래 값으로 정확히 돌아오지 않는다: 0.9 × 1.1 = 0.99 + 반올림.)
  const handleAdjustPrices = async (percent) => {
    if (adjustingPercent !== null) return; // 연타 잠금 — 두 번 먹으면 물가가 21% 오른다
    const label = percent > 0 ? `${percent}% 인상` : `${Math.abs(percent)}% 인하`;
    const ok = await confirmDialog(
      `학급 상점의 모든 아이템 가격을 한 번에 ${label}합니다.\n` +
        `'자유 시간'처럼 가치가 고정된 아이템은 빠집니다.\n\n` +
        `되돌리려면 반대 방향으로 다시 눌러야 하고, 반올림 때문에 원래 값과 조금 달라질 수 있어요.`,
      { confirmText: `${label}하기`, danger: true },
    );
    if (!ok) return;

    setAdjustingPercent(percent);
    try {
      const res = await adjustPrices(percent);
      if (!res?.success) {
        toast.error(res?.message || "물가 조정에 실패했어요.");
        return;
      }
      const sample = (res.samples || [])
        .map((x) => `${x.name} ${x.from.toLocaleString()}→${x.to.toLocaleString()}`)
        .join(", ");
      toast.success(
        `물가 ${label} 완료 — ${res.changedCount}개 변경` +
          (res.excludedCount ? ` (제외 ${res.excludedCount}개)` : "") +
          (sample ? `\n예: ${sample}` : ""),
      );
    } catch (e) {
      toast.error(e?.message || "물가 조정 중 오류가 발생했어요.");
    } finally {
      setAdjustingPercent(null);
    }
  };

  return (
    <div style={styles.container}>
      {/* 🏷️ 자동 물가 — 매주 금요일 학생 대표 자산을 따라 물가를 맞춘다 */}
      <AutoPricePanel styles={styles} />
      {/* 🏷️ 전체 물가 조정 — 아이템을 하나씩 고치지 않고 학급 경제의 물가 수준을 움직인다 */}
      <div style={{ ...styles.card, marginBottom: "20px" }}>
        <div style={styles.header}>
          <div style={{ ...styles.headerIcon, background: "linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)" }}>
            <TrendingUp size={22} strokeWidth={2.2} />
          </div>
          <div>
            <h2 style={styles.title}>전체 물가 조정</h2>
            <p style={styles.subtitle}>
              상점 아이템 가격을 한꺼번에 올리거나 내려요 (자유 시간 등 고정 아이템 제외)
            </p>
          </div>
        </div>
        <div style={{ padding: "20px 24px", backgroundColor: "#fafbfc", display: "flex", gap: "10px", flexWrap: "wrap" }}>
          {[
            { p: 20, tone: "up" },
            { p: 10, tone: "up" },
            { p: 5, tone: "up" },
            { p: -5, tone: "down" },
            { p: -10, tone: "down" },
            { p: -20, tone: "down" },
          ].map(({ p, tone }) => {
            const busy = adjustingPercent === p;
            const locked = adjustingPercent !== null;
            const up = tone === "up";
            return (
              <button
                key={p}
                type="button"
                onClick={() => handleAdjustPrices(p)}
                disabled={locked}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "10px 16px",
                  borderRadius: "10px",
                  fontSize: "14px",
                  fontWeight: 700,
                  cursor: locked ? "not-allowed" : "pointer",
                  opacity: locked && !busy ? 0.45 : 1,
                  backgroundColor: up ? "#fef2f2" : "#eff6ff",
                  color: up ? "#b91c1c" : "#1d4ed8",
                  border: `1px solid ${up ? "#fecaca" : "#bfdbfe"}`,
                }}
              >
                {up ? <TrendingUp size={15} strokeWidth={2.4} /> : <TrendingDown size={15} strokeWidth={2.4} />}
                {busy ? "적용 중..." : `${p > 0 ? "+" : ""}${p}%`}
              </button>
            );
          })}
        </div>
      </div>

      <div style={styles.card}>
        <div style={styles.header}>
          <div style={styles.headerIcon}>
            <Store size={22} strokeWidth={2.2} />
          </div>
          <div>
            <h2 style={styles.title}>상점 관리 시스템</h2>
            <p style={styles.subtitle}>
              {isEditing
                ? "선택한 아이템의 정보를 수정해보세요"
                : "새로운 아이템을 상점에 추가해보세요"}
            </p>
          </div>
          <span
            style={{
              ...styles.modeBadge,
              backgroundColor: isEditing ? '#fef3c7' : '#eef2ff',
              color: isEditing ? '#b45309' : '#4f46e5',
              border: `1px solid ${isEditing ? '#fde68a' : '#c7d2fe'}`,
            }}
          >
            {isEditing ? (
              <>
                <Pencil size={12} strokeWidth={2.4} />
                수정 모드
              </>
            ) : (
              <>
                <Plus size={12} strokeWidth={2.8} />
                추가 모드
              </>
            )}
          </span>
        </div>

        <div style={{ padding: '28px', backgroundColor: '#fafbfc' }}>
          {successMsg && (
            <div style={{
              margin: '0 0 20px 0',
              padding: '14px 20px',
              background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)',
              border: '1px solid #86efac',
              borderRadius: '12px',
              color: '#047857',
              fontWeight: 600,
              fontSize: '15px',
              textAlign: 'center',
              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}>
              <Check size={16} strokeWidth={2.5} />
              {successMsg}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div style={styles.formSection}>
              <h3 style={styles.formTitle}>
                {isEditing ? "아이템 정보 수정" : "새 아이템 만들기"}
              </h3>

              {/* 기본 정보 */}
              <div style={styles.gridTwo}>
                <div style={styles.inputGroup}>
                  <label style={styles.label}>
                    상품명 <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    name="name"
                    value={item.name}
                    onChange={handleChange}
                    placeholder="예: 마법의 물약"
                    required
                    style={styles.input}
                  />
                </div>

                <div style={styles.inputGroup}>
                  <label style={styles.label}>
                    기본 가격 ({getCurrencyUnit()}) <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    name="price"
                    type="number"
                    value={item.price}
                    onChange={handleChange}
                    placeholder="예: 1000"
                    required
                    min="0"
                    style={styles.input}
                  />
                </div>

                <div style={styles.inputGroup}>
                  <label style={styles.label}>
                    현재 재고 <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input
                    name="stock"
                    type="number"
                    value={item.stock}
                    onChange={handleChange}
                    placeholder="예: 10"
                    required
                    min="0"
                    style={styles.input}
                  />
                </div>

                <div style={styles.inputGroup}>
                  <label style={styles.label}>
                    초기 재고 (자동 보충 기준)
                  </label>
                  <input
                    name="initialStock"
                    type="number"
                    value={item.initialStock}
                    onChange={handleChange}
                    placeholder="미입력시 현재 재고와 동일"
                    min="0"
                    style={styles.input}
                  />
                </div>
              </div>

              {/* 가격 상승률 */}
              <div style={styles.priceIncreaseSection}>
                <label style={styles.label}>
                  자동 재고 보충 시 가격 상승률 (%)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <input
                    name="priceIncreasePercentage"
                    type="number"
                    value={item.priceIncreasePercentage}
                    onChange={handleChange}
                    placeholder="10"
                    min="0"
                    max="100"
                    step="0.5"
                    style={{ ...styles.input, width: '120px' }}
                  />
                  <span style={{ fontSize: '16px', color: '#374151', fontWeight: 600 }}>%</span>
                </div>
                <p style={{ ...styles.helpText, display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                  <Lightbulb size={14} strokeWidth={2} style={{ color: '#d97706', flexShrink: 0, marginTop: '2px' }} />
                  <span>
                    재고가 0이 되어 자동으로 초기 재고만큼 보충될 때마다 가격이 설정한 비율만큼 상승합니다.<br />
                    예: 10% 설정 시, 1000{getCurrencyUnit()} → 1100{getCurrencyUnit()} → 1210{getCurrencyUnit()} 순으로 상승
                  </span>
                </p>
              </div>

              {/* 경제이벤트 가격 변동 제외 */}
              <div style={styles.infoSection}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    cursor: "pointer",
                    fontSize: "15px",
                    fontWeight: 600,
                    color: "#0f172a",
                  }}
                >
                  <input
                    type="checkbox"
                    name="excludeFromEconomicEvent"
                    checked={!!item.excludeFromEconomicEvent}
                    onChange={handleChange}
                    style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: '#6366f1' }}
                  />
                  <Gem size={16} strokeWidth={2} style={{ color: '#0284c7' }} />
                  경제이벤트·자동 물가 가격 변동 제외
                </label>
                <p style={styles.helpText}>
                  체크하면 "물가 폭등/안정" 같은 경제이벤트, 매주 금요일 자동 물가, 전체 물가 조정으로 이 아이템의 가격이 바뀌지 않습니다.<br />
                  예: 자유시간처럼 가치가 변하지 않아야 하는 아이템에 사용. 모든 아이템에 체크하면 자동 물가가 바꿀 아이템이 없어요.
                </p>
              </div>

              {/* 상품 설명 */}
              <div style={styles.inputGroup}>
                <label style={styles.label}>상품 설명</label>
                <textarea
                  name="description"
                  value={item.description}
                  onChange={handleChange}
                  placeholder="아이템에 대한 자세한 설명을 입력해주세요."
                  style={styles.textarea}
                />
              </div>

              {/* 🎰 랜덤뽑기 설정 */}
              <div
                style={{
                  marginTop: "20px",
                  padding: "16px",
                  background: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "12px",
                }}
              >
                <label style={styles.label}>아이템 종류</label>
                <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
                  {[
                    { k: "normal", t: "🛍️ 일반 아이템" },
                    { k: "drawFood", t: "🎰 랜덤뽑기 - 간식" },
                    { k: "drawItem", t: "🎁 랜덤뽑기 - 아이템" },
                  ].map(({ k, t }) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      style={{
                        padding: "8px 14px",
                        borderRadius: "999px",
                        cursor: "pointer",
                        fontSize: "14px",
                        fontWeight: 600,
                        border: `1.5px solid ${item.itemKind === k ? "#6366f1" : "#d1d5db"}`,
                        background: item.itemKind === k ? "#eef2ff" : "#fff",
                        color: item.itemKind === k ? "#4338ca" : "#6b7280",
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                {(item.itemKind === "drawFood" || item.itemKind === "drawItem") && (
                  <div style={{ marginTop: "16px" }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        cursor: "pointer",
                        fontSize: "14px",
                        fontWeight: 600,
                        color: "#0f172a",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={item.loseEnabled}
                        onChange={(e) =>
                          setItem((prev) => ({ ...prev, loseEnabled: e.target.checked }))
                        }
                        style={{ width: "18px", height: "18px", accentColor: "#6366f1" }}
                      />
                      💢 꽝 포함 (체크 해제 시 항상 당첨)
                    </label>
                    {item.loseEnabled && (
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "10px" }}>
                        <span style={{ fontSize: "14px", color: "#374151" }}>꽝 확률</span>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          value={item.losePercent}
                          onChange={(e) =>
                            setItem((prev) => ({ ...prev, losePercent: e.target.value }))
                          }
                          style={{ ...styles.input, width: "100px" }}
                        />
                        <span style={{ fontSize: "14px", color: "#374151" }}>
                          % (최대 50% · 나머지는 후보 비중대로 당첨)
                        </span>
                      </div>
                    )}

                    <div style={{ marginTop: "16px" }}>
                      <label style={styles.label}>
                        {item.itemKind === "drawFood" ? "간식 후보" : "아이템 후보"}{" "}
                        (상점 아이템에서 선택 · 당첨되면 이 중 하나가 실제 지급)
                      </label>
                      {candidatePool.length === 0 ? (
                        <p style={{ ...styles.helpText, marginTop: "8px" }}>
                          먼저 상점에 일반 아이템을 등록해야 후보로 선택할 수 있어요.
                        </p>
                      ) : (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                            marginTop: "8px",
                            maxHeight: "260px",
                            overflowY: "auto",
                          }}
                        >
                          {candidatePool.map((it) => {
                            const cand = (item.drawCandidates || []).find(
                              (c) => c.storeItemId === it.id,
                            );
                            const checked = !!cand;
                            const w =
                              cand && Number(cand.weight) > 0 ? Number(cand.weight) : 1;
                            const pct = checked ? (drawWinShare * w) / drawWeightSum : 0;
                            return (
                              <div
                                key={it.id}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "10px",
                                  padding: "10px 12px",
                                  border: `1.5px solid ${checked ? "#6366f1" : "#e5e7eb"}`,
                                  borderRadius: "10px",
                                  background: checked ? "#eef2ff" : "#fff",
                                }}
                              >
                                <div
                                  onClick={() => toggleCandidate(it)}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "10px",
                                    flex: 1,
                                    minWidth: 0,
                                    cursor: "pointer",
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    readOnly
                                    tabIndex={-1}
                                    style={{
                                      width: "18px",
                                      height: "18px",
                                      accentColor: "#6366f1",
                                      pointerEvents: "none",
                                    }}
                                  />
                                  <span style={{ fontSize: "18px" }}>{it.icon || "🎁"}</span>
                                  <span
                                    style={{
                                      flex: 1,
                                      fontSize: "14px",
                                      fontWeight: 600,
                                      color: "#0f172a",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {it.name}
                                  </span>
                                  <span style={{ fontSize: "12px", color: "#64748b" }}>
                                    재고 {it.stock ?? "∞"}
                                  </span>
                                </div>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    flexShrink: 0,
                                    opacity: checked ? 1 : 0.5,
                                  }}
                                >
                                  <span style={{ fontSize: "12px", color: "#64748b" }}>
                                    비중
                                  </span>
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={cand ? cand.weight ?? 1 : ""}
                                    placeholder="1"
                                    onChange={(e) => {
                                      // 미선택 후보의 비중을 건드리면 자동으로 후보에 포함
                                      if (!checked) toggleCandidate(it);
                                      updateWeight(it.id, e.target.value);
                                    }}
                                    style={{ ...styles.input, width: "64px", padding: "6px 8px" }}
                                  />
                                  <span
                                    style={{
                                      fontSize: "12px",
                                      fontWeight: 700,
                                      color: checked ? "#4338ca" : "#94a3b8",
                                      minWidth: "52px",
                                      textAlign: "right",
                                    }}
                                  >
                                    {checked ? `≈ ${pct.toFixed(1)}%` : "—"}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <p style={{ ...styles.helpText, marginTop: "10px" }}>
                        선택 {(item.drawCandidates || []).length}개 · 체크하거나 비중을
                        입력하면 후보에 포함돼요. 비중이 클수록 자주 당첨(옆 % = 실제
                        당첨 확률). 당첨 시 해당 아이템이 실제 지급되고 재고가 1
                        차감됩니다.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 하단 버튼 영역 */}
            <div style={styles.buttonGroup}>
              <label style={{ ...styles.checkboxWrapper, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  name="available"
                  checked={item.available}
                  onChange={handleChange}
                  style={styles.checkbox}
                />
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: item.available ? '#059669' : '#dc2626',
                  padding: '6px 12px',
                  borderRadius: '999px',
                  backgroundColor: item.available ? '#ecfdf5' : '#fef2f2',
                  border: `1px solid ${item.available ? '#a7f3d0' : '#fecaca'}`
                }}>
                  <Circle
                    size={8}
                    fill={item.available ? '#10b981' : '#ef4444'}
                    strokeWidth={0}
                  />
                  {item.available ? "판매중" : "판매중지"}
                </span>
              </label>

              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                {isEditing && (
                  <button
                    type="button"
                    onClick={handleCancel}
                    style={{ ...styles.button, ...styles.secondaryButton }}
                  >
                    <XIcon size={15} strokeWidth={2.2} />
                    취소
                  </button>
                )}
                <button
                  type="submit"
                  style={{ ...styles.button, ...styles.primaryButton }}
                >
                  {isEditing ? (
                    <>
                      <Check size={16} strokeWidth={2.5} />
                      수정 완료
                    </>
                  ) : (
                    <>
                      <Plus size={16} strokeWidth={2.5} />
                      아이템 추가
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default AdminItemPage;
