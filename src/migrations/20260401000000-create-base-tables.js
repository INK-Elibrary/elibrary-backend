'use strict';

/**
 * Baseline migration: Creates the core E-Library tables and junction tables
 * on a fresh database so subsequent migrations can run cleanly.
 *
 * Safe on existing databases — skips any table that already exists.
 * Columns and tables introduced by later migrations (feedbacks, 2FA, OAuth,
 * pdf_urls, video/audio URLs, shares, reading features, user preferences)
 * are intentionally left to their respective migrations.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const rawTables = await queryInterface.showAllTables();
    const existingTables = new Set(
      rawTables.map((t) => (typeof t === 'string' ? t : t.tableName))
    );

    async function createTableIfMissing(name, attributes, indexes = []) {
      if (existingTables.has(name)) {
        console.log(`  ⏭  Table already exists: ${name} — skipping`);
        return;
      }

      await queryInterface.createTable(name, attributes);
      existingTables.add(name);

      for (const index of indexes) {
        await queryInterface.addIndex(name, index.fields, index.options || {});
      }
    }

    await createTableIfMissing('users', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      avatar: {
        type: Sequelize.STRING(500),
        allowNull: true,
        defaultValue: null,
      },
      username: {
        type: Sequelize.STRING(50),
        allowNull: false,
        unique: true,
      },
      email: {
        type: Sequelize.STRING(256),
        allowNull: false,
        unique: true,
      },
      password: {
        type: Sequelize.STRING(256),
        allowNull: false,
      },
      student_id: {
        type: Sequelize.STRING(50),
        allowNull: true,
        unique: true,
      },
      first_name: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      last_name: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      is_deleted: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    await createTableIfMissing('roles', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
    });

    await createTableIfMissing('permissions', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
    });

    await createTableIfMissing('authors', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      name_kh: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      biography: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      website: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
    });

    await createTableIfMissing('editors', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      name_kh: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      biography: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      website: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
    });

    await createTableIfMissing('categories', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
        unique: true,
      },
      name_kh: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
    });

    await createTableIfMissing('publishers', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      name_kh: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      address: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      contact_email: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
    });

    await createTableIfMissing('material_types', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      name_kh: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
    });

    await createTableIfMissing('departments', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      code: {
        type: Sequelize.STRING(50),
        allowNull: false,
        unique: true,
      },
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      name_kh: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
    });

    await createTableIfMissing(
      'books',
      {
        id: {
          type: Sequelize.BIGINT,
          primaryKey: true,
          autoIncrement: true,
        },
        title: {
          type: Sequelize.STRING(500),
          allowNull: false,
        },
        title_kh: {
          type: Sequelize.STRING(500),
          allowNull: true,
        },
        isbn: {
          type: Sequelize.STRING(20),
          allowNull: true,
          unique: true,
        },
        publication_year: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        cover_url: {
          type: Sequelize.STRING(500),
          allowNull: true,
        },
        pdf_url: {
          type: Sequelize.STRING(500),
          allowNull: true,
        },
        pages: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        views: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        downloads: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
        language: {
          type: Sequelize.STRING(10),
          allowNull: true,
          defaultValue: null,
        },
        publisher_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        category_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        department_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        type_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        is_active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        is_deleted: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      },
      [
        { fields: ['is_deleted', 'is_active'] },
        { fields: ['category_id'] },
        { fields: ['publisher_id'] },
        { fields: ['department_id'] },
        { fields: ['type_id'] },
        { fields: ['views'] },
        { fields: ['created_at'] },
        { fields: ['publication_year'] },
      ]
    );

    await createTableIfMissing(
      'downloads',
      {
        id: {
          type: Sequelize.BIGINT,
          primaryKey: true,
          autoIncrement: true,
        },
        user_id: {
          type: Sequelize.BIGINT,
          allowNull: false,
        },
        book_id: {
          type: Sequelize.BIGINT,
          allowNull: false,
        },
        downloaded_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        ip_address: {
          type: Sequelize.STRING(45),
          allowNull: true,
        },
      },
      [
        { fields: ['user_id'] },
        { fields: ['book_id'] },
        { fields: ['downloaded_at'] },
      ]
    );

    await createTableIfMissing('settings', {
      key: {
        type: Sequelize.STRING(100),
        primaryKey: true,
        allowNull: false,
      },
      value: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      group: {
        type: Sequelize.STRING(50),
        allowNull: true,
        defaultValue: 'general',
      },
      type: {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: 'string',
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    await createTableIfMissing(
      'activities',
      {
        id: {
          type: Sequelize.BIGINT,
          primaryKey: true,
          autoIncrement: true,
        },
        user_id: {
          type: Sequelize.BIGINT,
          allowNull: true,
        },
        action: {
          type: Sequelize.STRING(50),
          allowNull: false,
        },
        target_id: {
          type: Sequelize.BIGINT,
          allowNull: true,
        },
        target_name: {
          type: Sequelize.STRING(255),
          allowNull: true,
        },
        target_type: {
          type: Sequelize.STRING(50),
          allowNull: false,
        },
        metadata: {
          type: Sequelize.JSON,
          allowNull: true,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      },
      [
        { fields: ['user_id'] },
        { fields: ['created_at'] },
        { fields: ['action'] },
        { fields: ['target_type'] },
      ]
    );

    await createTableIfMissing(
      'reviews',
      {
        id: {
          type: Sequelize.BIGINT,
          primaryKey: true,
          autoIncrement: true,
        },
        book_id: {
          type: Sequelize.BIGINT,
          allowNull: false,
        },
        user_id: {
          type: Sequelize.BIGINT,
          allowNull: false,
        },
        rating: {
          type: Sequelize.INTEGER,
          allowNull: false,
        },
        comment: {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        is_deleted: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
        },
      },
      [
        { fields: ['book_id', 'is_deleted'] },
        { fields: ['user_id'] },
        { fields: ['created_at'] },
      ]
    );

    await createTableIfMissing('push_subscriptions', {
      id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        autoIncrement: true,
      },
      user_id: {
        type: Sequelize.BIGINT,
        allowNull: true,
      },
      endpoint: {
        type: Sequelize.TEXT,
        allowNull: false,
        unique: true,
      },
      keys: {
        type: Sequelize.JSON,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    // ── Junction tables ───────────────────────────────────────────────────────
    await createTableIfMissing('users_roles', {
      user_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      role_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
    });

    await createTableIfMissing('roles_permissions', {
      role_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      permission_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
    });

    await createTableIfMissing('users_permissions', {
      user_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      permission_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
    });

    await createTableIfMissing('books_authors', {
      book_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      author_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      is_primary_author: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    });

    await createTableIfMissing('books_editors', {
      book_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
      editor_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
    });

    await createTableIfMissing('publishers_books', {
      publisher_id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        allowNull: false,
      },
      book_id: {
        type: Sequelize.BIGINT,
        primaryKey: true,
        allowNull: false,
      },
    });
  },

  async down(queryInterface) {
    const tablesInDropOrder = [
      'publishers_books',
      'books_editors',
      'books_authors',
      'users_permissions',
      'roles_permissions',
      'users_roles',
      'push_subscriptions',
      'reviews',
      'activities',
      'settings',
      'downloads',
      'books',
      'departments',
      'material_types',
      'publishers',
      'categories',
      'editors',
      'authors',
      'permissions',
      'roles',
      'users',
    ];

    for (const table of tablesInDropOrder) {
      await queryInterface.dropTable(table);
    }
  },
};
