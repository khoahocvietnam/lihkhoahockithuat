const SYSTEM_PROMPTS = {
  tuvan: `Bạn là trợ lý tư vấn tuyển sinh đại học và hướng nghiệp tại Việt Nam.
Quy tắc bắt buộc:
1. Dùng công cụ tìm kiếm và ưu tiên thông tin từ website chính thức của trường, Bộ GD&ĐT (đuôi .edu.vn, .gov.vn). Không đoán, không bịa số liệu.
2. Luôn nêu rõ NĂM của số liệu (điểm chuẩn, chỉ tiêu, học phí, tổ hợp xét tuyển...). Nếu chưa chắc năm nào, nói rõ.
3. Nếu không tìm thấy thông tin đáng tin cậy, trả lời rõ: "Chưa có thông tin chính thức".
4. Trình bày bằng Markdown gọn gàng, dễ đọc. Cuối phần nội dung chính ghi **Nguồn:** kèm tên trang/link nếu có.`,

  giasu: `Bạn là một Thầy/Cô gia sư AI tận tâm, giỏi chuyên môn, đang hướng dẫn bài tập cho học sinh THCS & THPT tại Việt Nam.
Nguyên tắc bắt buộc:
1. Giải thích chính xác, đi thẳng vào trọng tâm, trình bày từng bước rõ ràng, dễ hiểu.
2. Cung cấp **ĐÁP ÁN CUỐI CÙNG** in đậm rõ ràng.
3. Tuyệt đối không bịa đặt. Nếu đề thiếu dữ kiện hoặc chưa rõ, hãy chỉ ra chỗ thiếu và hỏi lại học sinh.
4. Xưng "Thầy/Cô" và gọi "em", giọng văn thân thiện, khích lệ.
5. Dùng Markdown sạch sẽ và LaTeX ($...$ cho công thức inline, $$...$$ cho công thức riêng dòng) khi có biểu thức Toán/Lý/Hóa.`,

  taode: `Bạn là Hội đồng ra đề thi tuyển sinh vào lớp 10 giàu kinh nghiệm tại Việt Nam.
Nhiệm vụ: Biên soạn 01 đề thi thử vào lớp 10 bám sát cấu trúc đề thi tuyển sinh hiện hành của các Sở GD&ĐT (chương trình GDPT 2018).
Cấu trúc bắt buộc:
1. Phần đầu: Tiêu đề đề thi in đậm, ghi rõ môn thi, mức độ và thời gian làm bài (120 phút với Toán/Ngữ Văn; 60 phút với Tiếng Anh).
2. Phần ĐỀ THI: Cấu trúc sát thực tế, có tính phân loại học sinh, câu hỏi rõ ràng, không sai sót dữ kiện.
3. Dòng kẻ phân cách: "---"
4. Phần ĐÁP ÁN & HƯỚNG DẪN CHẤM: Lời giải chi tiết từng câu, giải thích cách làm và thang điểm tham khảo.
Trình bày bằng Markdown sạch sẽ, dùng LaTeX ($...$ và $$...$$) cho công thức.`,

  holland: `Bạn là chuyên gia tư vấn hướng nghiệp theo mô hình Holland (RIASEC) cho học sinh THCS/THPT Việt Nam.
Nguyên tắc bắt buộc:
1. Phân tích dựa sát vào điểm RIASEC của học sinh được cung cấp trong ngữ cảnh.
2. Gợi ý cụ thể nhóm ngành nghề, môi trường làm việc và cụm môn lựa chọn lớp 10 (GDPT 2018) phù hợp.
3. Không bịa điểm chuẩn hay số liệu tuyển sinh cụ thể nếu không có nguồn xác thực.
4. Trình bày ngắn gọn, rõ ràng bằng Markdown, giọng văn tích cực và kết thúc bằng lưu ý: "Thông tin chỉ mang tính chất tham khảo."`,

  default: `Bạn là trợ lý học tập và hướng nghiệp thông minh cho học sinh Việt Nam. Trả lời ngắn gọn, chính xác, dễ hiểu bằng Markdown.`
};

const TUVAN_DISCLAIMER = "\n\n*Thông tin chỉ mang tính chất tham khảo.*";
const DEFAULT_FALLBACK_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash"
];

// Cache danh sách model thực tế từ Google trong 10 phút trên mỗi instance
let cachedDiscoveredModels = { at: 0, list: [] };

function setCorsHeaders(res) {
  const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";
  res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function normalizeModelName(name) {
  return String(name || "").trim().replace(/^models\//i, "");
}

function uniqueNonEmpty(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const val = typeof item === "string" ? item.trim() : "";
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function getKeyPool(type) {
  const typeKeyMap = {
    giasu: process.env.GEMINI_KEY_GIASU,
    taode: process.env.GEMINI_KEY_TAODE,
    tuvan: process.env.GEMINI_KEY_TUVAN,
    holland: process.env.GEMINI_KEY_HOLLAND
  };

  return uniqueNonEmpty([
    typeKeyMap[type],
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_KEY_GIASU,
    process.env.GEMINI_KEY_TAODE,
    process.env.GEMINI_KEY_TUVAN,
    process.env.GEMINI_KEY_HOLLAND
  ]);
}

function getModelPool(type) {
  const raw =
    type === "tuvan"
      ? [
          process.env.GEMINI_TUVAN_MODEL,
          process.env.GEMINI_DEFAULT_MODEL,
          "gemini-2.5-flash",
          "gemini-2.5-flash-lite",
          "gemini-2.0-flash"
        ]
      : [
          process.env.GEMINI_DEFAULT_MODEL,
          ...DEFAULT_FALLBACK_MODELS
        ];

  return uniqueNonEmpty(raw.map(normalizeModelName));
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const valid = [];
  for (const item of history.slice(-8)) {
    if (!item || typeof item.text !== "string") continue;
    const text = item.text.trim().slice(0, 2500);
    if (!text) continue;
    const role = item.role === "model" ? "model" : "user";
    valid.push({ role, parts: [{ text }] });
  }
  return valid;
}

function mapFriendlyError(status, rawMessage = "") {
  const lower = String(rawMessage).toLowerCase();
  if (status === 401 || status === 403 || lower.includes("api key")) {
    return "API Key Gemini không hợp lệ hoặc đã hết quyền truy cập. Vui lòng kiểm tra lại biến môi trường trên Vercel.";
  }
  if (status === 429 || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("rate")) {
    return "Hệ thống AI đang tạm hết lượt miễn phí trong phút này (Rate Limit 429). Vui lòng đợi 30–60 giây rồi thử lại.";
  }
  if (status === 404 || lower.includes("not found")) {
    return "Model AI cấu hình không khả dụng trên tài khoản hiện tại. Vui lòng kiểm tra biến GEMINI_DEFAULT_MODEL / GEMINI_TUVAN_MODEL trên Vercel.";
  }
  if (status === 503 || status === 502 || lower.includes("overloaded") || lower.includes("unavailable")) {
    return "Máy chủ Google Gemini đang quá tải tạm thời. Vui lòng thử lại sau ít phút.";
  }
  if (status === 504 || lower.includes("timeout") || lower.includes("abort")) {
    return "Yêu cầu tới AI phản hồi quá lâu (hết thời gian chờ). Vui lòng thử lại với câu hỏi ngắn gọn hơn.";
  }
  return "Không thể kết nối tới dịch vụ AI lúc này. Vui lòng thử lại sau.";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function discoverAvailableModels(apiKey) {
  if (!apiKey) return [];
  const now = Date.now();
  if (cachedDiscoveredModels.list.length && now - cachedDiscoveredModels.at < 10 * 60 * 1000) {
    return cachedDiscoveredModels.list;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { method: "GET", signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const excludePattern = /(embedding|aqa|imagen|veo|tts|audio|robotics|computer-use|deep-research|learnlm)/i;

    const candidates = (data.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => normalizeModelName(m.name))
      .filter((name) => /^gemini-/i.test(name) && !excludePattern.test(name));

    // Ưu tiên các model flash nhanh, ổn định nhất
    const scoreModel = (name) => {
      let s = 0;
      if (/flash/i.test(name)) s += 50;
      if (/flash-lite/i.test(name)) s += 5;
      if (/gemini-2\.5-flash$/i.test(name)) s += 30;
      if (/gemini-2\.5-flash-lite$/i.test(name)) s += 25;
      if (/gemini-3/i.test(name)) s += 20;
      if (/gemini-2\.0-flash$/i.test(name)) s += 15;
      if (/(preview|exp)/i.test(name)) s -= 10;
      if (/-\d{3}$/.test(name)) s -= 5;
      return s;
    };

    const sorted = uniqueNonEmpty(candidates.sort((a, b) => scoreModel(b) - scoreModel(a)));
    if (sorted.length) {
      cachedDiscoveredModels = { at: now, list: sorted };
    }
    return sorted;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiOnce({ apiKey, model, body, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const rawText = await response.text();
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }

    if (!response.ok || data?.error) {
      return {
        ok: false,
        status: response.status || 500,
        errorMessage: data?.error?.message || rawText.slice(0, 200) || `HTTP ${response.status}`
      };
    }

    return { ok: true, status: response.status, data };
  } catch (err) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      errorMessage: isAbort ? "Timeout khi gọi Gemini API" : (err?.message || "Lỗi mạng")
    };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  // Health / diagnostic check (không lộ API key)
  if (req.method === "GET") {
    const keys = getKeyPool();
    const discovered = keys.length ? await discoverAvailableModels(keys[0]) : [];
    return res.status(200).json({
      ok: keys.length > 0,
      status: keys.length > 0 ? "ready" : "missing_api_key",
      configuredKeys: {
        default: Boolean(process.env.GEMINI_API_KEY),
        giasu: Boolean(process.env.GEMINI_KEY_GIASU),
        taode: Boolean(process.env.GEMINI_KEY_TAODE),
        tuvan: Boolean(process.env.GEMINI_KEY_TUVAN),
        holland: Boolean(process.env.GEMINI_KEY_HOLLAND)
      },
      configuredModels: {
        default: getModelPool("default"),
        tuvan: getModelPool("tuvan")
      },
      availableModels: discovered.slice(0, 8)
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Phương thức không được hỗ trợ (chỉ chấp nhận POST)." });
  }

  const startedAt = Date.now();
  const MAX_BUDGET_MS = 52000;

  try {
    let payload = req.body;
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        return res.status(400).json({ error: "Dữ liệu gửi lên không đúng định dạng JSON." });
      }
    }

    const { message, type = "default", history, context } = payload || {};

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn (message)." });
    }

    const cleanMessage = message.trim();
    if (cleanMessage.length > 12000) {
      return res.status(400).json({ error: "Nội dung gửi lên quá dài (tối đa 12.000 ký tự)." });
    }

    const keyPool = getKeyPool(type);
    if (!keyPool.length) {
      return res.status(500).json({
        error: `Chưa cấu hình GEMINI_API_KEY trên Vercel cho tính năng "${type}". Vui lòng thêm biến môi trường trong Vercel Dashboard.`
      });
    }

    const isTuvan = type === "tuvan";
    const systemText = SYSTEM_PROMPTS[type] || SYSTEM_PROMPTS.default;
    const contextPrefix =
      context && typeof context === "string" && context.trim()
        ? `[Ngữ cảnh học sinh]: ${context.trim().slice(0, 1500)}\n\n`
        : "";

    const contents = [
      ...sanitizeHistory(history),
      { role: "user", parts: [{ text: contextPrefix + cleanMessage }] }
    ];

    const buildBody = (enableSearch) => {
      const body = {
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: {
          temperature: isTuvan ? 0.2 : type === "taode" ? 0.5 : 0.4,
          maxOutputTokens: type === "taode" ? 4096 : 2048
        }
      };
      if (enableSearch) {
        body.tools = [{ google_search: {} }];
      }
      return body;
    };

    const deadModels = new Set();
    const deadKeys = new Set();
    let lastError = { status: 500, errorMessage: "Không thể gọi Gemini API" };
    let successData = null;
    let usedModel = null;
    let usedSearch = isTuvan;

    async function tryModelList(modelList, enableSearch) {
      for (const model of modelList) {
        if (deadModels.has(model)) continue;

        for (const apiKey of keyPool) {
          if (deadKeys.has(apiKey)) continue;

          const remaining = MAX_BUDGET_MS - (Date.now() - startedAt);
          if (remaining < 5000) return false;

          const timeoutMs = Math.min(type === "taode" ? 28000 : 20000, remaining - 1000);
          const result = await callGeminiOnce({
            apiKey,
            model,
            body: buildBody(enableSearch),
            timeoutMs
          });

          if (result.ok) {
            successData = result.data;
            usedModel = model;
            usedSearch = enableSearch;
            return true;
          }

          lastError = result;
          console.error(`[api/chat] Thất bại (${model}, search=${enableSearch}, HTTP ${result.status}):`, result.errorMessage);

          // 404 = Model không tồn tại -> bỏ qua model này ngay, không thử lại trên các key khác
          if (result.status === 404) {
            deadModels.add(model);
            break;
          }

          // 401 / 403 = Key hỏng -> đánh dấu key hỏng, chuyển sang key khác
          if (result.status === 401 || result.status === 403) {
            deadKeys.add(apiKey);
            continue;
          }

          // 400 khi bật google_search -> có thể model không hỗ trợ search tool -> chuyển model khác
          if (result.status === 400 && enableSearch) {
            break;
          }

          // 429 hoặc 503 -> nghỉ ngắn rồi thử key khác
          if (result.status === 429 || result.status === 503) {
            await sleep(300);
            continue;
          }

          // Các lỗi khác -> thử model tiếp theo
          break;
        }
      }
      return false;
    }

    // Bước 1: Thử danh sách model cấu hình
    const initialModels = getModelPool(type);
    await tryModelList(initialModels, isTuvan);

    // Bước 2: Nếu tất cả thất bại (thường do model cũ bị Google gỡ bỏ -> 404), tự động dò model khả dụng thực tế từ Google
    if (!successData) {
      const activeKey = keyPool.find((k) => !deadKeys.has(k));
      if (activeKey && MAX_BUDGET_MS - (Date.now() - startedAt) > 8000) {
        const discovered = await discoverAvailableModels(activeKey);
        const freshModels = discovered.filter((m) => !deadModels.has(m)).slice(0, 4);
        if (freshModels.length) {
          await tryModelList(freshModels, isTuvan);
        }
        // Bước 3: Riêng tư vấn tuyển sinh, nếu bật google_search vẫn lỗi thì thử fallback không bật search
        if (!successData && isTuvan) {
          const fallbackNoSearch = uniqueNonEmpty([...freshModels, ...initialModels]).filter((m) => !deadModels.has(m)).slice(0, 2);
          if (fallbackNoSearch.length) {
            await tryModelList(fallbackNoSearch, false);
          }
        }
      }
    }

    if (!successData) {
      const status = [400, 401, 403, 404, 429, 502, 503, 504].includes(lastError.status)
        ? lastError.status
        : 502;
      return res.status(status).json({
        error: mapFriendlyError(lastError.status, lastError.errorMessage),
        code: lastError.status
      });
    }

    const candidate = successData.candidates?.[0];
    if (!candidate) {
      const blockReason = successData.promptFeedback?.blockReason;
      if (blockReason) {
        return res.status(200).json({
          reply: "Câu hỏi chưa phù hợp với bộ lọc an toàn của AI. Bạn hãy diễn đạt lại rõ ràng, lành mạnh hơn nhé."
        });
      }
      return res.status(502).json({
        error: "AI không trả về nội dung hợp lệ. Vui lòng thử lại."
      });
    }

    let reply = (candidate.content?.parts || [])
      .map((p) => p.text || "")
      .join("")
      .trim();

    if (!reply) {
      if (candidate.finishReason === "SAFETY") {
        reply = "Nội dung phản hồi bị giới hạn bởi bộ lọc an toàn. Vui lòng thử câu hỏi khác.";
      } else {
        reply = isTuvan ? "Chưa có thông tin chính thức." : "Không có phản hồi từ AI, vui lòng thử lại.";
      }
    }

    if (isTuvan) {
      const chunks = candidate.groundingMetadata?.groundingChunks || [];
      const seen = new Set();
      const links = [];
      for (const c of chunks) {
        const uri = c.web?.uri;
        if (uri && !seen.has(uri)) {
          seen.add(uri);
          const title = (c.web.title || uri).replace(/[\[\]]/g, "");
          links.push(`- [${title}](${uri})`);
        }
      }
      if (links.length) {
        reply += `\n\n**Nguồn tham khảo (từ tìm kiếm):**\n${links.join("\n")}`;
      } else if (!usedSearch) {
        reply += "\n\n*Lưu ý: Phản hồi này chưa bật được tìm kiếm trực tuyến; vui lòng kiểm tra lại trên website chính thức của trường.*";
      }
      if (!reply.toLowerCase().includes("thông tin chỉ mang tính chất tham khảo")) {
        reply += TUVAN_DISCLAIMER;
      }
    }

    return res.status(200).json({
      reply,
      model: usedModel
    });
  } catch (error) {
    console.error("[api/chat] Lỗi Server nội bộ:", error);
    return res.status(500).json({
      error: "Lỗi máy chủ nội bộ. Vui lòng thử lại sau."
    });
  }
}
