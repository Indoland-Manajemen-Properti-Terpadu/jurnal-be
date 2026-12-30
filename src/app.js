const express = require('express');
const helmet = require('helmet');
const xss = require('xss-clean');
const mongoSanitize = require('express-mongo-sanitize');
const compression = require('compression');
const cors = require('cors');
const passport = require('passport');
const httpStatus = require('http-status');
const config = require('./config/config');
const morgan = require('./config/morgan');
const { jwtStrategy } = require('./config/passport');
const { authLimiter } = require('./middlewares/rateLimiter');
const routesV1 = require('./routes/v1');
const routesV2 = require('./routes/v2');
const { errorConverter, errorHandler } = require('./middlewares/error');
const ApiError = require('./utils/ApiError');

const app = express();

// make `req.ip` reflect the real client IP when running behind reverse proxies
if (config.trustProxy !== undefined) {
  app.set('trust proxy', config.trustProxy);
}

if (config.env !== 'test') {
  app.use(morgan.successHandler);
  app.use(morgan.errorHandler);
}

// set security HTTP headers
app.use(helmet());

// parse json request body
// A 5,000-account budget expands to 60,000 monthly inputs. Keep the default limit for other APIs.
app.use('/v1/budgets', express.json({ limit: '10mb' }));
app.use(express.json());

// parse urlencoded request body
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static('uploads'));

// sanitize request data
app.use(xss());
app.use(mongoSanitize());

// gzip compression
app.use(compression());

// enable cors
// Content-Disposition carries the export file name; browsers hide it from scripts unless exposed
const corsOptions = { exposedHeaders: ['Content-Disposition'] };
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// jwt authentication
app.use(passport.initialize());
passport.use('jwt', jwtStrategy);

// limit repeated failed requests to auth endpoints
if (config.env === 'production') {
  app.use('/v1/auth', authLimiter);
}

// v1 api routes
app.use('/v1', routesV1);
app.use('/v2', routesV2);

// send back a 404 error for any unknown api request
app.use((req, res, next) => {
  next(new ApiError(httpStatus.NOT_FOUND, 'Not found'));
});

// convert error to ApiError, if needed
app.use(errorConverter);

// handle error
app.use(errorHandler);

module.exports = app;
