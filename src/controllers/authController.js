const db = require('../db'); // Subimos un nivel para encontrar db.js
const { enviarCodigoRecuperacion } = require('../services/emailService');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

exports.registrarUsuario = async (req, res) => {
    const { nombre, correo, password, telefono, rol, especialidad, id_categoria } = req.body || {};
    if (
        typeof nombre !== 'string' || !nombre.trim() ||
        typeof correo !== 'string' || !correo.trim() ||
        typeof password !== 'string' || !password
    ) {
        return res.status(400).json({ error: 'Nombre, correo y contraseña son obligatorios.' });
    }

    const nombreLimpio = nombre.trim();
    const correoLimpio = correo.trim().toLowerCase();
    const rolAsignado = String(rol || 'cliente').trim().toLowerCase();
    if (!['cliente', 'tecnico', 'trabajador', 'profesional', 'ambos'].includes(rolAsignado)) {
        return res.status(400).json({ error: 'El tipo de cuenta no es válido.' });
    }

    let categoriaId = null;
    let categoriaAsignada = null;
    const esTecnico = ['tecnico', 'trabajador', 'profesional', 'ambos'].includes(rolAsignado);
    const categoriaSolicitada = typeof especialidad === 'string' ? especialidad.trim() : '';
    const tieneIdCategoria = id_categoria !== undefined && id_categoria !== null && String(id_categoria).trim() !== '';

    if (esTecnico && (tieneIdCategoria || categoriaSolicitada)) {
        try {
            let categorias;
            if (tieneIdCategoria) {
                const id = Number(id_categoria);
                if (!Number.isInteger(id) || id < 1) {
                    return res.status(400).json({ error: 'La especialidad seleccionada no es válida.' });
                }
                [categorias] = await db.query('SELECT id, nombre FROM categorias WHERE id = ? LIMIT 1', [id]);
            } else {
                [categorias] = await db.query('SELECT id, nombre FROM categorias WHERE LOWER(nombre) = LOWER(?) LIMIT 1', [categoriaSolicitada]);
            }

            if (categorias.length) {
                categoriaId = categorias[0].id;
                categoriaAsignada = categorias[0].nombre;
            } else if (tieneIdCategoria) {
                return res.status(400).json({ error: 'La especialidad seleccionada ya no está disponible.' });
            } else {
                categoriaAsignada = categoriaSolicitada;
            }
        } catch (error) {
            console.error('Error al validar la especialidad del usuario:', error);
            return res.status(500).json({ error: 'No se pudo validar la especialidad.' });
        }
    }

    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [correoExistente] = await connection.query('SELECT id FROM usuarios WHERE LOWER(correo) = ? LIMIT 1', [correoLimpio]);
        if (correoExistente.length > 0) {
            await connection.rollback();
            return res.status(400).json({ error: 'El correo electrónico ya está registrado.' });
        }

        const salt = await bcrypt.genSalt(10);
        const passwordEncriptada = await bcrypt.hash(password, salt);
        const queryInsert = `
            INSERT INTO usuarios (nombre, correo, password, telefono, rol)
            VALUES (?, ?, ?, ?, ?)
        `;
        const [resultado] = await connection.query(queryInsert, [
            nombreLimpio,
            correoLimpio,
            passwordEncriptada,
            typeof telefono === 'string' && telefono.trim() ? telefono.trim() : null,
            rolAsignado
        ]);

        const nuevoId = resultado.insertId;
        if (categoriaId) {
            await connection.query(
                'INSERT INTO tecnico_categorias (usuario_id, categoria_id) VALUES (?, ?)',
                [nuevoId, categoriaId]
            );
        }

        await connection.commit();

        const token = jwt.sign(
            { id: nuevoId, correo: correoLimpio, rol: rolAsignado },
            process.env.JWT_SECRET || 'clave_secreta_servify',
            { expiresIn: '30d' }
        );

        return res.status(201).json({
            mensaje: 'Usuario registrado con éxito',
            token: token,
            usuario: {
                id: nuevoId,
                nombre: nombreLimpio,
                correo: correoLimpio,
                telefono: typeof telefono === 'string' && telefono.trim() ? telefono.trim() : null,
                rol: rolAsignado,
                especialidad: categoriaAsignada
            }
        });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Error al revertir el registro del usuario:', rollbackError);
            }
        }
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ error: 'El correo electrónico ya está registrado.' });
        }
        console.error('Error al registrar usuario:', error);
        return res.status(500).json({ error: 'Error interno en el servidor.' });
    } finally {
        if (connection) connection.release();
    }
};

exports.iniciarSesion = async (req, res) => {
    const { correo, password } = req.body;
    const correoNormalizado = typeof correo === 'string' ? correo.trim().toLowerCase() : '';

    if (!correoNormalizado || !password) {
        return res.status(400).json({ success: false, message: 'Correo y contraseña requeridos' });
    }

    try {
        // Busca usuario por correo junto con su categoría si es técnico
        const queryUsuario = `
            SELECT 
                u.*, 
                c.id AS categoria_id,
                c.nombre AS especialidad
            FROM usuarios u
            LEFT JOIN tecnico_categorias tc ON u.id = tc.usuario_id
            LEFT JOIN categorias c ON tc.categoria_id = c.id
            WHERE LOWER(u.correo) = ?
            LIMIT 1
        `;

        const [usuarios] = await db.query(queryUsuario, [correoNormalizado]);
        if (usuarios.length === 0) {
            return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
        }

        const usuario = usuarios[0];

        // Comparar contraseña con el hash de la base de datos
        const passwordValida = await bcrypt.compare(password, usuario.password);
        if (!passwordValida) {
            return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
        }

        // Genera token JWT
        const token = jwt.sign(
            { id: usuario.id, correo: usuario.correo, rol: usuario.rol },
            process.env.JWT_SECRET || 'clave_secreta_servify',
            { expiresIn: '30d' }
        );

        // Limpia password antes de responder
        delete usuario.password;

        return res.status(200).json({
            success: true,
            message: 'Inicio de sesión exitoso',
            token: token,
            usuario: usuario
        });

    } catch (error) {
        console.error('Error al iniciar sesión:', error);
        return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
};

// Solicitar código de recuperación de contraseña 
exports.solicitarRecuperacion = async (req, res) => {
    try {
        const { correo } = req.body;

        if (!correo) {
            return res.status(400).json({ mensaje: "El correo es obligatorio." });
        }

        const [usuarios] = await db.query(
            "SELECT id FROM usuarios WHERE correo = ?",
            [correo.trim()]
        );

        if (usuarios.length === 0) {
            return res.status(404).json({ mensaje: "No existe una cuenta registrada con ese correo." });
        }

        const codigo = Math.floor(100000 + Math.random() * 900000).toString();

        await db.query(
            "UPDATE usuarios SET codigo_recuperacion = ?, codigo_expiracion = NULL WHERE correo = ?",
            [codigo, correo.trim()]
        );

        await enviarCodigoRecuperacion(correo.trim(), codigo);

        return res.status(200).json({
            mensaje: "Código de recuperación enviado con éxito a tu correo."
        });

    } catch (error) {
        console.error("Error al solicitar recuperación:", error);
        return res.status(500).json({
            mensaje: "Ocurrió un error al enviar el código de recuperación."
        });
    }
};

// Validar código OTP antes de avanzar al paso de contraseñas
exports.verificarCodigoOtp = async (req, res) => {
    try {
        const { correo, codigo } = req.body;

        if (!correo || !codigo) {
            return res.status(400).json({ mensaje: "El correo y el código son obligatorios." });
        }

        const [usuarios] = await db.query(
            "SELECT id, codigo_recuperacion FROM usuarios WHERE correo = ?",
            [correo.trim()]
        );

        if (usuarios.length === 0) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        const usuario = usuarios[0];

        if (!usuario.codigo_recuperacion || usuario.codigo_recuperacion !== codigo.trim()) {
            return res.status(400).json({ mensaje: "El código ingresado es incorrecto." });
        }

        return res.status(200).json({ mensaje: "Código verificado exitosamente." });

    } catch (error) {
        console.error("Error al verificar código OTP:", error);
        return res.status(500).json({ mensaje: "Error interno al verificar el código." });
    }
};

// Restablecer contraseña con el código recibido
exports.restablecerPassword = async (req, res) => {
    try {
        const { correo, codigo, nuevaPassword } = req.body;

        if (!correo || !codigo || !nuevaPassword) {
            return res.status(400).json({
                mensaje: "El correo, el código y la nueva contraseña son obligatorios."
            });
        }

        const [usuarios] = await db.query(
            "SELECT id, codigo_recuperacion FROM usuarios WHERE correo = ?",
            [correo.trim()]
        );

        if (usuarios.length === 0) {
            return res.status(404).json({ mensaje: "Usuario no encontrado." });
        }

        const usuario = usuarios[0];

        if (!usuario.codigo_recuperacion || usuario.codigo_recuperacion !== codigo.trim()) {
            return res.status(400).json({ mensaje: "El código ingresado es incorrecto." });
        }

        const salt = await bcrypt.genSalt(10);
        const passwordEncriptada = await bcrypt.hash(nuevaPassword, salt);

        await db.query(
            `UPDATE usuarios 
             SET password = ?, codigo_recuperacion = NULL, codigo_expiracion = NULL 
             WHERE id = ?`,
            [passwordEncriptada, usuario.id]
        );

        return res.status(200).json({
            mensaje: "Contraseña actualizada exitosamente. Ya puedes iniciar sesión."
        });

    } catch (error) {
        console.error("Error al restablecer contraseña:", error);
        return res.status(500).json({
            mensaje: "Ocurrió un error al intentar cambiar la contraseña."
        });
    }
};