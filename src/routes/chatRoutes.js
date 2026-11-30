const express = require('express');
const router = express.Router();
const {
    listarConversaciones,
    obtenerMensajes,
    marcarLeidos,
    vaciarChat,
    eliminarConversacion,
    cancelarAcuerdoDesdeChat,
    listarLlamadas
} = require('../controllers/chatController');
const { obtenerTokenLlamada } = require('../controllers/llamadasController');
const authMiddleware = require('../middlewares/authMiddleware');

router.get('/llamadas', authMiddleware, listarLlamadas);
router.get('/conversaciones', authMiddleware, listarConversaciones);
router.get('/conversaciones/:id/mensajes', authMiddleware, obtenerMensajes);
router.put('/conversaciones/:id/leidos', authMiddleware, marcarLeidos);
router.put('/conversaciones/:id/vaciar', authMiddleware, vaciarChat);
router.put('/conversaciones/:id/cancelar-acuerdo', authMiddleware, cancelarAcuerdoDesdeChat);
router.delete('/conversaciones/:id', authMiddleware, eliminarConversacion);
router.get('/conversaciones/:id/token-llamada', authMiddleware, (req, res) => {
    req.params.conversacionId = req.params.id;
    return obtenerTokenLlamada(req, res);
});

module.exports = router;