const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const {
    crearReporteUsuario,
    obtenerMisReportes,
    responderReporte,
    obtenerTodosReportesAdmin
} = require('../controllers/reportesController');

const isAdmin = (req, res, next) => {
    if (String(req.usuario?.rol || '').toLowerCase() !== 'admin') {
        return res.status(403).json({ success: false, message: 'Acceso solo para administradores' });
    }
    next();
};

router.post('/', authMiddleware, crearReporteUsuario);
router.get('/mios', authMiddleware, obtenerMisReportes);
router.post('/:id/responder', authMiddleware, responderReporte);
router.get('/admin', authMiddleware, isAdmin, obtenerTodosReportesAdmin);

module.exports = router;