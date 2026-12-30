const dotenv = require('dotenv');
const path = require('path');
const Joi = require('joi');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const envVarsSchema = Joi.object()
  .keys({
    NODE_ENV: Joi.string().valid('production', 'development', 'test').required(),
    PORT: Joi.number().default(3000),
    ENABLE_SITE_RESET: Joi.boolean().default(false).description('explicitly expose the superadmin site reset router'),
    MONGODB_URL: Joi.string().required().description('Mongo DB url'),
    MONGODB_DEBUG: Joi.boolean().default(false),
    JWT_SECRET: Joi.string().required().description('JWT secret key'),
    JWT_ACCESS_EXPIRATION_MINUTES: Joi.number().default(30).description('minutes after which access tokens expire'),
    JWT_REFRESH_EXPIRATION_DAYS: Joi.number().default(30).description('days after which refresh tokens expire'),
    JWT_RESET_PASSWORD_EXPIRATION_MINUTES: Joi.number()
      .default(10)
      .description('minutes after which reset password token expires'),
    JWT_VERIFY_EMAIL_EXPIRATION_MINUTES: Joi.number()
      .default(10)
      .description('minutes after which verify email token expires'),
    SMTP_HOST: Joi.string().description('server that will send the emails'),
    SMTP_PORT: Joi.number().description('port to connect to the email server'),
    SMTP_USERNAME: Joi.string().description('username for email server'),
    SMTP_PASSWORD: Joi.string().description('password for email server'),
    EMAIL_FROM: Joi.string().description('the from field in the emails sent by the app'),
    APP_BASE_URL: Joi.string().uri().allow('').description('base url of the frontend, used for links in emails'),
    MIGRATION_VERSION: Joi.string().required().description('migration version'),
    MIGRATION_LOG: Joi.boolean().description('enable migration log'),
    OAUTH_PROVIDER_URL: Joi.string().uri().default('https://proapps.id'),
    OAUTH_CLIENT_ID: Joi.string().allow(''),
    OAUTH_CLIENT_SECRET: Joi.string().allow(''),
    OAUTH_REDIRECT_URI: Joi.string().uri().allow(''),
    API_TOKEN: Joi.string().description('Master API token for external app consumption'),
    API_TOKEN_ALLOWED_IPS: Joi.string()
      .allow('')
      .description('comma separated IPs/CIDRs allowed to use the API token (required in production)'),
    PROAPPS_API_URL: Joi.string().uri().allow('').description('proapps api base, e.g. https://proapps.id/api/v1'),
    PROAPPS_API_TOKEN: Joi.string()
      .allow('')
      .description('shared secret proapps expects in x-api-token (ACCOUNTING_INBOUND_TOKEN there)'),
    SITE_MANAGER_EMAILS: Joi.string()
      .allow('')
      .description('comma separated emails allowed to manage sites (default: the platform owner)'),
    EXPOSE_ERROR_STACK: Joi.boolean()
      .default(false)
      .description('send the stack trace in error answers (local development only)'),
    TRUST_PROXY: Joi.number().integer().min(0).description('number of reverse proxy hops in front of the app'),
    INCOME_TAX_ACCOUNT_NUMBERS: Joi.string()
      .allow('')
      .description('comma separated account numbers of the income tax expense section of the profit & loss'),
    REPORT_WORKER_THREADS: Joi.number()
      .integer()
      .min(0)
      .default(1)
      .description('worker threads for heavy reports (aging/receivables, general ledger); 0 = run them inline'),
    REPORT_WORKER_CONCURRENCY: Joi.number().integer().min(1).default(4).description('report tasks at once per thread'),
    REPORT_WORKER_MAX_QUEUE: Joi.number()
      .integer()
      .min(1)
      .default(50)
      .description('report tasks waiting for a thread before new ones get 503'),
    REPORT_WORKER_TIMEOUT_MS: Joi.number().integer().min(1000).default(120000).description('report task time limit'),
    REPORT_WORKER_IDLE_MS: Joi.number()
      .integer()
      .min(1000)
      .default(600000)
      .description('idle time before a report thread is stopped to free memory'),
    REPORT_WORKER_MAX_OLD_GEN_MB: Joi.number().integer().min(64).empty('').description('heap limit of a report thread (MB)'),
    REPORT_WORKER_DB_POOL_SIZE: Joi.number().integer().min(1).default(5).description('MongoDB pool size per thread'),
  })
  .unknown();

const { value: envVars, error } = envVarsSchema.prefs({ errors: { label: 'key' } }).validate(process.env);

if (error) {
  throw new Error(`Config validation error: ${error.message}`);
}

module.exports = {
  env: envVars.NODE_ENV,
  enableSiteReset: envVars.ENABLE_SITE_RESET,
  // the stack shows server paths: only when asked for AND in development, so a copied .env cannot leak it
  exposeErrorStack: envVars.NODE_ENV === 'development' && envVars.EXPOSE_ERROR_STACK,
  port: envVars.PORT,
  mongoose: {
    debug: envVars.MONGODB_DEBUG,
    url: envVars.MONGODB_URL,
    options: {
      //
    },
  },
  jwt: {
    secret: envVars.JWT_SECRET,
    accessExpirationMinutes: envVars.JWT_ACCESS_EXPIRATION_MINUTES,
    refreshExpirationDays: envVars.JWT_REFRESH_EXPIRATION_DAYS,
    resetPasswordExpirationMinutes: envVars.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
    verifyEmailExpirationMinutes: envVars.JWT_VERIFY_EMAIL_EXPIRATION_MINUTES,
  },
  email: {
    smtp: {
      host: envVars.SMTP_HOST,
      port: envVars.SMTP_PORT,
      auth: {
        user: envVars.SMTP_USERNAME,
        pass: envVars.SMTP_PASSWORD,
      },
    },
    from: envVars.EMAIL_FROM,
  },
  appBaseUrl: (envVars.APP_BASE_URL || '').replace(/\/+$/, ''),
  migration: {
    version: envVars.MIGRATION_VERSION,
    log: envVars.MIGRATION_LOG || false,
  },
  oauth: {
    providerUrl: envVars.OAUTH_PROVIDER_URL,
    clientId: envVars.OAUTH_CLIENT_ID,
    clientSecret: envVars.OAUTH_CLIENT_SECRET,
    redirectUri: envVars.OAUTH_REDIRECT_URI,
  },
  apiToken: envVars.API_TOKEN,
  apiTokenAllowedIps: (envVars.API_TOKEN_ALLOWED_IPS || '')
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean),
  proapps: {
    apiUrl: envVars.PROAPPS_API_URL,
    apiToken: envVars.PROAPPS_API_TOKEN,
  },
  // limited rollout of "Manage Sites": only these users may use it, whatever their role
  siteManagerEmails: (envVars.SITE_MANAGER_EMAILS || 'aldimdiansyah@gmail.com')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  trustProxy: envVars.TRUST_PROXY,
  // PSAK 46: current and deferred income tax are shown after the profit before income tax; final income tax (8-20004)
  // is not one of them. Empty = the default of the chart of accounts (8-20002, 8-20003).
  incomeTaxAccountNumbers: (envVars.INCOME_TAX_ACCOUNT_NUMBERS || '')
    .split(',')
    .map((number) => number.trim())
    .filter(Boolean),
  // heavy read-only reports run in worker threads so they do not block other requests (src/workers/report.pool.js)
  reportWorker: {
    threads: envVars.NODE_ENV === 'test' ? 0 : envVars.REPORT_WORKER_THREADS,
    concurrency: envVars.REPORT_WORKER_CONCURRENCY,
    maxQueue: envVars.REPORT_WORKER_MAX_QUEUE,
    timeoutMs: envVars.REPORT_WORKER_TIMEOUT_MS,
    idleTimeoutMs: envVars.REPORT_WORKER_IDLE_MS,
    maxOldGenerationSizeMb: envVars.REPORT_WORKER_MAX_OLD_GEN_MB,
    dbPoolSize: envVars.REPORT_WORKER_DB_POOL_SIZE,
  },
};
