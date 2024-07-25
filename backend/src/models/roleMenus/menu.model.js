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
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
menuSchema.plugin(toJSON);
menuSchema.plugin(autoPopulate);

/**
 * @typedef Menu
 */
const Menu = mongoose.model('Menu', menuSchema);

module.exports = { Menu, menuSchema };
