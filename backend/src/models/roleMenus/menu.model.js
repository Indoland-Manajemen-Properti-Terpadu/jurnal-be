const mongoose = require('mongoose');
const { toJSON } = require('./plugins');

const menuSchema = mongoose.Schema(
  {
    menuId: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
    },
    name: {
      type: mongoose.Schema.Types.String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
menuSchema.plugin(toJSON);

/**
 * @typedef Menu
 */
const Menu = mongoose.model('Menu', menuSchema);

module.exports = { Menu, menuSchema };
