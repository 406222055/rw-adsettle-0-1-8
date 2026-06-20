const form = document.querySelector("#quoteForm");
const list = document.querySelector("#campaignList");
const template = document.querySelector("#campaignTemplate");
const message = document.querySelector("#message");
const refreshBtn = document.querySelector("#refreshBtn");
const quotePreview = document.querySelector("#quotePreview");
const reviseModal = document.querySelector("#reviseModal");
const reviseForm = document.querySelector("#reviseForm");
const revisePreview = document.querySelector("#revisePreview");
const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const number = new Intl.NumberFormat("zh-CN");

const statusLabels = {
  quoted: "已报价",
  executing: "执行中",
  settlement_pending: "待确认结算",
  settled: "已结算"
};

const lockHints = {
  executing: "执行中：报价已锁定，不可修订",
  settlement_pending: "待确认结算：报价已锁定，不可修订",
  settled: "已结算：报价已锁定，不可修订"
};

let currentReviseId = null;
let currentReviseSnapshot = null;

function readQuoteForm() {
  const data = new FormData(form);
  return {
    clientName: data.get("clientName").trim(),
    campaignName: data.get("campaignName").trim(),
    channel: data.get("channel"),
    startDate: data.get("startDate"),
    endDate: data.get("endDate"),
    unitPrice: Number(data.get("unitPrice")),
    quotedQuantity: Number(data.get("quotedQuantity"))
  };
}

function readReviseForm() {
  const data = new FormData(reviseForm);
  return {
    unitPrice: Number(data.get("unitPrice")),
    quotedQuantity: Number(data.get("quotedQuantity"))
  };
}

function updatePreview() {
  const payload = readQuoteForm();
  const total = payload.unitPrice * payload.quotedQuantity;
  quotePreview.textContent = Number.isFinite(total) ? money.format(total) : money.format(0);
}

function updateRevisePreview() {
  const payload = readReviseForm();
  const total = payload.unitPrice * payload.quotedQuantity;
  revisePreview.textContent = Number.isFinite(total) ? money.format(total) : money.format(0);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

function showMessage(text, isError = false, asHTML = false) {
  if (asHTML) {
    message.innerHTML = text;
  } else {
    message.textContent = text;
  }
  message.classList.toggle("error", isError);
}

async function loadCampaigns(highlightId = null) {
  const data = await request("/api/campaigns");
  renderCampaigns(data.campaigns || [], highlightId);
}

function renderCampaigns(campaigns, highlightId = null) {
  list.textContent = "";
  const counts = { quoted: 0, executing: 0, settlement_pending: 0, settled: 0 };
  campaigns.forEach((item) => {
    counts[item.status] = (counts[item.status] || 0) + 1;
    list.appendChild(renderCampaign(item));
  });
  document.querySelector("#quotedCount").textContent = counts.quoted;
  document.querySelector("#executingCount").textContent = counts.executing;
  document.querySelector("#pendingCount").textContent = counts.settlement_pending;
  document.querySelector("#settledCount").textContent = counts.settled;

  if (highlightId) {
    const card = list.querySelector(`.campaign-card[data-id="${highlightId}"]`);
    if (card) {
      card.classList.add("updated-flash");
      card.querySelectorAll(".metric-value").forEach((el) => {
        el.classList.add("flash-value");
      });
      setTimeout(() => {
        card.classList.remove("updated-flash");
        card.querySelectorAll(".metric-value").forEach((el) => {
          el.classList.remove("flash-value");
        });
      }, 1700);
    }
  }
}

function renderCampaign(item) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.dataset.id = item.id;
  node.querySelector("h3").textContent = item.campaignName;
  node.querySelector(".meta").textContent = `${item.clientName} · ${item.channel} · ${item.startDate} 至 ${item.endDate}`;

  const pill = node.querySelector(".status-pill");
  pill.textContent = statusLabels[item.status] || item.status;
  if (item.status === "settlement_pending") pill.classList.add("pending");
  if (item.status === "settled") pill.classList.add("settled");

  const quoteAmountEl = node.querySelector(".quote-amount");
  const unitPriceEl = node.querySelector(".unit-price");
  const quotedQtyEl = node.querySelector(".quoted-qty");
  quoteAmountEl.textContent = money.format(item.quoteAmount || 0);
  quoteAmountEl.classList.add("metric-value");
  unitPriceEl.textContent = money.format(item.unitPrice || 0);
  unitPriceEl.classList.add("metric-value");
  quotedQtyEl.textContent = number.format(item.quotedQuantity || 0);
  quotedQtyEl.classList.add("metric-value");

  node.querySelector(".settlement-amount").textContent = money.format(item.settlementAmount || 0);
  node.querySelector(".executed-qty").textContent = number.format(item.executedQuantity || 0);
  node.querySelector(".note").textContent = item.executionNote || "尚未登记执行说明。";

  const reviseBtn = node.querySelector(".revise-btn");
  const lockHint = node.querySelector(".lock-hint");
  const canRevise = item.status === "quoted";
  reviseBtn.disabled = !canRevise;
  if (canRevise) {
    lockHint.textContent = "";
  } else {
    lockHint.textContent = lockHints[item.status] || "当前状态不可修订";
  }
  reviseBtn.addEventListener("click", () => openReviseModal(item));

  const executionForm = node.querySelector(".execution-form");
  const qty = executionForm.elements.executedQuantity;
  const note = executionForm.elements.executionNote;
  qty.value = item.executedQuantity || "";
  note.value = item.executionNote || "";

  const disabled = item.status === "settled";
  qty.disabled = disabled;
  note.disabled = disabled;
  executionForm.querySelector("button[type='submit']").disabled = disabled;
  node.querySelector(".settle-btn").disabled = disabled || !item.executedQuantity;
  node.querySelector(".confirm-btn").disabled = item.status !== "settlement_pending";

  executionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await request(`/api/campaigns/${item.id}/execution`, {
        method: "PUT",
        body: JSON.stringify({
          executedQuantity: Number(qty.value),
          executionNote: note.value.trim()
        })
      });
      showMessage("执行数据已保存。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".settle-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/settlement`, { method: "POST", body: "{}" });
      showMessage("结算单已生成。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".confirm-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/confirm`, { method: "POST", body: "{}" });
      showMessage("结算已确认。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  return node;
}

function openReviseModal(item) {
  currentReviseId = item.id;
  currentReviseSnapshot = {
    clientName: item.clientName,
    campaignName: item.campaignName,
    unitPrice: item.unitPrice,
    quotedQuantity: item.quotedQuantity,
    quoteAmount: item.quoteAmount
  };
  reviseForm.elements.unitPrice.value = item.unitPrice;
  reviseForm.elements.quotedQuantity.value = item.quotedQuantity;
  updateRevisePreview();
  reviseModal.classList.remove("hidden");
}

function closeReviseModal() {
  currentReviseId = null;
  currentReviseSnapshot = null;
  reviseModal.classList.add("hidden");
}

reviseModal.addEventListener("click", (event) => {
  if (event.target.dataset.close === "modal") {
    closeReviseModal();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !reviseModal.classList.contains("hidden")) {
    closeReviseModal();
  }
});

reviseForm.addEventListener("input", updateRevisePreview);

reviseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentReviseId) return;
  const before = currentReviseSnapshot;
  try {
    const updated = await request(`/api/campaigns/${currentReviseId}/revise`, {
      method: "PUT",
      body: JSON.stringify(readReviseForm())
    });
    const priceChanged = before && before.unitPrice !== updated.unitPrice;
    const qtyChanged = before && before.quotedQuantity !== updated.quotedQuantity;
    const amountChanged = before && before.quoteAmount !== updated.quoteAmount;
    const title = before
      ? `报价修订已保存 · ${before.clientName} · ${before.campaignName}`
      : "报价修订已保存";

    let rows = "";
    if (priceChanged) {
      rows += `<span class="change-row">单价：<strong>${money.format(before.unitPrice)}</strong><span class="arrow">→</span><strong>${money.format(updated.unitPrice)}</strong></span>`;
    }
    if (qtyChanged) {
      rows += `<span class="change-row">数量：<strong>${number.format(before.quotedQuantity)}</strong><span class="arrow">→</span><strong>${number.format(updated.quotedQuantity)}</strong></span>`;
    }
    if (amountChanged) {
      rows += `<span class="change-row">报价金额：<strong>${money.format(before.quoteAmount || 0)}</strong><span class="arrow">→</span><strong>${money.format(updated.quoteAmount || 0)}</strong></span>`;
    }
    const summary = `<div class="revise-summary"><strong>${title}</strong><br>${rows || "未检测到数值变更。"}</div>`;
    showMessage(summary, false, true);

    const highlightId = currentReviseId;
    closeReviseModal();
    await loadCampaigns(highlightId);
  } catch (error) {
    showMessage(error.message, true);
  }
});

form.addEventListener("input", updatePreview);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await request("/api/campaigns", {
      method: "POST",
      body: JSON.stringify(readQuoteForm())
    });
    showMessage("报价已创建。");
    await loadCampaigns();
  } catch (error) {
    showMessage(error.message, true);
  }
});

refreshBtn.addEventListener("click", async () => {
  try {
    await loadCampaigns();
    showMessage("数据已刷新。");
  } catch (error) {
    showMessage(error.message, true);
  }
});

updatePreview();
loadCampaigns().catch((error) => showMessage(error.message, true));
