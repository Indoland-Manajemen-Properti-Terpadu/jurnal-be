/**
 * `performedBy` value for actions made through the external-app API token (`x-api-token`, proapps).
 * It is stored as-is in the journal audit log, so changing it needs a data migration.
 */
const API_ACTOR = 'Proapps';

/** Value stored before the actor was renamed; only the migration still refers to it. */
const LEGACY_API_ACTOR = 'API';

module.exports = { API_ACTOR, LEGACY_API_ACTOR };
