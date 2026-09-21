/**
 * Round a number to a specific number of decimal places.
 * Using Number.EPSILON to ensure things like 1.005 round correctly to 1.01.
 * 
 * @param {number} value - The number to round
 * @param {number} precision - Number of decimal places
 * @returns {number}
 */
const round = (value, precision = 0) => {
  const multiplier = Math.pow(10, precision || 0);
  return Math.round((Number(value) + Number.EPSILON) * multiplier) / multiplier;
};

module.exports = {
  round,
};
