-- Avisos al móvil u ordenador (Web Push, gratis: sin servicio de pago). Claves VAPID generadas por el propio Worker la
-- primera vez y guardadas aquí (nunca salen de D1 salvo la pública); suscripciones por dispositivo; y en cada aviso,
-- cuándo se envió (o se descartó por no haber dispositivos). Los avisos anteriores a esta migración no se envían.
CREATE TABLE push_vapid (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  public_key  TEXT NOT NULL,   -- punto P-256 sin comprimir, base64url (applicationServerKey)
  private_jwk TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_ok_at  INTEGER,
  failures    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

ALTER TABLE notifications ADD COLUMN pushed_at INTEGER;
UPDATE notifications SET pushed_at = 0;
CREATE INDEX notifications_push_pending ON notifications(created_at) WHERE pushed_at IS NULL;
