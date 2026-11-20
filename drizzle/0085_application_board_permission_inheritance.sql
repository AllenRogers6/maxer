ALTER TABLE application_adapters
ADD COLUMN inherits_permission_defaults INTEGER NOT NULL DEFAULT 1 CHECK (inherits_permission_defaults IN (0, 1));
