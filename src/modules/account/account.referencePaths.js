/** Mongo update path for an account reference, with an override for arrays nested inside objects. */
const referenceUpdatePath = ({ path, arrayPath, updatePath }) => {
  if (updatePath) return updatePath;
  if (!arrayPath) return path;
  return `${arrayPath
    .split('.')
    .map((part, index, parts) => `${part}.${index === parts.length - 1 ? '$[el]' : '$[]'}`)
    .join('.')}.${path}`;
};

module.exports = { referenceUpdatePath };
