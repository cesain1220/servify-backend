const db = require('../db');
const fs = require('fs');
const path = require('path');
const cloudinary = require('../cloudinary');

// GET: Obtener datos del perfil actual (con su oficio si es técnico)
exports.obtenerPerfil = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const [rows] = await db.query(
            `SELECT 
                u.id, 
                u.nombre, 
                u.correo, 
                u.telefono, 
                u.foto_url, 
                u.rol, 
                u.direccion_texto, 
                u.latitud, 
                u.longitud, 
                u.es_vip, 
                u.tipo_plan,
                u.fecha_vencimiento_vip,
                u.calificacion_promedio, 
                u.biografia, 
                u.anos_experiencia,
                CASE WHEN LOWER(u.rol) IN ('tecnico', 'trabajador', 'profesional', 'ambos')
                    THEN COALESCE(c.nombre, 'Técnico Especialista')
                    ELSE NULL
                END AS especialidad,
                CASE WHEN LOWER(u.rol) IN ('tecnico', 'trabajador', 'profesional', 'ambos')
                    THEN COALESCE(c.nombre, 'Técnico Especialista')
                    ELSE NULL
                END AS oficio,
                c.id AS categoria_id
             FROM usuarios u
             LEFT JOIN tecnico_categorias tc ON u.id = tc.usuario_id
             LEFT JOIN categorias c ON tc.categoria_id = c.id
             WHERE u.id = ?
             LIMIT 1`,
            [usuarioId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ mensaje: 'Usuario no encontrado' });
        }

        return res.status(200).json(rows[0]);
    } catch (error) {
        console.error('Error al obtener perfil:', error);
        return res.status(500).json({ mensaje: 'Error al consultar datos del perfil' });
    }
};

// PUT: Actualizar datos editables
exports.actualizarPerfil = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const { nombre, telefono, direccion_texto, biografia, anos_experiencia } = req.body;

        if (!nombre) {
            return res.status(400).json({ mensaje: 'El nombre es obligatorio' });
        }
        if (biografia && biografia.length > 500) {
            return res.status(400).json({ mensaje: 'La descripción no puede pasar de 500 caracteres' });
        }
        if (anos_experiencia != null && (anos_experiencia < 0 || anos_experiencia > 60)) {
            return res.status(400).json({ mensaje: 'Años de experiencia no válidos' });
        }

        await db.query(
            `UPDATE usuarios
             SET nombre = ?, telefono = ?, direccion_texto = ?,
                 biografia = COALESCE(?, biografia),
                 anos_experiencia = COALESCE(?, anos_experiencia)
             WHERE id = ?`,
            [
                nombre.trim(), 
                telefono || null, 
                direccion_texto || null,
                biografia != null ? biografia.trim() : null,
                anos_experiencia ?? null, 
                usuarioId
            ]
        );

        return res.status(200).json({ mensaje: 'Perfil actualizado exitosamente' });
    } catch (error) {
        console.error('Error al actualizar perfil:', error);
        return res.status(500).json({ mensaje: 'Error interno al guardar los cambios' });
    }
};

// PUT: Actualizar ubicación GPS del usuario (técnico o cliente)
exports.actualizarUbicacion = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const { latitud, longitud, direccion_texto } = req.body;

        const lat = Number(latitud);
        const lng = Number(longitud);

        if (
            latitud == null || longitud == null ||
            Number.isNaN(lat) || Number.isNaN(lng) ||
            lat < -90 || lat > 90 || lng < -180 || lng > 180
        ) {
            return res.status(400).json({ mensaje: 'Coordenadas de ubicación no válidas' });
        }

        await db.query(
            `UPDATE usuarios 
             SET latitud = ?, 
                 longitud = ?, 
                 direccion_texto = COALESCE(?, direccion_texto)
             WHERE id = ?`,
            [
                lat,
                lng,
                direccion_texto ? String(direccion_texto).trim() : null,
                usuarioId
            ]
        );

        return res.status(200).json({
            mensaje: 'Ubicación actualizada exitosamente',
            latitud: lat,
            longitud: lng,
            direccion_texto: direccion_texto || null
        });
    } catch (error) {
        console.error('Error al actualizar ubicación:', error);
        return res.status(500).json({ mensaje: 'Error interno al guardar la ubicación' });
    }
};

// OBTENER TODOS LOS PROFESIONALES (CONSULTA DINÁMICA CON CATEGORÍA Y ORDEN TRANSPARENTE)
exports.getProfesionales = async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT 
                u.id,
                u.nombre AS nombreCompleto,
                COALESCE(u.biografia, 'Sin descripción disponible.') AS biografia,
                COALESCE(u.anos_experiencia, 0) AS anosExperiencia,
                COALESCE(u.calificacion_promedio, 5.0) AS calificacionPromedio,
                u.latitud,
                u.longitud,
                u.foto_url AS fotoUrl,
                u.rol,
                u.es_vip AS esVip,
                u.tipo_plan AS tipoPlan,
                COALESCE(c.nombre, 'Técnico Especialista') AS oficio,
                COALESCE(c.nombre, 'Técnico Especialista') AS especialidad,
                c.id AS categoriaId
             FROM usuarios u
             LEFT JOIN tecnico_categorias tc ON u.id = tc.usuario_id
             LEFT JOIN categorias c ON tc.categoria_id = c.id
             WHERE LOWER(u.rol) IN ('tecnico', 'profesional', 'ambos', 'trabajador')
             ORDER BY 
                (u.es_vip = 1 AND COALESCE(u.calificacion_promedio, 5.0) >= 4.0) DESC,
                calificacionPromedio DESC,
                u.es_vip DESC`
        );

        const profesionales = rows.map(usuario => ({
            id: Number(usuario.id),
            nombreCompleto: usuario.nombreCompleto || 'Sin nombre',
            oficio: usuario.oficio,
            especialidad: usuario.especialidad,
            categoriaId: usuario.categoriaId ? Number(usuario.categoriaId) : null,
            anosExperiencia: Number(usuario.anosExperiencia),
            calificacionPromedio: Number(usuario.calificacionPromedio),
            totalResenas: 0,
            biografia: usuario.biografia,
            esVip: Number(usuario.esVip) || 0,
            tipoPlan: usuario.tipoPlan || null,
            latitud: usuario.latitud !== null ? Number(usuario.latitud) : null,
            longitud: usuario.longitud !== null ? Number(usuario.longitud) : null, 
            fotoUrl: usuario.fotoUrl
        }));

        return res.status(200).json(profesionales);
    } catch (error) {
        console.error('Error al listar profesionales:', error);
        return res.status(500).json({ mensaje: 'Error al obtener profesionales', error: error.message });
    }
};

// OBTENER DETALLE INDIVIDUAL (PANTALLA DE PERFIL DEL TÉCNICO)
exports.getUserProfile = async (req, res) => {
    try {
        const { id } = req.params;

        const [rows] = await db.query(
            `SELECT 
                u.id,
                u.nombre AS nombreCompleto,
                u.biografia,
                u.foto_url AS fotoUrl,
                COALESCE(u.anos_experiencia, 0) AS anosExperiencia,
                COALESCE(u.calificacion_promedio, 0) AS calificacionPromedio,
                u.es_vip AS esVip,
                u.tipo_plan AS tipoPlan,
                u.latitud,
                u.longitud,
                u.rol,
                COALESCE(c.nombre, 'Técnico Especialista') AS oficio,
                COALESCE(c.nombre, 'Técnico Especialista') AS especialidad,
                c.id AS categoriaId
             FROM usuarios u
             LEFT JOIN tecnico_categorias tc ON u.id = tc.usuario_id
             LEFT JOIN categorias c ON tc.categoria_id = c.id
             WHERE u.id = ?
             LIMIT 1`,
            [id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ mensaje: 'Profesional no encontrado' });
        }
        const usuario = rows[0];

        // Todas las especialidades del técnico (chips)
        const [esp] = await db.query(
            `SELECT c.nombre FROM tecnico_categorias tc
             JOIN categorias c ON c.id = tc.categoria_id
             WHERE tc.usuario_id = ?`,
            [id]
        );

        const [[{ completados }]] = await db.query(
            `SELECT
                (
                    SELECT COUNT(DISTINCT s.id)
                    FROM postulaciones p
                    JOIN solicitudes s ON s.id = p.solicitud_id
                    WHERE p.tecnico_id = ?
                      AND LOWER(COALESCE(p.estado, '')) IN ('aceptada', 'aceptado', 'completada', 'completado')
                      AND LOWER(COALESCE(s.estado, '')) IN ('completado', 'completada', 'finalizado', 'finalizada')
                ) + (
                    SELECT COUNT(*)
                    FROM contrataciones_directas cd
                    WHERE cd.tecnico_id = ?
                      AND LOWER(COALESCE(cd.estado, '')) IN ('completado', 'completada', 'finalizado', 'finalizada')
                ) AS completados`,
            [id, id]
        );

        // Reseñas
        let totalResenas = 0;
        let promedio = Number(usuario.calificacionPromedio);
        try {
            const [[r]] = await db.query(
                'SELECT COUNT(*) AS total, AVG(calificacion) AS promedio FROM resenas WHERE destinatario_id = ?',
                [id]
            );
            totalResenas = Number(r.total);
            if (totalResenas > 0) promedio = Number(r.promedio);
        } catch (e) {
            console.log('Aviso: no se pudo leer reseñas:', e.message);
        }

        let resenas = [];
        try {
            const [rows2] = await db.query(
                `SELECT r.id, r.calificacion, r.comentario, r.creado_en, u.nombre AS autorNombre
                 FROM resenas r
                 JOIN usuarios u ON u.id = r.autor_id
                 WHERE r.destinatario_id = ?
                 ORDER BY r.creado_en DESC
                 LIMIT 3`,
                [id]
            );
            resenas = rows2.map(x => ({
                id: x.id,
                calificacion: x.calificacion,
                comentario: x.comentario,
                autorNombre: x.autorNombre,
                creadoEn: x.creado_en
            }));
        } catch (e) {
            console.log('Aviso: no se pudieron leer las reseñas:', e.message);
        }

        // Portafolio de trabajos del técnico
        let portafolio = [];
        try {
            const [fotosRows] = await db.query(
                `SELECT id, foto_url, fecha_subida
                 FROM portafolio_tecnico
                 WHERE id_tecnico = ?
                 ORDER BY fecha_subida DESC`,
                [id]
            );
            portafolio = fotosRows.map(f => ({
                id: Number(f.id),
                foto_url: f.foto_url,
                fecha_subida: f.fecha_subida
            }));
        } catch (e) {
            console.log('Aviso: no se pudo leer portafolio:', e.message);
        }


        return res.json({
            id: Number(usuario.id),
            nombreCompleto: usuario.nombreCompleto || 'Sin nombre',
            oficio: usuario.oficio,
            especialidad: usuario.especialidad,
            categoriaId: usuario.categoriaId ? Number(usuario.categoriaId) : null,
            anosExperiencia: Number(usuario.anosExperiencia),
            calificacionPromedio: promedio,
            totalResenas,
            resenas,
            portafolio,
            biografia: usuario.biografia,
            fotoUrl: usuario.fotoUrl,
            esVip: Number(usuario.esVip) || 0,
            tipoPlan: usuario.tipoPlan || null,
            trabajosCompletados: Number(completados),
            especialidades: esp.map(e => e.nombre),
            latitud: usuario.latitud !== null ? Number(usuario.latitud) : null,
            longitud: usuario.longitud !== null ? Number(usuario.longitud) : null
        });
    } catch (error) {
        console.error('Error al obtener perfil:', error);
        return res.status(500).json({ mensaje: 'Error interno del servidor', error: error.message });
    }
};

// GET: Obtener portafolio público de un técnico por su ID
exports.obtenerPortafolioPorTecnico = async (req, res) => {
    try {
        const tecnicoId = Number(req.params.tecnicoId);
        if (!Number.isInteger(tecnicoId) || tecnicoId <= 0) {
            return res.status(400).json({ mensaje: 'ID de técnico no válido' });
        }

        const [fotos] = await db.query(
            `SELECT id, foto_url, fecha_subida
             FROM portafolio_tecnico
             WHERE id_tecnico = ?
             ORDER BY fecha_subida DESC`,
            [tecnicoId]
        );

        return res.status(200).json(fotos);
    } catch (error) {
        console.error('Error al obtener portafolio del técnico:', error);
        return res.status(500).json({ mensaje: 'Error al consultar portafolio del técnico' });
    }
};

// Cambiar estado VIP (Manual)
exports.cambiarEstadoVip = async (req, res) => {
    try {
        const { id } = req.params;
        const { es_vip } = req.body;

        await db.query(
            'UPDATE usuarios SET es_vip = ? WHERE id = ?',
            [es_vip ? 1 : 0, id]
        );

        return res.status(200).json({
            mensaje: es_vip ? 'Plan PRO activado' : 'Plan PRO cancelado',
            es_vip: Boolean(es_vip)
        });
    } catch (error) {
        console.error('Error al actualizar estado VIP:', error);
        return res.status(500).json({ mensaje: 'Error interno del servidor' });
    } 
};

// GET: perfil público de un cliente (para que el técnico lo evalúe)
exports.getPerfilCliente = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const yo = req.usuario.id;
        if (!Number.isInteger(id)) return res.status(400).json({ mensaje: 'Id no válido' });

        const [[c]] = await db.query(
            'SELECT id, nombre, foto_url, creado_en, rol FROM usuarios WHERE id = ?', [id]
        );
        if (!c || String(c.rol).toLowerCase() !== 'cliente') {
            return res.status(404).json({ mensaje: 'Cliente no encontrado' });
        }

        // Solo si existe una relación real (o es el propio usuario / un admin)
        if (id !== yo && String(req.usuario.rol).toLowerCase() !== 'admin') {
            const [rel] = await db.query(
                `SELECT 1 FROM solicitudes WHERE cliente_id = ? AND (estado = 'pendiente' OR tecnico_id = ?)
                 UNION
                 SELECT 1 FROM conversaciones WHERE cliente_id = ? AND tecnico_id = ?
                 UNION
                 SELECT 1 FROM postulaciones p JOIN solicitudes s ON s.id = p.solicitud_id
                  WHERE s.cliente_id = ? AND p.tecnico_id = ?
                 LIMIT 1`,
                [id, yo, id, yo, id, yo]
            );
            if (rel.length === 0) return res.status(403).json({ mensaje: 'No tienes acceso a este perfil' });
        }

        const [[stats]] = await db.query(
            `SELECT COUNT(*) AS total, COALESCE(AVG(calificacion), 0) AS promedio
             FROM resenas WHERE destinatario_id = ?`, [id]
        );
        const [[sol]] = await db.query(
            `SELECT COUNT(*) AS publicadas,
                    COALESCE(SUM(estado = 'completado'), 0) AS completadas
             FROM solicitudes WHERE cliente_id = ?`, [id]
        );
        const [resenas] = await db.query(
            `SELECT r.id, r.calificacion, r.comentario, r.creado_en,
                    u.nombre AS autor_nombre, u.foto_url AS autor_foto,
                    s.titulo AS solicitud_titulo
             FROM resenas r
             JOIN usuarios u ON u.id = r.autor_id
             LEFT JOIN solicitudes s ON s.id = r.solicitud_id
             WHERE r.destinatario_id = ?
             ORDER BY r.creado_en DESC LIMIT 20`, [id]
        );

        return res.json({
            id: c.id,
            nombre: c.nombre,
            foto_url: c.foto_url,
            miembro_desde: c.creado_en,
            calificacion: Number(stats.promedio),
            total_resenas: Number(stats.total),
            solicitudes_publicadas: Number(sol.publicadas),
            solicitudes_completadas: Number(sol.completadas),
            resenas
        });
    } catch (error) {
        console.error('Error al obtener perfil del cliente:', error);
        return res.status(500).json({ mensaje: 'Error interno al cargar el perfil' });
    }
};

// ========================================================
// MEMBRESÍAS Y PLANES (ESTÁNDAR Y VIP)
// ========================================================

// POST: Suscribirse a un plan
exports.suscribirsePlan = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const { monto, tipoPlan, metodoPago } = req.body;

        if (!usuarioId) {
            return res.status(401).json({ mensaje: "Usuario no autenticado" });
        }

        const planTexto = (tipoPlan || "").toUpperCase();

        // Permitimos que reconozca PRO, VIP o SEMANAL como planes activos (es_vip = 1)
        const esVip = (planTexto.includes("VIP") || planTexto.includes("PRO") || planTexto.includes("SEMANAL")) ? 1 : 0;

        const fechaInicio = new Date();
        const fechaFin = new Date();

        if (planTexto.includes("SEMANAL")) {
            fechaFin.setDate(fechaFin.getDate() + 7);
        } else {
            fechaFin.setDate(fechaFin.getDate() + 30);
        }

        const transaccionId = `TRX-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

        // 1. Actualizar datos en tabla usuarios
        await db.query(
            `UPDATE usuarios 
             SET es_vip = ?, tipo_plan = ?, fecha_vencimiento_vip = ? 
             WHERE id = ?`,
            [esVip, tipoPlan, fechaFin, usuarioId]
        );

        // 2. Registrar en tabla suscripciones_vip
        await db.query(
            `INSERT INTO suscripciones_vip 
             (usuario_id, monto, transaccion_id, fecha_inicio, fecha_fin, estado, tipo_plan, metodo_pago) 
             VALUES (?, ?, ?, ?, ?, 'ACTIVA', ?, ?)`,
            [usuarioId, monto || 0.00, transaccionId, fechaInicio, fechaFin, tipoPlan || "Plan", metodoPago || "Tarjeta"]
        );

        return res.status(200).json({
            mensaje: "Suscripción activada con éxito",
            esVip: esVip,
            tipoPlan: tipoPlan,
            fechaFin: fechaFin,
            transaccionId: transaccionId
        });
    } catch (error) {
        console.error("Error al suscribirse al plan:", error);
        return res.status(500).json({ mensaje: "Error al procesar la suscripción" });
    }
};

// POST: Cancelar membresía
exports.cancelarPlan = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;

        if (!usuarioId) {
            return res.status(401).json({ mensaje: "Usuario no autenticado" });
        }

        await db.query(
            `UPDATE usuarios 
             SET es_vip = 0, tipo_plan = NULL, fecha_vencimiento_vip = NULL 
             WHERE id = ?`,
            [usuarioId]
        );

        await db.query(
            `UPDATE suscripciones_vip 
             SET estado = 'CANCELADA' 
             WHERE usuario_id = ? AND estado = 'ACTIVA'`,
            [usuarioId]
        );

        return res.status(200).json({ mensaje: "Suscripción cancelada con éxito" });
    } catch (error) {
        console.error("Error al cancelar membresía:", error);
        return res.status(500).json({ mensaje: "Error al cancelar la suscripción" });
    }
};

// ========================================================
// PORTAFOLIO DE TRABAJOS (EXCLUSIVO TÉCNICOS)
// ========================================================

// GET: Obtener todas las fotos del portafolio del técnico
exports.obtenerPortafolio = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const [fotos] = await db.query(
            'SELECT id, foto_url, fecha_subida FROM portafolio_tecnico WHERE id_tecnico = ? ORDER BY fecha_subida DESC',
            [usuarioId]
        );
        return res.status(200).json(fotos);
    } catch (error) {
        console.error('Error al obtener portafolio:', error);
        return res.status(500).json({ mensaje: 'Error al consultar portafolio' });
    }
};

// POST: Subir una nueva foto al portafolio
exports.subirFotoPortafolio = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        if (!req.file) {
            return res.status(400).json({ mensaje: 'No se envió ninguna imagen' });
        }

        const subida = await new Promise((resolve, reject) => {
            cloudinary.uploader.upload_stream(
                {
                    folder: 'servify/portafolio',
                    resource_type: 'image',
                    transformation: [
                        { width: 1280, height: 1280, crop: 'limit' },
                        { quality: 'auto', fetch_format: 'auto' }
                    ]
                },
                (err, result) => (err ? reject(err) : resolve(result))
            ).end(req.file.buffer);
        });

        const [resultado] = await db.query(
            'INSERT INTO portafolio_tecnico (id_tecnico, foto_url) VALUES (?, ?)',
            [usuarioId, subida.secure_url]
        );

        return res.status(201).json({
            mensaje: 'Foto agregada exitosamente',
            foto: { id: resultado.insertId, foto_url: subida.secure_url }
        });
    } catch (error) {
        console.error('Error al subir foto:', error);
        return res.status(500).json({ mensaje: 'Error al guardar la foto en el portafolio' });
    }
};

// DELETE: Eliminar una foto específica del portafolio
exports.eliminarFotoPortafolio = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;
        const { fotoId } = req.params;

        const [resultado] = await db.query(
            'DELETE FROM portafolio_tecnico WHERE id = ? AND id_tecnico = ?',
            [fotoId, usuarioId]
        );
        if (resultado.affectedRows === 0) {
            return res.status(404).json({ mensaje: 'Foto no encontrada o sin permiso' });
        }
        return res.status(200).json({ mensaje: 'Foto eliminada con éxito' });
    } catch (error) {
        console.error('Error al eliminar foto:', error);
        return res.status(500).json({ mensaje: 'Error al eliminar la foto' });
    }
};

// ========================================================
// ELIMINAR CUENTA (CLIENTE Y TÉCNICO)
// ========================================================

exports.eliminarCuenta = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;

        const [usuario] = await db.query(
            'SELECT rol, foto_url FROM usuarios WHERE id = ?',
            [usuarioId]
        );

        if (usuario.length === 0) {
            return res.status(404).json({ mensaje: 'Usuario no encontrado' });
        }

        const { rol, foto_url } = usuario[0];

        if (rol === 'tecnico' || rol === 'prestador') {
            try {
                const [fotosPortafolio] = await db.query(
                    'SELECT foto_url FROM portafolio_tecnico WHERE id_tecnico = ?',
                    [usuarioId]
                );

                fotosPortafolio.forEach(foto => {
                    const rutaFoto = path.join(__dirname, '../..', foto.foto_url);
                    if (fs.existsSync(rutaFoto)) {
                        fs.unlinkSync(rutaFoto);
                    }
                });
            } catch (errorDb) {
                console.log('Aviso: Omisión del borrado físico del portafolio:', errorDb.message);
            }
        }

        if (foto_url && !foto_url.includes('default') && !foto_url.startsWith('http')) {
            const rutaFotoPerfil = path.join(__dirname, '../..', foto_url);
            if (fs.existsSync(rutaFotoPerfil)) {
                fs.unlinkSync(rutaFotoPerfil);
            }
        }

        try {
            await db.query('DELETE FROM portafolio_tecnico WHERE id_tecnico = ?', [usuarioId]);
        } catch (errCascade) {
            console.log('Tabla de portafolio sin registros o inexistente al purgar.');
        }

        const [resultado] = await db.query('DELETE FROM usuarios WHERE id = ?', [usuarioId]);

        if (resultado.affectedRows === 0) {
            return res.status(400).json({ mensaje: 'No se pudo eliminar el usuario' });
        }

        console.log(`Usuario con ID ${usuarioId} (${rol}) eliminado de forma permanente.`);

        return res.status(200).json({
            mensaje: 'Tu cuenta, historial y todos tus archivos han sido eliminados de forma permanente de Servify.'
        });

    } catch (error) {
        console.error('Error al eliminar cuenta:', error);
        return res.status(500).json({ mensaje: 'Error interno al procesar la eliminación de la cuenta' });
    }
};

// GET: Obtener reseñas del usuario
exports.obtenerResenasUsuario = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;

        const query = `
            SELECT r.id, r.autor_id, r.destinatario_id, r.calificacion, r.comentario, r.creado_en,
                   u.nombre AS nombre_cliente
            FROM resenas r
            JOIN usuarios u ON r.autor_id = u.id
            WHERE r.destinatario_id = ?
            ORDER BY r.creado_en DESC
        `;

        const [resenas] = await db.query(query, [usuarioId]);
        return res.status(200).json(resenas);
    } catch (error) {
        console.error("Error al obtener reseñas del usuario:", error);
        return res.status(500).json({ mensaje: "Error al obtener las reseñas" });
    }
};

// POST: Subir o actualizar foto de perfil (con detección y recorte facial en Cloudinary)
exports.subirFotoPerfil = async (req, res) => {
    try {
        const usuarioId = req.usuario.id;

        if (!req.file) {
            return res.status(400).json({ mensaje: 'No se envió ninguna imagen' });
        }

        // Subimos a Cloudinary aplicando enfoque automático en el rostro
        const subida = await new Promise((resolve, reject) => {
            cloudinary.uploader.upload_stream(
                {
                    folder: 'servify/perfiles',
                    resource_type: 'image',
                    transformation: [
                        { width: 512, height: 512, crop: 'fill', gravity: 'face' },
                        { quality: 'auto', fetch_format: 'auto' }
                    ]
                },
                (err, result) => (err ? reject(err) : resolve(result))
            ).end(req.file.buffer);
        });

        // Actualizamos la columna foto_url en la tabla usuarios
        await db.query(
            'UPDATE usuarios SET foto_url = ? WHERE id = ?',
            [subida.secure_url, usuarioId]
        );

        return res.status(200).json({
            mensaje: 'Foto de perfil actualizada exitosamente',
            foto_url: subida.secure_url
        });

    } catch (error) {
        console.error('Error al subir foto de perfil:', error);
        return res.status(500).json({
            mensaje: 'Error al guardar la foto de perfil',
            detalle: error.message
        });
    }
};