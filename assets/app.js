(function () {
    // Tự động trỏ về backend Vercel khi chạy trên GitHub Pages; khi chạy trên Vercel sẽ dùng cùng domain (/api/chat)
    const DEFAULT_API_BASE = 'https://lihkhoahockithuat.vercel.app';
    const API_STORAGE_KEY = 'edupath_api_base';

    function normalizeBase(url) {
        return String(url || '').trim().replace(/\/+$/, '');
    }

    function getApiBase() {
        const saved = normalizeBase(localStorage.getItem(API_STORAGE_KEY));
        if (saved) return saved;
        if (isGitHubPages()) return normalizeBase(DEFAULT_API_BASE);
        return '';
    }

    function getChatEndpoint() {
        const base = getApiBase();
        return base ? `${base}/api/chat` : '/api/chat';
    }

    function isGitHubPages() {
        return /\.github\.io$/i.test(window.location.hostname);
    }

    function escapeHtml(str) {
        const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
        return String(str ?? '').replace(/[&<>"']/g, (m) => map[m]);
    }

    function renderMarkdown(mdText) {
        const text = String(mdText ?? '');
        if (typeof marked !== 'undefined') {
            marked.setOptions({ breaks: true, gfm: true });
            const rawHtml = marked.parse(text);
            const clean = typeof DOMPurify !== 'undefined'
                ? DOMPurify.sanitize(rawHtml, { ADD_ATTR: ['target', 'rel'] })
                : rawHtml;
            // Đảm bảo link mở tab mới an toàn
            const tmp = document.createElement('div');
            tmp.innerHTML = clean;
            tmp.querySelectorAll('a[href]').forEach((a) => {
                if (/^https?:\/\//i.test(a.getAttribute('href'))) {
                    a.setAttribute('target', '_blank');
                    a.setAttribute('rel', 'noopener noreferrer');
                }
            });
            return tmp.innerHTML;
        }
        return `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
    }

    function showToast(message, variant = 'info', duration = 3500) {
        let container = document.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            document.body.appendChild(container);
        }
        const toast = document.createElement('div');
        toast.className = `toast ${variant}`;
        const iconMap = {
            success: 'fa-check-circle',
            error: 'fa-exclamation-circle',
            warn: 'fa-exclamation-triangle',
            info: 'fa-info-circle'
        };
        toast.innerHTML = `<i class="fas ${iconMap[variant] || iconMap.info}"></i><span>${escapeHtml(message)}</span>`;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.25s';
            setTimeout(() => toast.remove(), 260);
        }, duration);
    }

    async function copyText(text, btnEl) {
        try {
            await navigator.clipboard.writeText(text);
            showToast('Đã sao chép nội dung!', 'success', 2000);
            if (btnEl) {
                const oldHtml = btnEl.innerHTML;
                btnEl.innerHTML = '<i class="fas fa-check"></i> Đã chép';
                setTimeout(() => { btnEl.innerHTML = oldHtml; }, 1800);
            }
        } catch {
            showToast('Trình duyệt không hỗ trợ sao chép tự động.', 'warn');
        }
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
        const maxTries = 2;

        for (let attempt = 1; attempt <= maxTries; attempt++) {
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

                // Phát hiện lỗi chạy static trên GitHub Pages (404/405 trả về HTML)
                if ((res.status === 404 || res.status === 405) && !data) {
                    const msg = isGitHubPages() && !getApiBase()
                        ? 'Trang web đang chạy trên GitHub Pages (chỉ hỗ trợ file tĩnh) nên không thể tự chạy API AI. Hãy mở biểu tượng bánh răng (Cấu hình API) ở góc trên để nhập URL backend Vercel, hoặc truy cập trực tiếp link Vercel của dự án.'
                        : 'Không tìm thấy endpoint /api/chat (lỗi ' + res.status + '). Vui lòng kiểm tra lại cấu hình triển khai Vercel.';
                    const err = new Error(msg);
                    err.isStaticHostError = true;
                    throw err;
                }

                // Nếu lỗi tạm thời 502/503/504 và còn lượt thử thì retry
                if ([502, 503, 504].includes(res.status) && attempt < maxTries) {
                    await new Promise((r) => setTimeout(r, 800));
                    continue;
                }

                const serverMsg = data?.error || `Máy chủ phản hồi lỗi (HTTP ${res.status}). Vui lòng thử lại sau.`;
                throw new Error(serverMsg);
            } catch (err) {
                lastErr = err;
                if (err?.isStaticHostError) throw err;
                if (err?.name === 'AbortError') {
                    throw new Error('Yêu cầu AI quá thời gian chờ (55 giây). Vui lòng thử lại.');
                }
                if (attempt < maxTries) {
                    await new Promise((r) => setTimeout(r, 800));
                    continue;
                }
            }
        }

        throw lastErr || new Error('Không thể kết nối tới máy chủ AI. Vui lòng kiểm tra kết nối mạng.');
    }

    function ensureApiModal() {
        if (document.getElementById('api-settings-modal')) return;
        const backdrop = document.createElement('div');
        backdrop.id = 'api-settings-modal';
        backdrop.className = 'modal-backdrop';
        backdrop.innerHTML = `
            <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="api-modal-title">
                <div class="modal-header">
                    <h3 id="api-modal-title"><i class="fas fa-server" style="color: var(--primary);"></i> Cấu hình Máy chủ AI (Vercel API)</h3>
                    <button type="button" class="icon-btn" id="api-modal-close" aria-label="Đóng"><i class="fas fa-times"></i></button>
                </div>
                <p style="font-size: 0.88rem; color: var(--text-muted); margin-top: 0;">
                    Nếu bạn mở trang trên <strong>GitHub Pages</strong>, hãy nhập link dự án đã deploy trên <strong>Vercel</strong> (ví dụ: <code>https://du-an-cua-ban.vercel.app</code>) để kết nối tính năng AI. Nếu đang mở trực tiếp trên Vercel thì để trống.
                </p>
                <label for="api-base-input" style="display:block; font-size:0.86rem; font-weight:600; margin-bottom:6px;">URL Máy chủ Backend (Vercel)</label>
                <input type="url" id="api-base-input" placeholder="https://ten-du-an.vercel.app (để trống nếu dùng mặc định)" style="width:100%; padding:10px 12px; margin-bottom:10px;" />
                <div id="api-health-status" style="font-size:0.85rem; margin-bottom:14px;"></div>
                <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" id="api-test-btn"><i class="fas fa-stethoscope"></i> Kiểm tra kết nối</button>
                    <button type="button" class="btn btn-primary btn-sm" id="api-save-btn"><i class="fas fa-save"></i> Lưu cấu hình</button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        const close = () => backdrop.classList.remove('open');
        document.getElementById('api-modal-close').addEventListener('click', close);
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

        document.getElementById('api-save-btn').addEventListener('click', () => {
            const val = normalizeBase(document.getElementById('api-base-input').value);
            if (val && !/^https?:\/\//i.test(val)) {
                showToast('URL phải bắt đầu bằng https:// hoặc http://', 'warn');
                return;
            }
            if (val) localStorage.setItem(API_STORAGE_KEY, val);
            else localStorage.removeItem(API_STORAGE_KEY);
            showToast('Đã lưu cấu hình máy chủ AI!', 'success');
            close();
        });

        document.getElementById('api-test-btn').addEventListener('click', async () => {
            const val = normalizeBase(document.getElementById('api-base-input').value);
            const testUrl = val ? `${val}/api/chat` : '/api/chat';
            const statusEl = document.getElementById('api-health-status');
            statusEl.innerHTML = '<span style="color: var(--primary);"><i class="fas fa-spinner fa-spin"></i> Đang kiểm tra ' + escapeHtml(testUrl) + '...</span>';
            try {
                const res = await fetchWithTimeout(testUrl, { method: 'GET' }, 10000);
                const text = await res.text();
                let data = null;
                try { data = JSON.parse(text); } catch { data = null; }
                if (res.ok && data) {
                    if (data.ok) {
                        statusEl.innerHTML = '<span style="color: var(--success);"><i class="fas fa-check-circle"></i> Kết nối thành công! API Key đã sẵn sàng.</span>';
                    } else {
                        statusEl.innerHTML = '<span style="color: var(--amber-dark);"><i class="fas fa-exclamation-triangle"></i> Kết nối được server nhưng chưa cấu hình GEMINI_API_KEY trên Vercel.</span>';
                    }
                } else {
                    statusEl.innerHTML = `<span style="color: var(--danger);"><i class="fas fa-times-circle"></i> Endpoint trả về HTTP ${res.status} (không phải API Vercel).</span>`;
                }
            } catch (err) {
                statusEl.innerHTML = `<span style="color: var(--danger);"><i class="fas fa-times-circle"></i> Không thể kết nối: ${escapeHtml(err.message)}</span>`;
            }
        });
    }

    function openApiSettingsModal() {
        ensureApiModal();
        const input = document.getElementById('api-base-input');
        input.value = getApiBase();
        document.getElementById('api-health-status').innerHTML = '';
        document.getElementById('api-settings-modal').classList.add('open');
    }

    function initNavbar() {
        const toggleBtn = document.getElementById('nav-toggle');
        const navLinks = document.getElementById('nav-links');
        if (toggleBtn && navLinks) {
            toggleBtn.addEventListener('click', () => {
                const expanded = navLinks.classList.toggle('open');
                toggleBtn.setAttribute('aria-expanded', String(expanded));
            });
            document.addEventListener('click', (e) => {
                if (!navLinks.contains(e.target) && !toggleBtn.contains(e.target)) {
                    navLinks.classList.remove('open');
                    toggleBtn.setAttribute('aria-expanded', 'false');
                }
            });
        }

        const apiSettingsBtn = document.getElementById('btn-api-settings');
        if (apiSettingsBtn) {
            apiSettingsBtn.addEventListener('click', openApiSettingsModal);
        }
    }

    document.addEventListener('DOMContentLoaded', initNavbar);

    window.EduApp = {
        callChatAPI,
        renderMarkdown,
        escapeHtml,
        showToast,
        copyText,
        openApiSettingsModal,
        getApiBase,
        isGitHubPages
    };
})();
