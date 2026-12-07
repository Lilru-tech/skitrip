-- DATOS SINTÉTICOS SOLO PARA E2E (test/e2e/.state). No representan estaciones, rutas ni precios reales.
-- Todos los nombres llevan «(sintético)». Se aplican sobre la D1 local de pruebas en cada ejecución.
INSERT INTO origins (id, name, lat, lon) VALUES ('tarragona', 'Tarragona', 41.1189, 1.2445), ('sabadell', 'Sabadell', 41.5463, 2.1086);

INSERT INTO areas (id, name, kind, country, region, lat, lon, official_total_km, total_km_source, vibe_score, apres_score, notes) VALUES
  ('e2e-dominio', 'Dominio Alfa (sintético)', 'domain', 'ES', 'Pirineo sintético', 42.30, 1.90, 120, 'e2e', 8, 7, 'Dominio conjunto de prueba.'),
  ('e2e-alfa-norte', 'Alfa Norte (sintético)', 'resort', 'ES', 'Pirineo sintético', 42.31, 1.91, 70, 'e2e', 7, 6, NULL),
  ('e2e-alfa-sur', 'Alfa Sur (sintético)', 'resort', 'ES', 'Pirineo sintético', 42.29, 1.89, 50, 'e2e', 6, 5, NULL),
  ('e2e-beta', 'Beta (sintético)', 'resort', 'AD', 'Andorra sintética', 42.55, 1.60, 90, 'e2e', 9, 9, NULL),
  ('e2e-lejana', 'Gamma Lejana (sintético)', 'resort', 'FR', 'Alpes sintéticos', 45.30, 6.50, 300, 'e2e', 9, 8, NULL),
  ('e2e-sin-ruta', 'Delta Sin Ruta (sintético)', 'resort', 'ES', 'Pirineo sintético', 42.70, 0.90, NULL, NULL, NULL, NULL, NULL),
  -- Cierre confirmado sin km publicados (como Ordino Arcalís fuera de temporada), sin ofertas automáticas.
  ('e2e-cerrada', 'Épsilon Cerrada (sintético)', 'resort', 'AD', 'Andorra sintética', 42.63, 1.50, 30, 'e2e', 7, 6, NULL);

INSERT INTO area_links (parent_id, child_id, relation) VALUES ('e2e-dominio', 'e2e-alfa-norte', 'member'), ('e2e-dominio', 'e2e-alfa-sur', 'member');

INSERT INTO routes (origin_id, area_id, access_name, road_km, duration_min, source, checked_on, validated, notes) VALUES
  ('tarragona', 'e2e-dominio', 'Acceso Alfa', 190, 150, 'manual', '2026-09-01', 1, NULL),
  ('tarragona', 'e2e-alfa-norte', 'Alfa Norte', 195, 155, 'manual', '2026-09-01', 1, NULL),
  ('tarragona', 'e2e-alfa-sur', 'Alfa Sur', 185, 145, 'manual', '2026-09-01', 1, NULL),
  ('tarragona', 'e2e-beta', 'Beta', 250, 190, 'manual', '2026-09-01', 0, 'Pendiente de validar (sintético).'),
  ('tarragona', 'e2e-lejana', 'Gamma', 780, 480, 'manual', '2026-09-01', 1, NULL),
  ('tarragona', 'e2e-cerrada', '(punto de la estación en el catálogo)', 215, 211, 'OSRM (OpenStreetMap), router.project-osrm.org', '2026-10-01', 0, NULL),
  ('sabadell', 'e2e-dominio', 'Acceso Alfa', 150, 120, 'manual', '2026-09-01', 1, NULL),
  ('sabadell', 'e2e-alfa-norte', 'Alfa Norte', 155, 125, 'manual', '2026-09-01', 1, NULL),
  ('sabadell', 'e2e-alfa-sur', 'Alfa Sur', 145, 115, 'manual', '2026-09-01', 1, NULL),
  ('sabadell', 'e2e-beta', 'Beta', 200, 160, 'manual', '2026-09-01', 1, NULL),
  ('sabadell', 'e2e-lejana', 'Gamma', 740, 450, 'manual', '2026-09-01', 1, NULL);

INSERT INTO sources (id, area_id, scope_area_id, kind, provider, url, method, fields, priority, status, checked_on, limitations, adapter) VALUES
  ('e2e-dominio-snow', 'e2e-dominio', 'e2e-dominio', 'snow', 'official', 'https://example.invalid/alfa', 'html', '["open_km","total_km"]', 10, 'verified', '2026-09-01', 'Fuente sintética.', 'e2e'),
  ('e2e-beta-snow', 'e2e-beta', 'e2e-beta', 'snow', 'official', 'https://example.invalid/beta', 'html', '["open_km","total_km"]', 10, 'unverified', '2026-09-01', NULL, 'e2e'),
  ('e2e-lejana-snow', 'e2e-lejana', 'e2e-lejana', 'snow', 'official', 'https://example.invalid/gamma', 'html', '["open_km","total_km","source_date"]', 10, 'unverified', '2026-09-01', NULL, 'e2e'),
  ('e2e-cerrada-snow', 'e2e-cerrada', 'e2e-cerrada', 'snow', 'official', 'https://example.invalid/epsilon', 'html', '["op_status","open_runs","source_date"]', 10, 'unverified', '2026-09-01', NULL, 'e2e'),
  ('e2e-cerrada-offers', 'e2e-cerrada', 'e2e-cerrada', 'offers', 'esquiades', 'https://example.invalid/ofertas-epsilon', 'playwright', '["offer_cards"]', 20, 'unverified', '2026-09-01', NULL, 'e2e'),
  ('e2e-beta-offers', 'e2e-beta', 'e2e-beta', 'offers', 'esquiades', 'https://example.invalid/ofertas', 'html', '["price"]', 20, 'broken', '2026-09-01', 'Adaptador roto (sintético).', 'e2e'),
  -- Fuente de ofertas para el recorrido de avisos (extracción → ingesta → aviso → «Marcar todos»).
  ('e2e-alfa-sur-offers', 'e2e-alfa-sur', 'e2e-alfa-sur', 'offers', 'estiber', 'https://example.invalid/ofertas-alfa', 'html', '["price"]', 20, 'unverified', '2026-09-01', 'Fuente sintética.', 'estiber-cards');

INSERT INTO source_health (source_id, last_attempt_at, last_success_at, last_status, last_error, consecutive_fail) VALUES
  ('e2e-dominio-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, 'ok', NULL, 0),
  ('e2e-beta-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, CAST(strftime('%s','now') AS INTEGER) * 1000 - 5 * 86400000, 'error', 'HTTP 503 (sintético)', 3),
  ('e2e-beta-offers', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, NULL, 'error', 'Selector no encontrado (sintético)', 9);

-- Nieve: dominio fresco (hace 1 h) con historial; Beta desactualizada (hace 5 días); sin datos para el resto.
INSERT INTO snow_observations (id, area_id, source_id, observed_at, source_date, op_status, open_km, total_km, content_hash, extractor) VALUES
  ('e2e-s1', 'e2e-dominio', 'e2e-dominio-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, NULL, 'open', 85, 120, 'h1', 'e2e'),
  ('e2e-s2', 'e2e-dominio', 'e2e-dominio-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 86400000 - 3600000, NULL, 'open', 80, 120, 'h2', 'e2e'),
  ('e2e-s3', 'e2e-dominio', 'e2e-dominio-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 2 * 86400000 - 3600000, NULL, 'partial', 60, 120, 'h3', 'e2e'),
  ('e2e-s4', 'e2e-beta', 'e2e-beta-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 5 * 86400000, NULL, 'open', 40, 90, 'h4', 'e2e'),
  -- Gamma: capturada hace 1 h, pero la fuente publica un parte de hace 7 días.
  ('e2e-s5', 'e2e-lejana', 'e2e-lejana-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, date('now', '-7 days'), 'partial', 200, 300, 'h5', 'e2e'),
  -- Épsilon: parte de hoy, cerrada, sin km publicados (open_km y total_km NULL).
  ('e2e-s6', 'e2e-cerrada', 'e2e-cerrada-snow', CAST(strftime('%s','now') AS INTEGER) * 1000 - 3600000, date('now'), 'closed_confirmed', NULL, NULL, 'h6', 'e2e'),
  -- Beta: un parte de una temporada pasada (10/02/2025) para el comparador de km entre años; no es el último de la fuente.
  ('e2e-s7', 'e2e-beta', 'e2e-beta-snow', 1739181600000, '2025-02-10', 'open', 30, 90, 'h7', 'e2e');

-- Beta: una copia archivada (sintética) del 12/02/2016 con fecha de copia, para el comparador de km.
INSERT INTO km_archive_observations (area_id, obs_date, date_basis, op_status, open_km, total_km, provider, original_url, archive_url, captured_at, extractor, imported_at) VALUES
  ('e2e-beta', '2016-02-12', 'copy', 'open', 55, 90, 'esquiades', 'https://example.invalid/estado', 'https://web.archive.org/web/20160212120000/https://example.invalid/estado', 1455278400000, 'e2e', 0);

INSERT INTO legacy_import_files (id, kind, file_name, sha256, bytes, records, imported_at) VALUES ('e2e-legacy', 'open_km_history', 'sintetico.json', 'e2e-sha', 1, 1, 0);
INSERT INTO legacy_snow_observations (file_id, legacy_resort_id, obs_date, open_km, total_km, anomalies, scope_area_id) VALUES
  ('e2e-legacy', 'beta', '2026-02-10', 0, 90, '["cero posiblemente «-»"]', 'e2e-beta'),
  ('e2e-legacy', 'beta', '2026-02-11', 0, 90, '["zero_ambiguous","total_mismatch_catalog"]', 'e2e-beta');

INSERT OR IGNORE INTO providers (id, name, base_url, enabled) VALUES ('esquiades', 'Esquiades', 'https://example.invalid', 0), ('estiber', 'Estiber', 'https://example.invalid', 0);
INSERT INTO offers (id, provider_id, hotel_name_raw, area_id, modality, forfait_included, check_in, check_out, nights, adults, board, url, identity_hash, first_seen_at) VALUES
  ('e2e-o1', 'esquiades', 'Hotel Uno (sintético)', 'e2e-beta', 'lodging', 'no', '2027-01-15', '2027-01-17', 2, 2, 'AD', 'https://example.invalid/o1', 'e2e-o1', 0),
  ('e2e-o2', 'estiber', 'Apartamentos Dos (sintético)', 'e2e-beta', 'lodging_forfait', 'yes', '2027-02-05', '2027-02-07', 2, 4, 'SA', 'https://example.invalid/o2', 'e2e-o2', 0),
  ('e2e-o3', 'estiber', 'Hostal Tres (sintético)', 'e2e-beta', 'lodging', 'unknown', NULL, NULL, 2, 2, NULL, 'https://example.invalid/o3', 'e2e-o3', 0),
  ('e2e-o4', 'estiber', 'Hotel Cuatro (sintético)', 'e2e-beta', 'lodging', 'unknown', NULL, NULL, 2, 2, NULL, 'https://example.invalid/o4', 'e2e-o4', 0);
INSERT INTO offer_observations (id, offer_id, scenario_id, observed_at, price_kind, amount_cents, unit, availability, extractor, content_hash, warnings) VALUES
  ('e2e-ob1', 'e2e-o1', NULL, CAST(strftime('%s','now') AS INTEGER) * 1000 - 7200000, 'advertised_from', 8900, 'per_person', 'available', 'e2e', 'c1', NULL),
  ('e2e-ob2', 'e2e-o2', NULL, CAST(strftime('%s','now') AS INTEGER) * 1000 - 7200000, 'advertised_from', 31000, 'per_room', 'unknown', 'e2e', 'c2', NULL),
  ('e2e-ob3', 'e2e-o3', NULL, CAST(strftime('%s','now') AS INTEGER) * 1000 - 7200000, 'advertised_from', 7000, 'per_person', 'available', 'e2e', 'c3', '["Precio orientativo aunque no diga «desde»: la tarjeta no declara fechas y ocupación completas."]'),
  ('e2e-ob4', 'e2e-o4', NULL, CAST(strftime('%s','now') AS INTEGER) * 1000 - 7200000, 'advertised_from', 9500, 'per_person', 'available', 'e2e', 'c4', '["La tarjeta menciona forfait y «solo alojamiento/sin forfait» a la vez: forfait desconocido."]');

-- Hoja antigua (sintético): compra recuperable y un comentario publicado por administración.
INSERT INTO legacy_shopping_items (id, file_id, row_hash, name, quantity_text, price_text, legacy_person_name, extra_json) VALUES
  ('e2e-ls1', 'e2e-legacy', 'e2e-ls-h1', 'Leche (hoja sintética)', '6', '5,40', NULL, NULL),
  ('e2e-ls2', 'e2e-legacy', 'e2e-ls-h2', 'Pan de molde (hoja sintética)', '2', NULL, NULL, NULL);
INSERT INTO legacy_comments (id, file_id, row_hash, legacy_author_name, legacy_resort_id, body, created_at_text, published) VALUES
  ('e2e-lc1', 'e2e-legacy', 'e2e-lc-h1', 'Pepe', 'e2e-beta', 'Buena nieve polvo por la mañana (sintético).', '2025-02-01', 1);
-- Cuenta de administración SOLO de pruebas (emulador de Auth): el test crea en el emulador la cuenta con este UID.
-- En producción el rol se da por UID real con el workflow «v2 · administración» (docs/DEPLOY.md).
INSERT INTO users (id, firebase_uid, alias, alias_norm, email, role, status, tokens_valid_after, created_at, updated_at) VALUES
  ('e2e-admin', 'e2eAdminUid0000000000001', 'admin-e2e', 'admin-e2e', 'admin-e2e@example.test', 'admin', 'active', 0, 0, 0);

-- Acceso de llegada para el origen personalizado: Épsilon sin acceso en coche (como Vall de Núria).
INSERT INTO area_access (area_id, name, lat, lon, mode, note, source) VALUES
  ('e2e-dominio', 'Aparcamiento Alfa (sintético)', 42.305, 1.905, 'car', NULL, 'e2e'),
  ('e2e-cerrada', 'Cremallera Épsilon (sintético)', 42.40, 1.55, 'rack_railway', 'Sin acceso en coche: se sube en cremallera (sintético).', 'e2e');

-- Pistas y variedad (sintético). Catálogo: Alfa Norte con desglose completo, Alfa Sur sin desglose (el dominio no tiene
-- cifra propia y suma las dos), Beta con un desglose que no cuadra (no puntúa), Épsilon y Gamma con desglose; Delta sin
-- fila. Parte: el dominio publica abiertas por color en su parte de hace 1 h.
INSERT INTO area_runs (area_id, total, green, blue, red, black, basis, comparable, season, source_date, checked_on, source_url, map_url, limitations) VALUES
  ('e2e-alfa-norte', 40, 10, 12, 12, 6, 'aggregate', 1, '2025-26', NULL, '2026-10-19', 'https://example.invalid/alfa-norte-ficha', 'https://example.invalid/alfa-norte-plano.pdf', 'Ficha sintética.'),
  ('e2e-alfa-sur', 30, NULL, NULL, NULL, NULL, 'aggregate', 1, NULL, NULL, '2026-10-19', 'https://example.invalid/alfa-sur-ficha', NULL, 'Solo una cifra, sin desglose (sintético).'),
  ('e2e-beta', 60, 20, 20, 20, 10, 'aggregate', 1, NULL, '2026-09-30', '2026-10-19', 'https://example.invalid/beta-ficha', NULL, 'El desglose publicado suma 70 (sintético).'),
  ('e2e-cerrada', 25, 5, 8, 8, 4, 'individual', 1, NULL, '2026-10-01', '2026-10-19', 'https://example.invalid/epsilon-listado', NULL, NULL),
  ('e2e-lejana', 120, 30, 40, 30, 20, 'aggregate', 1, NULL, NULL, '2026-10-19', 'https://example.invalid/gamma-ficha', NULL, NULL);
UPDATE snow_observations SET open_runs = 52, total_runs = 70, open_runs_by_colour = '{"green":15,"blue":18,"red":14,"black":5}', total_runs_by_colour = '{"green":18,"blue":22,"red":20,"black":10}' WHERE id = 'e2e-s1';

-- Ficha: datos fijos con fuente (Alfa Norte) y sin ellos (el resto), y web oficial sintética.
UPDATE areas SET official_url = 'https://example.invalid/alfa-norte', facts_json = '{"base_m":1700,"top_m":2450,"lifts":12,"snowmaking":null,"source":"Fuente sintética","source_url":"https://example.invalid/fuente","checked_on":"2026-12-07"}' WHERE id = 'e2e-alfa-norte';
