const isTuvan = type === "tuvan";

if (isTuvan && message.length > 1000) {
  return res.status(400).json({ error: "Câu hỏi quá dài (tối đa 1000 ký tự)" });
}

// Mặc định: giữ NGUYÊN như code cũ của bạn
let model = "gemini-2.5-flash-lite";
let apiVersion = "v1";
const body = { contents: [{ parts: [{ text: message }] }] };

// Riêng tư vấn tuyển sinh: bật tìm kiếm Google
if (isTuvan) {
  model = "gemini-2.5-flash";
  apiVersion = "v1beta";
  body.systemInstruction = { parts: [{ text: TUVAN_SYSTEM }] };
  body.tools = [{ google_search: {} }];
  body.generationConfig = { temperature: 0.2 };
}

const response = await fetch(
  `https://generativelanguage.googleapis.com/${apiVersion}/models/${model}:generateContent?key=${apiKey}`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
);

const data = await response.json();

if (!response.ok || data.error) {
  console.error("Lỗi từ Google Gemini API:", data);
  return res.status(response.status || 500).json({
    error: data.error?.message || "Lỗi từ Google Gemini API",
    raw: data,
  });
}

if (!data.candidates || data.candidates.length === 0) {
  return res.status(500).json({
    error: "Gemini không trả về dữ liệu hợp lệ",
    raw: data,
  });
}

const candidate = data.candidates[0];
let reply = isTuvan
  ? (candidate.content?.parts || []).map((p) => p.text || "").join("").trim() || "Không có phản hồi từ AI."
  : candidate.content?.parts?.[0]?.text || "Không có phản hồi từ AI.";
