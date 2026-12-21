module.exports = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setupNodeGlobals.js'],
  testEnvironmentOptions: {
    NODE_ENV: 'test',
  },
  restoreMocks: true,
  // Jest 26 cannot resolve `node:`-prefixed core modules (mongoose and its driver use them)
  resolver: '<rootDir>/tests/jestResolver.js',
  coveragePathIgnorePatterns: ['node_modules', 'src/config', 'src/app.js', 'tests'],
  coverageReporters: ['text', 'lcov', 'clover', 'html'],
};
