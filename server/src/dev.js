'use strict';

// Development on one port: the API plus the React app (with hot reload)
// served together. Started by `npm run dev` in the project root.
process.env.WEB_DEV = '1';
require('./index');
