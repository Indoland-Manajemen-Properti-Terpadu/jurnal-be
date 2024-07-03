function path(root: string, sublink: string) {
  return `${root}${sublink}`;
}

const ROOTS_DASHBOARD = '/dashboard';
const ROOTS_APPS = '/apps';
const ROOTS_RESULT_REPORT = '/result-report';
const ROOTS_PAGES = '/pages';
const ROOTS_PROJECTS = '/projects';
const ROOTS_ORDERS = '/orders';
const ROOTS_INVOICES = '/invoices'; 
const ROOTS_TASKS = '/tasks';
const ROOTS_CALENDAR = '/calendar';
const ROOTS_AUTH = '/authentication';
const ROOTS_ERRORS = '/error';
const ROOTS_CHANGELOG = '/changelog';
const ROOTS_SETTING = '/setting';
const ROOTS_ABOUT = '/pages/about';

export const PATH_DASHBOARD = {
  root: ROOTS_DASHBOARD,
  dashboard: path(ROOTS_DASHBOARD, '/main-dashboard'),
  resultReport: {
    all: path(ROOTS_DASHBOARD, ROOTS_RESULT_REPORT + '/list'),
    sample: path(ROOTS_DASHBOARD, ROOTS_RESULT_REPORT + `/details/`),
    invoice_details: (id: string): string => path(ROOTS_DASHBOARD, ROOTS_RESULT_REPORT + `/details/${id}`),
  },
};

export const PATH_APPS = {
  root: ROOTS_APPS,
  calendar: path(ROOTS_APPS, '/calendar'),
  chat: path(ROOTS_APPS, '/chat'),
  invoices: {
    all: path(ROOTS_APPS, ROOTS_INVOICES + '/list'),
    sample: path(ROOTS_APPS, ROOTS_INVOICES + `/details/`),
    invoice_details: (id: string): string => path(ROOTS_APPS, ROOTS_INVOICES + `/details/${id}`),
  },
  orders: path(ROOTS_APPS, '/orders'),
  profile: path(ROOTS_APPS, '/profile'),
  projects: path(ROOTS_APPS, '/projects'),
  settings: path(ROOTS_APPS, '/settings'),
  tasks: path(ROOTS_APPS, '/tasks'),
};

export const PATH_PAGES = {
  root: ROOTS_PAGES,
  pricing: path(ROOTS_PAGES, '/pricing'),
  blank: path(ROOTS_PAGES, '/blank'),
};

export const PATH_PROJECTS = {
  root: ROOTS_PROJECTS,
};

export const PATH_ORDERS = {
  root: ROOTS_ORDERS,
};

export const PATH_INVOICES = {
  root: ROOTS_INVOICES,
  invoices: {
    all: path(ROOTS_INVOICES, '/list'),
    sample: path(ROOTS_INVOICES, `/details/`),
    invoice_details: (id: string): string => path(ROOTS_INVOICES, `/details/${id}`),
  },
};

export const PATH_TASKS = {
  root: ROOTS_TASKS,
};

export const PATH_CALENDAR = {
  root: ROOTS_CALENDAR,
};

export const PATH_AUTH = {
  root: ROOTS_AUTH,
  signin: path(ROOTS_AUTH, '/signin'),
  signup: path(ROOTS_AUTH, '/signup'),
  passwordReset: path(ROOTS_AUTH, '/password-reset'),
  clerk: path(ROOTS_AUTH, '/clerk'),
  auth0: path(ROOTS_AUTH, '/auth0'),
};

export const PATH_START = {
  root: 'https://mantine-analytics-dashboard-docs.netlify.app/getting-started',
};

export const PATH_DOCS = {
  root: 'https://mantine-analytics-dashboard-docs.netlify.app/',
};

export const PATH_CHANGELOG = {
  root: ROOTS_CHANGELOG,
};

export const PATH_GITHUB = {
  org: 'https://github.com/design-sparx',
  repo: 'https://github.com/design-sparx/mantine-analytics-dashboard',
};

export const PATH_SETTING = {
  root: ROOTS_SETTING,
  companyProfile: path(ROOTS_SETTING, '/company-profile'),
  userManagement: path(ROOTS_SETTING, '/user-management'),
  roleManagement: path(ROOTS_SETTING, '/role-management'),
};

export const PATH_ABOUT = {
  root: ROOTS_ABOUT,
};
