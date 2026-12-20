/** Envía el email de recuperación con Resend. Sin RESEND_API_KEY no envía nada (desarrollo y tests). */
export type SendResetEmail = (to: string, link: string) => Promise<void>;

export const sendResetEmail: SendResetEmail = async (to, link) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) return console.warn('RESEND_API_KEY no está definida: no se envía el email de recuperación');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? 'Sobres <onboarding@resend.dev>',
      to,
      subject: 'Recupera tu contraseña de Sobres',
      text: `Abre este enlace para elegir una contraseña nueva (caduca en 1 hora):\n\n${link}\n\nSi no lo has pedido tú, ignora este mensaje: tu contraseña no ha cambiado.`,
    }),
  });
  if (!res.ok) throw new Error(`Resend respondió ${res.status}`);
};
