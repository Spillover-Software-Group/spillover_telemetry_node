// A URL's credentials, `scheme://user:secret@host`: the secret is replaced, the scheme, the user and
// the host are kept, so a line still says which service and account it was about. A connection string
// reaches a log by paths nobody chose (a library's warning, an error's message), so everything the
// logger writes goes through this.
const CREDENTIALS_IN_URL = /([a-z][a-z0-9+.-]*:\/\/[^\s:@/]*):[^\s@/]+@/gi;

export function redactCredentials(text) {
  return typeof text === "string"
    ? text.replace(CREDENTIALS_IN_URL, "$1:***@")
    : text;
}

// An address (http, https, ws, wss) keeps its scheme, host and path. What follows can be anything, and
// no list of parameter names would cover it, so all of it goes. Only whitespace, a double quote and an
// angle bracket end an address: a query may hold the rest, an apostrophe included. An address written
// with a bare space in its query, which no client sends, is cut up to that space.
const ADDRESS = /(?:http|ws)s?:\/\/[^\s"<>]+/gi;

function withoutQueries(text) {
  return text.replace(ADDRESS, (address) => address.split(/[?#]/, 1)[0]);
}

// Every string in what is sent to Sentry or to the collector, however deep: an exception's message, a
// breadcrumb (Sentry records each console call as one, so a warning printed earlier rides along on
// the next error), a context, a span's attribute. Changes the value it is given.
export function redactDeep(value) {
  if (typeof value === "string") {
    return withoutQueries(redactCredentials(value));
  }
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) value[key] = redactDeep(value[key]);
  }
  return value;
}
