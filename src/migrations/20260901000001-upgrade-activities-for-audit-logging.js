'use strict';

const NEW_COLUMNS = [
  ['actor_role', (Sequelize) => ({ type: Sequelize.STRING(100), allowNull: true })],
  ['status', (Sequelize) => ({ type: Sequelize.STRING(20), allowNull: false, defaultValue: 'SUCCESS' })],
  ['error_reason', (Sequelize) => ({ type: Sequelize.STRING(255), allowNull: true })],
  ['ip_address', (Sequelize) => ({ type: Sequelize.STRING(64), allowNull: true })],
  ['user_agent', (Sequelize) => ({ type: Sequelize.STRING(512), allowNull: true })],
  ['request_id', (Sequelize) => ({ type: Sequelize.STRING(64), allowNull: true })],
];

const INDEXES = [
  { name: 'activities_resource_type_id_idx', fields: ['target_type', 'target_id'] },
  { name: 'activities_user_id_idx', fields: ['user_id'] },
  { name: 'activities_action_idx', fields: ['action'] },
  { name: 'activities_created_at_idx', fields: ['created_at'] },
  { name: 'activities_status_idx', fields: ['status'] },
  { name: 'activities_request_id_idx', fields: ['request_id'] },
];

function indexFieldKey(fields) {
  return fields.join(',');
}

function existingFieldKey(index) {
  return (index.fields || [])
    .map((field) => field.attribute || field.name)
    .join(',');
}

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. Widen action column to accommodate structured UPPER_SNAKE_CASE event names
    await queryInterface.changeColumn('activities', 'action', {
      type: Sequelize.STRING(100),
      allowNull: false,
    });

    // 2. Add new audit columns only if missing (idempotent)
    const tableInfo = await queryInterface.describeTable('activities');
    for (const [columnName, factory] of NEW_COLUMNS) {
      if (!tableInfo[columnName]) {
        await queryInterface.addColumn('activities', columnName, factory(Sequelize));
      }
    }

    // 3. Enforce valid status values via CHECK constraint
    await queryInterface.sequelize.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'chk_activities_status'
            AND conrelid = 'activities'::regclass
        ) THEN
          ALTER TABLE activities
          ADD CONSTRAINT chk_activities_status
          CHECK (status IN ('SUCCESS', 'FAILURE'));
        END IF;
      END $$;
    `);

    // 4. Add missing indexes without duplicating existing equivalent indexes
    const existingIndexes = await queryInterface.showIndex('activities');
    for (const idx of INDEXES) {
      const targetKey = indexFieldKey(idx.fields);
      const hasName = existingIndexes.some((ex) => ex.name === idx.name);
      const hasEquivalent = existingIndexes.some((ex) => existingFieldKey(ex) === targetKey);
      if (!hasName && !hasEquivalent) {
        await queryInterface.addIndex('activities', idx.fields, { name: idx.name });
      }
    }
  },

  async down(queryInterface, Sequelize) {
    // Drop only the indexes created by this migration
    const existingIndexes = await queryInterface.showIndex('activities');
    for (const idx of [...INDEXES].reverse()) {
      if (existingIndexes.some((ex) => ex.name === idx.name)) {
        await queryInterface.removeIndex('activities', idx.name);
      }
    }

    // Drop CHECK constraint
    await queryInterface.sequelize.query(`
      ALTER TABLE activities
      DROP CONSTRAINT IF EXISTS chk_activities_status;
    `);

    // Remove added columns if present
    const tableInfo = await queryInterface.describeTable('activities');
    for (const [columnName] of [...NEW_COLUMNS].reverse()) {
      if (tableInfo[columnName]) {
        await queryInterface.removeColumn('activities', columnName);
      }
    }

    // Revert action column width safely if no rows exceed 50 chars
    try {
      await queryInterface.changeColumn('activities', 'action', {
        type: Sequelize.STRING(50),
        allowNull: false,
      });
    } catch {
      // Leave widened if existing audit rows contain action names > 50 characters
    }
  },
};
