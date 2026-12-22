/* eslint-disable no-param-reassign */
/* eslint-disable no-return-assign */
const mongoose = require('mongoose');
const validator = require('validator');
const bcrypt = require('bcryptjs');
const { toJSON, paginate, autoPopulate } = require('./plugins');
const { roles } = require('../config/roles');

const userSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      validate(value) {
        if (!validator.isEmail(value)) {
          throw new Error('Invalid email');
        }
      },
    },
    password: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      validate(value) {
        if (!value.match(/\d/) || !value.match(/[a-zA-Z]/)) {
          throw new Error('Password must contain at least one letter and one number');
        }
      },
      private: true, // used by the toJSON plugin
    },
    role: {
      type: String,
      enum: roles,
      default: 'user',
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      required: true,
      autopopulate: true,
    },
    accessRole: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'AccessRole',
        autopopulate: true,
      },
    ],
    // inactive users cannot log in or use existing tokens (undefined counts as active)
    isActive: {
      type: Boolean,
      default: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    external_user_id: {
      type: String,
      trim: true,
    },
    proapps_linked: {
      type: Boolean,
      default: false,
    },
    // ID of the site in the external OAuth provider, mirrored from the user
    // record returned by the provider.  Enables quick cross-reference without
    // a separate Site lookup.
    external_site_id: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Ensure each external OAuth user is linked at most once per tenant/site.
// Must be a partial index: `sparse` does not help on a compound index (`site` is always set), so
// every local user without `external_user_id` would collide as `{ external_user_id: null, site }`.
userSchema.index(
  { external_user_id: 1, site: 1 },
  { unique: true, partialFilterExpression: { external_user_id: { $type: 'string' } } }
);

// add plugin that converts mongoose to json
userSchema.plugin(toJSON);
userSchema.plugin(paginate);
userSchema.plugin(autoPopulate);

/**
 * Check if email is taken
 * @param {string} email - The user's email
 * @param {ObjectId} [excludeUserId] - The id of the user to be excluded
 * @returns {Promise<boolean>}
 */
userSchema.statics.isEmailTaken = async function (email, excludeUserId) {
  const user = await this.findOne({ email, _id: { $ne: excludeUserId } });
  return !!user;
};

/**
 * Check if password matches the user's password
 * @param {string} password
 * @returns {Promise<boolean>}
 */
userSchema.methods.isPasswordMatch = async function (password) {
  const user = this;
  return bcrypt.compare(password, user.password);
};

userSchema.pre('save', async function (next) {
  const user = this;
  if (user.isModified('password')) {
    user.password = await bcrypt.hash(user.password, 8);
  }
  next();
});

async function preUpdate(next) {
  const update = this.getUpdate();

  // Check if password is being modified
  if (update && update.password) {
    update.password = await bcrypt.hash(update.password, 8);
  }

  if (update && update.$set && update.$set.password) {
    update.$set.password = await bcrypt.hash(update.$set.password, 8);
  }

  next();
}

userSchema.pre('updateOne', preUpdate);
userSchema.pre('updateMany', preUpdate);
userSchema.pre('findOneAndUpdate', preUpdate);
userSchema.pre('findByIdAndUpdate', preUpdate);
userSchema.pre('update', preUpdate);

// Custom method to merge menuAccessRolePermissions
userSchema.methods.mergeMenuAccessRolePermissions = function () {
  const mergedPermissions = {};
  this.accessRole.forEach((role) => {
    if (role.menuAccessRolePermission) {
      role.menuAccessRolePermission.forEach((perm) => {
        if (perm && perm.menu) {
          const { menuId } = perm.menu;
          if (!mergedPermissions[menuId]) {
            mergedPermissions[menuId] = {
              menu: perm.menu,
              create: perm.create,
              read: perm.read,
              update: perm.update,
              delete: perm.delete,
            };
          } else {
            mergedPermissions[menuId].create = mergedPermissions[menuId].create || perm.create;
            mergedPermissions[menuId].read = mergedPermissions[menuId].read || perm.read;
            mergedPermissions[menuId].update = mergedPermissions[menuId].update || perm.update;
            mergedPermissions[menuId].delete = mergedPermissions[menuId].delete || perm.delete;
          }
        }
      });
    }
  });

  return Object.values(mergedPermissions);
};

async function mergePermissionsMiddleware(doc) {
  if (doc) {
    if (Array.isArray(doc)) {
      // Lean query results are plain objects and do not have schema instance methods.
      doc.forEach(
        (d) =>
          d &&
          d.accessRole &&
          typeof d.mergeMenuAccessRolePermissions === 'function' &&
          (d.mergedPermissions = d.mergeMenuAccessRolePermissions())
      );
    } else if (doc?.accessRole && typeof doc.mergeMenuAccessRolePermissions === 'function') {
      doc.mergedPermissions = doc.mergeMenuAccessRolePermissions();
    }
  }
}

userSchema.post('find', mergePermissionsMiddleware);
userSchema.post('findOne', mergePermissionsMiddleware);
userSchema.post('findById', mergePermissionsMiddleware);
userSchema.post('findOneAndUpdate', mergePermissionsMiddleware);
userSchema.post('findOneAndReplace', mergePermissionsMiddleware);
userSchema.post('findByIdAndUpdate', mergePermissionsMiddleware);

/**
 * @typedef User
 */
const User = mongoose.model('User', userSchema);

module.exports = { User, userSchema };
