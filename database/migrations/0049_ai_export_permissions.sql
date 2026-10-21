ALTER TABLE access_grants DROP CONSTRAINT access_grants_action_check;
ALTER TABLE access_grants ADD CONSTRAINT access_grants_action_check CHECK(action IN ('projects.create','projects.read','projects.manage','access.manage','works.read','works.write','works.approve','audit.read','works.export','ai.run'));
