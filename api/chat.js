const TUVAN_SYSTEM = `Bạn là trợ lý tư vấn tuyển sinh đại học tại Việt Nam.
Quy tắc bắt buộc:
1. Hãy dùng công cụ tìm kiếm và ưu tiên thông tin từ website chính thức của trường, Bộ GD&ĐT (đuôi .edu.vn, .gov.vn). Không đoán, không bịa số liệu.
2. Luôn nêu rõ NĂM của số liệu (điểm chuẩn, chỉ tiêu, học phí, tổ hợp xét tuyển...). Nếu chưa chắc năm nào, nói rõ.
3. Nếu không tìm thấy thông tin đáng tin cậy, trả lời đúng: "Chưa có thông tin".
4. Cuối phần nội dung chính ghi **Nguồn:** kèm tên trang/link.
5. Kết thúc bằng dòng: "Thông tin chỉ mang tính chất tham khảo."`;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { message, type } = req.body || {};

    if (!message) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn (message)" });
    }

    // 1. Phân luồng API Key theo type
    let apiKey = process.env.GEMINI_API_KEY;

    if (type === "giasu") {
      apiKey = process.env.GEMINI_KEY_GIASU;
    } else if (type === "taode") {
      apiKey = process.env.GEMINI_KEY_TAODE;
    } else if (type === "tuvan") {
      apiKey = process.env.GEMINI_KEY_TUVAN;
    } else if (type === "holland") {
      apiKey = process.env.GEMINI_KEY_HOLLAND;
    }

    if (!apiKey) {
      return res.status(500).json({
        error: `Chưa cấu hình API Key cho tính năng ${type || "mặc định"} trên Vercel`,
      });
    }

    const isTuvan = type === "tuvan";

    if (isTuvan && message.length > 1000) {
      return res.status(400).json({ error: "Câu hỏi quá dài (tối đa 1000 ký tự)" });
    }

    // Mặc định: giữ nguyên như code cũ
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

    // 2. Gửi request sang Google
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

    // Đính kèm danh sách nguồn thật mà Google đã dùng (chỉ cho tư vấn)
    if (isTuvan) {
      const chunks = candidate.groundingMetadata?.groundingChunks || [];
      const seen = new Set();
      const links = [];
      for (const c of chunks) {
        const uri = c.web?.uri;
        if (uri && !seen.has(uri)) {
          seen.add(uri);
          links.push(`- [${c.web.title || uri}](${uri})`);
        }
      }
      if (links.length) {
        reply += `\n\n**Nguồn tham khảo (từ tìm kiếm):**\n${links.join("\n")}`;
      }
    }

    return res.status(200).json({ reply });

  } catch (error) {
    console.error("Lỗi Server nội bộ:", error);
    return res.status(500).json({ error: error.message });
  }
}
