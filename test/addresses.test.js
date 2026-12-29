import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import {
  exportedSpans,
  recordingServer,
  runFixture,
  sentryEvents,
} from "./helpers/process.js";

let collector;
let sentry;
let target;
let spans;
let events;

before(async () => {
  collector = await recordingServer();
  sentry = await recordingServer();
  target = await recordingServer();
  // A port nothing listens on any more.
  const refusing = await recordingServer();
  await refusing.close();

  await runFixture("addresses.js", {
    OTEL_EXPORTER_OTLP_ENDPOINT: collector.url,
    OTEL_SERVICE_NAME: "senalysis-data-exchange",
    SENTRY_DSN: `${sentry.url.replace("http://", "http://key@")}/1`,
    FIXTURE_TARGET: target.url,
    FIXTURE_REFUSING: refusing.url,
  });

  spans = exportedSpans(collector.requests);
  events = sentryEvents(sentry.requests);
});

after(async () => {
  await collector.close();
  await sentry.close();
  await target.close();
});

function planted(requests) {
  return requests.flatMap(({ body }) => body.match(/PLANTED-\w+/g) ?? []);
}

function attribute(span, key) {
  return span?.attributes.find((a) => a.key === key)?.value?.stringValue;
}

function eventOf(pattern) {
  return events.find(({ exception }) =>
    pattern.test(exception.values[0].value),
  );
}

function breadcrumbOf(path) {
  return eventOf(/^request to/).breadcrumbs.find(
    ({ data }) => data?.url === `${target.url}${path}`,
  );
}

test("the requests themselves go out with their whole query", () => {
  assert.deepEqual(
    target.requests.map(({ path }) => path.match(/PLANTED-\w+/g)),
    Array(3).fill(["PLANTED-TOKEN", "PLANTED-NOTE", "PLANTED-CONTACT"]),
  );
});

test("nothing of a query or a fragment reaches Sentry", () => {
  assert.deepEqual(planted(sentry.requests), []);
});

test("nothing of a query or a fragment reaches the collector", () => {
  assert.deepEqual(planted(collector.requests), []);
});

for (const path of ["/over-http", "/over-fetch"]) {
  test(`the breadcrumb of a request ${path.slice(1)} keeps its method, address and status`, () => {
    assert.deepEqual(breadcrumbOf(path)?.data, {
      status_code: 200,
      url: `${target.url}${path}`,
      "http.method": "GET",
    });
  });

  test(`the span of a request ${path.slice(1)} keeps its address up to the query`, () => {
    assert.equal(
      spans.some(
        (span) => attribute(span, "url.full") === `${target.url}${path}`,
      ),
      true,
    );
  });
}

test("an error that quotes an address keeps it up to the query", () => {
  assert.equal(
    eventOf(/^request to/).exception.values[0].value,
    `request to ${target.url}/quoted failed`,
  );
});

test("an error that quotes a WebSocket's address keeps it up to the query", () => {
  assert.equal(
    eventOf(/^socket to/).exception.values[0].value,
    "socket to wss://example.net/quoted closed",
  );
});

test("the span of a job that failed with such an error keeps the address up to the query", () => {
  const failed = spans.find(({ name }) => name === "google reviews.reply");

  assert.equal(failed.status.message, `request to ${target.url}/quoted failed`);
});

test("the span of an incoming request keeps its path", () => {
  assert.equal(
    spans.some((span) => attribute(span, "url.path") === "/incoming"),
    true,
  );
});
