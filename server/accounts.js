// Eliminación de cuenta (por el usuario o por el admin).
import { one, run, tx, log, maskEmail } from './db.js';

export function deleteAccount(userId, by) {
  return tx(() => {
    const user = one('SELECT * FROM users WHERE id=?', userId);
    if (!user) return false;
    // Los pedidos se conservan ANÓNIMOS (valor, fecha, referencia) para contabilidad.
    run('UPDATE orders SET user_id=NULL, user_email=NULL, user_name=NULL WHERE user_id=?', userId);
    // El resto (sesiones, cartas, mensajes, notificaciones, alertas) cae en cascada.
    run('DELETE FROM users WHERE id=?', userId);
    log('cuenta_eliminada', userId, { correo: maskEmail(user.email), por: by });
    return true;
  });
}
