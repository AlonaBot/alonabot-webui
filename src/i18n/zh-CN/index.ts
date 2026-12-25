import accounts from './accounts.json';
import auth from './auth.json';
import common from './common.json';
import conversations from './conversations.json';
import errors from './errors.json';
import logs from './logs.json';
import models from './models.json';
import overview from './overview.json';
import permissions from './permissions.json';
import plugins from './plugins.json';
import profiles from './profiles.json';
import settings from './settings.json';
import shell from './shell.json';
import users from './users.json';

export const ui = {
  ...accounts,
  ...auth,
  ...common,
  ...conversations,
  ...errors,
  ...logs,
  ...models,
  ...overview,
  ...permissions,
  ...plugins,
  ...profiles,
  ...settings,
  ...shell,
  ...users,
};
