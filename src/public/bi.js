const BREAK_EVEN_TARGET = 2059.75;
const DONUT_COLORS = ['#29B6F6', '#34D399', '#FBBF24', '#818CF8', '#F472B6', '#FB923C', '#38BDF8', '#A78BFA'];
const PAGE_SIZE = 5;

let apiBaseUrl = localStorage.getItem('servify_bi_api') || window.location.origin;
if (apiBaseUrl.startsWith('file://')) apiBaseUrl = 'http://localhost:3000';
let authToken = localStorage.getItem('servify_bi_token') || '';

let activeModule = 'bi';
let biPayload = null;
let adminUsersList = [];
let adminSolicitudesList = [];
let adminReportesList = [];
let activeReporteId = null;
let showAllCancelledBI = false;
let showAllCancelledAdmin = false;

let currentFilters = {
    category: 'ALL',
    plan: 'ALL',
    trimestre: 'ALL',
    search: ''
};

let pageState = {
    usuarios: 1,
    solicitudes: 1,
    reportes: 1
};

let revenueChartInstance = null;
let categoryDonutInstance = null;
let auditingSolicitudId = null;
let banningUserState = null;

function showToast(msg) {
    const banner = document.getElementById('toastBanner');
    document.getElementById('toastMessage').textContent = msg;
    banner.classList.remove('hidden');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => banner.classList.add('hidden'), 4500);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function getTrimestreFromDate(rawDate) {
    if (!rawDate) return null;
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return null;
    const q = Math.floor(d.getMonth() / 3) + 1;
    return `Q${q}`;
}

function matchesTrimestre(rawDate, filtroTrimestre) {
    if (!filtroTrimestre || filtroTrimestre === 'ALL') return true;
    const q = getTrimestreFromDate(rawDate);
    return !q || q === filtroTrimestre;
}

function paginateItems(items, page, pageSize = PAGE_SIZE) {
    const totalItems = items.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    return {
        items: items.slice(start, start + pageSize),
        page: safePage,
        totalPages,
        totalItems
    };
}

function renderPaginationBar(containerId, { page, totalPages, totalItems }, onPageChange) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (totalItems === 0) {
        el.innerHTML = `<span class="text-servify-muted">0 registros</span><span></span>`;
        return;
    }
    el.innerHTML = `
        <span class="text-servify-muted font-medium">Mostrando hasta ${PAGE_SIZE} por página · Total: <strong class="text-servify-navy">${totalItems}</strong></span>
        <div class="flex items-center gap-2">
            <button type="button" id="${containerId}_prev" ${page <= 1 ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-white border border-servify-border font-bold text-servify-navy disabled:opacity-40 cursor-pointer">
                ← Anterior
            </button>
            <span class="font-bold text-servify-navy px-2">Página ${page} de ${totalPages}</span>
            <button type="button" id="${containerId}_next" ${page >= totalPages ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-servify-navy text-white font-bold disabled:opacity-40 cursor-pointer">
                Siguiente →
            </button>
        </div>
    `;
    document.getElementById(`${containerId}_prev`)?.addEventListener('click', () => onPageChange(page - 1));
    document.getElementById(`${containerId}_next`)?.addEventListener('click', () => onPageChange(page + 1));
}

function openAuthModal() {
    document.getElementById('inputApiBase').value = apiBaseUrl;
    document.getElementById('authModal').classList.remove('hidden');
}

async function handleAdminLogin() {
    const baseInput = document.getElementById('inputApiBase').value.trim().replace(/\/$/, '');
    const correo = document.getElementById('inputLoginEmail').value.trim();
    const password = document.getElementById('inputLoginPass').value;
    const errBox = document.getElementById('loginErrorMsg');

    if (!correo || !password) {
        errBox.textContent = 'Ingresa tu correo y contraseña de administrador.';
        errBox.classList.remove('hidden');
        return;
    }

    errBox.classList.add('hidden');
    try {
        const resp = await fetch(`${baseInput}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo, password })
        });
        const data = await resp.json();
        if (!resp.ok || !data.token) throw new Error(data.mensaje || data.message || 'Credenciales incorrectas');

        apiBaseUrl = baseInput;
        authToken = data.token;
        localStorage.setItem('servify_bi_api', apiBaseUrl);
        localStorage.setItem('servify_bi_token', authToken);
        document.getElementById('authModal').classList.add('hidden');
        await refreshAllData();
    } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
    }
}

function switchModule(mod) {
    activeModule = mod;
    document.querySelectorAll('.nav-module-btn').forEach(btn => {
        const isSelected = btn.dataset.nav === mod;
        btn.classList.toggle('bg-servify-teal', isSelected);
        btn.classList.toggle('text-servify-navy', isSelected);
        btn.classList.toggle('font-extrabold', isSelected);
        btn.classList.toggle('bg-white/5', !isSelected);
        btn.classList.toggle('text-slate-200', !isSelected);
        btn.classList.toggle('font-semibold', !isSelected);
    });

    ['bi', 'usuarios', 'solicitudes', 'reportes'].forEach(key => {
        const cap = key === 'bi' ? 'BI' : key.charAt(0).toUpperCase() + key.slice(1);
        document.getElementById(`viewSection${cap}`).classList.toggle('hidden', mod !== key);
    });

    const titles = {
        bi: 'Resultados y Métricas Clave de Servify',
        usuarios: 'Administración de Usuarios y Baneos',
        solicitudes: 'Moderación de Peticiones y Servicios',
        reportes: 'Reportes de Usuarios y Respuestas'
    };
    document.getElementById('mainHeaderTitle').textContent = titles[mod] || titles.bi;

    if (mod === 'usuarios') fetchAdminUsers();
    if (mod === 'solicitudes') fetchAdminSolicitudes();
    if (mod === 'reportes') fetchAdminReportes();
}

async function refreshAllData() {
    await fetchDashboardBIData();
    await fetchAdminReportes();
    if (activeModule === 'usuarios') await fetchAdminUsers();
    if (activeModule === 'solicitudes') await fetchAdminSolicitudes();
}

async function fetchDashboardBIData() {
    if (!authToken) return openAuthModal();
    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/dashboard-bi`, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (resp.status === 401 || resp.status === 403) {
            localStorage.removeItem('servify_bi_token');
            authToken = '';
            return openAuthModal();
        }
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'Error al cargar datos BI');

        biPayload = json;
        document.getElementById('lastSyncTime').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        document.getElementById('badgeNavUsuarios').textContent = json.kpis?.total_usuarios ?? '--';
        document.getElementById('badgeNavSolicitudes').textContent = json.kpis?.total_solicitudes ?? '--';

        populateCategoryFilter(json.categorias_demanda || []);
        updateDashboardUI();
    } catch (err) {
        showToast(`Error de conexión: ${err.message}`);
    }
}

// --- REPORTES BIDIRECCIONALES ---
function irAInvestigarUsuario(nombreUsuario) {
    document.getElementById('reportReplyModal').classList.add('hidden');
    switchModule('usuarios');
    pageState.usuarios = 1;
    const searchInput = document.getElementById('searchAdminUser');
    searchInput.value = nombreUsuario;
    fetchAdminUsers();
}

function irAInvestigarSolicitud(solicitudId) {
    document.getElementById('reportReplyModal').classList.add('hidden');
    switchModule('solicitudes');
    pageState.solicitudes = 1;
    const searchInput = document.getElementById('searchAdminSol');
    searchInput.value = String(solicitudId);
    renderAdminSolicitudesTable();
}

async function fetchAdminReportes() {
    if (!authToken) return;
    try {
        const resp = await fetch(`${apiBaseUrl}/api/reportes/admin`, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) return;

        adminReportesList = (json.reportes || []).sort((a, b) =>
            new Date(b.actualizado_en || b.creado_en || b.id) - new Date(a.actualizado_en || a.creado_en || a.id) || Number(b.id) - Number(a.id)
        );
        document.getElementById('badgeNavReportes').textContent = adminReportesList.length;
        renderAdminReportes();
    } catch (_) {}
}

function renderAdminReportes() {
    const container = document.getElementById('adminReportesContainer');
    const estadoFilter = document.getElementById('filterReporteEstado')?.value || 'ALL';
    const rolFilter = document.getElementById('filterReporteRol')?.value || 'ALL';

    const filtrados = adminReportesList.filter(r => {
        const matchEstado = estadoFilter === 'ALL' || (r.estado || '').toLowerCase() === estadoFilter.toLowerCase();
        const matchRol = rolFilter === 'ALL' || (r.usuario_rol || '').toLowerCase() === rolFilter.toLowerCase();
        const matchQ = matchesTrimestre(r.actualizado_en || r.creado_en, currentFilters.trimestre);
        return matchEstado && matchRol && matchQ;
    });

    const pag = paginateItems(filtrados, pageState.reportes, PAGE_SIZE);
    pageState.reportes = pag.page;

    if (!pag.items.length) {
        container.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-servify-muted">No hay reportes que coincidan con el filtro.</div>`;
        renderPaginationBar('paginationReportesBar', pag, p => { pageState.reportes = p; renderAdminReportes(); });
        return;
    }

    container.innerHTML = pag.items.map(r => {
        const ultimoMsg = r.mensajes?.length ? r.mensajes[r.mensajes.length - 1].mensaje : 'Sin mensajes';
        const badge = r.estado === 'respondido'
            ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">Respondido</span>`
            : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">Pendiente respuesta</span>`;

        const refSolId = r.solicitud_id || r.ultima_solicitud?.id;
        const refSolTitulo = r.solicitud_titulo || r.ultima_solicitud?.titulo;
        const refTecNombre = r.sol_tecnico_nombre || r.ultima_solicitud?.tecnico_nombre;
        const refTecTel = r.sol_tecnico_telefono || r.ultima_solicitud?.tecnico_telefono;
        const etiquetaSol = r.solicitud_id ? 'Vinculada' : 'Última sol. del usuario';

        const solInfo = refSolId
            ? `<div class="rounded-lg bg-blue-50/90 border border-blue-100 px-2.5 py-1.5 text-[11px] text-blue-900 space-y-0.5">
                <div><strong>${etiquetaSol}:</strong> SOL-${refSolId} · ${escapeHtml(refSolTitulo || 'Solicitud')}</div>
                ${refTecNombre ? `<div><strong>Técnico involucrado:</strong> ${escapeHtml(refTecNombre)} ${refTecTel ? `(📞 ${escapeHtml(refTecTel)})` : ''}</div>` : ''}
               </div>`
            : '';

        return `
            <div class="rounded-2xl p-4 border border-servify-border bg-servify-bg/60 flex flex-col justify-between gap-3">
                <div class="space-y-1.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-xs font-extrabold text-servify-navy">REP-${r.id} · Usuario #${r.usuario_id}</span>
                        ${badge}
                    </div>
                    <div class="text-xs text-servify-navy font-semibold">
                        ${escapeHtml(r.usuario_nombre)} <span class="text-servify-muted">(${escapeHtml(r.usuario_rol)} · ⭐ ${Number(r.usuario_rating || 5).toFixed(1)} · ${r.total_reportes_usuario || 1} reporte(s))</span>
                    </div>
                    <div class="text-[11px] text-servify-muted">
                        📧 ${escapeHtml(r.usuario_correo || 'Sin correo')} · 📞 ${escapeHtml(r.usuario_telefono || 'Sin tel.')}
                    </div>
                    ${solInfo}
                    <p class="text-sm font-bold text-servify-navy pt-1">${escapeHtml(r.asunto)}</p>
                    <p class="text-xs text-servify-muted line-clamp-2">"${escapeHtml(ultimoMsg)}"</p>
                </div>
                <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-servify-border/60">
                    <button type="button" onclick="irAInvestigarUsuario('${escapeHtml(r.usuario_nombre)}')" class="px-3 py-1.5 rounded-xl bg-white border border-servify-border hover:bg-slate-100 text-servify-navy text-xs font-bold cursor-pointer">
                        Ver perfil / Banear
                    </button>
                    ${refSolId ? `<button type="button" onclick="irAInvestigarSolicitud(${refSolId})" class="px-3 py-1.5 rounded-xl bg-white border border-servify-border hover:bg-slate-100 text-blue-700 text-xs font-bold cursor-pointer">Ver SOL-${refSolId}</button>` : ''}
                    <button type="button" onclick="openReportReplyModal(${r.id})" class="px-3.5 py-1.5 rounded-xl bg-servify-navy hover:bg-servify-navyLight text-white text-xs font-bold cursor-pointer">
                        Hilo y responder (${(r.mensajes || []).length})
                    </button>
                </div>
            </div>`;
    }).join('');

    renderPaginationBar('paginationReportesBar', pag, p => {
        pageState.reportes = p;
        renderAdminReportes();
    });
}

function openReportReplyModal(reporteId) {
    const rep = adminReportesList.find(x => Number(x.id) === Number(reporteId));
    if (!rep) return;
    activeReporteId = rep.id;

    const refSolId = rep.solicitud_id || rep.ultima_solicitud?.id;
    const refTecNombre = rep.sol_tecnico_nombre || rep.ultima_solicitud?.tecnico_nombre;

    document.getElementById('reportReplyTitle').textContent = `REP-${rep.id}: ${rep.asunto}`;
    document.getElementById('reportReplyMeta').innerHTML =
        `Usuario <strong>#${rep.usuario_id} ${escapeHtml(rep.usuario_nombre)}</strong> (${escapeHtml(rep.usuario_rol)}) · ` +
        `📧 ${escapeHtml(rep.usuario_correo || '')} · 📞 ${escapeHtml(rep.usuario_telefono || 'N/A')}` +
        (refSolId ? ` · Ref: <strong>SOL-${refSolId}</strong>` : '') +
        (refTecNombre ? ` · Técnico: <strong>${escapeHtml(refTecNombre)}</strong>` : '');
    document.getElementById('reportReplyInput').value = '';

    document.getElementById('reportThreadBox').innerHTML = (rep.mensajes || []).map(m => {
        const isAdm = Number(m.es_admin) === 1;
        return `
            <div class="p-3 rounded-xl ${isAdm ? 'bg-servify-navy text-white ml-6' : 'bg-white text-servify-navy mr-6 border border-servify-border'}">
                <div class="flex items-center justify-between text-[10px] opacity-75 mb-1">
                    <span class="font-bold">${isAdm ? 'Administrador' : escapeHtml(m.emisor_nombre)}</span>
                    <span>${new Date(m.creado_en).toLocaleString()}</span>
                </div>
                <p class="text-xs leading-relaxed">${escapeHtml(m.mensaje)}</p>
            </div>`;
    }).join('');

    document.getElementById('reportReplyModal').classList.remove('hidden');
}

async function sendReportReply() {
    if (!activeReporteId) return;
    const mensaje = document.getElementById('reportReplyInput').value.trim();
    if (!mensaje) return;

    try {
        const resp = await fetch(`${apiBaseUrl}/api/reportes/${activeReporteId}/responder`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
            body: JSON.stringify({ mensaje })
        });
        const json = await resp.json();
        if (!resp.ok || !json.ok) throw new Error(json.mensaje || 'No se pudo enviar respuesta');

        showToast('Respuesta enviada al usuario.');
        await fetchAdminReportes();
        openReportReplyModal(activeReporteId);
    } catch (err) {
        showToast(`Error: ${err.message}`);
    }
}

// --- USUARIOS Y BANEOS (SIN CAMBIAR ROL, PAGINADO DE 5 EN 5) ---
async function fetchAdminUsers() {
    if (!authToken) return;
    const rol = document.getElementById('filterUserRol').value;
    const busqueda = document.getElementById('searchAdminUser').value.trim();
    const params = new URLSearchParams();
    if (rol) params.set('rol', rol);
    if (busqueda) params.set('busqueda', busqueda);

    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/usuarios?${params.toString()}`, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'Error al cargar usuarios');
        adminUsersList = (json.usuarios || []).sort((a, b) => Number(b.id) - Number(a.id));
        renderAdminUsersTable();
    } catch (err) {
        showToast(err.message);
    }
}

function renderAdminUsersTable() {
    const tbody = document.getElementById('adminUsersTableBody');
    const estadoFilter = document.getElementById('filterUserEstado')?.value || 'ALL';

    const filtrados = adminUsersList.filter(u => {
        const rolLower = (u.rol || 'cliente').toLowerCase();
        const isBanned = rolLower === 'baneado';
        if (estadoFilter === 'activos' && isBanned) return false;
        if (estadoFilter === 'baneados' && !isBanned) return false;
        return true;
    });

    const pag = paginateItems(filtrados, pageState.usuarios, PAGE_SIZE);
    pageState.usuarios = pag.page;

    if (!pag.items.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-8 text-center text-xs text-servify-muted">No se encontraron usuarios.</td></tr>`;
        renderPaginationBar('paginationUsersBar', pag, p => { pageState.usuarios = p; renderAdminUsersTable(); });
        return;
    }

    tbody.innerHTML = pag.items.map(u => {
        const rolLower = (u.rol || 'cliente').toLowerCase();
        const isBanned = rolLower === 'baneado';
        let rolBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">${escapeHtml(u.rol)}</span>`;
        if (rolLower === 'admin') rolBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-100 text-purple-800">Admin</span>`;
        if (['tecnico', 'trabajador', 'profesional', 'ambos'].includes(rolLower)) rolBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-sky-100 text-sky-800">Técnico</span>`;
        if (isBanned) rolBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-extrabold bg-red-100 text-red-700">Baneado</span>`;

        const actionBtn = isBanned
            ? `<button type="button" onclick="openBanModal(${u.id}, '${escapeHtml(u.nombre)}', false)" class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">Reactivar cuenta</button>`
            : `<button type="button" onclick="openBanModal(${u.id}, '${escapeHtml(u.nombre)}', true)" class="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer">Banear usuario</button>`;

        return `
            <tr class="hover:bg-slate-50/90 transition">
                <td class="py-3.5 px-5 font-bold text-servify-navy">
                    <div class="flex items-center gap-3">
                        <div class="w-8 h-8 rounded-full ${isBanned ? 'bg-red-100 text-red-700' : 'bg-servify-navy text-servify-teal'} flex items-center justify-center text-xs font-extrabold shrink-0">${escapeHtml((u.nombre || 'U').charAt(0).toUpperCase())}</div>
                        <div><span class="block">${escapeHtml(u.nombre)}</span><span class="text-[11px] font-normal text-servify-muted">ID #${u.id}</span></div>
                    </div>
                </td>
                <td class="py-3.5 px-4 text-xs text-servify-muted"><span class="block font-medium text-servify-navy">${escapeHtml(u.correo)}</span><span>${escapeHtml(u.telefono || 'Sin teléfono')}</span></td>
                <td class="py-3.5 px-4">${rolBadge}</td>
                <td class="py-3.5 px-5 text-right">${actionBtn}</td>
            </tr>`;
    }).join('');

    renderPaginationBar('paginationUsersBar', pag, p => {
        pageState.usuarios = p;
        renderAdminUsersTable();
    });
}

function openBanModal(userId, nombre, banear) {
    banningUserState = { userId, nombre, banear };
    document.getElementById('banModalBadge').textContent = banear ? 'Suspensión de Cuenta' : 'Reactivación de Cuenta';
    document.getElementById('banModalTitle').textContent = banear ? `Suspender a ${nombre}` : `Reactivar a ${nombre}`;
    document.getElementById('banModalDesc').textContent = banear
        ? 'El usuario perderá acceso operativo y recibirá notificación.'
        : 'El usuario volverá a tener acceso como cliente.';
    document.getElementById('banReasonWrapper').classList.toggle('hidden', !banear);
    document.getElementById('banReasonInput').value = '';
    const btn = document.getElementById('btnConfirmBan');
    btn.textContent = banear ? 'Confirmar Ban' : 'Confirmar Reactivación';
    document.getElementById('banModal').classList.remove('hidden');
}

async function confirmBanUser() {
    if (!banningUserState) return;
    const { userId, banear } = banningUserState;
    const motivo = document.getElementById('banReasonInput').value.trim();

    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/usuarios/${userId}/ban`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
            body: JSON.stringify({ banear, motivo })
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'Error');
        document.getElementById('banModal').classList.add('hidden');
        showToast(json.message);
        await fetchAdminUsers();
        await fetchDashboardBIData();
    } catch (err) {
        showToast(`Error: ${err.message}`);
    }
}

// --- MODERACIÓN DE SOLICITUDES (PAGINADO DE 5 EN 5, MÁS ACTUALES PRIMERO) ---
async function fetchAdminSolicitudes() {
    if (!authToken) return;
    const params = new URLSearchParams();
    if (currentFilters.category !== 'ALL') params.set('categoria', currentFilters.category);

    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/solicitudes?${params.toString()}`, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'Error al cargar solicitudes');
        adminSolicitudesList = (json.solicitudes || []).sort((a, b) =>
            new Date(b.creado_en || b.id) - new Date(a.creado_en || a.id) || Number(b.id) - Number(a.id)
        );
        renderAdminSolicitudesTable();
    } catch (err) {
        showToast(err.message);
    }
}

function renderAdminSolicitudesTable() {
    const tbody = document.getElementById('adminSolicitudesTableBody');
    const estadoFilter = document.getElementById('filterSolEstado').value;
    const search = document.getElementById('searchAdminSol').value.trim().toLowerCase();
    const toggleCancelledBtn = document.getElementById('btnToggleAdminCancelledAll');

    const filtered = adminSolicitudesList.filter(s => {
        const est = (s.estado || '').toLowerCase();
        let matchEst = true;
        if (estadoFilter === 'pendiente') matchEst = ['pendiente', 'directa'].includes(est);
        if (estadoFilter === 'en_proceso') matchEst = ['en_proceso', 'aceptada', 'aceptado', 'esperando_pago'].includes(est);
        if (estadoFilter === 'completada') matchEst = ['completada', 'completado'].includes(est);
        if (estadoFilter === 'cancelado') matchEst = ['cancelado', 'cancelada', 'rechazada'].includes(est);

        const matchTrim = matchesTrimestre(s.creado_en, currentFilters.trimestre);
        const matchSearch = !search ||
            (s.titulo || '').toLowerCase().includes(search) ||
            (s.cliente_nombre || '').toLowerCase().includes(search) ||
            (s.tecnico_nombre || '').toLowerCase().includes(search) ||
            String(s.id).includes(search);

        return matchEst && matchTrim && matchSearch;
    });

    let baseList = filtered;
    if (estadoFilter === 'cancelado' && filtered.length > 2) {
        toggleCancelledBtn.classList.remove('hidden');
        toggleCancelledBtn.textContent = showAllCancelledAdmin ? 'Ver solo últimas 2' : `Ver todas (${filtered.length})`;
        if (!showAllCancelledAdmin) baseList = filtered.slice(0, 2);
    } else {
        toggleCancelledBtn.classList.add('hidden');
    }

    const pag = paginateItems(baseList, pageState.solicitudes, PAGE_SIZE);
    pageState.solicitudes = pag.page;

    if (!pag.items.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-xs text-servify-muted">No hay solicitudes con ese filtro.</td></tr>`;
        renderPaginationBar('paginationSolicitudesBar', pag, p => { pageState.solicitudes = p; renderAdminSolicitudesTable(); });
        return;
    }

    tbody.innerHTML = pag.items.map(s => {
        const est = (s.estado || '').toLowerCase();
        const isCancelled = ['cancelado', 'cancelada', 'rechazada'].includes(est);
        const desc = String(s.descripcion || '');
        const matchCliente = desc.match(/\[Cancelada por el cliente — Motivo:\s*([^\]]+)\]/i);
        const matchAdmin = desc.match(/\[Dada de baja por Administración — Motivo:\s*([^\]]+)\]/i);
        const matchTecnico = desc.match(/\[Acuerdo cancelado por técnico \(([^)]+)\) — Motivo:\s*([^\]]+)\]/i);

        let estBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">${escapeHtml(s.estado)}</span>`;
        if (['en_proceso', 'aceptada', 'aceptado'].includes(est)) estBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800">En proceso</span>`;
        else if (['completada', 'completado'].includes(est)) estBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">Completada</span>`;
        else if (isCancelled) estBadge = `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">Dada de baja</span>`;

        const motivoTag = matchCliente
            ? `<span class="block text-[11px] font-semibold text-red-600 mt-0.5">Baja cliente: ${escapeHtml(matchCliente[1])}</span>`
            : (matchAdmin
                ? `<span class="block text-[11px] font-semibold text-red-600 mt-0.5">Baja admin: ${escapeHtml(matchAdmin[1])}</span>`
                : (matchTecnico ? `<span class="block text-[11px] font-semibold text-amber-700 mt-0.5">Canceló técnico (${escapeHtml(matchTecnico[1])}): ${escapeHtml(matchTecnico[2])}</span>` : ''));

        const tecnicoInvolucrado = s.tecnico_nombre || (matchTecnico ? matchTecnico[1] : null);
        const bloqueTecnico = tecnicoInvolucrado
            ? `<div class="mt-1.5 pt-1.5 border-t border-servify-border/60 text-[11px] flex items-center justify-between gap-1">
                <span class="text-sky-800 font-bold truncate">🔧 ${escapeHtml(tecnicoInvolucrado)}</span>
                <button type="button" onclick="irAInvestigarUsuario('${escapeHtml(tecnicoInvolucrado)}')" class="text-red-600 hover:underline font-bold shrink-0 cursor-pointer">Banear/Ver</button>
               </div>`
            : `<div class="mt-1 text-[10px] text-servify-muted">Sin técnico asignado</div>`;

        const actionBtn = isCancelled
            ? `<span class="text-xs font-semibold text-servify-muted">Cancelada</span>`
            : `<button type="button" onclick="openAuditModal(${s.id}, '${escapeHtml(s.cliente_nombre)}', '${escapeHtml(tecnicoInvolucrado || 'Sin técnico')}', '${escapeHtml(s.titulo)}')" class="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer">Dar de baja</button>`;

        return `
            <tr class="hover:bg-slate-50/90 transition">
                <td class="py-3.5 px-5">
                    <span class="font-mono text-[11px] font-bold text-servify-muted block">SOL-${s.id}</span>
                    <span class="font-bold text-servify-navy block">${escapeHtml(s.titulo)}</span>
                    <span class="text-xs text-servify-muted line-clamp-1">${escapeHtml(desc.split('[')[0].trim())}</span>
                    ${motivoTag}
                </td>
                <td class="py-3.5 px-4 text-xs">
                    <span class="font-bold text-servify-navy block">👤 ${escapeHtml(s.cliente_nombre)}</span>
                    <span class="text-servify-muted block">${escapeHtml(s.cliente_correo || '')}</span>
                    ${bloqueTecnico}
                </td>
                <td class="py-3.5 px-4 text-xs font-semibold text-servify-navy">${escapeHtml(s.categoria_nombre)}</td>
                <td class="py-3.5 px-4 text-right font-mono font-bold text-xs text-servify-navy">$${Number(s.presupuesto_estimado || 0).toFixed(2)}</td>
                <td class="py-3.5 px-4 text-center">${estBadge}</td>
                <td class="py-3.5 px-5 text-right">${actionBtn}</td>
            </tr>`;
    }).join('');

    renderPaginationBar('paginationSolicitudesBar', pag, p => {
        pageState.solicitudes = p;
        renderAdminSolicitudesTable();
    });
}

// --- GRÁFICOS Y KPIs BI (CON SOPORTE POR TRIMESTRE) ---
function populateCategoryFilter(categorias) {
    const select = document.getElementById('filterCategory');
    const prev = select.value;
    select.innerHTML = `<option value="ALL">Todas las Categorías (${categorias.length})</option>`;
    categorias.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.nombre;
        opt.textContent = `${c.nombre} (${c.total_solicitudes})`;
        select.appendChild(opt);
    });
    if ([...select.options].some(o => o.value === prev)) select.value = prev;
}

function getSeriePorTrimestre(serieMensual = [], trimestre) {
    if (!trimestre || trimestre === 'ALL') return serieMensual;
    const mesesTrimestre = {
        Q1: ['ene', 'feb', 'mar', '01', '02', '03'],
        Q2: ['abr', 'may', 'jun', '04', '05', '06'],
        Q3: ['jul', 'ago', 'sep', '07', '08', '09'],
        Q4: ['oct', 'nov', 'dic', '10', '11', '12']
    }[trimestre] || [];

    return serieMensual.filter(m => {
        const etq = String(m.etiqueta || m.mes || '').toLowerCase();
        return mesesTrimestre.some(token => etq.includes(token));
    });
}

function renderChartsFiltered(data, filteredTechs, ingresosVipFiltrado, ingresosStdFiltrado) {
    const isFiltered = currentFilters.category !== 'ALL' || currentFilters.plan !== 'ALL' || currentFilters.trimestre !== 'ALL';
    const serieTrim = getSeriePorTrimestre(data.serie_mensual || [], currentFilters.trimestre);
    let labelsRev, vipRev, stdRev;

    if (!isFiltered && (data.serie_mensual || []).length) {
        document.getElementById('revenueChartTitle').textContent = '¿Cuánto dinero entra por cada plan?';
        document.getElementById('revenueChartSub').textContent = 'Historial de suscripciones VIP vs. Estándar/Semanal';
        labelsRev = data.serie_mensual.map(m => m.etiqueta);
        vipRev = data.serie_mensual.map(m => m.vip);
        stdRev = data.serie_mensual.map(m => m.estandar);
    } else if (currentFilters.trimestre !== 'ALL' && serieTrim.length > 0 && currentFilters.category === 'ALL' && currentFilters.plan === 'ALL') {
        document.getElementById('revenueChartTitle').textContent = `Ingresos por plan — ${currentFilters.trimestre}`;
        document.getElementById('revenueChartSub').textContent = `Desglose mensual del trimestre ${currentFilters.trimestre}`;
        labelsRev = serieTrim.map(m => m.etiqueta);
        vipRev = serieTrim.map(m => m.vip);
        stdRev = serieTrim.map(m => m.estandar);
    } else {
        const partes = [];
        if (currentFilters.category !== 'ALL') partes.push(currentFilters.category);
        if (currentFilters.plan !== 'ALL') partes.push(`Plan ${currentFilters.plan}`);
        if (currentFilters.trimestre !== 'ALL') partes.push(currentFilters.trimestre);
        const labelScope = partes.join(' · ') || 'Filtrado';
        document.getElementById('revenueChartTitle').textContent = `Ingresos por plan — ${labelScope}`;
        document.getElementById('revenueChartSub').textContent = 'Comparativa directa VIP ($6.99) vs. Estándar ($3.99)';
        labelsRev = [labelScope];
        vipRev = [ingresosVipFiltrado];
        stdRev = [ingresosStdFiltrado];
    }

    if (revenueChartInstance) revenueChartInstance.destroy();
    revenueChartInstance = new Chart(document.getElementById('revenueChart').getContext('2d'), {
        type: 'bar',
        data: {
            labels: labelsRev,
            datasets: [
                { label: 'Plan VIP ($6.99)', data: vipRev, backgroundColor: '#FFB300', borderRadius: 6, barPercentage: 0.45 },
                { label: 'Plan Estándar ($3.99)', data: stdRev, backgroundColor: '#34D1BF', borderRadius: 6, barPercentage: 0.45 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0B1F3A', padding: 12, cornerRadius: 10, callbacks: { label: c => `${c.dataset.label}: $${Number(c.parsed.y).toFixed(2)}` } } },
            scales: {
                x: { stacked: currentFilters.trimestre !== 'ALL' || !isFiltered, grid: { display: false }, ticks: { color: '#6B7C93', font: { weight: '600', size: 11 } } },
                y: { stacked: currentFilters.trimestre !== 'ALL' || !isFiltered, border: { display: false }, grid: { color: '#EEF2F6' }, ticks: { color: '#6B7C93', font: { size: 11 }, callback: v => '$' + v } }
            }
        }
    });

    if (categoryDonutInstance) categoryDonutInstance.destroy();
    const cats = (data.categorias_demanda || []).filter(c => c.total_solicitudes > 0);
    const donutSource = cats.length ? cats : (data.categorias_demanda || []);

    categoryDonutInstance = new Chart(document.getElementById('categoryDonutChart').getContext('2d'), {
        type: 'doughnut',
        data: {
            labels: donutSource.map(c => c.nombre),
            datasets: [{ data: donutSource.map(c => c.total_solicitudes), backgroundColor: donutSource.map((_, idx) => DONUT_COLORS[idx % DONUT_COLORS.length]), borderColor: '#0B1F3A', borderWidth: 3, hoverOffset: 8 }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '58%',
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#071529', borderColor: '#34D1BF', borderWidth: 1, padding: 12, cornerRadius: 10,
                    callbacks: { label: ctx => [` Solicitudes: ${donutSource[ctx.dataIndex].total_solicitudes}`, ` Ticket promedio: $${Number(donutSource[ctx.dataIndex].ticket_promedio).toFixed(2)}`] }
                }
            }
        }
    });

    document.getElementById('donutCustomLegend').innerHTML = donutSource.map((c, idx) =>
        `<span class="inline-flex items-center gap-1.5 font-medium"><span class="w-4 h-2.5 rounded-sm inline-block" style="background-color:${DONUT_COLORS[idx % DONUT_COLORS.length]}"></span><span>${c.nombre}</span></span>`
    ).join('');
}

function renderCancelledRequests(canceladas) {
    const filtradas = (canceladas || []).filter(c =>
        (currentFilters.category === 'ALL' || (c.categoria || '').toLowerCase() === currentFilters.category.toLowerCase()) &&
        matchesTrimestre(c.creado_en || c.fecha, currentFilters.trimestre)
    );

    const container = document.getElementById('cancelledListContainer');
    const toggleBtn = document.getElementById('btnToggleAllCancelled');
    const subLabel = document.getElementById('cancelledSectionSub');

    toggleBtn.classList.toggle('hidden', filtradas.length <= 2);
    toggleBtn.textContent = showAllCancelledBI ? 'Ver solo últimas 2' : `Ver todas (${filtradas.length})`;
    subLabel.textContent = showAllCancelledBI
        ? `Mostrando todas las bajas registradas (${filtradas.length})`
        : 'Mostrando las 2 bajas más recientes reportadas por clientes, técnicos o administración';

    const visibles = showAllCancelledBI ? filtradas : filtradas.slice(0, 2);
    if (!visibles.length) {
        container.innerHTML = `<div class="col-span-full py-5 text-center text-xs text-servify-muted bg-servify-bg rounded-2xl border border-servify-border">No hay solicitudes dadas de baja recientemente.</div>`;
        return;
    }

    container.innerHTML = visibles.map(c => {
        const origenBadge = c.origen === 'Cliente'
            ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-800">Baja por Cliente</span>`
            : `<span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-red-100 text-red-700">Baja por Admin</span>`;
        return `
            <div class="rounded-2xl p-4 border border-red-200 bg-red-50/40 flex flex-col justify-between gap-2">
                <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-xs font-extrabold text-servify-navy">SOL-${c.id} · ${escapeHtml(c.categoria)}</span>
                    ${origenBadge}
                </div>
                <p class="text-sm font-bold text-servify-navy">${escapeHtml(c.titulo)}</p>
                <p class="text-xs text-red-700 font-medium leading-snug">Motivo: ${escapeHtml(c.motivo)}</p>
                <p class="text-[11px] text-servify-muted">Cliente: <strong class="text-servify-navy">${escapeHtml(c.cliente_nombre)}</strong></p>
            </div>`;
    }).join('');
}

async function deleteReviewAdmin(reviewId) {
    if (!reviewId) return;
    const confirmar = window.confirm(`¿Seguro que deseas eliminar la reseña #${reviewId}? Esta acción no se puede deshacer.`);
    if (!confirmar) return;

    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/resenas/${reviewId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'No se pudo eliminar la reseña');

        showToast(json.message || `Reseña #${reviewId} eliminada.`);
        await refreshAllData();
    } catch (err) {
        showToast(`Error: ${err.message}`);
    }
}

function renderReviews(resenas) {
    const filtradas = resenas.filter(r =>
        (currentFilters.category === 'ALL' || (r.categoria || '').toLowerCase() === currentFilters.category.toLowerCase()) &&
        matchesTrimestre(r.creado_en || r.fecha, currentFilters.trimestre)
    );
    const promedio = filtradas.length
        ? (filtradas.reduce((acc, r) => acc + r.calificacion, 0) / filtradas.length)
        : (biPayload?.kpis?.promedio_rating || 5.0);

    document.getElementById('ratingBadgeHeader').textContent = `Promedio: ${Number(promedio).toFixed(1)} ★`;
    const container = document.getElementById('reviewsListContainer');
    if (!filtradas.length) {
        container.innerHTML = `<div class="col-span-full py-6 text-center text-xs text-slate-300 bg-servify-navyLight/60 rounded-2xl">No hay reseñas registradas.</div>`;
        return;
    }

    container.innerHTML = filtradas.map(r => {
        const esBaja = r.calificacion <= 2;
        const estrellas = Array.from({ length: 5 }, (_, i) => `<span class="${i < r.calificacion ? 'text-amber-400' : 'text-slate-600'}">★</span>`).join('');
        const yaCancelada = ['cancelado', 'cancelada'].includes((r.solicitud_estado || '').toLowerCase());
        const botonAuditar = (esBaja && r.solicitud_id && !yaCancelada)
            ? `<button type="button" onclick="openAuditModal(${r.solicitud_id}, '${escapeHtml(r.cliente_nombre)}', '${escapeHtml(r.tecnico_nombre)}', '${escapeHtml(r.comentario)}')" class="inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-bold bg-red-500/20 text-red-300 border border-red-500/40 cursor-pointer">Auditar servicio</button>`
            : '';

        const botonEliminarResena = `<button type="button" onclick="deleteReviewAdmin(${r.id})" class="inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-bold bg-white/10 hover:bg-red-500/30 text-slate-200 hover:text-red-200 border border-white/15 cursor-pointer transition">Eliminar reseña</button>`;

        return `
            <div class="rounded-2xl p-4 border ${esBaja ? 'border-red-500/70 bg-servify-navyDark/90' : 'border-white/10 bg-servify-navyDark/70'} flex flex-col justify-between">
                <div>
                    <div class="flex items-center justify-between text-xs mb-2"><div class="tracking-wider text-sm">${estrellas}</div><span class="font-mono text-slate-400">${r.solicitud_id ? 'SOL-' + r.solicitud_id : 'RES-' + r.id} · ${escapeHtml(r.categoria)}</span></div>
                    <p class="text-sm font-semibold text-white leading-snug">${escapeHtml(r.comentario)}</p>
                    <p class="text-xs text-slate-400 mt-1.5">${escapeHtml(r.cliente_nombre)} sobre ${escapeHtml(r.tecnico_nombre)}</p>
                </div>
                <div class="mt-2.5 flex flex-wrap items-center gap-2">${botonAuditar}${botonEliminarResena}</div>
            </div>`;
    }).join('');
}

function openAuditModal(solicitudId, cliente, tecnico, comentario) {
    auditingSolicitudId = solicitudId;
    document.getElementById('auditModalTitle').textContent = `Dar de baja SOL-${solicitudId}`;
    document.getElementById('auditModalDesc').textContent = `Cliente: ${cliente} · ${tecnico} — "${comentario}"`;
    document.getElementById('auditReasonInput').value = '';
    document.getElementById('auditModal').classList.remove('hidden');
}

async function confirmAuditService() {
    if (!auditingSolicitudId) return;
    const motivo = document.getElementById('auditReasonInput').value.trim() || 'Publicación dada de baja por administración.';
    try {
        const resp = await fetch(`${apiBaseUrl}/api/admin/solicitudes/${auditingSolicitudId}/cancelar`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
            body: JSON.stringify({ motivo })
        });
        const json = await resp.json();
        if (!resp.ok || !json.success) throw new Error(json.message || 'Error');
        document.getElementById('auditModal').classList.add('hidden');
        showToast(`Solicitud SOL-${auditingSolicitudId} dada de baja.`);
        await refreshAllData();
    } catch (err) {
        showToast(`Error: ${err.message}`);
    }
}

function updateDashboardUI() {
    if (!biPayload) return;
    const { kpis, tecnicos, solicitudes_por_categoria = [], resenas_recientes = [], solicitudes_canceladas = [] } = biPayload;

    const isCatFiltered = currentFilters.category !== 'ALL';
    const isPlanFiltered = currentFilters.plan !== 'ALL';
    const isTrimFiltered = currentFilters.trimestre !== 'ALL';
    const hasAnyFilter = isCatFiltered || isPlanFiltered || isTrimFiltered;
    document.getElementById('btnClearFilters').classList.toggle('hidden', !hasAnyFilter);

    const techsByCatAndPlan = tecnicos.filter(t => {
        const matchCat = !isCatFiltered || (t.categoria || '').toLowerCase() === currentFilters.category.toLowerCase();
        const matchPlan = !isPlanFiltered || (currentFilters.plan === 'VIP' && t.es_vip) || (currentFilters.plan === 'Estándar' && !t.es_vip);
        return matchCat && matchPlan;
    });

    const techsInCatOnly = tecnicos.filter(t => !isCatFiltered || (t.categoria || '').toLowerCase() === currentFilters.category.toLowerCase());
    const vipCount = techsByCatAndPlan.filter(t => t.es_vip).length;
    const totalTechScope = techsInCatOnly.length;

    const serieTrim = getSeriePorTrimestre(biPayload.serie_mensual || [], currentFilters.trimestre);
    const vipTrimSum = serieTrim.reduce((acc, m) => acc + Number(m.vip || 0), 0);
    const stdTrimSum = serieTrim.reduce((acc, m) => acc + Number(m.estandar || 0), 0);

    const revVipScope = isTrimFiltered
        ? vipTrimSum
        : (hasAnyFilter ? techsByCatAndPlan.filter(t => t.es_vip).reduce((acc, t) => acc + Number(t.monto || 0), 0) : Number(kpis.ingresos_vip));
    const revStdScope = isTrimFiltered
        ? stdTrimSum
        : (hasAnyFilter ? techsByCatAndPlan.filter(t => !t.es_vip).reduce((acc, t) => acc + Number(t.monto || 0), 0) : Number(kpis.ingresos_estandar));

    const displayRev = isTrimFiltered
        ? (revVipScope + revStdScope)
        : (hasAnyFilter ? (revVipScope + revStdScope) : Number(kpis.ingresos_totales));

    let solTotal = kpis.total_solicitudes, solPend = kpis.solicitudes_pendientes, solProc = kpis.solicitudes_en_proceso, solComp = kpis.solicitudes_completadas;
    if (isCatFiltered) {
        const catSol = solicitudes_por_categoria.find(s => (s.categoria || '').toLowerCase() === currentFilters.category.toLowerCase());
        solTotal = catSol?.total || 0; solPend = catSol?.pendientes || 0; solProc = catSol?.en_proceso || 0; solComp = catSol?.completadas || 0;
    }

    document.getElementById('kpiIngresos').textContent = `$${displayRev.toFixed(2)}`;
    document.getElementById('kpiIngresosSub').innerHTML = `VIP: <strong class="text-servify-navy">$${revVipScope.toFixed(2)}</strong> · Estándar: <strong class="text-servify-navy">$${revStdScope.toFixed(2)}</strong>`;
    document.getElementById('kpiTecnicosVip').textContent = vipCount;
    document.getElementById('kpiTotalTecnicos').textContent = `de ${totalTechScope} técnicos`;
    document.getElementById('kpiSolicitudes').textContent = solTotal;
    document.getElementById('kpiSolicitudesSub').innerHTML = `<strong class="text-amber-600">${solPend} pendientes</strong> · <strong class="text-blue-600">${solProc} activas</strong> · <strong class="text-emerald-600">${solComp} completadas</strong>`;
    document.getElementById('kpiUsuariosTotales').textContent = hasAnyFilter ? techsByCatAndPlan.length : kpis.total_usuarios;
    document.getElementById('kpiUsuariosSub').innerHTML = hasAnyFilter
        ? `Especialistas filtrados`
        : `<strong class="text-servify-navy">${kpis.total_tecnicos}</strong> técnicos · <strong class="text-servify-navy">${kpis.total_clientes}</strong> clientes`;

    const roiPct = (displayRev / BREAK_EVEN_TARGET) * 100;
    document.getElementById('kpiRoiPct').textContent = `${roiPct.toFixed(2)}%`;
    document.getElementById('kpiRoiAcumulado').textContent = `($${displayRev.toFixed(2)})`;
    document.getElementById('kpiRoiBar').style.width = `${Math.min(100, Math.max(6, roiPct))}%`;

    const pendingRatio = solTotal > 0 ? Math.round((solPend / solTotal) * 100) : 0;
    document.getElementById('alertTagPendientes').textContent = `${pendingRatio}% SIN ASIGNAR`;
    document.getElementById('alertDescPendientes').innerHTML = `Hay <strong class="text-servify-navy">${solPend} pendientes de ${solTotal}</strong>.`;

    const vipShare = totalTechScope > 0 ? Math.round((vipCount / totalTechScope) * 100) : 0;
    document.getElementById('alertTagVip').textContent = `${vipShare}% VIP`;
    document.getElementById('alertDescVip').innerHTML = `<strong class="text-servify-navy">${vipCount} de ${totalTechScope}</strong> técnicos tienen plan VIP.`;

    document.getElementById('alertTagCalidad').textContent = `${Number(kpis.promedio_rating).toFixed(1)} ★`;
    document.getElementById('alertDescCalidad').innerHTML = `Calificación promedio de <strong class="text-servify-navy">${Number(kpis.promedio_rating).toFixed(1)} ★</strong>.`;

    renderChartsFiltered(biPayload, techsByCatAndPlan, revVipScope, revStdScope);
    renderCancelledRequests(solicitudes_canceladas);
    renderReviews(resenas_recientes);

    const filteredTable = techsByCatAndPlan.filter(t =>
        t.nombre.toLowerCase().includes(currentFilters.search.toLowerCase()) ||
        t.categoria.toLowerCase().includes(currentFilters.search.toLowerCase())
    );

    const tbody = document.getElementById('techniciansTableBody');
    if (!filteredTable.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-xs text-servify-muted">No hay técnicos con ese filtro.</td></tr>`;
        return;
    }

    tbody.innerHTML = filteredTable.map(tech => {
        const planBadge = tech.es_vip
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900">★ ${escapeHtml(tech.plan)}</span>`
            : `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">Estándar</span>`;
        const statusBadge = tech.estado === 'En proceso'
            ? `<span class="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">En servicio</span>`
            : `<span class="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">Disponible</span>`;

        return `
            <tr class="hover:bg-slate-50/90 transition">
                <td class="py-3.5 px-5 font-bold text-servify-navy">${escapeHtml(tech.nombre)}</td>
                <td class="py-3.5 px-4 text-xs text-servify-muted">${escapeHtml(tech.categoria)}</td>
                <td class="py-3.5 px-4">${planBadge}</td>
                <td class="py-3.5 px-4 text-right font-mono font-bold text-xs">$${Number(tech.monto).toFixed(2)}</td>
                <td class="py-3.5 px-4 text-center font-bold text-xs">${tech.solicitudes}</td>
                <td class="py-3.5 px-4 text-center text-xs font-bold text-amber-600">${Number(tech.rating).toFixed(1)} ★</td>
                <td class="py-3.5 px-5 text-right">${statusBadge}</td>
            </tr>`;
    }).join('');
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnLoginBI').addEventListener('click', handleAdminLogin);
    document.getElementById('btnLogoutBI').addEventListener('click', () => { localStorage.removeItem('servify_bi_token'); authToken = ''; openAuthModal(); });
    document.getElementById('btnRefreshData').addEventListener('click', async () => { await refreshAllData(); showToast('Datos sincronizados.'); });
    document.querySelectorAll('.nav-module-btn').forEach(btn => btn.addEventListener('click', () => switchModule(btn.dataset.nav)));

    document.getElementById('filterCategory').addEventListener('change', e => {
        currentFilters.category = e.target.value;
        pageState.solicitudes = 1;
        updateDashboardUI();
        if (activeModule === 'solicitudes') fetchAdminSolicitudes();
    });

    document.getElementById('filterTrimestre')?.addEventListener('change', e => {
        currentFilters.trimestre = e.target.value;
        pageState.solicitudes = 1;
        pageState.reportes = 1;
        updateDashboardUI();
        if (activeModule === 'solicitudes') renderAdminSolicitudesTable();
        if (activeModule === 'reportes') renderAdminReportes();
    });

    document.getElementById('searchTechnician').addEventListener('input', e => { currentFilters.search = e.target.value; updateDashboardUI(); });
    document.querySelectorAll('.plan-btn').forEach(btn => btn.addEventListener('click', () => {
        document.querySelectorAll('.plan-btn').forEach(b => b.classList.remove('bg-servify-teal', 'text-servify-navy', 'font-bold'));
        btn.classList.add('bg-servify-teal', 'text-servify-navy', 'font-bold');
        currentFilters.plan = btn.dataset.plan;
        updateDashboardUI();
    }));

    document.getElementById('btnClearFilters').addEventListener('click', () => {
        currentFilters = { category: 'ALL', plan: 'ALL', trimestre: 'ALL', search: '' };
        document.getElementById('filterCategory').value = 'ALL';
        if (document.getElementById('filterTrimestre')) document.getElementById('filterTrimestre').value = 'ALL';
        document.getElementById('searchTechnician').value = '';
        pageState.solicitudes = 1;
        pageState.reportes = 1;
        updateDashboardUI();
        if (activeModule === 'solicitudes') renderAdminSolicitudesTable();
        if (activeModule === 'reportes') renderAdminReportes();
    });

    document.getElementById('btnToggleAllCancelled').addEventListener('click', () => {
        showAllCancelledBI = !showAllCancelledBI;
        if (biPayload) renderCancelledRequests(biPayload.solicitudes_canceladas || []);
    });
    document.getElementById('btnToggleAdminCancelledAll').addEventListener('click', () => {
        showAllCancelledAdmin = !showAllCancelledAdmin;
        pageState.solicitudes = 1;
        renderAdminSolicitudesTable();
    });

    document.getElementById('filterUserRol').addEventListener('change', () => { pageState.usuarios = 1; fetchAdminUsers(); });
    document.getElementById('filterUserEstado')?.addEventListener('change', () => { pageState.usuarios = 1; renderAdminUsersTable(); });
    document.getElementById('searchAdminUser').addEventListener('input', () => { pageState.usuarios = 1; fetchAdminUsers(); });

    document.getElementById('filterSolEstado').addEventListener('change', () => { showAllCancelledAdmin = false; pageState.solicitudes = 1; renderAdminSolicitudesTable(); });
    document.getElementById('searchAdminSol').addEventListener('input', () => { pageState.solicitudes = 1; renderAdminSolicitudesTable(); });

    document.getElementById('filterReporteEstado')?.addEventListener('change', () => { pageState.reportes = 1; renderAdminReportes(); });
    document.getElementById('filterReporteRol')?.addEventListener('change', () => { pageState.reportes = 1; renderAdminReportes(); });

    document.getElementById('btnCloseAudit').addEventListener('click', () => document.getElementById('auditModal').classList.add('hidden'));
    document.getElementById('btnCancelAudit').addEventListener('click', () => document.getElementById('auditModal').classList.add('hidden'));
    document.getElementById('btnConfirmAudit').addEventListener('click', confirmAuditService);

    document.getElementById('btnCloseBan').addEventListener('click', () => document.getElementById('banModal').classList.add('hidden'));
    document.getElementById('btnCancelBan').addEventListener('click', () => document.getElementById('banModal').classList.add('hidden'));
    document.getElementById('btnConfirmBan').addEventListener('click', confirmBanUser);

    document.getElementById('btnCloseReportReply').addEventListener('click', () => document.getElementById('reportReplyModal').classList.add('hidden'));
    document.getElementById('btnCancelReportReply').addEventListener('click', () => document.getElementById('reportReplyModal').classList.add('hidden'));
    document.getElementById('btnSendReportReply').addEventListener('click', sendReportReply);

    document.getElementById('btnExportCSV').addEventListener('click', () => {
        if (!biPayload?.tecnicos) return;
        const headers = ['ID', 'Tecnico', 'Categoria', 'Plan', 'Tarifa_USD', 'Trabajos', 'Calificacion', 'Estado'];
        const rows = biPayload.tecnicos.map(t => [t.id, `"${t.nombre}"`, `"${t.categoria}"`, t.plan, Number(t.monto).toFixed(2), t.solicitudes, t.rating, t.estado]);
        const link = document.createElement('a');
        link.setAttribute('href', encodeURI('data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n')));
        link.setAttribute('download', 'Servify_BI_Reporte_Real.csv');
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
    });

    refreshAllData();
});