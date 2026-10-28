/* eslint-disable import/no-extraneous-dependencies */
/* eslint-disable no-console */
const _ = require('lodash');
const mongoose = require('mongoose');
const { toJSON, autoPopulate } = require('./plugins');

const menuSchema = mongoose.Schema(
  {
    menuId: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
      unique: true,
    },
    name: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
    },
    parentMenuId: {
      type: mongoose.Schema.Types.String,
    },
    // plain-language explanation shown in the role management UI
    description: {
      type: mongoose.Schema.Types.String,
      trim: true,
    },
    // what each right means for this menu, shown as a hint on the permission matrix
    actions: {
      create: { type: mongoose.Schema.Types.String, trim: true },
      read: { type: mongoose.Schema.Types.String, trim: true },
      update: { type: mongoose.Schema.Types.String, trim: true },
      delete: { type: mongoose.Schema.Types.String, trim: true },
    },
    enabled: {
      type: [mongoose.Schema.Types.String],
      enum: ['c', 'r', 'u', 'd'],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
menuSchema.plugin(toJSON);
menuSchema.plugin(autoPopulate);

// Define a static method to group menus by parentMenuId
menuSchema.statics.getMenusByParent = async function () {
  try {
    const parentMenus = await this.find({ parentMenuId: null });
    const childMenus = await this.find({ $and: [{ parentMenuId: { $ne: null } }, { parentMenuId: { $ne: '' } }] });
    const groupedChildMenus = _.groupBy(childMenus, 'parentMenuId');

    const result = parentMenus.map((parentMenu) => {
      const menus = groupedChildMenus[parentMenu.menuId] || undefined;
      return {
        ...parentMenu.toJSON(),
        menus,
      };
    });

    return result;
  } catch (error) {
    console.error(error);
    throw error;
  }
};

/**
 * @typedef Menu
 */
const Menu = mongoose.model('Menu', menuSchema);

module.exports = { Menu, menuSchema };
