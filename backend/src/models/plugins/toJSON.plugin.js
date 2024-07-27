/* eslint-disable no-param-reassign */

/**
 * A mongoose schema plugin which applies the following in the toJSON transform call:
 *  - removes __v, createdAt, updatedAt, and any path that has private: true
 *  - replaces _id with id and places it at the top
 */

const deleteAtPath = (obj, path, index) => {
  if (index === path.length - 1) {
    delete obj[path[index]];
    return;
  }
  deleteAtPath(obj[path[index]], path, index + 1);
};

const toJSON = (schema) => {
  let transform;
  if (schema.options.toJSON && schema.options.toJSON.transform) {
    transform = schema.options.toJSON.transform;
  }

  schema.options.toJSON = Object.assign(schema.options.toJSON || {}, {
    transform(doc, ret, options) {
      Object.keys(schema.paths).forEach((path) => {
        if (schema.paths[path].options && schema.paths[path].options.private) {
          deleteAtPath(ret, path.split('.'), 0);
        }
      });

      // Create a new object with id at the top
      const newObj = { id: ret._id.toString() };

      // Delete original _id and __v fields
      delete ret._id;
      delete ret.__v;

      // Optionally delete createdAt and updatedAt fields
      // delete ret.createdAt;
      // delete ret.updatedAt;

      // Copy remaining fields to the new object
      Object.assign(newObj, ret);

      if (transform) {
        return transform(doc, newObj, options);
      }

      return newObj;
    },
  });
};

module.exports = toJSON;
