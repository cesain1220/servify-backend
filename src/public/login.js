const form = document.getElementById('adminLoginForm');
const message = document.getElementById('loginMessage');
const submitButton = document.getElementById('submitButton');

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Validando…';

    const formData = new FormData(form);
    const correo = String(formData.get('correo') || '').trim();
    const password = String(formData.get('password') || '');

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo, password })
        });
        const data = await response.json();

        if (!response.ok || !data.token) {
            throw new Error(data.message || data.mensaje || 'No se pudo iniciar sesión. Revisa tus credenciales.');
        }

        if (String(data.usuario?.rol || '').toLowerCase() !== 'admin') {
            throw new Error('Esta cuenta no tiene permisos de administrador.');
        }

        localStorage.setItem('servify_bi_api', window.location.origin);
        localStorage.setItem('servify_bi_token', data.token);
        window.location.assign('/bi');
    } catch (error) {
        message.textContent = error.message || 'No se pudo conectar con el servidor. Inténtalo de nuevo.';
        message.hidden = false;
        submitButton.disabled = false;
        submitButton.textContent = 'Iniciar sesión';
    }
});
