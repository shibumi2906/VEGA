CREATE EXTENSION IF NOT EXISTS pg_trgm VERSION '1.6';
CREATE INDEX search_documents_trigram ON search_documents USING gin(normalized gin_trgm_ops);
UPDATE search_documents SET normalized=lower(normalize(content,NFKC));
