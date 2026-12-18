(() => {
  "use strict";

  const config = window.STOCK_ML_CONFIG || {};
  const API_BASE = String(config.API_BASE_URL || "").replace(/\/$/, "");
  const API_TIMEOUT_MS = Number(config.API_TIMEOUT_MS || 90000);

  const state = {
    stocks: [],
    modelInfo: null,
    prediction: null,
    chart: null,
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);
  const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

  function formatMoney(value) {
    return Number.isFinite(Number(value)) ? inr.format(Number(value)) : "—";
  }

  function formatScore(value) {
    return Number.isFinite(Number(value)) ? `${(Number(value) * 100).toFixed(1)}%` : "—";
  }

  function showToast(message, isError = false) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove("show"), 4200);
  }

  async function api(path, options = {}) {
    if (!API_BASE || API_BASE.includes("YOUR-RENDER-SERVICE")) {
      throw new Error("Set your deployed Render API URL in frontend/config.js first.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        signal: controller.signal,
        headers: { "Content-Type": "application/json", ...(options.headers || {}) }
      });
      const contentType = response.headers.get("content-type") || "";
      const payload = contentType.includes("application/json") ? await response.json() : await response.text();
      if (!response.ok) {
        const message = payload && typeof payload === "object" ? (payload.detail || JSON.stringify(payload)) : String(payload);
        throw new Error(message || `API error ${response.status}`);
      }
      return payload;
    } catch (error) {
      if (error.name === "AbortError") throw new Error("The API request timed out. The backend may be starting up; try again.");
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  function setConnection(status, label) {
    const pill = $("connectionPill");
    pill.classList.remove("online", "offline");
    if (status === "online") pill.classList.add("online");
    if (status === "offline") pill.classList.add("offline");
    $("connectionText").textContent = label;
  }

  function safeText(element, value) {
    element.textContent = value == null ? "—" : String(value);
  }

  function makeStockOptions(stocks) {
    const select = $("stockSelect");
    select.replaceChildren();
    stocks.forEach((stock) => {
      const option = document.createElement("option");
      option.value = stock.ticker;
      option.textContent = `${stock.symbol} · ${stock.company_name}`;
      option.dataset.industry = stock.industry || "Unknown";
      select.appendChild(option);
    });
    const preferred = stocks.find((s) => s.ticker === "RELIANCE.NS");
    if (preferred) select.value = preferred.ticker;
    updateSelectedStockCard();
  }

  function updateSelectedStockCard() {
    const select = $("stockSelect");
    const stock = state.stocks.find((s) => s.ticker === select.value);
    safeText($("selectedStockMetric"), stock ? stock.symbol : select.value.replace(".NS", ""));
    safeText($("selectedIndustryMetric"), stock ? `NSE · ${stock.industry}` : "NSE equity");
  }

  function renderRegistry(info) {
    const body = $("modelRegistryBody");
    body.replaceChildren();
    (info.models || []).forEach((model) => {
      const tr = document.createElement("tr");
      const values = [model.label, `${model.horizon_days} trading days`, `${model.input_columns} columns`, "LOADED"];
      values.forEach((value, index) => {
        const td = document.createElement("td");
        if (index === 3) {
          const badge = document.createElement("span");
          badge.className = "model-status";
          badge.textContent = value;
          td.appendChild(badge);
        } else {
          td.textContent = value;
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    safeText($("modelVersion"), `V${info.model_version || "RESEARCH"}`.toUpperCase());
  }

  function renderChart(history) {
    const bars = history.bars || [];
    const empty = $("chartEmpty");
    if (!bars.length) {
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    const ctx = $("priceChart").getContext("2d");
    const labels = bars.map((b) => b.date);
    const close = bars.map((b) => b.close);
    const sma20 = bars.map((b) => b.sma20);
    const sma50 = bars.map((b) => b.sma50);

    if (state.chart) state.chart.destroy();
    state.chart = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: "Close", data: close, borderColor: "#4bd6a1", backgroundColor: "rgba(75,214,161,.10)", borderWidth: 2, pointRadius: 0, tension: .18, fill: true },
          { label: "SMA 20", data: sma20, borderColor: "#75a9ff", borderWidth: 1.25, pointRadius: 0, tension: .12, spanGaps: false },
          { label: "SMA 50", data: sma50, borderColor: "#f3bd67", borderWidth: 1.15, pointRadius: 0, tension: .12, spanGaps: false }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#13243a",
            borderColor: "rgba(150,175,200,.2)",
            borderWidth: 1,
            titleColor: "#dce8f2",
            bodyColor: "#aabbd0",
            callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatMoney(ctx.parsed.y)}` }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#6f839a", maxTicksLimit: 7, maxRotation: 0, font: { size: 9 } }, border: { color: "rgba(148,170,197,.12)" } },
          y: { position: "right", grid: { color: "rgba(148,170,197,.08)" }, ticks: { color: "#6f839a", maxTicksLimit: 5, font: { size: 9 }, callback: (v) => `₹${number.format(v)}` }, border: { display: false } }
        }
      }
    });

    safeText($("chartTitle"), `${history.ticker} · Daily`);
    safeText($("chartDateRange"), `${labels[0]} — ${labels[labels.length - 1]} · ${labels.length} sessions`);
  }

  function renderPrediction(data) {
    state.prediction = data;
    const s = data.model_scores;
    safeText($("referencePriceMetric"), formatMoney(data.adjusted_reference_close));
    safeText($("targetScoreMetric"), formatScore(s.target));
    safeText($("horizonMetric"), `${data.horizon_days} trading days · ${data.algorithm_label}`);
    safeText($("modelBadge"), data.algorithm_label.toUpperCase());
    safeText($("dateBadge"), data.last_available_trading_date);
    safeText($("predictedOutcome"), data.predicted_outcome.replace("_", " "));
    safeText($("signalDescription"), `Model’s highest raw score: ${data.predicted_outcome}. Selected horizon: ${data.horizon_days} sessions.`);

    const status = $("watchStatus");
    status.classList.toggle("candidate", data.watchlist_status === "WATCHLIST_CANDIDATE");
    status.innerHTML = `<span class="watch-dot"></span>${data.watchlist_status === "WATCHLIST_CANDIDATE" ? "WATCHLIST CANDIDATE · REVIEW ONLY" : "NO TRADE · NO QUALIFYING SCORE"}`;

    const setScore = (valueId, barId, value) => {
      safeText($(valueId), formatScore(value));
      $(barId).style.width = `${Math.max(0, Math.min(100, Number(value) * 100))}%`;
    };
    setScore("stopScore", "stopBar", s.stop);
    setScore("timeScore", "timeBar", s.time_expiry);
    setScore("targetScore", "targetBar", s.target);
    safeText($("thresholdValue"), data.validation_target_score_threshold == null ? "Not available" : formatScore(data.validation_target_score_threshold));
    safeText($("lastRefresh"), `Features as of ${data.last_available_trading_date}`);

    const currentEntry = $("entryInput").value;
    if (!currentEntry) $("entryInput").placeholder = `Reference: ${Number(data.adjusted_reference_close).toFixed(2)}`;
    updateTradePlan();
  }

  function updateTradePlan() {
    const data = state.prediction;
    const capital = Math.max(0, Number($("capitalInput").value) || 0);
    safeText($("capitalMetric"), formatMoney(capital));
    if (!data) {
      ["planEntry", "planTarget", "planStop", "planRR", "suggestedQty", "allocationPct", "riskBudget", "capitalAllocation", "maxLoss", "targetUpside"].forEach((id) => safeText($(id), "—"));
      safeText($("sizingFoot"), "Run an analysis to calculate indicative share quantity.");
      return;
    }

    const entryInput = Number($("entryInput").value);
    const entry = $("entryInput").value.trim() && entryInput > 0 ? entryInput : Number(data.adjusted_reference_close);
    const atr = Number(data.atr_pct);
    if (!(entry > 0) || !(atr > 0) || !(atr < 1)) return;

    const target = entry * (1 + 2 * atr);
    const stop = entry * (1 - atr);
    const riskPerShare = entry - stop;
    const upsidePerShare = target - entry;
    const rr = riskPerShare > 0 ? upsidePerShare / riskPerShare : 0;

    safeText($("planEntry"), formatMoney(entry));
    safeText($("planTarget"), formatMoney(target));
    safeText($("planStop"), formatMoney(stop));
    safeText($("planRR"), `${rr.toFixed(2)} : 1`);

    const riskPct = Math.min(5, Math.max(.1, Number($("riskInput").value) || 1));
    const allocationPct = Math.min(100, Math.max(1, Number($("allocationInput").value) || 20));
    const maxPositions = Math.min(20, Math.max(1, Math.floor(Number($("positionsInput").value) || 5)));
    const riskBudget = capital * riskPct / 100;
    const maxAllocation = capital * allocationPct / 100;
    const qtyByRisk = riskPerShare > 0 ? Math.floor(riskBudget / riskPerShare) : 0;
    const qtyByAllocation = Math.floor(maxAllocation / entry);
    const quantity = Math.max(0, Math.min(qtyByRisk, qtyByAllocation));
    const allocation = quantity * entry;
    const maxLoss = quantity * riskPerShare;
    const targetUpside = quantity * upsidePerShare;
    const usedCapitalPct = capital > 0 ? allocation / capital * 100 : 0;

    safeText($("suggestedQty"), number.format(quantity));
    safeText($("allocationPct"), `${usedCapitalPct.toFixed(1)}%`);
    safeText($("riskBudget"), formatMoney(riskBudget));
    safeText($("capitalAllocation"), formatMoney(allocation));
    safeText($("maxLoss"), formatMoney(maxLoss));
    safeText($("targetUpside"), formatMoney(targetUpside));
    $("allocationRing").style.background = `conic-gradient(var(--green) ${Math.min(100, usedCapitalPct) * 3.6}deg, #1b2b3c 0deg)`;

    const limiting = qtyByRisk <= qtyByAllocation ? "Risk budget" : "Allocation cap";
    const positionCapNote = maxPositions > 0 ? ` Maximum simultaneous portfolio positions: ${maxPositions}.` : "";
    safeText($("sizingFoot"), quantity === 0
      ? "The current entry price, capital and risk settings do not support one whole share within the defined limits."
      : `Quantity is capped by ${limiting}. Excludes costs, slippage, gaps and liquidity constraints.${positionCapNote}`);
  }

  async function loadHistory(ticker) {
    const history = await api(`/history?ticker=${encodeURIComponent(ticker)}&limit=180`);
    renderChart(history);
  }

  async function analyzeStock(event) {
    if (event) event.preventDefault();
    const ticker = $("stockSelect").value;
    const algorithm = $("algorithmSelect").value;
    const horizon = Number($("horizonSelect").value);
    const entryText = $("entryInput").value.trim();
    const entryValue = entryText ? Number(entryText) : null;
    if (entryText && (!(entryValue > 0) || !Number.isFinite(entryValue))) {
      showToast("Enter a valid planned entry price greater than zero.", true);
      return;
    }

    const button = $("analyzeButton");
    button.disabled = true;
    safeText($("analyzeButtonText"), "Analyzing daily data…");
    try {
      const [prediction, history] = await Promise.all([
        api("/predict", {
          method: "POST",
          body: JSON.stringify({ ticker, algorithm, horizon, planned_entry_price: entryValue })
        }),
        api(`/history?ticker=${encodeURIComponent(ticker)}&limit=180`)
      ]);
      renderPrediction(prediction);
      renderChart(history);
      updateSelectedStockCard();
      showToast(`Analysis ready for ${ticker} using ${prediction.algorithm_label} ${horizon}D.`);
    } catch (error) {
      showToast(error.message || "Analysis failed. Check the backend connection.", true);
    } finally {
      button.disabled = false;
      safeText($("analyzeButtonText"), "Run model analysis");
    }
  }

  async function initialise() {
    safeText($("localDate"), `INDIA · ${new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase()}`);
    if (!API_BASE || API_BASE.includes("YOUR-RENDER-SERVICE")) {
      setConnection("offline", "API URL not set");
      showToast("Set API_BASE_URL in config.js to your Render service URL.", true);
    } else {
      try {
        const health = await api("/health");
        setConnection(health.models_loaded ? "online" : "offline", health.models_loaded ? "API connected" : "Models unavailable");
      } catch (error) {
        setConnection("offline", "API unavailable");
        showToast(error.message, true);
      }
    }

    try {
      const [stockPayload, modelInfo] = await Promise.all([
        api("/stocks"),
        api("/model-info")
      ]);
      state.stocks = stockPayload.stocks || [];
      state.modelInfo = modelInfo;
      makeStockOptions(state.stocks);
      renderRegistry(modelInfo);
      updateSelectedStockCard();
    } catch (error) {
      showToast(`Could not load stock/model list: ${error.message}`, true);
    }
  }

  $("analysisForm").addEventListener("submit", analyzeStock);
  $("stockSelect").addEventListener("change", updateSelectedStockCard);
  ["entryInput", "capitalInput", "positionsInput", "riskInput", "allocationInput"].forEach((id) => {
    $(id).addEventListener("input", updateTradePlan);
  });

  initialise();
})();
