const campaignConfig = window.SERVIFY_CAMPAIGN_CONFIG || {};
const accountForm = document.getElementById('accountLoginForm');
const accountRegisterForm = document.getElementById('accountRegisterForm');
const accountAccess = document.getElementById('accountAccess');
const accountDashboard = document.getElementById('accountDashboard');
const accountMessage = document.getElementById('accountMessage');
const registrationMessage = document.getElementById('registrationMessage');
const accountDataMessage = document.getElementById('accountDataMessage');
const appPrompt = document.getElementById('appPrompt');
let promptReturnFocus = null;
let registrationCategoriesPromise = null;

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
        const url = safeUrl(campaignConfig[key]);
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

function openAppPrompt(action) {
    const copy = document.getElementById('appPromptCopy');
    copy.textContent = action
        ? `${action} está disponible en la aplicación móvil de Servify. Descárgala para continuar de forma segura.`
        : 'Descarga Servify para solicitar servicios, conversar y gestionar tu actividad de forma segura.';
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
    document.querySelectorAll('[data-mobile-action]').forEach((button) => {
        button.addEventListener('click', () => openAppPrompt(button.dataset.mobileAction));
    });
    document.getElementById('closeAppPrompt').addEventListener('click', closeAppPrompt);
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
    setAccountMessage('');
    setRegistrationMessage('');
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
    const metrics = isTech
        ? [
            [membership, 'Plan actual'],
            [rating, 'Calificación'],
            [profile.especialidad || profile.oficio || 'Por completar', 'Especialidad'],
            [imageUrl ? 'Agregada' : 'Pendiente', 'Foto de perfil']
        ]
        : [
            ['Cliente', 'Tipo de cuenta'],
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
        <span class="role-chip">${escapeHtml(formatRole(profile.rol))}</span>
    `;

    document.getElementById('accountSubtitle').textContent = `Tu perfil · ${formatRole(profile.rol)}`;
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
    document.getElementById('accountActivityTitle').textContent = isClient && isTech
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

    (Array.isArray(clientResult.data) ? clientResult.data : []).forEach((request) => activityItems.push({
        title: request.titulo || request.categoria_nombre || 'Solicitud de servicio',
        subtitle: request.tecnico_nombre ? `Profesional: ${request.tecnico_nombre}` : (request.categoria_nombre || 'Solicitud'),
        date: request.creado_en,
        status: request.estado,
        icon: '⌂'
    }));
    (Array.isArray(proposalResult.data) ? proposalResult.data : []).forEach((proposal) => activityItems.push({
        title: proposal.titulo || proposal.categoria_nombre || 'Postulación',
        subtitle: proposal.categoria_nombre || 'Tu postulación',
        date: proposal.creado_en,
        status: proposal.estado,
        icon: '↗'
    }));
    (Array.isArray(directResult.data) ? directResult.data : []).forEach((job) => activityItems.push({
        title: job.categoria_nombre || 'Contratación directa',
        subtitle: job.cliente_nombre ? `Cliente: ${job.cliente_nombre}` : 'Solicitud directa',
        date: job.creado_en,
        status: job.estado,
        icon: '⌂'
    }));

    if (earningsResult.data) {
        document.getElementById('accountMetrics').insertAdjacentHTML('beforeend', `
            <div class="metric-tile"><b>${Number(earningsResult.data.trabajos_historico || 0)}</b><span>Servicios completados</span></div>
        `);
    }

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

async function showAccount(token) {
    const profile = await requestJson('/api/users/perfil', token);
    renderProfile(profile);
    accountAccess.hidden = true;
    accountDashboard.hidden = false;
    accountDataMessage.hidden = true;
    document.getElementById('activityList').innerHTML = '<p class="empty-activity">Cargando actividad de tu cuenta…</p>';
    await loadActivity(profile, token);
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

        sessionStorage.setItem('servify_site_token', data.token);
        accountForm.reset();
        await showAccount(data.token);
    } catch (error) {
        sessionStorage.removeItem('servify_site_token');
        accountAccess.hidden = false;
        accountDashboard.hidden = true;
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
        sessionStorage.setItem('servify_site_token', data.token);
        accountRegisterForm.reset();
        updateRegistrationRole();
        await showAccount(data.token);
    } catch (error) {
        if (registrationCompleted) {
            accountAccess.hidden = false;
            accountDashboard.hidden = true;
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
    sessionStorage.removeItem('servify_site_token');
    accountForm.reset();
    accountRegisterForm.reset();
    accountDashboard.hidden = true;
    accountAccess.hidden = false;
    updateRegistrationRole();
    setAccountMode('login');
    setAccountMessage('');
    document.getElementById('accountEmail').focus();
}

async function restoreAccount() {
    const token = sessionStorage.getItem('servify_site_token');
    if (!token) return;
    try {
        await showAccount(token);
    } catch (error) {
        sessionStorage.removeItem('servify_site_token');
        accountAccess.hidden = false;
        accountDashboard.hidden = true;
        setAccountMode('login');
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
setupAppPrompts();
setupScrollReveal();
document.getElementById('accountLoginMode').addEventListener('click', () => setAccountMode('login'));
document.getElementById('accountRegisterMode').addEventListener('click', () => setAccountMode('register'));
document.getElementById('registerRole').addEventListener('change', updateRegistrationRole);
document.getElementById('retryRegistrationCategories').addEventListener('click', loadRegistrationCategories);
accountForm.addEventListener('submit', handleAccountLogin);
accountRegisterForm.addEventListener('submit', handleAccountRegistration);
document.getElementById('accountLogout').addEventListener('click', logoutAccount);
restoreAccount();
checkBackendHealth();
