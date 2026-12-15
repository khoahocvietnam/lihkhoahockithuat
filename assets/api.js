(function () {
    const VERCEL_API_BASE = 'https://lihkhoahockithuat.vercel.app';

    function isGitHubPages() {
        return /\.github\.io$/i.test(window.location.hostname);
    }

    function getChatEndpoint() {
        return isGitHubPages() ? `${VERCEL_API_BASE}/api/chat` : '/api/chat';
    }

    async function fetchWithTimeout(url, options, timeoutMs = 55000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }

    async function callChatAPI({ message, type = 'default', history = [], context = '' }) {
        const endpoint = getChatEndpoint();
        const payload = { message, type };
        if (Array.isArray(history) && history.length) payload.history = history.slice(-8);
        if (context) payload.context = context;

        let lastErr = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                const res = await fetchWithTimeout(
                    endpoint,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload)
                    },
                    55000
                );

                const rawText = await res.text();
                let data = null;
                try {
                    data = rawText ? JSON.parse(rawText) : null;
                } catch {
                    data = null;
                }

                if (res.ok && data && typeof data.reply === 'string') {
                    return data;
                }

                if ((res.status === 404 || res.status === 405) && !data) {
                    throw new Error('Không tìm thấy dịch vụ AI (/api/chat). Hãy đảm bảo backend đã được triển khai trên Vercel.');
                }

                if ([502, 503, 504].includes(res.status) && attempt < 2) {
                    await new Promise((r) => setTimeout(r, 800));
                    continue;
                }

                throw new Error(data?.error || `Máy chủ phản hồi lỗi (HTTP ${res.status}). Vui lòng thử lại sau.`);
            } catch (err) {
                lastErr = err;
                if (err?.name === 'AbortError') {
                    throw new Error('Yêu cầu AI quá thời gian chờ (55 giây). Vui lòng thử lại.');
                }
                if (attempt < 2) {
                    await new Promise((r) => setTimeout(r, 800));
                    continue;
                }
            }
        }
        throw lastErr || new Error('Không thể kết nối tới máy chủ AI. Vui lòng kiểm tra kết nối mạng.');
    }

    window.EduAPI = { callChatAPI, getChatEndpoint };
})();
