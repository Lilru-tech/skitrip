-- Datos fijos de la ficha (cotas, remontes, nieve artificial) con su fuente y fecha de consulta, como JSON del
-- catálogo curado (data/catalog.json → areas[].facts). NULL = sin dato verificado: la ficha lo dice, no se rellena.
ALTER TABLE areas ADD COLUMN facts_json TEXT;
