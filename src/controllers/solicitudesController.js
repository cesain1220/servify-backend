const db = require('../db');
const crypto = require('crypto');

const SQL_DISTANCIA = `(6371 * ACOS(LEAST(1, COS(RADIANS(?)) * COS(RADIANS(s.latitud)) *
    COS(RADIANS(s.longitud) - RADIANS(?)) + SIN(RADIANS(?)) * SIN(RADIANS(s.latitud)))))`;

const crearSolicitud = async (req, res) => {
    try {
        const cliente_id = req.usuario.id;
        const { categoria_id, titulo, descripcion, presupuesto, latitud, longitud, direccion_texto } = req.body;

        if (!titulo || !descripcion || !categoria_id) {
            return res.status(400).json({ mensaje: 'Faltan datos obligatorios' });
        }
        if (latitud == null || longitud == null) {
            return res.status(400).json({ mensaje: 'Falta la ubicación' });
        }

        const [resultado] = await db.query(
            `INSERT INTO solicitudes
            (cliente_id, categoria_id, titulo, descripcion, presupuesto_estimado, latitud, longitud, direccion_texto, estado)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`,
            [
                cliente_id,
                categoria_id,
                titulo,
                descripcion,
                presupuesto || null,
                latitud,
                longitud,
                direccion_texto || null
            ]
        );

        console.log('[crearSolicitud v2] insertId:', resultado.insertId);

        return res.status(200).json({ mensaje: 'Solicitud creada con éxito', id: resultado.insertId });
    } catch (error) {
        console.error('Error al crear solicitud:', error);
        return res.status(500).json({
            mensaje: 'Error interno al crear solicitud',
            detalle: error.sqlMessage || error.message
        });
    }
};

const obtenerSolicitudes = async (req, res) => {
    try {
        let lat = parseFloat(req.query.lat);
        let lng = parseFloat(req.query.lng);

        if (isNaN(lat) || isNaN(lng)) {
            const [[tecnico]] = await db.query(
                'SELECT latitud, longitud FROM usuarios WHERE id = ?',
                [req.usuario.id]
            );
            lat = parseFloat(tecnico?.latitud);
            lng = parseFloat(tecnico?.longitud);
        }

        const tieneUbicacion = !isNaN(lat) && !isNaN(lng);
        const params = tieneUbicacion
            ? [lat, lng, lat, req.usuario.id, req.usuario.id]
            : [req.usuario.id, req.usuario.id];

        const [rows] = await db.query(
            `SELECT s.id, s.cliente_id, u.nombre AS cliente_nombre,
                    c.nombre AS categoria_nombre, s.titulo, s.descripcion,
                    u.foto_url AS cliente_foto,
                    s.presupuesto_estimado, s.creado_en,
                    s.latitud, s.longitud,
                    ${tieneUbicacion ? SQL_DISTANCIA : 'NULL'} AS distancia_km
             FROM solicitudes s
             JOIN usuarios u ON u.id = s.cliente_id
             JOIN categorias c ON c.id = s.categoria_id
             WHERE s.estado = 'pendiente'
               AND NOT EXISTS (
                   SELECT 1 FROM postulaciones p
                   WHERE p.solicitud_id = s.id AND p.tecnico_id = ?
               )
               AND NOT EXISTS (
                   SELECT 1 FROM contrataciones_directas cd
                   WHERE cd.solicitud_id = s.id
               )
               AND NOT EXISTS (
                   SELECT 1 FROM solicitudes_ignoradas si
                   WHERE si.solicitud_id = s.id AND si.tecnico_id = ?
               )
             ORDER BY ${tieneUbicacion ? 'distancia_km ASC' : 's.id DESC'}`,
            params
        );

        return res.json(rows);
    } catch (error) {
        console.error('Error al listar solicitudes:', error);
        return res.status(500).json({
            mensaje: 'Error interno al listar solicitudes',
            detalle: error.sqlMessage || error.message
        });
    }
};

const obtenerMisSolicitudes = async (req, res) => {
    try {
        const cliente_id = req.usuario.id;

        const [rows] = await db.query(
            `SELECT
                s.id,
                s.titulo,
                s.descripcion,
                s.presupuesto_estimado,
                s.monto_final,
                s.estado,
                s.creado_en,
                COALESCE(s.tecnico_id, cd.tecnico_id) AS tecnico_id,
                s.estado_pago,
                s.metodo_pago,
                s.codigo_qr_token,
                c.nombre AS categoria_nombre,
                (SELECT COUNT(*) FROM postulaciones p
                  WHERE p.solicitud_id = s.id AND p.estado IN ('pendiente','aceptada')) AS total_propuestas,
                NULL AS motivo_rechazo,
                ut.nombre AS tecnico_nombre,
                CASE WHEN cd.id IS NOT NULL THEN 1 ELSE 0 END AS es_directa,
                conv.id AS conversacion_id,
                CASE
                    WHEN EXISTS (
                        SELECT 1 FROM resenas r
                        WHERE r.autor_id = s.cliente_id AND r.solicitud_id = s.id
                    ) THEN 1
                    ELSE 0
                END AS tiene_resena,
                CASE
                    WHEN s.monto_final IS NOT NULL AND s.monto_final > 0 THEN 1
                    WHEN EXISTS (
                        SELECT 1 FROM mensajes m
                        WHERE m.conversacion_id = conv.id
                          AND m.tipo = 'oferta'
                          AND m.estado_oferta = 'aceptada'
                    ) THEN 1
                    ELSE 0
                END AS acuerdo_cerrado
             FROM solicitudes s
             JOIN categorias c ON c.id = s.categoria_id
             LEFT JOIN contrataciones_directas cd ON cd.solicitud_id = s.id
             LEFT JOIN usuarios ut ON ut.id = COALESCE(s.tecnico_id, cd.tecnico_id)
             LEFT JOIN conversaciones conv ON conv.solicitud_id = s.id
             WHERE s.cliente_id = ?

             UNION ALL

             SELECT
                cd.id,
                CONCAT('Contratación Directa: ', c.nombre) AS titulo,
                cd.descripcion,
                cd.monto_acordado AS presupuesto_estimado,
                NULL AS monto_final,
                cd.estado,
                cd.creado_en,
                cd.tecnico_id,
                NULL AS estado_pago,
                NULL AS metodo_pago,
                NULL AS codigo_qr_token,
                c.nombre AS categoria_nombre,
                0 AS total_propuestas,
                cd.motivo_rechazo,
                ut.nombre AS tecnico_nombre,
                1 AS es_directa,
                NULL AS conversacion_id,
                0 AS tiene_resena,
                0 AS acuerdo_cerrado
             FROM contrataciones_directas cd
             JOIN categorias c ON c.id = cd.categoria_id
             JOIN usuarios ut ON ut.id = cd.tecnico_id
             WHERE cd.cliente_id = ?
               AND cd.estado = 'pendiente'
               AND cd.solicitud_id IS NULL

             ORDER BY creado_en DESC`,
            [cliente_id, cliente_id]
        );

        return res.json(rows);
    } catch (error) {
        console.error('Error al listar mis solicitudes:', error);
        return res.status(500).json({
            mensaje: 'Error interno al listar tus solicitudes',
            detalle: error.sqlMessage || error.message
        });
    }
};

const obtenerSolicitudPorId = async (req, res) => {
    try {
        const { id } = req.params;

        const [[yo]] = await db.query(
            'SELECT latitud, longitud FROM usuarios WHERE id = ?',
            [req.usuario.id]
        );
        const lat = parseFloat(yo?.latitud);
        const lng = parseFloat(yo?.longitud);
        const tieneUbicacion = !isNaN(lat) && !isNaN(lng);
        const params = tieneUbicacion ? [lat, lng, lat, id] : [id];

        const [rows] = await db.query(
            `SELECT s.id, s.cliente_id, u.nombre AS cliente_nombre,
                    u.creado_en AS cliente_creado_en,
                    u.foto_url AS cliente_foto,
                    (SELECT COALESCE(AVG(calificacion), 0) FROM resenas WHERE destinatario_id = u.id) AS cliente_calificacion,
                    (SELECT COUNT(*) FROM resenas WHERE destinatario_id = u.id) AS cliente_total_resenas,
                    c.nombre AS categoria_nombre, s.titulo, s.descripcion,
                    s.presupuesto_estimado,
                    COALESCE(
                        NULLIF(s.monto_final, 0),
                        (SELECT NULLIF(p.monto_final, 0) FROM postulaciones p WHERE p.solicitud_id = s.id AND p.estado = 'aceptada' LIMIT 1),
                        (SELECT NULLIF(p.monto_propuesto, 0) FROM postulaciones p WHERE p.solicitud_id = s.id AND p.estado = 'aceptada' LIMIT 1),
                        s.presupuesto_estimado
                    ) AS monto_final,
                    COALESCE(
                        s.tecnico_id,
                        (SELECT p.tecnico_id FROM postulaciones p WHERE p.solicitud_id = s.id AND p.estado = 'aceptada' LIMIT 1)
                    ) AS tecnico_id,
                    s.estado_pago,
                    s.metodo_pago,
                    s.codigo_qr_token,
                    s.direccion_texto, s.estado, s.creado_en,
                    s.latitud, s.longitud,
                    ${tieneUbicacion ? SQL_DISTANCIA : 'NULL'} AS distancia_km
             FROM solicitudes s
             JOIN usuarios u ON u.id = s.cliente_id
             JOIN categorias c ON c.id = s.categoria_id
             WHERE s.id = ?`,
            params
        );

        if (rows.length === 0) {
            return res.status(404).json({ mensaje: 'Solicitud no encontrada' });
        }

        const [fotos] = await db.query(
            'SELECT foto_url FROM fotos_solicitud WHERE solicitud_id = ?',
            [id]
        );
        const [post] = await db.query(
            'SELECT id FROM postulaciones WHERE solicitud_id = ? AND tecnico_id = ?',
            [id, req.usuario.id]
        );

        return res.json({
            ...rows[0],
            fotos: fotos.map(f => f.foto_url),
            ya_postulado: post.length > 0
        });
    } catch (error) {
        console.error('Error al obtener solicitud:', error);
        return res.status(500).json({
            mensaje: 'Error interno al obtener solicitud',
            detalle: error.sqlMessage || error.message
        });
    }
};

// ==========================================
// CANCELACIÓN DE SOLICITUD POR EL CLIENTE (CON REPORTE AL ADMIN)
// ==========================================

const cancelarSolicitudCliente = async (req, res) => {
    try {
        const { id } = req.params;
        const cliente_id = req.usuario.id;
        const razon = (req.body?.motivo && req.body.motivo.trim())
            ? req.body.motivo.trim()
            : 'Cancelada por el cliente';

        const [[solicitud]] = await db.query(
            'SELECT id, titulo, descripcion, estado, cliente_id FROM solicitudes WHERE id = ? AND cliente_id = ?',
            [id, cliente_id]
        );

        if (!solicitud) {
            return res.status(404).json({ ok: false, mensaje: 'Solicitud no encontrada o no pertenece a tu cuenta' });
        }

        const estadoActual = String(solicitud.estado || '').toLowerCase();
        if (!['pendiente', 'directa'].includes(estadoActual)) {
            return res.status(409).json({
                ok: false,
                mensaje: 'Solo puedes cancelar solicitudes que aún están pendientes'
            });
        }

        const nuevaDescripcion = `${solicitud.descripcion || ''}\n\n[Cancelada por el cliente — Motivo: ${razon}]`.trim();

        await db.query(
            "UPDATE solicitudes SET estado = 'cancelado', descripcion = ? WHERE id = ?",
            [nuevaDescripcion, id]
        );

        try {
            const [[cliente]] = await db.query('SELECT nombre FROM usuarios WHERE id = ?', [cliente_id]);
            const [admins] = await db.query("SELECT id FROM usuarios WHERE LOWER(rol) = 'admin'");
            const nombreCliente = cliente?.nombre || `Cliente #${cliente_id}`;

            for (const adm of admins) {
                await db.query(
                    `INSERT INTO notificaciones (usuario_id, titulo, mensaje, leida, creado_en)
                     VALUES (?, ?, ?, 0, NOW())`,
                    [
                        adm.id,
                        'Solicitud cancelada por cliente',
                        `${nombreCliente} dio de baja la solicitud #${solicitud.id} ("${solicitud.titulo}"). Motivo: ${razon}`
                    ]
                );
            }
        } catch (notifErr) {
            console.log('Aviso notificación admin cancelación:', notifErr.message);
        }

        return res.json({
            ok: true,
            mensaje: 'Solicitud cancelada y reportada al administrador'
        });
    } catch (error) {
        console.error('Error al cancelar solicitud del cliente:', error);
        return res.status(500).json({
            ok: false,
            mensaje: 'Error interno al cancelar la solicitud',
            detalle: error.sqlMessage || error.message
        });
    }
};

// ==========================================
// MÉTODOS: CONTRATACIÓN DIRECTA
// ==========================================

const crearContratacionDirecta = async (req, res) => {
    try {
        const cliente_id = req.usuario.id;
        const { tecnico_id, categoria_id, descripcion, monto_acordado } = req.body;

        if (!tecnico_id || !categoria_id || !descripcion) {
            return res.status(400).json({ mensaje: 'Faltan campos obligatorios (tecnico_id, categoria_id, descripcion)' });
        }

        const montoNum = Number(monto_acordado);
        const montoValido = !isNaN(montoNum) && montoNum > 0 ? montoNum : null;

        const [resultado] = await db.query(
            `INSERT INTO contrataciones_directas
            (cliente_id, tecnico_id, categoria_id, descripcion, monto_acordado, estado)
            VALUES (?, ?, ?, ?, ?, 'pendiente')`,
            [cliente_id, tecnico_id, categoria_id, descripcion, montoValido]
        );

        return res.status(201).json({
            ok: true,
            mensaje: 'Contratación directa enviada con éxito',
            id: resultado.insertId
        });
    } catch (error) {
        console.error('Error al crear contratación directa:', error);
        return res.status(500).json({
            mensaje: 'Error interno al crear contratación directa',
            detalle: error.sqlMessage || error.message
        });
    }
};

const obtenerContratacionesTecnico = async (req, res) => {
    try {
        const tecnico_id = req.usuario.id;

        const [rows] = await db.query(
            `SELECT
                cd.id,
                cd.cliente_id,
                cd.tecnico_id,
                cd.categoria_id,
                cd.solicitud_id,
                conv.id AS conversacion_id,
                cd.descripcion,
                cd.monto_acordado,
                cd.estado,
                cd.motivo_rechazo,
                cd.creado_en,
                u.nombre AS cliente_nombre,
                u.foto_url AS cliente_foto,
                u.telefono AS cliente_telefono,
                c.nombre AS categoria_nombre
             FROM contrataciones_directas cd
             JOIN usuarios u ON cd.cliente_id = u.id
             JOIN categorias c ON cd.categoria_id = c.id
             LEFT JOIN solicitudes s ON s.id = cd.solicitud_id
             LEFT JOIN conversaciones conv
               ON conv.solicitud_id = cd.solicitud_id
              AND conv.tecnico_id = cd.tecnico_id
             WHERE cd.tecnico_id = ?
               AND LOWER(COALESCE(cd.estado, '')) NOT IN (
                   'rechazado', 'rechazada', 'cancelado', 'cancelada', 'completado', 'completada', 'finalizado', 'finalizada'
               )
               AND LOWER(COALESCE(s.estado, '')) NOT IN (
                   'cancelado', 'cancelada', 'completado', 'completada', 'finalizado', 'finalizada'
               )
               AND COALESCE(conv.activa, 1) = 1
               AND conv.cancelada_por IS NULL
               AND NOT EXISTS (
                   SELECT 1 FROM postulaciones p
                   WHERE p.solicitud_id = cd.solicitud_id
                     AND p.tecnico_id = cd.tecnico_id
                     AND LOWER(COALESCE(p.estado, '')) IN ('rechazada', 'rechazado', 'cancelada', 'cancelado')
               )
             ORDER BY cd.creado_en DESC`,
            [tecnico_id]
        );

        return res.json(rows);
    } catch (error) {
        console.error('Error al obtener contrataciones directas:', error);
        return res.status(500).json({
            mensaje: 'Error interno al obtener contrataciones directas',
            detalle: error.sqlMessage || error.message
        });
    }
};

const responderContratacion = async (req, res) => {
    const conn = await db.getConnection();
    try {
        const { id } = req.params;
        const { estado } = req.body;
        const motivo = (req.body.motivo || '').trim();

        if (!['aceptado', 'rechazado'].includes(estado)) {
            return res.status(400).json({ mensaje: 'Estado no válido (debe ser aceptado o rechazado)' });
        }
        if (estado === 'rechazado' && !motivo) {
            return res.status(400).json({ mensaje: 'Debes indicar el motivo del rechazo' });
        }

        await conn.beginTransaction();

        const [[cd]] = await conn.query(
            'SELECT * FROM contrataciones_directas WHERE id = ? FOR UPDATE',
            [id]
        );
        if (!cd) {
            await conn.rollback();
            return res.status(404).json({ mensaje: 'Contratación directa no encontrada' });
        }
        if (cd.tecnico_id !== req.usuario.id) {
            await conn.rollback();
            return res.status(403).json({ mensaje: 'Esta contratación no es para ti' });
        }
        if (cd.estado !== 'pendiente') {
            await conn.rollback();
            return res.status(409).json({ mensaje: 'Esta contratación ya fue respondida' });
        }

        if (estado === 'rechazado') {
            await conn.query(
                "UPDATE contrataciones_directas SET estado = 'rechazado', motivo_rechazo = ? WHERE id = ?",
                [motivo, id]
            );
            await conn.commit();
            return res.json({ ok: true, mensaje: 'Contratación rechazada' });
        }

        const [[cli]] = await conn.query(
            'SELECT latitud, longitud, direccion_texto FROM usuarios WHERE id = ?',
            [cd.cliente_id]
        );
        const [[cat]] = await conn.query(
            'SELECT nombre FROM categorias WHERE id = ?',
            [cd.categoria_id]
        );

        const montoCliente = Number(cd.monto_acordado) > 0 ? Number(cd.monto_acordado) : null;
        const montoTecnicoRaw = Number(req.body.monto_propuesto);
        const montoTecnico = !isNaN(montoTecnicoRaw) && montoTecnicoRaw > 0 ? montoTecnicoRaw : null;

        const hayContraoferta = montoTecnico != null && montoTecnico !== montoCliente;
        const montoFinalInicial = hayContraoferta ? null : montoCliente;
        const presupuestoSolicitud = montoTecnico ?? montoCliente;

        const [sol] = await conn.query(
            `INSERT INTO solicitudes
             (cliente_id, categoria_id, titulo, descripcion, presupuesto_estimado, latitud, longitud, direccion_texto, estado, tecnico_id, monto_final)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'en_proceso', ?, ?)`,
            [
                cd.cliente_id,
                cd.categoria_id,
                `Contratación directa: ${cat?.nombre || 'Servicio'}`,
                cd.descripcion,
                presupuestoSolicitud,
                cli?.latitud ?? 0,
                cli?.longitud ?? 0,
                cli?.direccion_texto || null,
                cd.tecnico_id,
                montoFinalInicial
            ]
        );

        await conn.query(
            `INSERT INTO postulaciones
             (solicitud_id, tecnico_id, monto_propuesto, mensaje, estado, monto_final)
             VALUES (?, ?, ?, 'Contratación directa solicitada por el cliente', 'aceptada', ?)`,
            [sol.insertId, cd.tecnico_id, presupuestoSolicitud ?? 0, montoFinalInicial]
        );

        const [conv] = await conn.query(
            'INSERT INTO conversaciones (cliente_id, tecnico_id, solicitud_id, activa) VALUES (?, ?, ?, 1)',
            [cd.cliente_id, cd.tecnico_id, sol.insertId]
        );

        await conn.query(
            "INSERT INTO mensajes (conversacion_id, emisor_id, contenido, tipo) VALUES (?, ?, ?, 'sistema')",
            [conv.insertId, cd.tecnico_id, 'Contratación directa aceptada']
        );

        if (hayContraoferta) {
            await conn.query(
                `INSERT INTO mensajes (conversacion_id, emisor_id, contenido, tipo, monto, estado_oferta)
                 VALUES (?, ?, ?, 'oferta', ?, 'pendiente')`,
                [conv.insertId, cd.tecnico_id, `Propuesta de oferta: $${montoTecnico.toFixed(2)}`, montoTecnico]
            );
        } else if (montoFinalInicial != null && montoFinalInicial > 0) {
            await conn.query(
                "INSERT INTO mensajes (conversacion_id, emisor_id, contenido, tipo) VALUES (?, ?, ?, 'sistema')",
                [conv.insertId, cd.tecnico_id, `Acuerdo cerrado por $${montoFinalInicial.toFixed(2)}`]
            );
        }

        await conn.query(
            "UPDATE contrataciones_directas SET estado = 'aceptado', motivo_rechazo = NULL, solicitud_id = ? WHERE id = ?",
            [sol.insertId, id]
        );

        await conn.commit();
        return res.json({
            ok: true,
            mensaje: 'Contratación aceptada',
            conversacion_id: conv.insertId,
            solicitud_id: sol.insertId
        });
    } catch (error) {
        await conn.rollback();
        console.error('Error al responder contratación directa:', error);
        return res.status(500).json({
            mensaje: 'Error interno al responder contratación',
            detalle: error.sqlMessage || error.message
        });
    } finally {
        conn.release();
    }
};

// ==========================================
// NUEVOS MÉTODOS: CIERRE DE SERVICIO, QR Y RESEÑAS
// ==========================================

const iniciarCierre = async (req, res) => {
    const { id } = req.params;
    const { metodo_pago, tecnico_id } = req.body;

    if (!metodo_pago || !['efectivo', 'tarjeta'].includes(metodo_pago)) {
        return res.status(400).json({ ok: false, mensaje: 'Método de pago inválido (debe ser efectivo o tarjeta)' });
    }

    try {
        const [[solActual]] = await db.query(
            `SELECT s.id, s.tecnico_id, cd.tecnico_id AS directa_tecnico_id
             FROM solicitudes s
             LEFT JOIN contrataciones_directas cd ON cd.solicitud_id = s.id
             WHERE s.id = ?`,
            [id]
        );

        if (!solActual) {
            return res.status(404).json({ ok: false, mensaje: 'Solicitud no encontrada' });
        }

        const tecnicoResuelto = tecnico_id || solActual.tecnico_id || solActual.directa_tecnico_id || null;
        const qrToken = `SERVIFY-SOL-${id}-${crypto.randomBytes(8).toString('hex')}`;
        const estadoPago = (metodo_pago === 'tarjeta') ? 'pagado' : 'pendiente';

        await db.query(
            `UPDATE solicitudes
             SET estado = 'esperando_pago',
                 tecnico_id = COALESCE(tecnico_id, ?),
                 metodo_pago = ?,
                 estado_pago = ?,
                 codigo_qr_token = ?
             WHERE id = ?`,
            [tecnicoResuelto, metodo_pago, estadoPago, qrToken, id]
        );

        return res.json({
            ok: true,
            mensaje: 'Cierre iniciado exitosamente',
            qr_token: qrToken,
            metodo_pago,
            estado_pago: estadoPago
        });
    } catch (error) {
        console.error('Error al iniciar cierre:', error);
        return res.status(500).json({ ok: false, error: 'Error al iniciar cierre de servicio' });
    }
};

const validarQr = async (req, res) => {
    const { qr_token, tecnico_id } = req.body;
    const tecnicoActual = req.usuario?.id || tecnico_id || null;

    if (!qr_token) {
        return res.status(400).json({ ok: false, mensaje: 'Código QR no proporcionado' });
    }

    try {
        const [rows] = await db.query(
            `SELECT * FROM solicitudes WHERE codigo_qr_token = ? AND estado = 'esperando_pago'`,
            [qr_token]
        );

        if (rows.length === 0) {
            return res.status(404).json({ ok: false, mensaje: 'Código QR inválido o expirado' });
        }

        const solicitud = rows[0];

        await db.query(
            `UPDATE solicitudes
             SET estado = 'completado',
                 estado_pago = 'pagado',
                 tecnico_id = COALESCE(tecnico_id, ?),
                 completado_en = NOW()
             WHERE id = ?`,
            [tecnicoActual, solicitud.id]
        );

        return res.json({
            ok: true,
            mensaje: '¡Trabajo completado exitosamente!',
            solicitud_id: solicitud.id,
            cliente_id: solicitud.cliente_id,
            tecnico_id: solicitud.tecnico_id || tecnicoActual
        });
    } catch (error) {
        console.error('Error al validar QR:', error);
        return res.status(500).json({ ok: false, error: 'Error al validar código QR' });
    }
};

const crearResena = async (req, res) => {
    let autor_id = req.usuario?.id;
    let { destinatario_id, solicitud_id, contratacion_directa_id, calificacion, comentario } = req.body;

    if (!calificacion || calificacion < 1 || calificacion > 5) {
        return res.status(400).json({ ok: false, mensaje: 'La calificación debe ser de 1 a 5' });
    }

    if (!autor_id && req.body.autor_id) {
        autor_id = req.body.autor_id;
    }

    if (!autor_id || !calificacion) {
        return res.status(400).json({ ok: false, mensaje: 'autor_id y calificacion son obligatorios' });
    }

    try {
        if (solicitud_id) {
            const [resenaExistente] = await db.query(
                'SELECT id FROM resenas WHERE autor_id = ? AND solicitud_id = ? LIMIT 1',
                [autor_id, solicitud_id]
            );
            if (resenaExistente.length > 0) {
                return res.status(400).json({
                    ok: false,
                    mensaje: 'Ya has calificado este servicio anteriormente.'
                });
            }
        }

        if (contratacion_directa_id) {
            const [resenaExistenteCD] = await db.query(
                'SELECT id FROM resenas WHERE autor_id = ? AND contratacion_directa_id = ? LIMIT 1',
                [autor_id, contratacion_directa_id]
            );
            if (resenaExistenteCD.length > 0) {
                return res.status(400).json({
                    ok: false,
                    mensaje: 'Ya has calificado esta contratación directa anteriormente.'
                });
            }
        }

        if (solicitud_id) {
            const [[solicitud]] = await db.query(
                'SELECT cliente_id, tecnico_id, estado FROM solicitudes WHERE id = ?',
                [solicitud_id]
            );

            if (!solicitud) return res.status(404).json({ ok: false, mensaje: 'Solicitud no encontrada' });
            if (solicitud.estado !== 'completado') {
                return res.status(409).json({ ok: false, mensaje: 'Solo puedes calificar trabajos completados' });
            }

            let tecnicoReal = solicitud.tecnico_id;

            if (!tecnicoReal) {
                const [[postulacionAceptada]] = await db.query(
                    "SELECT tecnico_id FROM postulaciones WHERE solicitud_id = ? AND estado = 'aceptada' LIMIT 1",
                    [solicitud_id]
                );
                if (postulacionAceptada) {
                    tecnicoReal = postulacionAceptada.tecnico_id;
                }
            }

            if (Number(autor_id) === Number(solicitud.cliente_id)) {
                destinatario_id = tecnicoReal;
            } else {
                destinatario_id = solicitud.cliente_id;
            }
        }

        if (contratacion_directa_id && !destinatario_id) {
            const [[directa]] = await db.query(
                'SELECT cliente_id, tecnico_id FROM contrataciones_directas WHERE id = ?',
                [contratacion_directa_id]
            );
            if (directa) {
                destinatario_id = (Number(autor_id) === Number(directa.cliente_id)) ? directa.tecnico_id : directa.cliente_id;
            }
        }

        if (!destinatario_id) {
            return res.status(400).json({ ok: false, mensaje: 'No se pudo determinar el destinatario de la reseña' });
        }

        console.log(`[CREAR RESENA EXITO] Autor: ${autor_id} -> Destinatario Final: ${destinatario_id}`);

        await db.query(
            `INSERT INTO resenas (autor_id, destinatario_id, solicitud_id, contratacion_directa_id, calificacion, comentario)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [autor_id, destinatario_id, solicitud_id || null, contratacion_directa_id || null, calificacion, comentario || '']
        );

        await db.query(
            `UPDATE usuarios
             SET calificacion_promedio = (SELECT COALESCE(AVG(calificacion), 0.00) FROM resenas WHERE destinatario_id = ?)
             WHERE id = ?`,
            [destinatario_id, destinatario_id]
        );

        return res.json({ ok: true, mensaje: 'Reseña registrada con éxito' });
    } catch (error) {
        console.error('Error al crear reseña:', error);
        return res.status(500).json({ ok: false, error: 'Error al registrar reseña', detalle: error.message });
    }
};

const obtenerGanancias = async (req, res) => {
    try {
        const SEMANA = "YEARWEEK(x.fecha, 1) = YEARWEEK(NOW(), 1)";
        const MES = "YEAR(x.fecha) = YEAR(NOW()) AND MONTH(x.fecha) = MONTH(NOW())";
        const ANTERIOR =
            "PERIOD_DIFF(EXTRACT(YEAR_MONTH FROM NOW()), EXTRACT(YEAR_MONTH FROM x.fecha)) = 1";

        const [[r]] = await db.query(
            `SELECT
                COALESCE(SUM(CASE WHEN ${SEMANA} THEN x.monto ELSE 0 END), 0) AS total_semana,
                COUNT(CASE WHEN ${SEMANA} THEN 1 END) AS trabajos_semana,
                COALESCE(SUM(CASE WHEN ${MES} THEN x.monto ELSE 0 END), 0) AS total_mes,
                COUNT(CASE WHEN ${MES} THEN 1 END) AS trabajos_mes,
                COALESCE(SUM(CASE WHEN ${ANTERIOR} THEN x.monto ELSE 0 END), 0) AS total_mes_anterior,
                COALESCE(SUM(x.monto), 0) AS total_historico,
                COUNT(*) AS trabajos_historico
             FROM (
                SELECT
                  COALESCE(s.completado_en, s.creado_en) AS fecha,
                  COALESCE(s.monto_final, p.monto_final, p.monto_propuesto, s.presupuesto_estimado, 0) AS monto
                FROM solicitudes s
                LEFT JOIN postulaciones p
                  ON p.solicitud_id = s.id AND p.estado = 'aceptada'
                WHERE COALESCE(s.tecnico_id, p.tecnico_id) = ?
                  AND s.estado = 'completado'
                  AND s.estado_pago = 'pagado'
             ) x`,
            [req.usuario.id]
        );

        const n = (v) => Number(v) || 0;
        return res.json({
            total_semana: n(r.total_semana),
            trabajos_semana: n(r.trabajos_semana),
            total_mes: n(r.total_mes),
            trabajos_mes: n(r.trabajos_mes),
            total_mes_anterior: n(r.total_mes_anterior),
            total_historico: n(r.total_historico),
            trabajos_historico: n(r.trabajos_historico),
        });
    } catch (error) {
        console.error("Error al calcular ganancias:", error);
        return res.status(500).json({ mensaje: "Error interno al calcular las ganancias" });
    }
};

const obtenerMiResena = async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT calificacion, comentario FROM resenas
             WHERE autor_id = ? AND solicitud_id = ? LIMIT 1`,
            [req.usuario.id, req.params.id]
        );
        return res.json({
            ya_califico: rows.length > 0,
            calificacion: rows[0]?.calificacion ?? null,
            comentario: rows[0]?.comentario ?? null
        });
    } catch (error) {
        console.error('Error al obtener mi reseña:', error);
        return res.status(500).json({ mensaje: 'Error al consultar la reseña' });
    }
};

const ignorarSolicitud = async (req, res) => {
    try {
        const tecnicoId = req.usuario.id;
        const solicitudId = parseInt(req.params.id, 10);

        if (!solicitudId) {
            return res.status(400).json({ ok: false, mensaje: 'ID de solicitud inválido' });
        }

        await db.query(
            'INSERT IGNORE INTO solicitudes_ignoradas (tecnico_id, solicitud_id) VALUES (?, ?)',
            [tecnicoId, solicitudId]
        );

        return res.json({ ok: true, mensaje: 'Solicitud ignorada' });
    } catch (error) {
        console.error('Error al ignorar solicitud:', error);
        return res.status(500).json({
            ok: false,
            mensaje: 'Error interno al ignorar solicitud',
            detalle: error.sqlMessage || error.message
        });
    }
};

module.exports = {
    crearSolicitud,
    obtenerSolicitudes,
    obtenerMisSolicitudes,
    obtenerSolicitudPorId,
    cancelarSolicitudCliente,
    crearContratacionDirecta,
    obtenerContratacionesTecnico,
    responderContratacion,
    iniciarCierre,
    ignorarSolicitud,
    validarQr,
    obtenerGanancias,
    crearResena,
    obtenerMiResena
};