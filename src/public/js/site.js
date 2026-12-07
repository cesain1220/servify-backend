const campaignConfig = window.SERVIFY_CAMPAIGN_CONFIG || {};
const accountForm = document.getElementById('accountLoginForm');
const accountRegisterForm = document.getElementById('accountRegisterForm');
const accountMessage = document.getElementById('accountMessage');
const registrationMessage = document.getElementById('registrationMessage');
const accountDataMessage = document.getElementById('accountDataMessage');
const appPrompt = document.getElementById('appPrompt');
const termsModal = document.getElementById('termsModal');
const authModal = document.getElementById('authModal');
const landingView = document.getElementById('vista-landing');
const userView = document.getElementById('vista-usuario');
const navUserAvatar = document.getElementById('navUserAvatar');
let promptReturnFocus = null;
let termsReturnFocus = null;
let authReturnFocus = null;
let registrationCategoriesPromise = null;
const sessionTokenKey = 'servify_site_token';

const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

function safeUrl(rawValue) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) return null;
    try {
        const url = new URL(rawValue.trim(), window.location.origin);
        if (!['http:', 'https:'].includes(url.protocol)) return null;
        return url;
    } catch {
        return null;
    }
}

function setupCampaignLinks() {
    document.querySelectorAll('[data-campaign-link]').forEach((link) => {
        const key = link.dataset.campaignLink;
        const configuredUrl = campaignConfig[key] ?? campaignConfig[`${key}Url`];
        const url = safeUrl(configuredUrl) || (key === 'playStore' ? safeUrl(campaignConfig.apk) : null);
        const status = link.querySelector('.link-status');

        if (!url) {
            link.setAttribute('aria-disabled', 'true');
            link.setAttribute('tabindex', '-1');
            link.classList.add('is-disabled');
            link.removeAttribute('href');
            if (status) status.textContent = 'Próximamente';
            return;
        }

        link.href = url.href;
        link.removeAttribute('aria-disabled');
        link.removeAttribute('tabindex');
        link.classList.remove('is-disabled');
        if (url.pathname.toLowerCase().endsWith('.apk') && !link.hasAttribute('download')) {
            link.setAttribute('download', 'servify.apk');
        }
        if (url.origin !== window.location.origin) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        if (status) status.textContent = '';
    });
}

function setupCampaignVideo() {
    const rawUrl = campaignConfig.videoUrl;
    const url = safeUrl(rawUrl);
    const frame = document.getElementById('campaignVideo');
    if (!url || !frame) return;

    const hostname = url.hostname.replace(/^www\./, '').toLowerCase();
    let videoId = null;
    if (hostname === 'youtu.be') {
        videoId = url.pathname.split('/').filter(Boolean)[0] || null;
    } else if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(hostname)) {
        if (url.pathname === '/watch') videoId = url.searchParams.get('v');
        else videoId = url.pathname.split('/').filter(Boolean).slice(-1)[0] || null;
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        const iframe = document.createElement('iframe');
        iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0`;
        iframe.title = 'Video publicitario de Servify';
        iframe.loading = 'lazy';
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        iframe.allowFullscreen = true;
        frame.replaceChildren(iframe);
        return;
    }

    if (/\.mp4$/i.test(url.pathname)) {
        const video = document.createElement('video');
        video.src = url.href;
        video.controls = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.setAttribute('aria-label', 'Video publicitario de Servify');
        frame.replaceChildren(video);
    }
}

function setupNavigation() {
    const toggle = document.getElementById('navToggle');
    const nav = document.getElementById('primaryNav');
    navUserAvatar.addEventListener('error', () => {
        navUserAvatar.hidden = true;
        navUserAvatar.removeAttribute('src');
    });
    const closeMenu = () => {
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Abrir menú');
    };

    toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!expanded));
        toggle.setAttribute('aria-label', expanded ? 'Abrir menú' : 'Cerrar menú');
        nav.classList.toggle('is-open', !expanded);
    });

    nav.querySelectorAll('a[href^="#"]').forEach((link) => {
        link.addEventListener('click', closeMenu);
    });
    document.addEventListener('click', (event) => {
        if (event.target.closest('[data-auth-open]')) closeMenu();
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && nav.classList.contains('is-open')) {
            closeMenu();
            toggle.focus();
        }
    });
}

function setupThemeToggle() {
    const button = document.getElementById('themeToggle');
    const themeColor = document.getElementById('themeColorMeta');
    const themeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    let savedTheme = null;

    try {
        savedTheme = localStorage.getItem('servify-theme');
    } catch {
        savedTheme = null;
    }

    const applyTheme = (theme, persist = false) => {
        const isDark = theme === 'dark';
        document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
        button.setAttribute('aria-pressed', String(isDark));
        button.setAttribute('aria-label', isDark ? 'Activar modo claro' : 'Activar modo oscuro');
        button.title = isDark ? 'Activar modo claro' : 'Activar modo oscuro';
        button.querySelector('.theme-toggle-text').textContent = isDark ? 'Claro' : 'Oscuro';
        themeColor.content = isDark ? '#081522' : '#ffffff';

        if (persist) {
            try {
                localStorage.setItem('servify-theme', theme);
                savedTheme = theme;
            } catch {
                button.setAttribute('title', `${button.title}. La preferencia no se pudo guardar en este navegador.`);
            }
        }
    };

    applyTheme(savedTheme === 'dark' || (!savedTheme && themeQuery.matches) ? 'dark' : 'light');
    button.addEventListener('click', () => {
        const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(nextTheme, true);
    });

    const syncSystemTheme = (event) => {
        if (!savedTheme) applyTheme(event.matches ? 'dark' : 'light');
    };
    if (typeof themeQuery.addEventListener === 'function') {
        themeQuery.addEventListener('change', syncSystemTheme);
    } else if (typeof themeQuery.addListener === 'function') {
        themeQuery.addListener(syncSystemTheme);
    }
}

function setupScrollReveal() {
    const targets = document.querySelectorAll('[data-reveal]');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!targets.length || reduceMotion || !('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver((entries, currentObserver) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                entry.target.classList.add('reveal-visible');
                currentObserver.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });

    targets.forEach((target, index) => {
        target.style.setProperty('--reveal-delay', `${(index % 3) * 90}ms`);
        target.classList.add('reveal-pending');
        observer.observe(target);
    });
}

function setupPortfolioFilters() {
    const filters = [...document.querySelectorAll('[data-portfolio-filter]')];
    const cards = [...document.querySelectorAll('[data-portfolio-category]')];
    const status = document.getElementById('portfolioStatus');
    if (!filters.length || !cards.length) return;

    filters.forEach((filter) => {
        filter.addEventListener('click', () => {
            const category = filter.dataset.portfolioFilter;
            filters.forEach((item) => {
                const active = item === filter;
                item.classList.toggle('is-active', active);
                item.setAttribute('aria-pressed', String(active));
            });

            let visibleCount = 0;
            cards.forEach((card) => {
                card.hidden = category !== 'all' && card.dataset.portfolioCategory !== category;
                if (!card.hidden) visibleCount += 1;
            });
            if (status) status.textContent = `Mostrando ${visibleCount} ejemplos ilustrativos`;
        });
    });
}

function setupPlanTabs() {
    const tabs = [...document.querySelectorAll('[data-plan-tab]')];
    if (!tabs.length) return;

    const activate = (activeTab, moveFocus = false) => {
        tabs.forEach((tab) => {
            const active = tab === activeTab;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            const panel = document.getElementById(tab.getAttribute('aria-controls'));
            if (panel) panel.hidden = !active;
        });
        if (moveFocus) activeTab.focus();
    };

    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => activate(tab));
        tab.addEventListener('keydown', (event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const nextIndex = event.key === 'Home'
                ? 0
                : event.key === 'End'
                    ? tabs.length - 1
                    : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
            activate(tabs[nextIndex], true);
        });
    });

    activate(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0]);
}

function openTermsModal() {
    const source = document.getElementById('legalDocuments');
    const content = document.getElementById('termsModalContent');
    if (source && content && !content.childElementCount) {
        const documents = [...source.children].map((documentSection) => {
            const copy = documentSection.cloneNode(true);
            copy.open = true;
            return copy;
        });
        content.replaceChildren(...documents);
    }

    termsReturnFocus = document.activeElement;
    termsModal.hidden = false;
    document.body.classList.add('modal-open');
    document.getElementById('closeTermsModal').focus();
}

function closeTermsModal() {
    termsModal.hidden = true;
    document.body.classList.remove('modal-open');
    if (termsReturnFocus && typeof termsReturnFocus.focus === 'function') {
        termsReturnFocus.focus();
    }
    termsReturnFocus = null;
}

function setupTermsModal() {
    document.querySelectorAll('[data-terms-open]').forEach((button) => {
        button.addEventListener('click', openTermsModal);
    });
    document.getElementById('closeTermsModal').addEventListener('click', closeTermsModal);
    termsModal.addEventListener('click', (event) => {
        if (event.target === termsModal) closeTermsModal();
    });
    document.addEventListener('keydown', (event) => {
        if (termsModal.hidden) return;
        if (event.key === 'Escape') {
            closeTermsModal();
            return;
        }
        if (event.key !== 'Tab') return;

        const focusable = [...termsModal.querySelectorAll(
            'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])'
        )].filter((element) => element.getClientRects().length > 0);
        if (!focusable.length) {
            event.preventDefault();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !termsModal.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !termsModal.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
        }
    });
}

function openAppPrompt(action) {
    const copy = document.getElementById('appPromptCopy');
    copy.textContent = action
        ? `${action} está disponible en la app Servify. Descárgala desde Google Play para continuar.`
        : 'Descarga la aplicación de Servify desde Google Play.';
    promptReturnFocus = document.activeElement;
    appPrompt.hidden = false;
    document.body.classList.add('modal-open');
    document.getElementById('closeAppPrompt').focus();
}

function closeAppPrompt() {
    appPrompt.hidden = true;
    document.body.classList.remove('modal-open');
    if (promptReturnFocus && typeof promptReturnFocus.focus === 'function') {
        promptReturnFocus.focus();
    }
    promptReturnFocus = null;
}

function setupAppPrompts() {
    document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-mobile-action]');
        if (button) openAppPrompt(button.dataset.mobileAction);
    });
    document.getElementById('closeAppPrompt').addEventListener('click', closeAppPrompt);
    appPrompt.querySelectorAll('a[data-campaign-link="playStore"]').forEach((link) => {
        link.addEventListener('click', closeAppPrompt);
    });
    appPrompt.addEventListener('click', (event) => {
        if (event.target === appPrompt) closeAppPrompt();
    });
    document.addEventListener('keydown', (event) => {
        if (appPrompt.hidden) return;
        if (event.key === 'Escape') {
            closeAppPrompt();
            return;
        }
        if (event.key !== 'Tab') return;

        const focusable = [...appPrompt.querySelectorAll(
            'button:not([disabled]), a[href]:not([aria-disabled="true"]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )].filter((element) => element.getClientRects().length > 0);
        if (!focusable.length) {
            event.preventDefault();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !appPrompt.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !appPrompt.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
        }
    });
}

function setAccountMessage(text) {
    accountMessage.textContent = text;
    accountMessage.hidden = !text;
}

function setRegistrationMessage(text) {
    registrationMessage.textContent = text;
    registrationMessage.hidden = !text;
}

function setAccountMode(mode) {
    const isRegistering = mode === 'register';
    const loginButton = document.getElementById('accountLoginMode');
    const registerButton = document.getElementById('accountRegisterMode');

    accountForm.hidden = isRegistering;
    accountRegisterForm.hidden = !isRegistering;
    loginButton.classList.toggle('is-active', !isRegistering);
    registerButton.classList.toggle('is-active', isRegistering);
    loginButton.setAttribute('aria-pressed', String(!isRegistering));
    registerButton.setAttribute('aria-pressed', String(isRegistering));
    document.getElementById('authTitle').textContent = isRegistering ? 'Únete a Servify' : 'Qué bueno verte';
    document.getElementById('authDescription').textContent = isRegistering
        ? 'Crea tu cuenta para consultar tu perfil en la web y usar Servify en tu móvil.'
        : 'Inicia sesión con tu cuenta Servify.';
    setAccountMessage('');
    setRegistrationMessage('');
}

function openAuthModal(mode = 'login', role = '') {
    authReturnFocus = document.activeElement;
    if (role === 'cliente' || role === 'tecnico') {
        document.getElementById('registerRole').value = role;
    }
    if (mode === 'register') updateRegistrationRole();
    setAccountMode(mode);
    authModal.hidden = false;
    document.body.classList.add('modal-open');
    const firstField = mode === 'register' ? 'registerName' : 'accountEmail';
    document.getElementById(firstField).focus();
}

function closeAuthModal(restoreFocus = true) {
    authModal.hidden = true;
    document.body.classList.remove('modal-open');
    if (restoreFocus && authReturnFocus && typeof authReturnFocus.focus === 'function') {
        authReturnFocus.focus();
    }
    authReturnFocus = null;
}

function setupAuthModal() {
    document.querySelectorAll('[data-auth-open]').forEach((button) => {
        button.addEventListener('click', () => openAuthModal(button.dataset.authOpen, button.dataset.authRole));
    });
    document.getElementById('closeAuthModal').addEventListener('click', closeAuthModal);
    authModal.addEventListener('click', (event) => {
        if (event.target === authModal) closeAuthModal();
    });
    document.getElementById('accountLoginMode').addEventListener('click', () => setAccountMode('login'));
    document.getElementById('accountRegisterMode').addEventListener('click', () => setAccountMode('register'));
    document.addEventListener('keydown', (event) => {
        if (authModal.hidden) return;
        if (event.key === 'Escape') {
            closeAuthModal();
            return;
        }
        if (event.key !== 'Tab') return;

        const focusable = [...authModal.querySelectorAll(
            'button:not([disabled]), a[href]:not([aria-disabled="true"]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )].filter((element) => element.getClientRects().length > 0);
        if (!focusable.length) {
            event.preventDefault();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !authModal.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !authModal.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
        }
    });
}

async function loadRegistrationCategories() {
    const select = document.getElementById('registerCategory');
    const status = document.getElementById('registrationCategoryStatus');
    const retryButton = document.getElementById('retryRegistrationCategories');
    if (registrationCategoriesPromise) return registrationCategoriesPromise;

    select.disabled = true;
    retryButton.hidden = true;
    status.textContent = 'Cargando especialidades…';
    registrationCategoriesPromise = (async () => {
        try {
            const response = await fetch('/api/categories');
            let categories;
            try {
                categories = await response.json();
            } catch {
                throw new Error('El servidor devolvió una respuesta que no se pudo leer.');
            }
            if (!response.ok || !Array.isArray(categories)) {
                throw new Error('No se pudieron cargar las especialidades.');
            }

            const availableCategories = categories.filter((category) =>
                category && category.id != null && typeof category.nombre === 'string' && category.nombre.trim()
            );
            select.replaceChildren(new Option('Selecciona tu especialidad', ''));
            availableCategories.forEach((category) => {
                select.add(new Option(category.nombre.trim(), String(category.id)));
            });
            if (!availableCategories.length) {
                throw new Error('No hay especialidades disponibles en este momento.');
            }

            select.disabled = false;
            status.textContent = '';
            retryButton.hidden = true;
        } catch (error) {
            select.replaceChildren(new Option('Especialidades no disponibles', ''));
            status.textContent = error.message || 'No se pudieron cargar las especialidades.';
            retryButton.hidden = false;
            registrationCategoriesPromise = null;
        }
    })();

    return registrationCategoriesPromise;
}

function updateRegistrationRole() {
    const isTechnician = document.getElementById('registerRole').value === 'tecnico';
    const categoryField = document.getElementById('professionalCategoryField');
    const categorySelect = document.getElementById('registerCategory');
    categoryField.hidden = !isTechnician;
    categorySelect.required = isTechnician;

    if (isTechnician) loadRegistrationCategories();
}

function formatRole(role) {
    const labels = {
        cliente: 'Cliente',
        tecnico: 'Profesional',
        trabajador: 'Profesional',
        profesional: 'Profesional',
        ambos: 'Cliente y profesional',
        admin: 'Administrador'
    };
    return labels[String(role || '').toLowerCase()] || 'Usuario Servify';
}

function formatDate(value) {
    if (!value) return 'Fecha no disponible';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-SV', { dateStyle: 'medium' }).format(date);
}

function formatStatus(status) {
    const labels = {
        pendiente: 'Pendiente',
        aceptada: 'Aceptada',
        aceptado: 'Aceptada',
        en_proceso: 'En proceso',
        completada: 'Completada',
        completado: 'Completada',
        cancelada: 'Cancelada',
        cancelado: 'Cancelada',
        rechazada: 'Rechazada',
        rechazado: 'Rechazada'
    };
    const key = String(status || '').toLowerCase();
    return labels[key] || (status ? String(status).replace(/_/g, ' ') : 'En seguimiento');
}

function safeImageUrl(value) {
    const url = safeUrl(value);
    return url ? url.href : '';
}

async function requestJson(path, token, options = {}) {
    let response;
    try {
        response = await fetch(path, {
            ...options,
            headers: {
                ...(options.headers || {}),
                Authorization: `Bearer ${token}`,
                ...(options.body ? { 'Content-Type': 'application/json' } : {})
            }
        });
    } catch {
        throw new Error('No fue posible conectar con Servify. Revisa tu conexión e inténtalo de nuevo.');
    }

    let data = {};
    try {
        data = await response.json();
    } catch {
        throw new Error('El servidor devolvió una respuesta que no se pudo leer.');
    }
    if (!response.ok) {
        throw new Error(data.mensaje || data.message || 'No se pudieron cargar los datos de tu cuenta.');
    }
    return data;
}

function renderProfile(profile) {
    const imageUrl = safeImageUrl(profile.foto_url);
    const initials = String(profile.nombre || 'S').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
    const membership = Number(profile.es_vip) === 1
        ? (profile.tipo_plan || 'Membresía activa')
        : 'Estándar';
    const score = Number(profile.calificacion_promedio);
    const rating = Number.isFinite(score) && score > 0 ? `★ ${score.toFixed(1)}` : 'Aún sin reseñas';
    const safePhone = profile.telefono ? escapeHtml(profile.telefono) : 'Sin teléfono registrado';
    const isTech = isProfessional(profile.rol);
    const roleLabel = formatRole(profile.rol);
    const metrics = isTech
        ? [
            [membership, 'Plan actual'],
            [rating, 'Calificación'],
            [profile.especialidad || profile.oficio || 'Por completar', 'Especialidad'],
            [imageUrl ? 'Agregada' : 'Pendiente', 'Foto de perfil']
        ]
        : [
            ['Con sesión activa', 'Estado de cuenta'],
            [profile.telefono || 'Pendiente', 'Teléfono'],
            [profile.direccion_texto || 'No registrada', 'Ubicación'],
            [imageUrl ? 'Agregada' : 'Pendiente', 'Foto de perfil']
        ];
    if (isTech && profile.anos_experiencia != null && profile.anos_experiencia !== '') {
        metrics.push([String(profile.anos_experiencia), 'Años de experiencia']);
    }

    document.getElementById('profileSummary').innerHTML = `
        <span class="profile-avatar">${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" referrerpolicy="no-referrer">` : escapeHtml(initials)}</span>
        <span class="profile-name"><b>${escapeHtml(profile.nombre || 'Cuenta Servify')}</b><small>${escapeHtml(profile.correo || '')} · ${safePhone}</small></span>
        <span class="role-chip">${escapeHtml(roleLabel)}</span>
    `;

    document.getElementById('portalUserName').textContent = (profile.nombre || 'bienvenido').split(/\s+/)[0];
    document.getElementById('portalRole').textContent = `Espacio de ${isTech ? 'profesional' : 'cliente'}`;
    document.getElementById('portalIntro').textContent = isTech
        ? 'Consulta tu perfil profesional y el resumen de tu actividad. Para buscar o gestionar trabajos, continúa en la app.'
        : 'Consulta tu perfil y el estado de tus solicitudes. Para solicitar servicios o conversar, continúa en la app.';
    document.getElementById('navUserName').textContent = profile.nombre || 'Usuario Servify';
    document.getElementById('navUserRole').textContent = roleLabel;
    navUserAvatar.hidden = !imageUrl;
    if (imageUrl) {
        navUserAvatar.src = imageUrl;
    } else {
        navUserAvatar.removeAttribute('src');
    }
    const profileDescription = document.getElementById('profileDescription');
    profileDescription.textContent = profile.biografia || '';
    profileDescription.hidden = !isTech || !profile.biografia;
    document.getElementById('accountMetrics').innerHTML = metrics.map(([value, label]) => `
        <div class="metric-tile"><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>
    `).join('');
    document.getElementById('verificationStatus').textContent = isTech
        ? 'La verificación de foto con detección de parpadeo (CameraX + ML Kit) se completa en la aplicación móvil. Este resumen web no muestra ni modifica el resultado.'
        : 'La validación de foto y parpadeo corresponde a perfiles profesionales y se completa desde la aplicación móvil.';
}

function renderReceivedReviews(reviews) {
    if (!Array.isArray(reviews)) {
        throw new Error('El servidor devolvió un formato de reseñas no válido.');
    }

    const summary = document.getElementById('profileReviewSummary');
    const container = document.getElementById('profileReviewsList');
    if (reviews.length === 0) {
        summary.textContent = 'Aún sin reseñas';
        container.innerHTML = '<p class="profile-review-empty">Cuando recibas una calificación en Servify, aparecerá aquí.</p>';
        return;
    }

    const ratings = reviews.map((review) => {
        const rating = Number(review.calificacion);
        if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
            throw new Error('Una reseña contiene una calificación no válida.');
        }
        return rating;
    });
    const average = ratings.reduce((total, rating) => total + rating, 0) / ratings.length;
    const reviewCount = reviews.length;
    summary.textContent = `★ ${average.toFixed(1)} · ${reviewCount} ${reviewCount === 1 ? 'reseña' : 'reseñas'}`;
    container.innerHTML = reviews.slice(0, 10).map((review) => {
        const rating = Number(review.calificacion);
        const reviewer = review.nombre_cliente || review.autor_nombre || 'Usuario Servify';
        const comment = String(review.comentario || '').trim() || 'Sin comentario escrito.';
        const stars = `${'★'.repeat(Math.round(rating))}${'☆'.repeat(5 - Math.round(rating))}`;
        return `
            <article class="profile-review">
                <div class="profile-review-top">
                    <b class="profile-review-author">${escapeHtml(reviewer)}</b>
                    <time class="profile-review-date">${escapeHtml(formatDate(review.creado_en))}</time>
                </div>
                <div class="profile-review-stars" role="img" aria-label="Calificación: ${rating} de 5">${stars}</div>
                <p class="profile-review-comment">${escapeHtml(comment)}</p>
            </article>
        `;
    }).join('') + (reviewCount > 10
        ? '<p class="profile-review-empty">Se muestran las 10 reseñas más recientes.</p>'
        : '');
}

async function loadReceivedReviews(token) {
    const summary = document.getElementById('profileReviewSummary');
    const container = document.getElementById('profileReviewsList');
    try {
        const reviews = await requestJson('/api/users/resenas', token);
        renderReceivedReviews(reviews);
    } catch (error) {
        summary.textContent = 'No disponibles';
        container.innerHTML = `<p class="profile-review-empty">No se pudieron cargar las reseñas. ${escapeHtml(error.message)}</p>`;
    }
}

function renderPortalStats(items) {
    document.getElementById('portalStats').innerHTML = items.map(([value, label, icon]) => `
        <article class="portal-stat">
            <span class="portal-stat-icon" aria-hidden="true">${escapeHtml(icon)}</span>
            <div><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}</span></div>
        </article>
    `).join('');
}

function renderPortalActions(isTech) {
    const actions = isTech
        ? [
            ['⌕', 'Buscar solicitudes', 'Explora oportunidades según tu oficio.', 'Buscar solicitudes'],
            ['▦', 'Gestionar agenda', 'Organiza tus trabajos y disponibilidad.', 'Gestionar agenda'],
            ['✓', 'Completar verificación facial', 'Continúa el proceso en tu aplicación móvil.', 'Completar verificación facial']
        ]
        : [
            ['＋', 'Solicitar nuevo servicio', 'Cuéntanos qué necesitas resolver.', 'Solicitar un servicio'],
            ['✉', 'Chatear con técnico', 'Coordina detalles de tus servicios.', 'Abrir un chat con tu técnico'],
            ['⌂', 'Encontrar profesionales', 'Explora profesionales desde la aplicación.', 'Encontrar profesionales']
        ];
    document.getElementById('portalActions').innerHTML = actions.map(([icon, title, description, action]) => `
        <button class="portal-action" type="button" data-mobile-action="${escapeHtml(action)}">
            <span class="portal-action-icon" aria-hidden="true">${escapeHtml(icon)}</span>
            <span class="portal-action-copy"><b>${escapeHtml(title)}</b><small>${escapeHtml(description)}</small></span>
            <span class="portal-action-arrow" aria-hidden="true">↗</span>
        </button>
    `).join('');
}

function renderActivity(items, emptyMessage) {
    const container = document.getElementById('activityList');
    if (!items.length) {
        container.innerHTML = `<p class="empty-activity">${escapeHtml(emptyMessage)}</p>`;
        return;
    }

    container.innerHTML = items.slice(0, 6).map((item) => `
        <article class="activity-item">
            <span class="activity-icon" aria-hidden="true">${item.icon || '↗'}</span>
            <span class="activity-copy">
                <b>${escapeHtml(item.title || 'Servicio Servify')}</b>
                <small>${escapeHtml(item.subtitle || '')} · ${escapeHtml(formatDate(item.date))}</small>
            </span>
            <span class="activity-status">${escapeHtml(formatStatus(item.status))}</span>
        </article>
    `).join('');
}

function isProfessional(role) {
    return ['tecnico', 'profesional', 'trabajador', 'ambos'].includes(String(role || '').toLowerCase());
}

async function loadActivity(profile, token) {
    const role = String(profile.rol || '').toLowerCase();
    const isClient = ['cliente', 'ambos'].includes(role);
    const isTech = isProfessional(role);
    document.getElementById('activityHeading').textContent = isClient && isTech
        ? 'Solicitudes y trabajos'
        : isTech ? 'Actividad profesional' : isClient ? 'Mis solicitudes' : 'Actividad reciente';
    const warnings = [];
    const activityItems = [];

    const safelyLoad = (path) => requestJson(path, token)
        .then((data) => ({ data }))
        .catch((error) => ({ error }));
    const [clientResult, proposalResult, directResult, earningsResult] = await Promise.all([
        isClient ? safelyLoad('/api/solicitudes/mias') : Promise.resolve({ data: null }),
        isTech ? safelyLoad('/api/postulaciones/mias') : Promise.resolve({ data: null }),
        isTech ? safelyLoad('/api/solicitudes/directas/tecnico') : Promise.resolve({ data: null }),
        isTech ? safelyLoad('/api/solicitudes/ganancias') : Promise.resolve({ data: null })
    ]);

    [clientResult, proposalResult, directResult, earningsResult].forEach((result) => {
        if (result.error) warnings.push(result.error.message);
    });

    const clientRequests = Array.isArray(clientResult.data) ? clientResult.data : [];
    const proposals = Array.isArray(proposalResult.data) ? proposalResult.data : [];
    const directJobs = Array.isArray(directResult.data) ? directResult.data : [];
    clientRequests.forEach((request) => activityItems.push({
        title: request.titulo || request.categoria_nombre || 'Solicitud de servicio',
        subtitle: request.tecnico_nombre ? `Profesional: ${request.tecnico_nombre}` : (request.categoria_nombre || 'Solicitud'),
        date: request.creado_en,
        status: request.estado,
        icon: '⌂'
    }));
    proposals.forEach((proposal) => activityItems.push({
        title: proposal.titulo || proposal.categoria_nombre || 'Postulación',
        subtitle: proposal.categoria_nombre || 'Tu postulación',
        date: proposal.creado_en,
        status: proposal.estado,
        icon: '↗'
    }));
    directJobs.forEach((job) => activityItems.push({
        title: job.categoria_nombre || 'Contratación directa',
        subtitle: job.cliente_nombre ? `Cliente: ${job.cliente_nombre}` : 'Solicitud directa',
        date: job.creado_en,
        status: job.estado,
        icon: '⌂'
    }));

    const completedStatuses = new Set(['completada', 'completado', 'finalizada', 'finalizado']);
    const inProgressStatuses = new Set(['en_proceso', 'en proceso']);
    const closedStatuses = new Set([...completedStatuses, 'cancelada', 'cancelado', 'rechazada', 'rechazado']);
    const completedCount = clientRequests.filter((request) => completedStatuses.has(String(request.estado || '').toLowerCase())).length;
    const inProgressCount = clientRequests.filter((request) => inProgressStatuses.has(String(request.estado || '').toLowerCase())).length;
    const activeCount = clientRequests.filter((request) => !closedStatuses.has(String(request.estado || '').toLowerCase())).length;
    const completedJobs = Number(earningsResult.data && earningsResult.data.trabajos_historico) || 0;
    const assignedStatuses = new Set(['aceptada', 'aceptado', 'en_proceso', 'en proceso', ...completedStatuses]);
    const assignedCount = directJobs.length + proposals.filter((proposal) =>
        assignedStatuses.has(String(proposal.estado || '').toLowerCase())
    ).length;

    if (isTech) {
        renderPortalStats([
            [String(proposals.length), 'Postulaciones', '↗'],
            [String(assignedCount), 'Trabajos asignados', '⌂'],
            [String(completedJobs), 'Servicios completados', '✓']
        ]);
    } else {
        renderPortalStats([
            [String(activeCount), 'Solicitudes activas', '◷'],
            [String(inProgressCount), 'En curso', '↻'],
            [String(completedCount), 'Completadas', '✓']
        ]);
    }
    renderPortalActions(isTech);

    activityItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    const emptyMessage = isClient && isTech
        ? 'Todavía no hay solicitudes ni trabajos asociados a tu cuenta.'
        : isTech
            ? 'Aún no tienes postulaciones ni servicios asignados.'
            : isClient
                ? 'Aún no has creado solicitudes desde la aplicación.'
                : 'Tu perfil está listo. La actividad depende de las funciones habilitadas para tu cuenta.';
    renderActivity(activityItems, emptyMessage);

    accountDataMessage.textContent = warnings.length
        ? `Tu perfil cargó, pero no se pudo consultar toda la actividad. ${warnings[0]}`
        : '';
    accountDataMessage.hidden = warnings.length === 0;
}

function getSessionToken() {
    try {
        return localStorage.getItem(sessionTokenKey);
    } catch {
        return null;
    }
}

function saveSessionToken(token) {
    try {
        localStorage.removeItem('servify_bi_token');
        localStorage.setItem(sessionTokenKey, token);
    } catch {
        throw new Error('No se pudo guardar tu sesión en este navegador. Revisa la configuración de almacenamiento.');
    }
}

function saveAdminSession(token) {
    try {
        localStorage.setItem('servify_bi_api', window.location.origin);
        localStorage.setItem('servify_bi_token', token);
        localStorage.removeItem(sessionTokenKey);
    } catch (storageError) {
        try {
            localStorage.removeItem('servify_bi_token');
        } catch (cleanupError) {
            console.error('No se pudo limpiar el token de administrador:', cleanupError);
        }
        throw new Error('No se pudo guardar la sesión de administrador en este navegador.');
    }
}

function removeSessionToken() {
    try {
        localStorage.removeItem(sessionTokenKey);
    } catch {
        throw new Error('No se pudo cerrar la sesión en este navegador. Revisa la configuración de almacenamiento.');
    }
}

function setAuthenticatedView(isAuthenticated) {
    document.documentElement.removeAttribute('data-session-pending');
    document.querySelector('.portal-boot').hidden = true;
    landingView.hidden = isAuthenticated;
    userView.hidden = !isAuthenticated;
    document.querySelector('.skip-link').href = isAuthenticated ? '#vista-usuario' : '#contenido';
    document.getElementById('publicNav').hidden = isAuthenticated;
    document.getElementById('authenticatedNav').hidden = !isAuthenticated;
    document.getElementById('navToggle').setAttribute('aria-expanded', 'false');
    document.getElementById('navToggle').setAttribute('aria-label', 'Abrir menú');
    document.getElementById('primaryNav').classList.remove('is-open');
    if (isAuthenticated) window.scrollTo(0, 0);
}

function clearPortal() {
    document.getElementById('profileSummary').replaceChildren();
    document.getElementById('profileDescription').textContent = '';
    document.getElementById('accountMetrics').replaceChildren();
    document.getElementById('verificationStatus').textContent = '';
    document.getElementById('profileReviewSummary').textContent = '';
    document.getElementById('profileReviewsList').replaceChildren();
    document.getElementById('portalStats').replaceChildren();
    document.getElementById('portalActions').replaceChildren();
    document.getElementById('activityList').replaceChildren();
    document.getElementById('accountDataMessage').textContent = '';
    document.getElementById('portalUserName').textContent = 'bienvenido';
    document.getElementById('portalRole').textContent = 'Tu espacio Servify';
    document.getElementById('portalIntro').textContent = 'Consulta tu perfil y actividad con tranquilidad. Esta vista es de solo lectura.';
    document.getElementById('activityHeading').textContent = 'Actividad reciente';
    document.getElementById('navUserName').textContent = '';
    document.getElementById('navUserRole').textContent = '';
    navUserAvatar.hidden = true;
    navUserAvatar.removeAttribute('src');
}

async function showAccount(token) {
    const profile = await requestJson('/api/users/perfil', token);
    if (String(profile.rol || '').trim().toLowerCase() === 'admin') {
        saveAdminSession(token);
        window.location.assign('/bi');
        return;
    }
    renderProfile(profile);
    setAuthenticatedView(true);
    closeAuthModal(false);
    document.getElementById('portalWelcome').focus();
    accountDataMessage.hidden = true;
    document.getElementById('activityList').innerHTML = '<p class="empty-activity">Cargando actividad de tu cuenta…</p>';
    document.getElementById('portalStats').innerHTML = '<article class="portal-stat portal-stat-loading">Cargando resumen…</article>';
    document.getElementById('profileReviewSummary').textContent = 'Cargando…';
    document.getElementById('profileReviewsList').innerHTML = '<p class="profile-review-empty">Cargando reseñas…</p>';
    await Promise.all([loadActivity(profile, token), loadReceivedReviews(token)]);
}

async function handleAccountLogin(event) {
    event.preventDefault();
    const submit = document.getElementById('accountSubmit');
    const formData = new FormData(accountForm);
    const correo = String(formData.get('correo') || '').trim();
    const password = String(formData.get('password') || '');
    setAccountMessage('');
    submit.disabled = true;
    submit.textContent = 'Conectando…';

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo, password })
        });
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error('El servidor devolvió una respuesta que no se pudo leer.');
        }
        if (!response.ok || !data.token) {
            throw new Error(data.mensaje || data.message || 'No se pudo iniciar sesión. Revisa tus credenciales.');
        }

        const role = String(data.usuario?.rol || data.rol || '').trim().toLowerCase();
        accountForm.reset();
        if (role === 'admin') {
            saveAdminSession(data.token);
            window.location.assign('/bi');
            return;
        }

        saveSessionToken(data.token);
        await showAccount(data.token);
    } catch (error) {
        try {
            removeSessionToken();
        } catch (storageError) {
            console.error('No se pudo limpiar el token de sesión:', storageError);
        }
        setAccountMode('login');
        setAccountMessage(error.message || 'No fue posible conectar con Servify. Inténtalo de nuevo.');
    } finally {
        submit.disabled = false;
        submit.innerHTML = 'Iniciar sesión <span aria-hidden="true">→</span>';
    }
}

async function handleAccountRegistration(event) {
    event.preventDefault();
    const submit = document.getElementById('registerSubmit');
    const formData = new FormData(accountRegisterForm);
    const password = String(formData.get('password') || '');
    const passwordConfirm = String(formData.get('password_confirm') || '');
    const rol = String(formData.get('rol') || 'cliente');
    const categorySelect = document.getElementById('registerCategory');
    setRegistrationMessage('');

    if (password !== passwordConfirm) {
        setRegistrationMessage('Las contraseñas no coinciden.');
        document.getElementById('registerPasswordConfirm').focus();
        return;
    }
    if (rol === 'tecnico' && (categorySelect.disabled || !categorySelect.value)) {
        setRegistrationMessage('Selecciona una especialidad disponible para continuar.');
        document.getElementById('registerRole').focus();
        return;
    }

    submit.disabled = true;
    submit.textContent = 'Creando cuenta…';
    let registrationCompleted = false;
    try {
        const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                nombre: String(formData.get('nombre') || '').trim(),
                correo: String(formData.get('correo') || '').trim(),
                telefono: String(formData.get('telefono') || '').trim(),
                password,
                rol,
                ...(rol === 'tecnico' ? { id_categoria: Number(categorySelect.value) } : {})
            })
        });
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error('El servidor devolvió una respuesta que no se pudo leer.');
        }
        if (!response.ok || !data.token) {
            throw new Error(data.error || data.mensaje || data.message || 'No se pudo crear tu cuenta.');
        }

        registrationCompleted = true;
        saveSessionToken(data.token);
        accountRegisterForm.reset();
        updateRegistrationRole();
        await showAccount(data.token);
    } catch (error) {
        if (registrationCompleted) {
            try {
                removeSessionToken();
            } catch (storageError) {
                console.error('No se pudo limpiar el token de sesión:', storageError);
            }
            setAccountMode('login');
            setAccountMessage(`Tu cuenta se creó, pero no se pudo cargar el perfil. ${error.message}`);
        } else {
            setRegistrationMessage(error.message || 'No fue posible crear tu cuenta. Inténtalo de nuevo.');
        }
    } finally {
        submit.disabled = false;
        submit.innerHTML = 'Crear cuenta Servify <span aria-hidden="true">→</span>';
    }
}

function logoutAccount() {
    try {
        removeSessionToken();
    } catch (error) {
        accountDataMessage.textContent = error.message;
        accountDataMessage.hidden = false;
        return;
    }

    accountForm.reset();
    accountRegisterForm.reset();
    clearPortal();
    setAuthenticatedView(false);
    window.scrollTo(0, 0);
    document.querySelector('.brand').focus();
}

async function restoreAccount() {
    const token = getSessionToken();
    if (!token) {
        setAuthenticatedView(false);
        return;
    }
    try {
        await showAccount(token);
    } catch (error) {
        try {
            removeSessionToken();
        } catch (storageError) {
            console.error('No se pudo limpiar el token de sesión inválido:', storageError);
        }
        setAuthenticatedView(false);
        openAuthModal('login');
        setAccountMessage(error.message || 'Tu sesión ya no es válida. Inicia sesión nuevamente.');
    }
}

async function checkBackendHealth() {
    const badge = document.getElementById('healthStatus');
    try {
        const response = await fetch('/api/health');
        if (!response.ok) throw new Error('Health check failed');
        badge.classList.add('is-online');
        badge.classList.remove('is-offline');
        badge.lastChild.textContent = ' Servify conectado';
    } catch {
        badge.classList.add('is-offline');
        badge.classList.remove('is-online');
        badge.lastChild.textContent = ' Servicio temporalmente no disponible';
    }
}

document.getElementById('currentYear').textContent = new Date().getFullYear();
setupCampaignLinks();
setupCampaignVideo();
setupNavigation();
setupThemeToggle();
setupPortfolioFilters();
setupPlanTabs();
setupAuthModal();
setupAppPrompts();
setupTermsModal();
setupScrollReveal();
document.getElementById('registerRole').addEventListener('change', updateRegistrationRole);
document.getElementById('retryRegistrationCategories').addEventListener('click', loadRegistrationCategories);
accountForm.addEventListener('submit', handleAccountLogin);
accountRegisterForm.addEventListener('submit', handleAccountRegistration);
document.getElementById('accountLogout').addEventListener('click', logoutAccount);
const loginRequested = new URLSearchParams(window.location.search).get('login') === '1';
if (loginRequested) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('login');
    window.history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}
restoreAccount().then(() => {
    if (loginRequested && authModal.hidden) openAuthModal('login');
}).catch((error) => {
    console.error('No se pudo restaurar la sesión:', error);
    if (loginRequested && authModal.hidden) openAuthModal('login');
});
checkBackendHealth();
