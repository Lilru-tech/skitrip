-- Precio medio diario de los carburantes (Ministerio para la Transición Ecológica, servicio REST público de precios en
-- gasolineras) por provincia. Sirve de referencia para el combustible del presupuesto; cada viaje decide si lo usa.
-- Solo añade una tabla: compatible hacia atrás.
CREATE TABLE fuel_prices (
  day             TEXT NOT NULL,                       -- YYYY-MM-DD (fecha de los precios según el Ministerio)
  province        TEXT NOT NULL,                       -- código INE de provincia, p. ej. '43' (Tarragona)
  product         TEXT NOT NULL CHECK (product IN ('diesel', 'gasoline95')),
  avg_millis      INTEGER NOT NULL CHECK (avg_millis > 0),   -- milésimas de euro por litro (1,459 €/l = 1459)
  min_millis      INTEGER NOT NULL CHECK (min_millis > 0),
  stations        INTEGER NOT NULL CHECK (stations > 0),
  fetched_at      INTEGER NOT NULL,
  PRIMARY KEY (province, product, day)
);
