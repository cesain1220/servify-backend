const { BrevoClient } = require('@getbrevo/brevo');

// Se configura Brevo con la API key que está en el .env
const brevo = new BrevoClient({
    apiKey: process.env.BREVO_API_KEY,
});

// Función que manda el correo de recuperación
async function enviarCodigoRecuperacion(correoDestino, codigo) {
    // Título del correo (entidades HTML para evitar problemas de encoding)
    const subject = "C&oacute;digo de recuperaci&oacute;n - Servify";

    // Cuerpo del correo
    const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 450px; margin: auto; padding: 20px; border: 1px solid #E2E8F0; border-radius: 8px;">
            <h2 style="color: #238668; text-align: center;">Servify</h2>
            <p>Hola,</p>
            <p>Has solicitado restablecer tu contrase&ntilde;a. Tu c&oacute;digo de verificaci&oacute;n es:</p>
            <div style="text-align: center; margin: 25px 0;">
                <span style="background-color: #E8F5F1; color: #238668; font-size: 28px; font-weight: bold; letter-spacing: 5px; padding: 10px 20px; border-radius: 6px;">
                    ${codigo}
                </span>
            </div>
            <p style="color: #64748B; font-size: 13px;">Este c&oacute;digo vence en 15 minutos. Si no lo pediste, ignora este mensaje.</p>
        </div>
    `;

    // Quien envía el correo (definido en .env)
    const sender = {
        name: "Soporte Servify",
        email: process.env.EMAIL_REMITENTE
    };

    // Destinatario
    const to = [{ email: correoDestino }];

    // Brevo hace el envío por internet
    return await brevo.transactionalEmails.sendTransacEmail({
        subject,
        htmlContent,
        sender,
        to
    });
}

module.exports = { enviarCodigoRecuperacion };