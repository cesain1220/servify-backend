const db = require('../db');

const asegurarTablaReportes = async () => {
    await db.query(`
        CREATE TABLE IF NOT EXISTS reportes_soporte (
            id INT AUTO_INCREMENT PRIMARY KEY,
            usuario_id INT NOT NULL,
            solicitud_id INT NULL,
            asunto VARCHAR(180) NOT NULL,
            estado ENUM('abierto', 'respondido', 'cerrado') DEFAULT 'abierto',
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
    `);

    await db.query(`
        CREATE TABLE IF NOT EXISTS reportes_mensajes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            reporte_id INT NOT NULL,
            emisor_id INT NOT NULL,
            es_admin TINYINT(1) DEFAULT 0,
            mensaje TEXT NOT NULL,
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (reporte_id) REFERENCES reportes_soporte(id) ON DELETE CASCADE
        )
    `);
};

// 1. Usuario (Cliente o Técnico): crear reporte o incidencia hacia el Admin
exports.crearReporteUsuario = async (req, res) => {
    try {
        await asegurarTablaReportes();
        const usuarioId = Number(req.usuario.id);
        const { asunto, mensaje, solicitud_id } = req.body;

        if (!asunto || !asunto.trim() || !mensaje || !mensaje.trim()) {
            return res.status(400).json({ ok: false, mensaje: 'El asunto y el mensaje son obligatorios' });
        }

        const asuntoLimpio = asunto.trim();
        const mensajeLimpio = mensaje.trim();
        const solIdLimpio = solicitud_id && Number(solicitud_id) > 0 ? Number(solicitud_id) : null;

        // Evitar que el mismo usuario envíe exactamente el mismo reporte repetido en menos de 2 minutos
        const [[duplicado]] = await db.query(
            `SELECT id FROM reportes_soporte
             WHERE usuario_id = ?
               AND LOWER(TRIM(asunto)) = LOWER(?)
               AND COALESCE(solicitud_id, 0) = COALESCE(?, 0)
               AND creado_en >= (NOW() - INTERVAL 2 MINUTE)
             LIMIT 1`,
            [usuarioId, asuntoLimpio, solIdLimpio]
        );

        if (duplicado) {
            return res.status(400).json({
                ok: false,
                mensaje: 'Ya enviaste un reporte con este mismo asunto recientemente'
            });
        }

        // Si se vincula una solicitud, verificar que exista y que el usuario no intente reportarse a sí mismo sin contraparte
        let solIdFinal = null;
        if (solIdLimpio) {
            const [[sol]] = await db.query(
                `SELECT s.id, s.cliente_id, s.tecnico_id,
                        (SELECT p.tecnico_id FROM postulaciones p
                         WHERE p.solicitud_id = s.id AND LOWER(p.estado) = 'aceptada'
                         LIMIT 1) AS post_tecnico_id
                 FROM solicitudes s
                 WHERE s.id = ?
                 LIMIT 1`,
                [solIdLimpio]
            );

            if (sol) {
                const tecRef = sol.tecnico_id || sol.post_tecnico_id;
                const esAutoReporteSinContraparte =
                    Number(sol.cliente_id) === usuarioId &&
                    (!tecRef || Number(tecRef) === usuarioId);

                if (!esAutoReporteSinContraparte) {
                    solIdFinal = sol.id;
                }
            }
        }

        const [ins] = await db.query(
            `INSERT INTO reportes_soporte (usuario_id, solicitud_id, asunto, estado)
             VALUES (?, ?, ?, 'abierto')`,
            [usuarioId, solIdFinal, asuntoLimpio]
        );

        await db.query(
            `INSERT INTO reportes_mensajes (reporte_id, emisor_id, es_admin, mensaje)
             VALUES (?, ?, 0, ?)`,
            [ins.insertId, usuarioId, mensajeLimpio]
        );

        return res.status(201).json({
            ok: true,
            id: ins.insertId,
            mensaje: 'Reporte enviado al administrador'
        });
    } catch (error) {
        console.error('Error al crear reporte:', error);
        return res.status(500).json({ ok: false, mensaje: 'Error al enviar el reporte' });
    }
};

// 2. Usuario: listar mis reportes con todo su hilo de respuestas
exports.obtenerMisReportes = async (req, res) => {
    try {
        await asegurarTablaReportes();
        const usuarioId = req.usuario.id;

        const [reportes] = await db.query(
            `SELECT r.id, r.solicitud_id, r.asunto, r.estado, r.creado_en, r.actualizado_en,
                    s.titulo AS solicitud_titulo
             FROM reportes_soporte r
             LEFT JOIN solicitudes s ON s.id = r.solicitud_id
             WHERE r.usuario_id = ?
             ORDER BY r.actualizado_en DESC`,
            [usuarioId]
        );

        for (const rep of reportes) {
            const [msgs] = await db.query(
                `SELECT rm.id, rm.emisor_id, rm.es_admin, rm.mensaje, rm.creado_en, u.nombre AS emisor_nombre
                 FROM reportes_mensajes rm
                 JOIN usuarios u ON u.id = rm.emisor_id
                 WHERE rm.reporte_id = ?
                 ORDER BY rm.creado_en ASC`,
                [rep.id]
            );
            rep.mensajes = msgs;
        }

        return res.json(reportes);
    } catch (error) {
        console.error('Error al obtener mis reportes:', error);
        return res.status(500).json({ mensaje: 'Error al cargar tus reportes' });
    }
};

// 3. Usuario O Admin: responder dentro de un reporte existente (bidireccional)
exports.responderReporte = async (req, res) => {
    try {
        await asegurarTablaReportes();
        const { id } = req.params;
        const emisorId = req.usuario.id;
        const esAdmin = String(req.usuario.rol || '').toLowerCase() === 'admin' ? 1 : 0;
        const texto = (req.body?.mensaje || '').trim();

        if (!texto) {
            return res.status(400).json({ ok: false, mensaje: 'Escribe un mensaje para responder' });
        }

        const [[rep]] = await db.query('SELECT * FROM reportes_soporte WHERE id = ?', [id]);
        if (!rep) {
            return res.status(404).json({ ok: false, mensaje: 'Reporte no encontrado' });
        }
        if (!esAdmin && Number(rep.usuario_id) !== Number(emisorId)) {
            return res.status(403).json({ ok: false, mensaje: 'No tienes permiso para responder este reporte' });
        }

        await db.query(
            `INSERT INTO reportes_mensajes (reporte_id, emisor_id, es_admin, mensaje)
             VALUES (?, ?, ?, ?)`,
            [id, emisorId, esAdmin, texto]
        );

        const nuevoEstado = esAdmin ? 'respondido' : 'abierto';
        await db.query(
            'UPDATE reportes_soporte SET estado = ?, actualizado_en = NOW() WHERE id = ?',
            [nuevoEstado, id]
        );

        if (esAdmin) {
            try {
                await db.query(
                    `INSERT INTO notificaciones (usuario_id, titulo, mensaje, leida, creado_en)
                     VALUES (?, ?, ?, 0, NOW())`,
                    [
                        rep.usuario_id,
                        `Respuesta del Admin en reporte #${rep.id}`,
                        `${rep.asunto}: "${texto}"`
                    ]
                );
            } catch (_) {}
        }

        return res.json({
            ok: true,
            success: true,
            mensaje: 'Respuesta enviada correctamente'
        });
    } catch (error) {
        console.error('Error al responder reporte:', error);
        return res.status(500).json({ ok: false, mensaje: 'Error al enviar la respuesta' });
    }
};

// 4. Admin: listar todos los reportes con perfil completo, solicitud vinculada o última actividad del usuario
exports.obtenerTodosReportesAdmin = async (req, res) => {
    try {
        await asegurarTablaReportes();

        const [reportes] = await db.query(
            `SELECT r.id, r.usuario_id, r.solicitud_id, r.asunto, r.estado, r.creado_en, r.actualizado_en,
                    u.nombre AS usuario_nombre,
                    u.correo AS usuario_correo,
                    u.telefono AS usuario_telefono,
                    u.rol AS usuario_rol,
                    u.calificacion_promedio AS usuario_rating,
                    s.titulo AS solicitud_titulo,
                    s.estado AS solicitud_estado,
                    s.cliente_id AS sol_cliente_id,
                    s.tecnico_id AS sol_tecnico_id,
                    cli.nombre AS sol_cliente_nombre,
                    tec.nombre AS sol_tecnico_nombre,
                    tec.telefono AS sol_tecnico_telefono,
                    (SELECT COUNT(*) FROM reportes_soporte r2 WHERE r2.usuario_id = r.usuario_id) AS total_reportes_usuario
             FROM reportes_soporte r
             JOIN usuarios u ON u.id = r.usuario_id
             LEFT JOIN solicitudes s ON s.id = r.solicitud_id
             LEFT JOIN usuarios cli ON cli.id = s.cliente_id
             LEFT JOIN usuarios tec ON tec.id = s.tecnico_id
             ORDER BY r.actualizado_en DESC
             LIMIT 100`
        );

        for (const rep of reportes) {
            // Si la solicitud vinculada apunta al mismo usuario como técnico y reportante, limpiamos el técnico para no mostrar auto-reporte
            if (rep.sol_tecnico_id && Number(rep.sol_tecnico_id) === Number(rep.usuario_id)) {
                rep.sol_tecnico_id = null;
                rep.sol_tecnico_nombre = null;
                rep.sol_tecnico_telefono = null;
            }

            // Si el usuario no seleccionó solicitud_id, buscar su última solicitud o postulación con contraparte real
            if (!rep.solicitud_id) {
                const [[ultimaSol]] = await db.query(
                    `SELECT s.id, s.titulo, s.estado,
                            cli.nombre AS cliente_nombre,
                            tec.id AS tecnico_id,
                            tec.nombre AS tecnico_nombre,
                            tec.telefono AS tecnico_telefono
                     FROM solicitudes s
                     LEFT JOIN usuarios cli ON cli.id = s.cliente_id
                     LEFT JOIN usuarios tec ON tec.id = s.tecnico_id
                     WHERE (s.cliente_id = ? OR s.tecnico_id = ?
                        OR EXISTS (SELECT 1 FROM postulaciones p WHERE p.solicitud_id = s.id AND p.tecnico_id = ?))
                       AND NOT (s.cliente_id = ? AND COALESCE(s.tecnico_id, 0) = ?)
                     ORDER BY s.id DESC
                     LIMIT 1`,
                    [rep.usuario_id, rep.usuario_id, rep.usuario_id, rep.usuario_id, rep.usuario_id]
                );
                if (ultimaSol) {
                    if (ultimaSol.tecnico_id && Number(ultimaSol.tecnico_id) === Number(rep.usuario_id)) {
                        ultimaSol.tecnico_nombre = null;
                        ultimaSol.tecnico_telefono = null;
                    }
                    rep.ultima_solicitud = ultimaSol;
                }
            }

            const [msgs] = await db.query(
                `SELECT rm.id, rm.emisor_id, rm.es_admin, rm.mensaje, rm.creado_en, u.nombre AS emisor_nombre
                 FROM reportes_mensajes rm
                 JOIN usuarios u ON u.id = rm.emisor_id
                 WHERE rm.reporte_id = ?
                 ORDER BY rm.creado_en ASC`,
                [rep.id]
            );
            rep.mensajes = msgs;
        }

        return res.json({ success: true, reportes });
    } catch (error) {
        console.error('Error al obtener reportes admin:', error);
        return res.status(500).json({ success: false, message: 'Error al cargar reportes' });
    }
};