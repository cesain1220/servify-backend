const db = require('../db');

const fallo = (status, mensaje) => Object.assign(new Error(mensaje), { status });

const responderError = (res, error, texto) => {
    if (error.status) return res.status(error.status).json({ mensaje: error.message });
    console.error(texto, error);
    return res.status(500).json({ mensaje: texto });
};

// Verifica que el usuario pertenezca a la conversación
const obtenerConversacionDe = async (conversacionId, usuarioId) => {
    const [rows] = await db.query(
        `SELECT id, cliente_id, tecnico_id, solicitud_id, activa,
                oculta_cliente, oculta_tecnico, vaciado_cliente, vaciado_tecnico
         FROM conversaciones
         WHERE id = ? AND (cliente_id = ? OR tecnico_id = ?)`,
        [conversacionId, usuarioId, usuarioId]
    );
    return rows[0] || null;
};

// Lista mis conversaciones: sin las que eliminé y respetando lo que vacié
const listarConversaciones = async (req, res) => {
    try {
        const yo = req.usuario.id;
        const vac = 'IF(c.cliente_id = ?, c.vaciado_cliente, c.vaciado_tecnico)';
        const [rows] = await db.query(
            `SELECT c.id, c.solicitud_id, c.activa,
                    s.titulo AS solicitud_titulo,
                    IF(c.cliente_id = ?, c.tecnico_id, c.cliente_id) AS otro_id,
                    u.nombre AS otro_nombre,
                    u.foto_url AS otro_foto,
                    (SELECT m.contenido FROM mensajes m
                      WHERE m.conversacion_id = c.id AND m.id > ${vac}
                      ORDER BY m.enviado_en DESC, m.id DESC LIMIT 1) AS ultimo_mensaje,
                    (SELECT m.enviado_en FROM mensajes m
                      WHERE m.conversacion_id = c.id AND m.id > ${vac}
                      ORDER BY m.enviado_en DESC, m.id DESC LIMIT 1) AS ultimo_mensaje_en,
                    (SELECT COUNT(*) FROM mensajes m
                      WHERE m.conversacion_id = c.id AND m.emisor_id <> ? AND m.leido = 0 AND m.id > ${vac}) AS no_leidos
             FROM conversaciones c
             JOIN solicitudes s ON s.id = c.solicitud_id
             JOIN usuarios u ON u.id = IF(c.cliente_id = ?, c.tecnico_id, c.cliente_id)
             WHERE (c.cliente_id = ? OR c.tecnico_id = ?)
               AND IF(c.cliente_id = ?, c.oculta_cliente, c.oculta_tecnico) = 0
             ORDER BY COALESCE(ultimo_mensaje_en, c.creado_en) DESC`,
            [yo, yo, yo, yo, yo, yo, yo, yo, yo]
        );
        return res.json(rows);
    } catch (error) {
        return responderError(res, error, 'Error interno al listar conversaciones');
    }
};

// Historial: solo lo posterior a lo que vacié
// Historial: solo lo posterior a lo que vacié
const obtenerMensajes = async (req, res) => {
    try {
        const { id } = req.params;
        const conv = await obtenerConversacionDe(id, req.usuario.id);
        if (!conv) return res.status(404).json({ mensaje: 'Conversación no encontrada' });

        const soyCliente = conv.cliente_id === req.usuario.id;
        const vaciado = soyCliente ? conv.vaciado_cliente : conv.vaciado_tecnico;
        const desde = Math.max(parseInt(req.query.despues_de) || 0, vaciado);

        const [mensajes] = await db.query(
            `SELECT id, conversacion_id, emisor_id, contenido, tipo, monto, estado_oferta, leido, enviado_en
             FROM mensajes
             WHERE conversacion_id = ? AND id > ?
             ORDER BY id ASC
             LIMIT 200`,
            [id, desde]
        );

        const [[sol]] = await db.query(
            'SELECT estado, monto_final FROM solicitudes WHERE id = ?',
            [conv.solicitud_id]
        );
        const [[ofertaAceptada]] = await db.query(
            `SELECT id FROM mensajes
             WHERE conversacion_id = ? AND tipo = 'oferta' AND estado_oferta = 'aceptada'
             LIMIT 1`,
            [id]
        );

        const tieneMontoFinal = sol && sol.monto_final != null && Number(sol.monto_final) > 0;
        const acuerdoCerrado = Boolean(tieneMontoFinal || ofertaAceptada);

        return res.json({ activa: conv.activa === 1, acuerdoCerrado, mensajes });
    } catch (error) {
        return responderError(res, error, 'Error interno al obtener mensajes');
    }
};

// Marca como leídos los mensajes del otro
const marcarLeidos = async (req, res) => {
    try {
        const { id } = req.params;
        const conv = await obtenerConversacionDe(id, req.usuario.id);
        if (!conv) return res.status(404).json({ mensaje: 'Conversación no encontrada' });

        await db.query(
            'UPDATE mensajes SET leido = 1 WHERE conversacion_id = ? AND emisor_id <> ? AND leido = 0',
            [id, req.usuario.id]
        );
        return res.json({ mensaje: 'Mensajes marcados como leídos' });
    } catch (error) {
        return responderError(res, error, 'Error interno al marcar leídos');
    }
};

// VACIAR: oculta los mensajes actuales solo para quien lo pide
const vaciarChat = async (req, res) => {
    try {
        const { id } = req.params;
        const conv = await obtenerConversacionDe(id, req.usuario.id);
        if (!conv) throw fallo(404, 'Conversación no encontrada');

        const columna = conv.cliente_id === req.usuario.id ? 'vaciado_cliente' : 'vaciado_tecnico';
        await db.query(
            `UPDATE conversaciones
             SET ${columna} = (SELECT COALESCE(MAX(id), 0) FROM mensajes WHERE conversacion_id = ?)
             WHERE id = ?`,
            [id, id]
        );
        return res.json({ mensaje: 'Chat vaciado' });
    } catch (error) {
        return responderError(res, error, 'Error interno al vaciar el chat');
    }
};

// ELIMINAR: solo chats deshabilitados. Se quita de MI lista; si los dos lo quitan, se borra.
const eliminarConversacion = async (req, res) => {
    try {
        const { id } = req.params;
        const conv = await obtenerConversacionDe(id, req.usuario.id);
        if (!conv) throw fallo(404, 'Conversación no encontrada');
        if (conv.activa === 1) throw fallo(409, 'Cancela el acuerdo antes de eliminar el chat');

        const soyCliente = conv.cliente_id === req.usuario.id;
        await db.query(
            `UPDATE conversaciones SET ${soyCliente ? 'oculta_cliente' : 'oculta_tecnico'} = 1 WHERE id = ?`,
            [id]
        );

        const [[c]] = await db.query(
            'SELECT oculta_cliente, oculta_tecnico FROM conversaciones WHERE id = ?',
            [id]
        );
        if (c.oculta_cliente === 1 && c.oculta_tecnico === 1) {
            await db.query('DELETE FROM conversaciones WHERE id = ?', [id]);
        }

        return res.json({ mensaje: 'Chat eliminado' });
    } catch (error) {
        return responderError(res, error, 'Error interno al eliminar el chat');
    }
};

// CANCELAR ACUERDO: lo pueden hacer cliente o técnico. Deshabilita el chat sin borrar mensajes.
const cancelarAcuerdoDe = async ({ postulacionId, usuarioId, io }) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [[post]] = await conn.query(
            'SELECT id, solicitud_id, tecnico_id, estado FROM postulaciones WHERE id = ? FOR UPDATE',
            [postulacionId]
        );
        if (!post) throw fallo(404, 'Postulación no encontrada');

        const [[sol]] = await conn.query(
            'SELECT id, cliente_id FROM solicitudes WHERE id = ? FOR UPDATE',
            [post.solicitud_id]
        );
        const esCliente = sol.cliente_id === usuarioId;
        const esTecnico = post.tecnico_id === usuarioId;
        if (!esCliente && !esTecnico) throw fallo(403, 'No participas en este acuerdo');
        if (post.estado !== 'aceptada') throw fallo(409, 'No hay un acuerdo activo');

        await conn.query("UPDATE postulaciones SET estado = 'rechazada', monto_final = NULL WHERE id = ?", [post.id]);

        const [[dir]] = await conn.query(
            'SELECT id FROM contrataciones_directas WHERE solicitud_id = ?',
            [sol.id]
        );
        await conn.query(
            'UPDATE solicitudes SET estado = ?, monto_final = NULL WHERE id = ?',
            [dir ? 'cancelado' : 'pendiente', sol.id]
        );

        const [[conv]] = await conn.query(
            'SELECT id FROM conversaciones WHERE solicitud_id = ? AND tecnico_id = ?',
            [sol.id, post.tecnico_id]
        );

        let mensajeSistema = null;
        if (conv) {
            await conn.query('UPDATE conversaciones SET activa = 0, cancelada_por = ? WHERE id = ?', [usuarioId, conv.id]);
            const [r] = await conn.query(
                `INSERT INTO mensajes (conversacion_id, emisor_id, contenido, tipo)
                 VALUES (?, ?, 'Acuerdo cancelado. Este chat quedó deshabilitado.', 'sistema')`,
                [conv.id, usuarioId]
            );
            const [[m]] = await conn.query(
                `SELECT id, conversacion_id, emisor_id, contenido, tipo, monto, estado_oferta, leido, enviado_en
                 FROM mensajes WHERE id = ?`,
                [r.insertId]
            );
            mensajeSistema = m;
        }

        await conn.commit();

        if (io && conv) {
            const otroId = esCliente ? post.tecnico_id : sol.cliente_id;
            io.to(`conv:${conv.id}`).emit('mensaje_nuevo', mensajeSistema);
            io.to(`user:${otroId}`).emit('conversacion_cancelada', { conversacionId: conv.id });
        }

        return { conversacionId: conv?.id ?? null };
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
};

// Ruta desde el chat: por id de conversación
const cancelarAcuerdoDesdeChat = async (req, res) => {
    try {
        const conv = await obtenerConversacionDe(req.params.id, req.usuario.id);
        if (!conv) throw fallo(404, 'Conversación no encontrada');
        if (conv.activa !== 1) throw fallo(409, 'El chat ya está deshabilitado');

        const [[post]] = await db.query(
            `SELECT id FROM postulaciones WHERE solicitud_id = ? AND tecnico_id = ? AND estado = 'aceptada'`,
            [conv.solicitud_id, conv.tecnico_id]
        );
        if (!post) throw fallo(409, 'No hay un acuerdo activo');

        await cancelarAcuerdoDe({
            postulacionId: post.id,
            usuarioId: req.usuario.id,
            io: req.app.get('io')
        });

        return res.json({ mensaje: 'Acuerdo cancelado' });
    } catch (error) {
        return responderError(res, error, 'Error interno al cancelar el acuerdo');
    }
};

const listarLlamadas = async (req, res) => {
    try {
        const yo = req.usuario.id;
        const [rows] = await db.query(
            `SELECT l.id, l.conversacion_id, l.emisor_id, l.es_video, l.estado,
                    l.iniciada_en, l.duracion_seg,
                    u.nombre AS otro_nombre
             FROM llamadas l
             JOIN conversaciones c ON c.id = l.conversacion_id
             JOIN usuarios u ON u.id = IF(c.cliente_id = ?, c.tecnico_id, c.cliente_id)
             WHERE (c.cliente_id = ? OR c.tecnico_id = ?) AND l.estado <> 'sonando'
             ORDER BY l.iniciada_en DESC
             LIMIT 100`,
            [yo, yo, yo]
        );
        return res.json(rows);
    } catch (error) {
        return responderError(res, error, 'Error interno al listar llamadas');
    }
};

module.exports = {
    obtenerConversacionDe,
    listarLlamadas,
    listarConversaciones,
    obtenerMensajes,
    marcarLeidos,
    vaciarChat,
    eliminarConversacion,
    cancelarAcuerdoDe,
    cancelarAcuerdoDesdeChat
};