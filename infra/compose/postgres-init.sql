-- Only the isolated VEGA instance mounts this file, on its first initialization.
CREATE DATABASE vega_test OWNER vega_operator;
CREATE DATABASE vega_migration_test OWNER vega_operator;
COMMENT ON DATABASE vega_test IS 'VEGA disposable integration-test database; synthetic data only';
